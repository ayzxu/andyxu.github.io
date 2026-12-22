/* skateSound — a skateboard, by ear: urethane rolling over concrete, with a
   double tick over each joint in the slabs (the front truck, then the
   back); the wheels let go and spinning in the air; steel along a rail, or
   the duller scrape of a ledge; a sole dragged along the ground; and each
   of its short sounds. All of it made by the synth (audio.ts), like
   everything else you hear. */

import { level, param, type Synth, type Voice } from './audio';
import type { RideState } from './drive';
import { EDGES, parkU, parkV } from './skatepark';

/** Slabs this long in the park; and a paving slab anywhere else, metres */
const BAY = 4;
const SLABS = 2.4;

type Band = { gain: GainNode; f: BiquadFilterNode };

export class SkateVoice {
  private readonly voice: Voice;
  private readonly roll: Band;
  private readonly hiss: Band;
  private readonly steel: Band;
  private readonly ring: Band;
  private readonly rub: Band;
  private slab = 0;

  constructor(private readonly synth: Synth) {
    const { ctx } = synth;
    const voice = (this.voice = synth.voice(true, 4));
    level(voice, 1, synth.now);
    const white = synth.noiseSource(false, true);
    const brown = synth.noiseSource(true, true);
    const band = (from: AudioNode, type: BiquadFilterType, f: number, q: number): Band => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      from.connect(b).connect(gain).connect(voice.out);
      return { gain, f: b };
    };
    this.roll = band(brown, 'lowpass', 600, 0.8);
    this.hiss = band(white, 'bandpass', 1500, 0.8);
    this.steel = band(white, 'bandpass', 2600, 2.2);
    this.ring = band(white, 'bandpass', 1180, 22);
    this.rub = band(white, 'bandpass', 900, 0.9);
    white.start();
    brown.start(0, 0.4);
  }

  /** `on`: somebody's on it; `soft`: it's on grass */
  update(r: RideState, on: boolean, soft: boolean, t: number) {
    const sk = r.skate;
    const v = Math.abs(r.speed);
    const rail = sk.board?.rail ?? null;
    const down = on && !r.airborne && !rail;
    const fast = Math.min(1, v / 11);
    if (on) this.voice.at(r.x, r.y + 0.1, r.z);
    level(this.roll.gain, down ? (soft ? 0.5 : 0.85) * Math.min(1, v / 5) * (0.5 + 0.5 * fast) : 0, t, down ? 0.05 : 0.02);
    param(this.roll.f.frequency, soft ? 240 : 420 + v * 70, t, 0.06);
    // (in the air they're only spinning)
    level(this.hiss.gain, on && !soft ? (down ? 0.05 + 0.13 * fast : r.airborne ? 0.02 : 0) * Math.min(1, v / 3) : 0, t, 0.04);
    param(this.hiss.f.frequency, 900 + v * 130, t, 0.06);
    const steel = rail ? (EDGES[rail.edge].kind === 'ledge' ? 0.45 : 1) : sk.grind ? 0.5 : 0;
    const grind = on ? steel * Math.min(1, v / 4) : 0;
    level(this.steel.gain, 0.2 * grind, t, 0.025);
    level(this.ring.gain, 0.5 * grind * (steel === 1 ? 1 : 0.2), t, 0.025);
    param(this.steel.f.frequency, steel < 1 ? 1500 : 2300 + v * 90, t, 0.05);
    param(this.ring.f.frequency, 980 + v * 42, t, 0.05);
    level(this.rub.gain, down ? 0.16 * sk.drag * Math.min(1, v / 3) + 0.3 * Math.abs(sk.slide) * Math.min(1, v / 5) : 0, t, 0.04);
    param(this.rub.f.frequency, 700 + 900 * Math.abs(sk.slide) + v * 20, t, 0.05);

    // the joints in the concrete
    const slab = sk.board ? Math.floor(parkU(r.x, r.z) / BAY) * 31 + Math.floor(parkV(r.x, r.z) / BAY) : Math.floor(r.rolled / SLABS);
    if (slab !== this.slab && down && !soft && v > 1.2) {
      const p = this.synth.place(r.x, r.y, r.z, 4);
      const g = 0.05 + 0.13 * fast;
      const gap = Math.min(0.2, 0.42 / v);
      for (const [at, k] of [
        [0, 1],
        [gap, 0.8],
      ]) {
        this.synth.burst(p, t + at, { type: 'bandpass', f: 1500, q: 1.6, gain: g * k, decay: 0.022 });
        this.synth.thud(p, t + at, g * 0.9 * k, 170, 0.035);
      }
      setTimeout(() => p.disconnect(), 700);
    }
    this.slab = slab;
  }
}

/** One of its short sounds into `o`; how long it lasts, seconds */
export function skateShot(sy: Synth, o: AudioNode, t: number, kind: 'pop' | 'flick' | 'clack' | 'clank' | 'score', k: number): number {
  const p = 0.95 + sy.rand() * 0.1;
  switch (kind) {
    case 'pop':
      // seven plies of maple, snapped off the ground: a crack, and the knock of the wood
      sy.burst(o, t, { type: 'bandpass', f: 2300 * p, q: 1.1, gain: 0.5, decay: 0.022 });
      sy.tone(o, t, { type: 'triangle', f: 620 * p, f2: 380 * p, glide: 0.03, gain: 0.24, decay: 0.06 });
      sy.thud(o, t, 0.26, 190 * p, 0.05);
      sy.burst(o, t + 0.03, { type: 'bandpass', f: 1200, f2: 2600, q: 0.8, gain: 0.05, attack: 0.03, decay: 0.12 });
      return 0.3;
    case 'flick':
      // the shoe off the edge of the grip tape, and the board whirling
      sy.burst(o, t, { type: 'highpass', f: 3200, gain: 0.1 * k, attack: 0.006, decay: 0.05 });
      sy.burst(o, t + 0.03, { type: 'bandpass', f: 700, f2: 1900, q: 2, gain: 0.07 * k, attack: 0.05, decay: 0.16 });
      return 0.35;
    case 'clack': {
      // four wheels down, never quite all at once
      const g = Math.min(1.4, Math.max(0.3, k));
      for (const [at, w] of [
        [0, 1],
        [0.016 + 0.02 * sy.rand(), 0.7],
      ]) {
        sy.burst(o, t + at, { type: 'bandpass', f: 1650 * p, q: 1.3, gain: 0.3 * g * w, decay: 0.028 });
        sy.thud(o, t + at, 0.3 * g * w, 128 * p, 0.07);
        sy.tone(o, t + at, { type: 'triangle', f: 430 * p, f2: 330 * p, gain: 0.07 * g * w, decay: 0.05 });
      }
      return 0.3;
    }
    case 'clank':
      // the trucks onto it
      sy.clang(o, t, 860 * p, 0.11 * k, 0.32);
      sy.burst(o, t, { type: 'bandpass', f: 2800, q: 1.4, gain: 0.26, decay: 0.03 });
      sy.thud(o, t, 0.24, 150, 0.06);
      return 0.6;
    case 'score': {
      // up a scale, a note further for every trick in the line
      const scale = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568];
      const n = Math.min(scale.length - 1, Math.max(0, Math.round(k) - 1));
      sy.tone(o, t, { type: 'triangle', f: scale[n], gain: 0.05, decay: 0.16 });
      sy.tone(o, t + 0.06, { type: 'triangle', f: scale[Math.min(scale.length - 1, n + 2)], gain: 0.05, decay: 0.26 });
      return 0.5;
    }
  }
}
