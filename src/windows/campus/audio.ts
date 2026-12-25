/* audio — every sound on campus, made on the spot with Web Audio: no
   recordings, nothing to download (but for a stadium's crowd, which is a
   real one: crowdNoise.ts). Short sounds (a trunk snapping, a
   snowball's pff, a horn) are built from noise and oscillators when they
   happen and thrown away after; the engine, the tyres, the jetpack, the
   wind and the crickets are voices that run all the time and are turned
   up and down. Sounds that come from somewhere go through a panner, so
   they sit where they happened around the camera.

   Nothing here knows about the game: Sound.tsx reads the game each frame
   and plays this. */

export type Voice = {
  /** where it is in the world */
  at(x: number, y: number, z: number): void;
  out: GainNode;
};

export class Synth {
  readonly ctx: AudioContext;
  /** everything ends here: the master volume, then a limiter */
  readonly master: GainNode;
  /** sounds heard everywhere alike (wind, the night's hum) */
  readonly bed: GainNode;
  private white: AudioBuffer;
  private brown: AudioBuffer;
  private seed = 1;

  constructor() {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctx({ latencyHint: 'interactive' });
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 8;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    limiter.connect(this.ctx.destination);
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(limiter);
    this.bed = this.ctx.createGain();
    this.bed.connect(this.master);
    this.white = this.noiseBuffer(false);
    this.brown = this.noiseBuffer(true);
  }

  get now() {
    return this.ctx.currentTime;
  }

  rand() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private noiseBuffer(brown: boolean): AudioBuffer {
    const n = this.ctx.sampleRate * 2;
    const b = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    // brown noise wanders: tilt it so the end meets the start, and it loops without a click
    if (brown) {
      const step = (d[n - 1] - d[0]) / (n - 1);
      for (let i = 0; i < n; i++) d[i] -= step * i;
    }
    return b;
  }

  /** The camera: where it is, which way it looks, which way is up */
  listen(x: number, y: number, z: number, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number) {
    const l = this.ctx.listener;
    if (l.positionX) {
      const t = this.now;
      l.positionX.setTargetAtTime(x, t, 0.015);
      l.positionY.setTargetAtTime(y, t, 0.015);
      l.positionZ.setTargetAtTime(z, t, 0.015);
      l.forwardX.setTargetAtTime(fx, t, 0.015);
      l.forwardY.setTargetAtTime(fy, t, 0.015);
      l.forwardZ.setTargetAtTime(fz, t, 0.015);
      l.upX.setTargetAtTime(ux, t, 0.015);
      l.upY.setTargetAtTime(uy, t, 0.015);
      l.upZ.setTargetAtTime(uz, t, 0.015);
    } else {
      l.setPosition(x, y, z);
      l.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  /** A place in the world for a sound to come from. `near` is how close it
      is heard at full strength; it fades as near/distance past that. */
  place(x: number, y: number, z: number, near = 5): PannerNode {
    const p = this.ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = near;
    p.rolloffFactor = 1.1;
    p.maxDistance = 2000;
    setPos(p, x, y, z, this.now, true);
    p.connect(this.master);
    return p;
  }

  /** A voice that runs until the campus closes, placed in the world (or
      heard everywhere) */
  voice(placed: boolean, near = 5): Voice {
    const out = this.ctx.createGain();
    out.gain.value = 0;
    if (!placed) {
      out.connect(this.bed);
      return { out, at() {} };
    }
    const p = this.place(0, 0, 0, near);
    out.connect(p);
    return { out, at: (x, y, z) => setPos(p, x, y, z, this.now, false) };
  }

  noiseSource(brown = false, loop = false): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = brown ? this.brown : this.white;
    s.loop = loop;
    if (!loop) s.loopStart = 0;
    return s;
  }

  /* --- Building blocks for short sounds --------------------------------------- */

  /** A burst of noise through a filter, with a quick attack and a decay */
  burst(
    out: AudioNode,
    t: number,
    o: { type: BiquadFilterType; f: number; f2?: number; q?: number; gain: number; attack?: number; decay: number; brown?: boolean },
  ) {
    const src = this.noiseSource(o.brown);
    const f = this.ctx.createBiquadFilter();
    f.type = o.type;
    f.frequency.setValueAtTime(o.f, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.attack ?? 0.003) + o.decay);
    f.Q.value = o.q ?? 0.8;
    const g = envelope(this.ctx, t, o.gain, o.attack ?? 0.003, o.decay);
    src.connect(f).connect(g).connect(out);
    const offset = this.rand() * 1.5;
    src.start(t, offset);
    src.stop(t + (o.attack ?? 0.003) + o.decay + 0.05);
  }

  /** A tone, gliding from f to f2, with a quick attack and a decay */
  tone(
    out: AudioNode,
    t: number,
    o: { type: OscillatorType; f: number; f2?: number; glide?: number; gain: number; attack?: number; decay: number; filter?: number },
  ) {
    const osc = this.ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide ?? o.decay));
    const g = envelope(this.ctx, t, o.gain, o.attack ?? 0.004, o.decay);
    if (o.filter) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.filter;
      osc.connect(f).connect(g);
    } else osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + (o.attack ?? 0.004) + o.decay + 0.05);
  }

  /** A struck piece of metal: a few inharmonic partials ringing down */
  clang(out: AudioNode, t: number, f0: number, gain: number, ring: number) {
    const ratios = [1, 2.76, 5.4, 8.93];
    ratios.forEach((r, i) => {
      this.tone(out, t, { type: 'sine', f: f0 * r * (1 + (this.rand() - 0.5) * 0.02), gain: gain / (i + 1.3), decay: ring / (1 + i * 0.6) });
    });
    this.burst(out, t, { type: 'highpass', f: 2500, gain: gain * 0.6, decay: 0.03 });
  }

  /** Little cracks and clicks scattered over a moment: splinters, gravel, glass */
  crackle(out: AudioNode, t: number, n: number, span: number, lo: number, hi: number, gain: number, q = 2) {
    for (let i = 0; i < n; i++) {
      const at = t + this.rand() * this.rand() * span;
      const f = lo * Math.pow(hi / lo, this.rand());
      this.burst(out, at, { type: 'bandpass', f, q, gain: gain * (0.4 + this.rand() * 0.6), decay: 0.012 + this.rand() * 0.03 });
    }
  }

  /** A low body blow */
  thud(out: AudioNode, t: number, gain: number, f = 95, length = 0.16) {
    this.tone(out, t, { type: 'sine', f, f2: f * 0.45, gain, decay: length });
    this.burst(out, t, { type: 'lowpass', f: 420, gain: gain * 0.8, decay: length * 0.55, brown: true });
  }

  /** A voice saying "oof": a buzz through the formants of "uh" */
  oof(out: AudioNode, t: number, gain: number, pitch: number) {
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(pitch * 1.15, t);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.8, t + 0.24);
    const mix = this.ctx.createGain();
    mix.gain.value = 1;
    for (const [f, q, g] of [
      [640, 6, 1],
      [1190, 8, 0.6],
      [2390, 10, 0.25],
    ]) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = q;
      const lvl = this.ctx.createGain();
      lvl.gain.value = g;
      osc.connect(bp).connect(lvl).connect(mix);
    }
    const env = envelope(this.ctx, t, gain * 2.2, 0.02, 0.24);
    mix.connect(env).connect(out);
    osc.start(t);
    osc.stop(t + 0.32);
    this.burst(out, t, { type: 'bandpass', f: 1200, q: 0.7, gain: gain * 0.25, attack: 0.01, decay: 0.12 });
  }
  /** Something soft and wet squashed: a gloopy bend down, a squelch of
      noise through a resonant filter swept low, and a few wet pops.
      `g` is how hard, about 0.3 … 2. */
  squish(out: AudioNode, t: number, g: number) {
    const pitch = 0.85 + this.rand() * 0.35;
    const long = 0.16 + Math.min(2, g) * 0.07;
    // the body: a resonant squelch sweeping down
    this.burst(out, t, { type: 'bandpass', f: 1300 * pitch, f2: 170 * pitch, q: 5, gain: 0.55 * g, attack: 0.012, decay: long });
    this.burst(out, t, { type: 'lowpass', f: 900 * pitch, f2: 140, q: 3, gain: 0.32 * g, attack: 0.008, decay: long * 0.8, brown: true });
    // a gloop: a quick sine bend, like a wet mouth
    this.tone(out, t + 0.005, { type: 'sine', f: 520 * pitch, f2: 120 * pitch, glide: long * 0.7, gain: 0.16 * g, attack: 0.01, decay: long });
    // squelchy little pops as it gives
    for (let i = 0; i < 3 + Math.round(g * 2); i++) {
      const at = t + 0.02 + this.rand() * long * 0.9;
      const f = 550 + this.rand() * 1000;
      this.tone(out, at, { type: 'sine', f, f2: f * 0.55, glide: 0.03, gain: 0.05 * g * (0.5 + this.rand() * 0.5), attack: 0.003, decay: 0.035 });
    }
    // and a soft thump underneath
    this.thud(out, t, 0.14 * Math.min(1.5, g), 85, 0.1);
  }

  /** Someone yelling a word: a buzz through the formants of its vowels,
      sliding from one to the next, its pitch shaped like a shout, with an
      h's breath or a w's glide where the word has one. `pitch` is their
      voice, Hz; `gain` how loud. */
  yell(out: AudioNode, t: number, gain: number, pitch: number, word: 'hey' | 'whoa' | 'ow' | 'aah') {
    // [time, F1, F2, F3], and the pitch as a multiple of their voice: [time, ×]
    const SHAPES: Record<typeof word, { vowels: [number, number, number, number][]; tune: [number, number][]; breath: number }> = {
      // "hey!": an h, then eh gliding to ee, sharp and up
      hey: {
        vowels: [
          [0, 560, 1800, 2550],
          [0.12, 450, 2050, 2650],
          [0.24, 320, 2300, 2900],
        ],
        tune: [
          [0, 1.35],
          [0.07, 1.6],
          [0.24, 1.25],
        ],
        breath: 0.06,
      },
      // "whoa!": oo opening out to oh, then ah, rising in surprise
      whoa: {
        vowels: [
          [0, 320, 800, 2300],
          [0.08, 470, 900, 2400],
          [0.22, 600, 1000, 2450],
          [0.38, 680, 1080, 2500],
        ],
        tune: [
          [0, 1.05],
          [0.14, 1.55],
          [0.38, 1.2],
        ],
        breath: 0,
      },
      // "ow!": a short ah closing to oo, falling
      ow: {
        vowels: [
          [0, 760, 1180, 2500],
          [0.1, 700, 1100, 2450],
          [0.26, 360, 820, 2350],
        ],
        tune: [
          [0, 1.75],
          [0.05, 1.85],
          [0.26, 1.1],
        ],
        breath: 0,
      },
      // "aaaah!": a long, high ah, wobbling, falling away as they're thrown
      aah: {
        vowels: [
          [0, 800, 1250, 2600],
          [0.5, 760, 1200, 2550],
          [0.7, 720, 1150, 2500],
        ],
        tune: [
          [0, 1.9],
          [0.08, 2.2],
          [0.45, 1.95],
          [0.7, 1.3],
        ],
        breath: 0.04,
      },
    };
    const { vowels, tune, breath } = SHAPES[word];
    const start = t + breath;
    const end = start + vowels[vowels.length - 1][0] + 0.04;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    tune.forEach(([at, x], i) => {
      if (i === 0) osc.frequency.setValueAtTime(pitch * x, start + at);
      else osc.frequency.exponentialRampToValueAtTime(pitch * x, start + at);
    });
    // a scream's wobble
    if (word === 'aah') {
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 6.5;
      const depth = this.ctx.createGain();
      depth.gain.value = pitch * 0.06;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(start);
      lfo.stop(end + 0.02);
    }
    const mix = this.ctx.createGain();
    for (let i = 0; i < 3; i++) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = [6, 8, 10][i];
      vowels.forEach(([at, ...f], j) => {
        if (j === 0) bp.frequency.setValueAtTime(f[i], start + at);
        else bp.frequency.linearRampToValueAtTime(f[i], start + at);
      });
      const lvl = this.ctx.createGain();
      lvl.gain.value = [1, 0.6, 0.3][i];
      osc.connect(bp).connect(lvl).connect(mix);
    }
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(gain * 2.4, start + 0.025);
    env.gain.setValueAtTime(gain * 2.4, end - 0.08);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    mix.connect(env).connect(out);
    osc.start(start);
    osc.stop(end + 0.02);
    // an h's breath before, and a little breathiness through it
    if (breath) this.burst(out, t, { type: 'bandpass', f: 1600, q: 0.8, gain: gain * 0.4, attack: 0.02, decay: breath });
    this.burst(out, start, { type: 'bandpass', f: 2600, q: 0.9, gain: gain * 0.12, attack: 0.03, decay: end - start });
  }

  /** A voice calling a word across a court: a buzz through the formants of
      its vowels, sliding from one to the next, with its consonants as noise.
      "out" is ah-oo-t; "fault" is f-aw-l-t. */
  shout(out: AudioNode, t: number, gain: number, pitch: number, word: 'out' | 'fault') {
    const fault = word === 'fault';
    // where the voice starts, and its vowels' formants: [time, F1, F2, F3]
    const start = fault ? 0.07 : 0;
    const vowels: [number, number, number, number][] = fault
      ? [
          [0, 620, 1000, 2500],
          [0.13, 560, 900, 2450],
          [0.2, 380, 880, 2400],
        ]
      : [
          [0, 760, 1250, 2500],
          [0.08, 700, 1150, 2450],
          [0.2, 400, 850, 2350],
        ];
    const end = start + vowels[vowels.length - 1][0] + 0.03;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(pitch * 1.12, t + start);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.82, t + end);
    const mix = this.ctx.createGain();
    for (let i = 0; i < 3; i++) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = [7, 9, 11][i];
      vowels.forEach(([at, ...f], j) => {
        if (j === 0) bp.frequency.setValueAtTime(f[i], t + start + at);
        else bp.frequency.linearRampToValueAtTime(f[i], t + start + at);
      });
      const lvl = this.ctx.createGain();
      lvl.gain.value = [1, 0.55, 0.25][i];
      osc.connect(bp).connect(lvl).connect(mix);
    }
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t + start);
    env.gain.exponentialRampToValueAtTime(gain * 2.4, t + start + 0.02);
    env.gain.setValueAtTime(gain * 2.4, t + end - 0.06);
    env.gain.exponentialRampToValueAtTime(0.0001, t + end);
    mix.connect(env).connect(out);
    osc.start(t + start);
    osc.stop(t + end + 0.02);
    // the consonants: an f's hiss before, a t's click after
    if (fault) this.burst(out, t, { type: 'highpass', f: 2600, gain: gain * 0.35, attack: 0.02, decay: 0.05 });
    this.burst(out, t + end + 0.04, { type: 'highpass', f: 3800, gain: gain * 0.6, decay: 0.02 });
  }
}

/** Gain from silence up to `gain` and back down, exponentially */
function envelope(ctx: AudioContext, t: number, gain: number, attack: number, decay: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}

function setPos(p: PannerNode, x: number, y: number, z: number, t: number, jump: boolean) {
  if (p.positionX) {
    if (jump) {
      p.positionX.value = x;
      p.positionY.value = y;
      p.positionZ.value = z;
    } else {
      p.positionX.setTargetAtTime(x, t, 0.015);
      p.positionY.setTargetAtTime(y, t, 0.015);
      p.positionZ.setTargetAtTime(z, t, 0.015);
    }
  } else p.setPosition(x, y, z);
}

/** Turn a voice's gain toward a level, smoothly */
export function level(v: { out: GainNode } | GainNode, gain: number, t: number, ease = 0.05) {
  // (a number that isn't one would throw, and take the view down with it)
  if (!Number.isFinite(gain)) return;
  const g = 'out' in v ? v.out.gain : v.gain;
  g.setTargetAtTime(gain, t, ease);
}

export function param(p: AudioParam, value: number, t: number, ease = 0.05) {
  if (Number.isFinite(value)) p.setTargetAtTime(value, t, ease);
}
