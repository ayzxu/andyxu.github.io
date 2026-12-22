/* carSound — the sounds only a sports car makes, over the ride's engine
   (Sound.tsx, which it's part of): the turbo's whistle, climbing as it
   spools up; the rush of it blowing off; the thump of a gear going in; and
   the exhaust popping when you change up or lift. All made with Web Audio,
   like everything else here. */

import { level, param, type Synth, type Voice } from './audio';
import type { CarState } from './carDrive';
import type { CarBody } from './sportsCars';
import type { SfxKind } from './sfx';

/** Each car's engine: the note it ticks over at and how far up it goes
    (Hz), the waves it's made of, and how bright it is */
export const CAR_TONE: Record<CarBody, { base: number; span: number; wave: OscillatorType; sub: OscillatorType; bright: number }> = {
  // eight big cylinders: a slow, deep rumble
  bessemer: { base: 23, span: 72, wave: 'sawtooth', sub: 'square', bright: 0.85 },
  // a tuned four: raspy, and it climbs
  tanuki: { base: 38, span: 150, wave: 'square', sub: 'sawtooth', bright: 1.15 },
  // ten, screaming
  razorbill: { base: 42, span: 188, wave: 'sawtooth', sub: 'square', bright: 1.25 },
  // twelve, smooth as anything, and higher still
  peregrine: { base: 48, span: 232, wave: 'sawtooth', sub: 'triangle', bright: 1.4 },
};
/** The turbo's whistle: from and to (Hz), and how loud. The Bessemer's is a
    blower's whine, lower; the Peregrine's has motors in it, higher. */
const WHISTLE: Record<CarBody, [number, number, number]> = {
  bessemer: [500, 1500, 0.05],
  tanuki: [1500, 5200, 0.06],
  razorbill: [1300, 4200, 0.045],
  peregrine: [1900, 6400, 0.045],
};

/** The whistle, going as long as you're in one */
export class CarSound {
  private readonly voice: Voice;
  private readonly tone: OscillatorNode;
  private readonly over: OscillatorNode;
  private readonly air: BiquadFilterNode;
  private readonly rand: () => number;

  constructor(synth: Synth) {
    const { ctx } = synth;
    this.rand = () => synth.rand();
    this.voice = synth.voice(true, 4);
    this.tone = ctx.createOscillator();
    this.tone.type = 'sine';
    this.over = ctx.createOscillator();
    this.over.type = 'triangle';
    const quiet = ctx.createGain();
    quiet.gain.value = 0.25;
    this.air = ctx.createBiquadFilter();
    this.air.type = 'bandpass';
    this.air.Q.value = 5;
    const breath = ctx.createGain();
    breath.gain.value = 1.4;
    const n = synth.noiseSource(false, true);
    this.tone.connect(this.voice.out);
    this.over.connect(quiet).connect(this.voice.out);
    n.connect(this.air).connect(breath).connect(this.voice.out);
    this.tone.start();
    this.over.start();
    n.start(0, 0.4);
  }

  frame(c: CarState | null, body: CarBody, x: number, y: number, z: number, t: number) {
    if (!c) {
      level(this.voice, 0, t, 0.08);
      return;
    }
    const [from, to, loud] = WHISTLE[body];
    // (there's a breath of it off boost too, following the revs)
    const spun = Math.max(c.turbo.spool, 0.3 * c.revs * c.gas);
    const f = (from + (to - from) * spun * (0.72 + 0.28 * Math.min(1, c.revs))) * (1 + (this.rand() - 0.5) * 0.01);
    param(this.tone.frequency, f, t, 0.04);
    param(this.over.frequency, f * 1.503, t, 0.04);
    param(this.air.frequency, f, t, 0.04);
    this.voice.at(x, y + 0.6, z);
    level(this.voice, loud * spun * spun, t, 0.05);
  }
}

/** One of a car's one-off sounds, from `o` at `t`, `k` strong; how long it takes */
export function playCar(sy: Synth, o: AudioNode, t: number, kind: SfxKind, k: number): number {
  switch (kind) {
    case 'spool':
      // `k` the seconds it takes to come up
      sy.burst(o, t, { type: 'bandpass', f: 500, f2: 3400, q: 1.6, gain: 0.16, attack: 0.05 + k * 0.4, decay: 0.35 + k * 0.4 });
      sy.tone(o, t, { type: 'sawtooth', f: 48, f2: 90, gain: 0.08, attack: 0.03, decay: 0.4 + k * 0.3, filter: 420 });
      return 0.9 + k;
    case 'blowoff': {
      // a hard hiss falling away, with a flutter in it
      sy.burst(o, t, { type: 'highpass', f: 2600, gain: 0.2 * k, attack: 0.004, decay: 0.16 });
      for (let i = 0; i < 4; i++) sy.burst(o, t + 0.05 + i * 0.055, { type: 'bandpass', f: 3600 - i * 520, q: 1.8, gain: 0.17 * k * (1 - i * 0.2), attack: 0.006, decay: 0.045 });
      sy.burst(o, t, { type: 'bandpass', f: 4200, f2: 900, q: 1.1, gain: 0.12 * k, decay: 0.4 });
      return 0.7;
    }
    case 'gear':
      // the box: a clunk, and on the way up a crack from the pipes
      sy.thud(o, t, 0.2 * k, 92, 0.06);
      sy.burst(o, t, { type: 'bandpass', f: 1500, q: 1.6, gain: 0.05 * k, decay: 0.025 });
      if (k > 0.8) sy.burst(o, t + 0.02, { type: 'lowpass', f: 900, f2: 240, gain: 0.26, decay: 0.07, brown: true });
      return 0.3;
    case 'backfire': {
      const n = 2 + Math.floor(sy.rand() * 3);
      let at = t;
      for (let i = 0; i < n; i++) {
        sy.burst(o, at, { type: 'bandpass', f: 260 + sy.rand() * 420, q: 1.2, gain: 0.34 * k * (1 - i * 0.18), decay: 0.035 });
        sy.thud(o, at, 0.1 * k, 120, 0.03);
        at += 0.05 + sy.rand() * 0.07;
      }
      return 0.6;
    }
    default:
      return 0;
  }
}
