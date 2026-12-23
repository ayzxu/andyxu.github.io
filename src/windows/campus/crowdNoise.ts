/* crowdNoise — a stadium by ear, for a penalty shootout: the murmur of a
   few thousand people, a drum and clapping and a wordless song between
   kicks, whistles and a boo for a taker of theirs, the "ohhh" that climbs
   as anyone runs up, and then the roar, or the groan. It goes by the same
   mood as the people in the stand (stands.ts), and it's all made by the
   synth (audio.ts), like everything else you hear.

   A crowd's voice is a bank of buzzes, no two at quite the same pitch,
   through the mouth-shape of a vowel; and noise in the band voices sit in,
   for all the ones too far off to tell apart. */

import { level, param, type Synth, type Voice } from './audio';
import { stands } from './stands';

const VOICES = 9;
/** the beat they clap to (s): as PenaltyStadium's do */
const BEAT = 60 / 105;
/** the song: semitones up from its first note, a beat each (null: a breath) */
const SONG: (number | null)[] = [0, 0, 5, 5, 7, 5, 3, null, 0, 0, 5, 7, 8, 7, 5, null];
/** a drum's two, and the claps after it: beats into the bar of four */
const DRUM = [0, 1, 2, 2.5];
const CLAP = [1.5, 2, 2.5, 3, 3.5];

type Vowel = [f: number, q: number, gain: number][];
const OH: Vowel = [
  [470, 5, 1],
  [860, 7, 0.55],
  [2450, 9, 0.12],
];
const AH: Vowel = [
  [760, 5, 1],
  [1210, 7, 0.62],
  [2600, 9, 0.24],
];

export class CrowdNoise {
  private readonly out: Voice;
  /** what comes back off the far side of the ground */
  private readonly far: GainNode;
  private readonly murmur: GainNode[] = [];
  private readonly bank: { osc: OscillatorNode; at: number; off: number }[] = [];
  private readonly oh: GainNode;
  private readonly ah: GainNode;
  private readonly boo: GainNode;
  private readonly whistles: { osc: OscillatorNode; gain: GainNode; f: number; next: number; till: number }[] = [];
  private roars = stands.roars;
  private groans = stands.groans;
  private beat = 0;
  private count = 0;
  private busy = 0;

  constructor(private readonly synth: Synth) {
    const { ctx } = synth;
    const t = synth.now;
    this.out = synth.voice(false);
    level(this.out, 1, t);
    // (the far side of the ground, a moment later and duller)
    const echo = ctx.createDelay(0.5);
    echo.delayTime.value = 0.17;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 1700;
    const back = ctx.createGain();
    back.gain.value = 0.34;
    this.far = ctx.createGain();
    this.far.gain.value = 0.42;
    this.far.connect(echo);
    echo.connect(dull).connect(back).connect(echo);
    dull.connect(this.out.out);

    for (const [f, q, start] of [
      [430, 0.7, 0],
      [980, 0.8, 0.6],
      [1900, 0.9, 1.2],
    ]) {
      const n = synth.noiseSource(false, true);
      const b = ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = f;
      b.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      n.connect(b).connect(g).connect(this.out.out);
      n.start(0, start);
      this.murmur.push(g);
    }

    // the bank of voices, through an "oh", an "ah" and a "boo"
    const mix = ctx.createGain();
    mix.gain.value = 1 / VOICES;
    for (let i = 0; i < VOICES; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.connect(mix);
      osc.start();
      // (men and women, an octave apart, and none of them quite in tune)
      this.bank.push({ osc, at: i % 3 === 2 ? 2 : 1, off: (synth.rand() - 0.5) * 0.05 });
    }
    const mouth = (v: Vowel) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      for (const [f, q, k] of v) {
        const b = ctx.createBiquadFilter();
        b.type = 'bandpass';
        b.frequency.value = f;
        b.Q.value = q;
        const lvl = ctx.createGain();
        lvl.gain.value = k;
        mix.connect(b).connect(lvl).connect(g);
      }
      g.connect(this.out.out);
      g.connect(this.far);
      return g;
    };
    this.oh = mouth(OH);
    this.ah = mouth(AH);
    this.boo = mouth([
      [300, 6, 1],
      [690, 8, 0.4],
    ]);

    for (let i = 0; i < 6; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const f = 1750 + synth.rand() * 1100;
      osc.frequency.value = f;
      osc.connect(gain).connect(this.out.out);
      gain.connect(this.far);
      osc.start();
      this.whistles.push({ osc, gain, f, next: 0, till: 0 });
    }
  }

  update(dt: number, t: number) {
    const { tense, swell, chant, jeer, joy, woe } = stands;
    const on = stands.on;
    const sy = this.synth;
    this.busy = on ? 1 : Math.max(0, this.busy - dt);
    if (!on && !this.busy) return;
    const up = Math.max(joy.us, joy.them * 0.45);
    // murmuring, and hushed as someone runs up
    const talk = on ? (0.55 + 0.35 * chant + 3.4 * up) * (1 - 0.72 * tense) + 1.7 * swell : 0;
    [0.055, 0.04, 0.013].forEach((g, i) => level(this.murmur[i], g * talk * (0.82 + 0.18 * Math.sin(t * (0.7 + i * 0.4) + i)), t, 0.12));

    // the song, on the beat; or the climb
    const singing = on && chant > 0.3 && swell < 0.05 && up < 0.35;
    if (on && t > this.beat - 0.12) {
      // (away for a while: from now, not all the beats there've been since)
      if (t > this.beat + BEAT) this.beat = t + 0.05;
      const n = this.count++;
      const at = this.beat;
      this.beat += BEAT;
      const bar = n % 4;
      if (chant > 0.2 && tense < 0.3) {
        for (const b of DRUM) if (Math.floor(b) === bar) this.drum(at + (b - bar) * BEAT, 0.2 * chant);
        for (const b of CLAP) if (Math.floor(b) === bar) this.clap(at + (b - bar) * BEAT, 0.05 * chant);
      }
      const note = SONG[n % SONG.length];
      if (singing && note !== null) for (const v of this.bank) param(v.osc.frequency, 147 * 2 ** (note / 12) * v.at * (1 + v.off), at, 0.035);
      if (singing) level(this.oh, note === null ? 0.02 * chant : 0.15 * chant, at, 0.05);
    }
    if (swell > 0.02) {
      const f = 128 * (1 + 0.62 * swell * swell);
      for (const v of this.bank) param(v.osc.frequency, f * v.at * (1 + v.off * (1 + 2 * swell)), t, 0.06);
      level(this.oh, 1.15 * swell, t, 0.05);
      level(this.ah, 0.75 * swell * swell, t, 0.05);
    } else {
      if (!singing) level(this.oh, 0, t, 0.06);
      level(this.ah, 0, t, 0.06);
    }

    // theirs to take: booed, and whistled at
    const boo = on && jeer > 0.05 && swell < 0.35 ? jeer * (1 - swell * 2.5) : 0;
    if (boo > 0.05 && !singing && swell <= 0.02) for (const v of this.bank) param(v.osc.frequency, 118 * v.at * (1 + v.off * 2), t, 0.1);
    level(this.boo, 0.42 * boo, t, 0.15);
    for (const w of this.whistles) {
      if (t > w.next) {
        w.till = t + 0.35 + sy.rand() * 0.9;
        w.next = w.till + 0.15 + sy.rand() * 1.5;
      }
      const blowing = on && t < w.till ? jeer : 0;
      level(w.gain, 0.014 * blowing, t, 0.04);
      param(w.osc.frequency, w.f * (1 + 0.035 * Math.sin(t * 27 + w.f)) * (t > w.till - 0.18 ? 0.86 : 1), t, 0.02);
    }

    if (stands.roars !== this.roars) {
      this.roars = stands.roars;
      if (on) this.roar(t, stands.loud);
    }
    if (stands.groans !== this.groans) {
      this.groans = stands.groans;
      if (on) this.groan(t, stands.loud, woe.us);
    }
  }

  private drum(t: number, g: number) {
    this.synth.tone(this.out.out, t, { type: 'sine', f: 96, f2: 52, glide: 0.09, gain: g, attack: 0.003, decay: 0.3 });
    this.synth.burst(this.out.out, t, { type: 'lowpass', f: 700, gain: g * 0.3, decay: 0.05 });
    this.synth.tone(this.far, t, { type: 'sine', f: 88, f2: 50, glide: 0.09, gain: g * 0.5, attack: 0.005, decay: 0.25 });
  }

  /** a lot of hands, none of them quite together */
  private clap(t: number, g: number) {
    const sy = this.synth;
    for (let i = 0; i < 6; i++) sy.burst(i < 4 ? this.out.out : this.far, t + sy.rand() * 0.04, { type: 'bandpass', f: 1150 + sy.rand() * 900, q: 1.3, gain: g * (0.5 + 0.5 * sy.rand()), attack: 0.002, decay: 0.035 });
  }

  /** Off their feet: everyone at once, high and open-mouthed, and slow to die down */
  private roar(t: number, how: number) {
    const sy = this.synth;
    const g = 0.4 + 0.6 * how;
    for (const to of [this.out.out, this.far]) {
      sy.burst(to, t, { type: 'bandpass', f: 780, f2: 1150, q: 0.5, gain: 0.62 * g, attack: 0.06, decay: 1.8 });
      sy.burst(to, t + 0.05, { type: 'bandpass', f: 1900, f2: 1500, q: 0.8, gain: 0.26 * g, attack: 0.1, decay: 1.8 });
    }
    for (let i = 0; i < 11; i++) this.shout(t + sy.rand() * 0.16, 175 + sy.rand() * 210, 0.075 * g, 1.5 + sy.rand() * 1.2, [1, 1.32, 1.12], AH);
    for (let i = 0; i < 4; i++) {
      const at = t + 0.5 + sy.rand() * 1.8;
      const f = 1900 + sy.rand() * 900;
      sy.tone(this.out.out, at, { type: 'sine', f: f * 0.8, f2: f, glide: 0.09, gain: 0.02 * g, attack: 0.02, decay: 0.42 });
    }
  }

  /** All the air out of them */
  private groan(t: number, how: number, woe: number) {
    const sy = this.synth;
    const g = 0.4 + 0.6 * how * Math.max(0.5, woe);
    for (let i = 0; i < 9; i++) this.shout(t + 0.04 + sy.rand() * 0.14, 130 + sy.rand() * 110, 0.07 * g, 1 + sy.rand() * 0.5, [1.12, 1.05, 0.66], OH);
    sy.burst(this.out.out, t, { type: 'bandpass', f: 620, f2: 330, q: 0.7, gain: 0.2 * g, attack: 0.09, decay: 1.1 });
    // (and their end of it, a long way off)
    sy.burst(this.far, t + 0.08, { type: 'bandpass', f: 1000, f2: 1300, q: 0.7, gain: 0.12 * g, attack: 0.1, decay: 1.4 });
  }

  /** One of them near enough to pick out: `tune` is the start, the middle and the end of it, against `f` */
  private shout(t: number, f: number, gain: number, length: number, tune: [number, number, number], v: Vowel) {
    const { ctx } = this.synth;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f * tune[0], t);
    osc.frequency.linearRampToValueAtTime(f * tune[1], t + length * 0.25);
    osc.frequency.linearRampToValueAtTime(f * tune[2], t + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(gain, t + 0.09);
    env.gain.setValueAtTime(gain, t + length * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, t + length);
    for (const [hz, q, k] of v) {
      const b = ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = hz;
      b.Q.value = q;
      const lvl = ctx.createGain();
      lvl.gain.value = k;
      osc.connect(b).connect(lvl).connect(env);
    }
    env.connect(this.out.out);
    env.connect(this.far);
    osc.onended = () => env.disconnect();
    osc.start(t);
    osc.stop(t + length + 0.02);
  }
}
