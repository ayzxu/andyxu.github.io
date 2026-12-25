/* waterSound — the water, by ear: lapping round you when you're in it, the
   rush of it along a hull, a hydrofoil's motor humming under you, the surf
   at Ocean Beach from as far off as you'd hear it, and, under the surface,
   nothing but the deep and your own bubbles. Made by the synth (audio.ts),
   like the rest. Splashes and strokes are sounds of their own, in Sound.tsx. */

import { level, param, type Synth, type Voice } from './audio';
import type { PlayerState } from './runner';
import type { Spec } from './vehicle';
import { beachLine, surfAt } from './surf';
import { underNow } from './underwater';
import { water } from './water';
import { outskirts } from './outskirts';

type Band = { gain: GainNode; f: BiquadFilterNode };
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class WaterVoice {
  private readonly near: Voice;
  private readonly far: Voice;
  private readonly lap: Band;
  private readonly rush: Band;
  private readonly hiss: Band;
  private readonly hum: { gain: GainNode; tone: OscillatorNode };
  private readonly surf: Band;
  private readonly deep: Band;
  private bubble = 1;
  private readonly synth: Synth;

  constructor(synth: Synth) {
    this.synth = synth;
    const { ctx } = synth;
    this.near = synth.voice(true, 4);
    this.far = synth.voice(false);
    level(this.near, 1, synth.now);
    level(this.far, 1, synth.now);
    const white = synth.noiseSource(false, true);
    const brown = synth.noiseSource(true, true);
    const band = (from: AudioNode, to: Voice, type: BiquadFilterType, f: number, q: number): Band => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      from.connect(b).connect(gain).connect(to.out);
      return { gain, f: b };
    };
    this.lap = band(brown, this.near, 'bandpass', 420, 1.1);
    this.rush = band(white, this.near, 'bandpass', 900, 0.6);
    this.hiss = band(white, this.near, 'highpass', 3800, 0.5);
    this.surf = band(white, this.far, 'lowpass', 700, 0.4);
    this.deep = band(brown, this.far, 'lowpass', 160, 0.7);
    const tone = ctx.createOscillator();
    tone.type = 'triangle';
    tone.frequency.value = 180;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    tone.connect(gain).connect(this.near.out);
    tone.start();
    this.hum = { gain, tone };
    white.start();
    brown.start(0, 0.6);
  }

  update(dt: number, s: PlayerState, spec: Spec, ear: { x: number; y: number; z: number }, t: number) {
    const r = s.ride;
    const c = s.mode === 'ride' && spec.craft ? r.craft : undefined;
    const under = underNow.deep > 0;
    const v = c ? Math.abs(r.speed) : s.swim ? s.speed : 0;
    const inIt = !!c || !!s.swim;
    if (inIt) this.near.at(s.x, s.y + 0.6, s.z);
    const slosh = 0.7 + 0.3 * Math.sin(t * 1.9) * Math.sin(t * 0.7 + 1);
    level(this.lap.gain, inIt && !under ? 0.32 * slosh : 0, t, 0.15);
    const wet = c ? (spec.body === 'foil' ? 1 - 0.85 * c.up : c.wet) : 1;
    level(this.rush.gain, !under && inIt ? 0.34 * smooth(1, 20, v) * wet : 0, t, 0.06);
    param(this.rush.f.frequency, 600 + v * 75, t, 0.08);
    level(this.hiss.gain, !under && c ? 0.1 * smooth(3, 14, v) * (spec.body === 'surf' ? 0.6 + Math.abs(r.steer) : 0.7) * (c.wet > 0 ? 1 : 0.1) : 0, t, 0.05);
    const foil = c && spec.body === 'foil' ? c.power : 0;
    level(this.hum.gain, foil * 0.05, t, 0.08);
    param(this.hum.tone.frequency, 130 + 26 * v, t, 0.06);
    // the ocean: a roar from down the beach, that swells as each wave goes over
    let roar = 0;
    const bay = water.moves ? outskirts.worlds.find((w) => w.sea !== null && ear.x >= w.bounds.minX && ear.x <= w.bounds.maxX) : undefined;
    if (bay && ear.z > -900 && ear.z < 5200) {
      const x = ear.x - bay.def.dx;
      const off = Math.abs(x - (beachLine(ear.z) - 70));
      roar = 0.24 * Math.exp(-off / 210) * smooth(-900, -350, ear.z) * (1 - smooth(4650, 5200, ear.z));
      if (roar > 0.01) {
        let over = 0;
        for (const k of [60, 90, 125]) for (const j of [-40, 0, 40]) over = Math.max(over, surfAt(beachLine(ear.z + j) - k, ear.z + j, water.time).broken * surfAt(beachLine(ear.z + j) - k, ear.z + j, water.time).height);
        roar *= 0.55 + 0.7 * Math.min(1, over);
      }
    }
    level(this.surf.gain, under ? 0 : roar, t, 0.5);
    level(this.deep.gain, under ? 0.6 : 0, t, 0.12);
    if (under && s.swim) {
      this.bubble -= dt * (1 + v * 0.4);
      if (this.bubble <= 0) {
        this.bubble = 0.25 + this.synth.rand() * 0.9;
        const p = this.synth.place(s.x, s.y + 1.4, s.z, 3);
        for (let i = 0, n = 2 + Math.floor(this.synth.rand() * 4); i < n; i++) {
          const f = 260 + this.synth.rand() * 480;
          this.synth.tone(p, t + i * 0.05 * (0.6 + this.synth.rand()), { type: 'sine', f, f2: f * 1.7, gain: 0.05, decay: 0.05 });
        }
        window.setTimeout(() => p.disconnect(), 900);
      }
    }
  }
}

/** Something into the water: the slap, the rush of it closing, and it all coming down again */
export function splashShot(sy: Synth, o: AudioNode, t: number, k: number): number {
  const g = Math.min(1.6, k);
  sy.burst(o, t, { type: 'lowpass', f: 900 + 900 * g, f2: 260, gain: 0.5 * g, decay: 0.12 + 0.14 * g });
  sy.burst(o, t + 0.03, { type: 'bandpass', f: 1500, f2: 700, q: 0.6, gain: 0.34 * g, attack: 0.03, decay: 0.3 + 0.4 * g });
  sy.burst(o, t + 0.1, { type: 'highpass', f: 3000, gain: 0.12 * g, attack: 0.08, decay: 0.4 + 0.5 * g });
  sy.crackle(o, t + 0.25, Math.round(4 + 12 * g), 0.4 + 0.5 * g, 900, 4200, 0.07 * g, 3);
  if (g > 0.6) sy.thud(o, t, 0.4 * g, 70, 0.25);
  return 1.2 + g;
}
/** A hand or a blade going in */
export function strokeShot(sy: Synth, o: AudioNode, t: number, k: number): number {
  sy.burst(o, t, { type: 'bandpass', f: 700, f2: 1300, q: 0.9, gain: 0.16 * k, attack: 0.02, decay: 0.16 });
  sy.burst(o, t + 0.05, { type: 'highpass', f: 2600, gain: 0.05 * k, attack: 0.03, decay: 0.14 });
  sy.crackle(o, t + 0.08, 3, 0.18, 900, 2600, 0.05 * k, 4);
  return 0.6;
}
/** Up for air */
export function gaspShot(sy: Synth, o: AudioNode, t: number, k: number): number {
  sy.burst(o, t, { type: 'bandpass', f: 900, f2: 2400, q: 1.6, gain: 0.16 * k, attack: 0.12, decay: 0.16 });
  sy.burst(o, t + 0.42, { type: 'bandpass', f: 1700, f2: 700, q: 1.2, gain: 0.09 * k, attack: 0.06, decay: 0.3 });
  return 1;
}
