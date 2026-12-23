/* crowdNoise — a stadium by ear, for a penalty shootout: the ground full of
   people, drumming and chanting between kicks, jeering as one of theirs puts
   the ball down, the noise coming up as anyone runs at it, and then the
   roar, or all the air going out of them. It goes by the same mood as the
   people in the stand (stands.ts).

   These are recordings of real crowds, the one thing on campus that isn't
   made on the spot (audio.ts): a crowd made of oscillators sounds like a
   choir in an empty church. What they are, and whose, is in
   public/campus/crowd/README.txt; tools/campus/crowd.py mixed them. They're
   fetched the first time there's a shootout; till they're here, or if they
   can't be had, it's a murmur made of noise and nothing else. */

import { level, param, type Synth, type Voice } from './audio';
import { stands } from './stands';

export const FILES = ['bed', 'chant1', 'chant2', 'chant3', 'roar', 'ooh', 'jeer'] as const;
type File = (typeof FILES)[number];
/** The bed goes round between these (s): it's the same again after 16 */
const LOOP: [number, number] = [0.2, 16.2];

/** How loud each of them is */
const LOUD = { bed: 0.62, chant: 0.5, roar: 0.95, ooh: 0.8, jeer: 0.5, murmur: 0.05 };

export class CrowdNoise {
  private readonly out: Voice;
  /** the bed, and how far off it sounds: duller, the quieter they are */
  private readonly bed: GainNode;
  private readonly near: BiquadFilterNode;
  private readonly murmur: GainNode;
  private loop: AudioBufferSourceNode | null = null;
  private readonly have = new Map<File, AudioBuffer>();
  /** one that's playing, to be faded: what they're chanting, and the jeering */
  private chant: { g: GainNode; till: number } | null = null;
  private jeer: { g: GainNode; till: number } | null = null;
  private nextChant = 0;
  private lastChant = -1;
  private roars = stands.roars;
  private groans = stands.groans;
  private jeered = false;
  private was = false;

  constructor(
    private readonly synth: Synth,
    get: (name: File) => Promise<ArrayBuffer> = fetched,
  ) {
    const { ctx } = synth;
    this.out = synth.voice(false);
    level(this.out, 0.72, synth.now);
    this.near = ctx.createBiquadFilter();
    this.near.type = 'lowpass';
    this.near.frequency.value = 2600;
    this.near.Q.value = 0.4;
    this.bed = ctx.createGain();
    this.bed.gain.value = 0;
    this.near.connect(this.bed).connect(this.out.out);
    // (till the recordings come: nothing with a note to it)
    this.murmur = ctx.createGain();
    this.murmur.gain.value = 0;
    const n = synth.noiseSource(false, true);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 700;
    band.Q.value = 0.5;
    n.connect(band).connect(this.murmur).connect(this.out.out);
    n.start();
    for (const name of FILES)
      get(name)
        .then((data) => ctx.decodeAudioData(data))
        .then((b) => {
          this.have.set(name, b);
          if (name === 'bed') this.begin(b);
        })
        .catch(() => {
          // (they're not to be had: the murmur does)
        });
  }

  private begin(b: AudioBuffer) {
    const s = this.synth.ctx.createBufferSource();
    s.buffer = b;
    s.loop = true;
    [s.loopStart, s.loopEnd] = LOOP;
    s.connect(this.near);
    s.start(0, LOOP[0] + this.synth.rand() * 8);
    this.loop = s;
  }

  /** One of them, once; its level, to be turned down before it's over */
  private once(name: File, t: number, gain: number, rate = 1): { g: GainNode; till: number } | null {
    const b = this.have.get(name);
    if (!b) return null;
    const { ctx } = this.synth;
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    s.connect(g).connect(this.out.out);
    s.onended = () => g.disconnect();
    s.start(t);
    return { g, till: t + b.duration / rate };
  }

  /** On to `t`, the sound's clock (s) */
  update(t: number) {
    const { on, tense, swell, chant, jeer, joy } = stands;
    const sy = this.synth;
    if (!on) {
      if (!this.was) return;
      // gone: all of it turned down
      this.was = false;
      level(this.bed, 0, t, 0.25);
      level(this.murmur, 0, t, 0.25);
      for (const p of [this.chant, this.jeer]) if (p) level(p.g, 0, t, 0.2);
      this.chant = this.jeer = null;
      return;
    }
    if (!this.was) {
      this.was = true;
      this.roars = stands.roars;
      this.groans = stands.groans;
      this.nextChant = t + 0.6;
      this.jeered = false;
    }
    // the ground: down to a hum as a taker stands over it, up as they run,
    // and loudest after; clearer the louder they are
    const up = Math.max(joy.us, joy.them * 0.35);
    const loud = (0.62 + 0.2 * chant + 0.75 * up) * (1 - 0.35 * tense) + 0.7 * swell;
    level(this.bed, LOUD.bed * loud, t, 0.15);
    param(this.near.frequency, 1900 + 5200 * Math.min(1, 0.25 * chant + 0.8 * up + 0.8 * swell), t, 0.2);
    level(this.murmur, this.loop ? 0 : LOUD.murmur * loud, t, 0.2);

    // drums and a chant between kicks, one and then another; let go of as it gets serious
    const free = chant > 0.3 && tense < 0.35;
    if (this.chant) {
      const over = t > this.chant.till;
      level(this.chant.g, free ? LOUD.chant * (0.55 + 0.45 * chant) * (1 - 0.6 * up) : 0, t, free ? 0.3 : 0.45);
      if (over || !free) {
        this.chant = null;
        this.nextChant = t + (over ? 1.2 + 2 * sy.rand() : 0.8);
      }
    } else if (free && t > this.nextChant) {
      const list = (['chant1', 'chant2', 'chant3'] as const).filter((c, i) => i !== this.lastChant && this.have.has(c));
      if (list.length) {
        const pick = list[Math.floor(sy.rand() * list.length) % list.length];
        this.lastChant = Number(pick.slice(5)) - 1;
        this.chant = this.once(pick, t, 0, 0.98 + 0.04 * sy.rand());
      }
    }

    // one of theirs with the ball: jeered, once a kick, till they run
    if (jeer > 0.3 && !this.jeered) {
      this.jeered = true;
      this.jeer = this.once('jeer', t, 0);
    } else if (jeer < 0.1) this.jeered = false;
    if (this.jeer) {
      level(this.jeer.g, LOUD.jeer * jeer * (1 - 0.7 * swell), t, 0.35);
      if (t > this.jeer.till || jeer < 0.05) this.jeer = null;
    }

    if (stands.roars !== this.roars) {
      this.roars = stands.roars;
      this.once('roar', t, LOUD.roar * (0.5 + 0.5 * stands.loud), 0.97 + 0.06 * sy.rand());
    }
    if (stands.groans !== this.groans) {
      this.groans = stands.groans;
      this.once('ooh', t, LOUD.ooh * (0.5 + 0.5 * stands.loud), 0.95 + 0.08 * sy.rand());
    }
  }
}

const fetched = async (name: File) => {
  const r = await fetch(`${import.meta.env.BASE_URL}campus/crowd/${name}.mp3`);
  if (!r.ok) throw new Error(`${r.status}`);
  return r.arrayBuffer();
};
