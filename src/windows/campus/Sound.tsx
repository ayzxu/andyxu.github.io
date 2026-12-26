/* Sound — what the campus sounds like, from where the camera is. It reads
   the game every frame: the events queued in sfx.ts become short sounds
   where they happened, and the ride's engine and tyres, the jetpack, the
   wind, the traffic going by, birds by day and crickets by night are
   voices turned up and down to suit.

   Browsers only allow sound after a click or a key, so nothing is made
   until the first one inside the campus window. Hidden or muted, the audio
   is suspended and costs nothing. */

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Synth, level, param, type Voice } from './audio';
import { CrowdNoise } from './crowdNoise';
import { stands } from './stands';
import { arena } from './arena';
import { sfxQueue, squeakFor, YOUR_FEET, type SfxEvent, type SfxKind } from './sfx';
import { cars, BUS, type Car } from './trafficSim';
import { jack } from './carjack';
import { match } from './hoopsGame';
import { tennis } from './tennisGame';
import { holdPlayback } from './audioSession';
import { getSfxVolume, isSfxMuted, subscribeSfx } from '../../lib/sounds';
import { groundAt, groundMask, standAt } from './world';
import { specFor, type Garage, type Spec } from './vehicle';
import type { Lighting } from './graphics';
import type { PlayerState } from './runner';
import { CAR_TONE, CarSound, playCar } from './carSound';
import { isCarBody } from './sportsCars';
import { SkateVoice, skateShot } from './skateSound';
import { WaterVoice, gaspShot, splashShot, strokeShot } from './waterSound';

type SoundProps = {
  player: React.RefObject<PlayerState>;
  garage: Garage;
  light: React.RefObject<Lighting>;
  /** 0…1, 0 for muted */
  volume: number;
};

/** The site's own sound switch (Control Center on a phone, the menu bar on
    a computer): off, the campus's sounds are off too */
const siteSilent = () => isSfxMuted() || getSfxVolume() === 0;

export function Sound({ player, garage, light, volume: campusVolume }: SoundProps) {
  const { camera, gl } = useThree();
  const silent = useSyncExternalStore(subscribeSfx, siteSilent, siteSilent);
  const volume = silent ? 0 : campusVolume;
  const scape = useRef<Soundscape | null>(null);
  const vol = useRef(volume);
  /** in a game with the sound on: heard through an iPhone's silent switch */
  const playing = useRef(false);
  const spec = useMemo(() => specFor(garage), [garage]);

  /* start on the first click or key in the campus window; stop when hidden */
  useEffect(() => {
    const area = gl.domElement.closest('.campus-content') ?? gl.domElement;
    const start = () => {
      if (!scape.current) {
        try {
          scape.current = new Soundscape();
        } catch {
          return; // no Web Audio here: a silent campus
        }
        scape.current.volume(vol.current);
      }
      if (vol.current > 0 && !document.hidden) void scape.current.synth.ctx.resume();
      // (a context made while muted or hidden starts out running: hold it)
      else void scape.current.synth.ctx.suspend();
    };
    const onVisible = () => {
      const s = scape.current;
      if (!s) return;
      if (document.hidden) void s.synth.ctx.suspend();
      else if (vol.current > 0) void s.synth.ctx.resume();
    };
    area.addEventListener('pointerdown', start);
    area.addEventListener('keydown', start);
    area.addEventListener('touchend', start);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      area.removeEventListener('pointerdown', start);
      area.removeEventListener('keydown', start);
      area.removeEventListener('touchend', start);
      document.removeEventListener('visibilitychange', onVisible);
      holdPlayback('games', false);
      playing.current = false;
      void scape.current?.synth.ctx.close();
      scape.current = null;
      sfxQueue.length = 0;
    };
  }, [gl]);

  useEffect(() => {
    vol.current = volume;
    const s = scape.current;
    if (!s) return;
    s.volume(volume);
    if (volume <= 0) void s.synth.ctx.suspend();
    else if (!document.hidden) void s.synth.ctx.resume();
  }, [volume]);

  useFrame((_, delta) => {
    const s = scape.current;
    const p = player.current;
    // a game's sounds are part of playing it: an iPhone on silent still plays
    // them (as it does a video), only while you're in one and it's audible
    const game = !!s && (match.on || tennis.on || stands.on) && vol.current > 0 && !document.hidden;
    if (game !== playing.current) {
      playing.current = game;
      holdPlayback('games', game);
    }
    if (!s || !p || s.synth.ctx.state !== 'running') {
      sfxQueue.length = 0;
      return;
    }
    s.frame(Math.min(delta, 0.1), camera, p, jack.spec ?? spec, light.current?.night ?? 0, match.on || tennis.on);
  });

  return null;
}

/* --- Where you're standing: what a footstep sounds like there ---------------------- */

type Surface = 'grass' | 'path' | 'deck' | 'roof';

let maskData: { data: Uint8Array | Uint8ClampedArray; w: number; h: number; x0: number; z0: number } | null = null;

function surfaceAt(x: number, y: number, z: number): Surface {
  const at = standAt(x, z, y + 0.4);
  if (at.roof) return 'roof';
  if (at.deck) return 'deck';
  if (!maskData) {
    const m = groundMask();
    const img = m.texture.image as { data: Uint8Array; width: number; height: number };
    maskData = { data: img.data, w: img.width, h: img.height, x0: m.origin.x, z0: m.origin.y };
  }
  const i = Math.floor(x - maskData.x0);
  const j = Math.floor(z - maskData.z0);
  if (i < 0 || j < 0 || i >= maskData.w || j >= maskData.h) return 'grass';
  const k = (j * maskData.w + i) * 4;
  return maskData.data[k] > 110 || maskData.data[k + 2] > 110 ? 'grass' : 'path';
}

/* --- The soundscape ----------------------------------------------------------------- */

/** How close each sound is heard at full strength, metres (bigger things carry) */
const NEAR: Partial<Record<SfxKind, number>> = {
  chime: 12,
  splash: 9,
  stroke: 4,
  gasp: 4,
  step: 3,
  jump: 3,
  land: 3,
  throw: 3,
  swing: 3,
  punch: 6,
  smash: 12,
  bump: 3,
  squish: 4,
  yell: 7,
  treeHit: 6,
  treeLand: 8,
  lampHit: 6,
  lampLand: 6,
  fenceHit: 6,
  crash: 5,
  carHit: 5,
  ignite: 8,
  burn: 6,
  explode: 45,
  horn: 4,
  bounce: 4,
  kick: 3,
  // the games are watched from a camera well back from the play, so their
  // sounds carry across a court
  rim: 8,
  board: 8,
  swish: 9,
  hoopsBounce: 6,
  catch: 6,
  steal: 7,
  squeak: 6,
  racket: 9,
  tennisBounce: 8,
  net: 9,
  lineCall: 30,
  point: 40,
  whistle: 20,
  buzzer: 25,
  cheer: 16,
  // Tartan Topple, watched side on from a few metres
  topGun: 14,
  topFinish: 14,
  topGroan: 20,
  topFall: 8,
  topSlap: 6,
  topKnock: 6,
  topThud: 7,
  // the lawn games
  volley: 8,
  turf: 5,
  netPop: 7,
  rimClack: 6,
  slap: 6,
};
/** And how loud, against the rest of the mix */
const MIX: Partial<Record<SfxKind, number>> = { step: 2, jump: 1.6, throw: 2, snowHit: 1.5, treeLand: 0.75, hop: 2.5, turbo: 3, boost: 2.5, horn: 0.5 };

const smooth = THREE.MathUtils.smoothstep;
const clamp = THREE.MathUtils.clamp;
const FAR = 260;

type Engine = {
  voice: Voice;
  saw: OscillatorNode;
  saw2: OscillatorNode;
  sub: OscillatorNode;
  filter: BiquadFilterNode;
  intake: BiquadFilterNode;
  intakeGain: GainNode;
  rpm: number;
  gear: number;
  shift: number;
  on: number;
};

type Tyres = {
  voice: Voice;
  squeal: GainNode;
  squealF: BiquadFilterNode;
  squealF2: BiquadFilterNode;
  roll: GainNode;
  rollF: BiquadFilterNode;
  crunch: GainNode;
};

type CarVoice = { voice: Voice; car: Car | null; fade: number; osc: OscillatorNode; filter: BiquadFilterNode };

/** Gear ratios, as the fraction of top speed where each gear runs out */
const GEARS = [0.17, 0.34, 0.52, 0.72, 1.02];

const BODY_TONE: Record<Spec['body'], { base: number; span: number; wave: OscillatorType; sub: OscillatorType; bright: number }> = {
  // a twin: a deep burble that climbs to a howl
  sport: { base: 30, span: 105, wave: 'sawtooth', sub: 'square', bright: 1 },
  // a little single on a belt: buzzy and high, one long note
  scooter: { base: 58, span: 150, wave: 'sawtooth', sub: 'triangle', bright: 1.3 },
  // a kart: a blatty square
  kart: { base: 34, span: 92, wave: 'square', sub: 'sawtooth', bright: 0.8 },
  // a skateboard has no engine either (nor does this sound)
  skate: { base: 30, span: 60, wave: 'sine', sub: 'sine', bright: 0 },
  // a car off the road: lower and rounder, the gears longer
  car: { base: 22, span: 70, wave: 'sawtooth', sub: 'triangle', bright: 0.65 },
  // a jet ski: a two-stroke howl; and nothing off the others (a foil's whine is its own: waterSound.ts)
  jetski: { base: 44, span: 128, wave: 'sawtooth', sub: 'square', bright: 0.9 },
  foil: { base: 30, span: 60, wave: 'sine', sub: 'sine', bright: 0 },
  surf: { base: 30, span: 60, wave: 'sine', sub: 'sine', bright: 0 },
  canoe: { base: 30, span: 60, wave: 'sine', sub: 'sine', bright: 0 },
  // a buggy has no engine (this never sounds)
  buggy: { base: 30, span: 60, wave: 'sine', sub: 'sine', bright: 0 },
  // the sports cars
  ...CAR_TONE,
};

/* How loud flying is: the jetpack's roar at full thrust, its whoomph as it
   lights, and the wind's rush and whistle at speed (about half what they
   were: flying drowned out everything else) */
const JET_LOUD = 0.17;
const IGNITE_LOUD = 0.6;
const RUSH_LOUD = 0.2;
const WHISTLE_LOUD = 0.14;

class Soundscape {
  readonly synth = new Synth();
  private engine: Engine;
  private tyres: Tyres;
  private board: SkateVoice;
  /** (made the first time there's any water about) */
  private sea: WaterVoice | null = null;
  private fans: CrowdNoise | null = null;
  private jet: { voice: Voice; hiss: BiquadFilterNode; roar: GainNode };
  private wind: { voice: Voice; band: BiquadFilterNode; whistle: BiquadFilterNode; whistleGain: GainNode; gust: number };
  private night: { out: GainNode };
  private hum: GainNode;
  private traffic: CarVoice[] = [];
  private cam = new THREE.Vector3();
  private camPrev = new THREE.Vector3();
  private camSpeed = 0;
  private fwd = new THREE.Vector3();
  private up = new THREE.Vector3();
  private prev = { mode: '', jet: false, thrust: 0, body: '' as Spec['body'] | '' };
  private birdIn = 2;

  constructor() {
    const { ctx } = this.synth;
    this.engine = this.makeEngine();
    this.tyres = this.makeTyres();
    this.board = new SkateVoice(this.synth);

    /* the jetpack: a roar of noise, brighter the harder it fires */
    {
      const voice = this.synth.voice(true, 4);
      const n = this.synth.noiseSource(false, true);
      const hiss = ctx.createBiquadFilter();
      hiss.type = 'lowpass';
      hiss.frequency.value = 800;
      hiss.Q.value = 0.7;
      const b = this.synth.noiseSource(true, true);
      const roar = ctx.createGain();
      roar.gain.value = 0.9;
      n.connect(hiss).connect(voice.out);
      b.connect(roar).connect(voice.out);
      n.start();
      b.start(0, 0.7);
      this.jet = { voice, hiss, roar };
    }

    /* wind: noise in a band that climbs with speed, and a whistle when fast */
    {
      const voice = this.synth.voice(false);
      const n = this.synth.noiseSource(false, true);
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 300;
      band.Q.value = 0.5;
      const whistle = ctx.createBiquadFilter();
      whistle.type = 'bandpass';
      whistle.frequency.value = 900;
      whistle.Q.value = 6;
      const whistleGain = ctx.createGain();
      whistleGain.gain.value = 0;
      n.connect(band).connect(voice.out);
      n.connect(whistle).connect(whistleGain).connect(voice.out);
      n.start(0, 0.3);
      this.wind = { voice, band, whistle, whistleGain, gust: 1 };
    }

    /* the city: a low hum from everywhere */
    {
      this.hum = ctx.createGain();
      this.hum.gain.value = 0;
      const b = this.synth.noiseSource(true, true);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 160;
      b.connect(lp).connect(this.hum).connect(this.synth.bed);
      b.start(0, 1.1);
    }

    this.night = this.makeCrickets();
    surfaceAt(0, groundAt(0, 0), 0); // paint the ground map now, not on the first step
    for (let i = 0; i < 3; i++) this.traffic.push(this.makeCarVoice());
  }

  volume(v: number) {
    // a gentle curve, so the slider's middle is about half as loud
    level(this.synth.master, v * v * 1.6, this.synth.now, 0.05);
  }

  private makeEngine(): Engine {
    const { ctx } = this.synth;
    const voice = this.synth.voice(true, 4);
    const saw = ctx.createOscillator();
    const saw2 = ctx.createOscillator();
    const sub = ctx.createOscillator();
    // the sub an octave down and the third voice a fifth up are all harmonics
    // of the sub, so they lock together like uneven firing rather than beat
    const mix = ctx.createGain();
    mix.gain.value = 0.5;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.6;
    const fifth = ctx.createGain();
    fifth.gain.value = 0.3;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.5;
    saw.connect(mix);
    saw2.connect(fifth).connect(mix);
    sub.connect(subGain).connect(mix);
    mix.connect(filter).connect(voice.out);
    // the intake and exhaust: noise in a band that follows the revs
    const n = this.synth.noiseSource(true, true);
    const intake = ctx.createBiquadFilter();
    intake.type = 'bandpass';
    intake.Q.value = 1.5;
    const intakeGain = ctx.createGain();
    intakeGain.gain.value = 0;
    n.connect(intake).connect(intakeGain).connect(voice.out);
    saw.start();
    saw2.start();
    sub.start();
    n.start(0, 0.4);
    return { voice, saw, saw2, sub, filter, intake, intakeGain, rpm: 0.2, gear: 0, shift: 0, on: 0 };
  }

  private makeTyres(): Tyres {
    const { ctx } = this.synth;
    const voice = this.synth.voice(true, 4);
    level(voice, 1, this.synth.now);
    const n = this.synth.noiseSource(false, true);
    const squealF = ctx.createBiquadFilter();
    squealF.type = 'bandpass';
    squealF.frequency.value = 1900;
    squealF.Q.value = 14;
    const squealF2 = ctx.createBiquadFilter();
    squealF2.type = 'bandpass';
    squealF2.frequency.value = 2900;
    squealF2.Q.value = 18;
    const squeal = ctx.createGain();
    squeal.gain.value = 0;
    n.connect(squealF).connect(squeal);
    n.connect(squealF2).connect(squeal);
    squeal.connect(voice.out);
    const b = this.synth.noiseSource(true, true);
    const rollF = ctx.createBiquadFilter();
    rollF.type = 'lowpass';
    rollF.frequency.value = 300;
    const roll = ctx.createGain();
    roll.gain.value = 0;
    b.connect(rollF).connect(roll).connect(voice.out);
    const crunchF = ctx.createBiquadFilter();
    crunchF.type = 'bandpass';
    crunchF.frequency.value = 2400;
    crunchF.Q.value = 0.6;
    const crunch = ctx.createGain();
    crunch.gain.value = 0;
    n.connect(crunchF).connect(crunch).connect(voice.out);
    n.start(0, 0.9);
    b.start(0, 0.2);
    return { voice, squeal, squealF, squealF2, roll, rollF, crunch };
  }

  /** Crickets: a high note pulsed fast, in chirps, a few of them about */
  private makeCrickets() {
    const { ctx } = this.synth;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.synth.bed);
    // a pulse wave with a duty of a third, for the chirps
    const harmonics = 24;
    const real = new Float32Array(harmonics);
    const imag = new Float32Array(harmonics);
    for (let n = 1; n < harmonics; n++) real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.33);
    const pulse = ctx.createPeriodicWave(real, imag, { disableNormalization: true });
    [
      [4400, 31, 1.15, -0.7],
      [4750, 27, 0.9, 0.55],
      [4150, 35, 1.4, 0.05],
    ].forEach(([f, rate, chirp, pan]) => {
      const tone = ctx.createOscillator();
      tone.frequency.value = f;
      const trill = ctx.createGain();
      trill.gain.value = 0.5;
      const trillLfo = ctx.createOscillator();
      trillLfo.type = 'square';
      trillLfo.frequency.value = rate;
      const trillDepth = ctx.createGain();
      trillDepth.gain.value = 0.5;
      trillLfo.connect(trillDepth).connect(trill.gain);
      const chirps = ctx.createGain();
      chirps.gain.value = 0.33;
      const chirpLfo = ctx.createOscillator();
      chirpLfo.setPeriodicWave(pulse);
      chirpLfo.frequency.value = chirp;
      chirpLfo.connect(chirps.gain);
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = pan;
      tone.connect(trill).connect(chirps).connect(stereo).connect(out);
      for (const o of [tone, trillLfo, chirpLfo]) o.start();
    });
    return { out };
  }

  private makeCarVoice(): CarVoice {
    const { ctx } = this.synth;
    const voice = this.synth.voice(true, 3.5);
    const b = this.synth.noiseSource(true, true);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 200;
    // a triangle, not a saw: a hum rather than a buzz
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 30;
    const oscF = ctx.createBiquadFilter();
    oscF.type = 'lowpass';
    oscF.frequency.value = 160;
    const oscGain = ctx.createGain();
    oscGain.gain.value = 0.18;
    b.connect(filter).connect(voice.out);
    osc.connect(oscF).connect(oscGain).connect(voice.out);
    b.start(0, this.synth.rand() * 1.8);
    osc.start();
    return { voice, car: null, fade: 0, osc, filter };
  }

  /* --- Every frame -------------------------------------------------------------------- */

  frame(dt: number, camera: THREE.Camera, s: PlayerState, spec: Spec, night: number, game = false) {
    const t = this.synth.now;

    /* the listener is the camera */
    camera.getWorldPosition(this.cam);
    camera.getWorldDirection(this.fwd);
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this.synth.listen(this.cam.x, this.cam.y, this.cam.z, this.fwd.x, this.fwd.y, this.fwd.z, this.up.x, this.up.y, this.up.z);
    const moved = this.cam.distanceTo(this.camPrev) / Math.max(dt, 1e-3);
    this.camPrev.copy(this.cam);
    if (moved < 160) this.camSpeed += (moved - this.camSpeed) * Math.min(1, dt * 3);
    const height = this.cam.y - groundAt(this.cam.x, this.cam.z);

    /* the crowd at a penalty shootout (made the first time there is one) */
    if (stands.on) this.fans ??= new CrowdNoise(this.synth);
    this.fans?.update(t);

    /* what happened since last frame */
    // (in a hall, none of what's going on outside it)
    const inside = arena.indoors;
    if (inside) for (let i = sfxQueue.length - 1; i >= 0; i--) if (!sfxQueue[i].inside && !YOUR_FEET.has(sfxQueue[i].kind)) sfxQueue.splice(i, 1);
    for (let i = 0; i < sfxQueue.length && i < 16; i++) this.play(sfxQueue[i]);
    sfxQueue.length = 0;

    /* getting on and off, and the jetpack */
    const riding = s.mode === 'ride';
    if (this.prev.mode && s.mode !== this.prev.mode) {
      if (riding && spec.body !== 'buggy' && spec.body !== 'skate' && (!spec.craft || spec.body === 'jetski')) this.starter(s.ride.x, s.ride.y, s.ride.z, spec.body);
    }
    if (this.prev.mode && s.jet.equipped !== this.prev.jet) this.synth.clang(this.synth.place(s.x, s.y + 1.2, s.z, 3), t, 820, 0.05, 0.12);
    if (s.jet.thrust > 0.15 && this.prev.thrust <= 0.15) this.ignite(s.x, s.y + 1, s.z);
    this.prev.mode = s.mode;
    this.prev.jet = s.jet.equipped;
    this.prev.thrust = s.jet.thrust;

    this.updateEngine(dt, t, s, spec, riding);
    this.updateTyres(t, s, riding && spec.body !== 'skate' && !spec.craft);
    if (this.sea || s.swim || spec.craft || this.cam.x < -20000) (this.sea ??= new WaterVoice(this.synth)).update(dt, s, spec, this.cam, t);
    const boarding = riding && spec.body === 'skate';
    this.board.update(s.ride, boarding, boarding && !s.ride.skate.board && surfaceAt(s.ride.x, s.ride.y, s.ride.z) === 'grass', t);

    /* the jetpack */
    const thrust = s.jet.thrust;
    this.jet.voice.at(s.x, s.y + 1.1, s.z);
    level(this.jet.voice, thrust * JET_LOUD, t, 0.03);
    param(this.jet.hiss.frequency, 500 + thrust * 2200 * (0.85 + this.synth.rand() * 0.3), t, 0.02);

    /* wind, from how fast the camera moves and how high it is */
    const w = this.wind;
    w.gust = clamp(w.gust + (this.synth.rand() - 0.5) * dt * 1.6, 0.6, 1.4);
    const rush = smooth(this.camSpeed, 3, 40);
    const breeze = 0.025 + 0.07 * smooth(height, 15, 220);
    level(w.voice, inside ? 0 : (breeze + rush * RUSH_LOUD) * w.gust, t, 0.12);
    param(w.band.frequency, 260 + this.camSpeed * 16 + (w.gust - 1) * 120, t, 0.1);
    level(w.whistleGain, inside ? 0 : smooth(this.camSpeed, 18, 45) * WHISTLE_LOUD, t, 0.2);
    param(w.whistle.frequency, 700 + this.camSpeed * 18 * w.gust, t, 0.15);

    /* the city's hum, the crickets at night, birds by day (not up in the air) */
    const low = inside ? 0 : 1 - smooth(height, 30, 120);
    level(this.hum, inside ? 0 : 0.05 * (1 - night * 0.4), t, 0.5);
    level(this.night.out, night * night * 0.028 * low, t, 0.8);
    this.birdIn -= dt;
    if (this.birdIn <= 0) {
      this.birdIn = 1.2 + this.synth.rand() * 5;
      if (night < 0.5 && low > 0.3) this.bird(1 - night * 2);
    }

    this.updateTraffic(dt, t);
    this.updateSneakers(dt, s, game);
  }

  /* --- Sneakers on a court: a squeak when you cut hard or stop dead ------------------- */

  private feet = { x: 0, z: 0, vx: 0, vz: 0, lagX: 0, lagZ: 0, wait: 0, on: false };

  private updateSneakers(dt: number, s: PlayerState, game: boolean) {
    const f = this.feet;
    const down = game && s.mode !== 'ride' && !s.airborne;
    if (!f.on || !down) {
      Object.assign(f, { x: s.x, z: s.z, vx: 0, vz: 0, lagX: 0, lagZ: 0, on: down });
      return;
    }
    // how you're moving, now and a moment ago; very different at speed: a cut
    const vx = (s.x - f.x) / Math.max(dt, 1e-3);
    const vz = (s.z - f.z) / Math.max(dt, 1e-3);
    f.x = s.x;
    f.z = s.z;
    if (Math.hypot(vx, vz) > 20) return; // a teleport, not a step
    const now = Math.min(1, dt * 22);
    f.vx += (vx - f.vx) * now;
    f.vz += (vz - f.vz) * now;
    const lag = Math.min(1, dt * 5);
    f.lagX += (f.vx - f.lagX) * lag;
    f.lagZ += (f.vz - f.lagZ) * lag;
    f.wait -= dt;
    const was = Math.hypot(f.lagX, f.lagZ);
    const turn = squeakFor(f.lagX, f.lagZ, f.vx, f.vz);
    if (turn > 0 && f.wait <= 0) {
      f.wait = 0.45;
      this.play({ kind: 'squeak', x: s.x, y: s.y + 0.05, z: s.z, power: turn });
      // (so one cut is one squeak)
      f.lagX = f.vx;
      f.lagZ = f.vz;
    } else if (was < 0.5) f.wait = Math.min(f.wait, 0);
  }

  /** a sports car's turbo (made the first time you're in one) */
  private turbo: CarSound | null = null;

  private updateEngine(dt: number, t: number, s: PlayerState, spec: Spec, riding: boolean) {
    const e = this.engine;
    const r = s.ride;
    const tone = BODY_TONE[spec.body];
    const v = Math.abs(r.speed);
    const frac = v / spec.maxSpeed;
    const throttle = riding && (s.keys.has('KeyW') || s.keys.has('ArrowUp') || s.joy.y < -0.15) ? 1 : 0;
    let target: number;
    if (spec.body === 'scooter' || spec.body === 'jetski') target = 0.22 + 0.7 * Math.min(1, frac * 1.6) + 0.08 * throttle;
    else {
      let g = 0;
      while (g < GEARS.length - 1 && frac > GEARS[g]) g++;
      if (g > e.gear) e.shift = 0.12;
      e.gear = g;
      const lo = g ? GEARS[g - 1] * 0.62 : 0;
      target = (g ? 0.32 : 0.2) + (g ? 0.68 : 0.8) * clamp((frac - lo) / (GEARS[g] - lo), 0, 1);
    }
    if (r.airborne) target = throttle ? 1 : 0.35;
    // (a sports car knows its own revs and gears: carDrive.ts)
    if (r.car && spec.car) {
      target = 0.14 + 0.86 * r.car.revs;
      e.shift = r.car.shift;
      e.rpm += (target - e.rpm) * Math.min(1, dt * 20);
    }
    if (riding && r.car && isCarBody(spec.body)) (this.turbo ??= new CarSound(this.synth)).frame(r.car, spec.body, r.x, r.y, r.z, t);
    else this.turbo?.frame(null, 'razorbill', r.x, r.y, r.z, t);
    if (r.boost > 0) target += 0.08;
    e.shift = Math.max(0, e.shift - dt);
    e.rpm += (target - e.rpm) * Math.min(1, dt * (e.shift > 0 ? 18 : 7));
    const load = (throttle || r.boost > 0 ? 1 : 0) * (e.shift > 0 ? 0.25 : 1);
    const running = riding && spec.body !== 'buggy' && spec.body !== 'skate' && (!spec.craft || spec.body === 'jetski');
    e.on += ((running ? 1 : 0) - e.on) * Math.min(1, dt * (running ? 2.5 : 4));

    const f = (tone.base + tone.span * e.rpm) * (1 + (this.synth.rand() - 0.5) * 0.012);
    param(e.saw.frequency, f, t, 0.02);
    param(e.saw2.frequency, f * 1.5, t, 0.02);
    param(e.sub.frequency, f / 2, t, 0.02);
    if (e.saw.type !== tone.wave) e.saw.type = e.saw2.type = tone.wave;
    if (e.sub.type !== tone.sub) e.sub.type = tone.sub;
    param(e.filter.frequency, (220 + e.rpm * 900 + load * 2100) * tone.bright, t, 0.04);
    param(e.intake.frequency, f * 5, t, 0.04);
    level(e.intakeGain, 0.25 + load * 0.6, t, 0.05);
    e.voice.at(r.x, r.y + 0.6, r.z);
    level(e.voice, e.on * (0.11 + 0.09 * load + 0.06 * e.rpm), t, 0.04);

    // off the throttle at high revs, the twin pops and crackles
    if (riding && spec.body === 'sport' && !load && e.rpm > 0.55 && this.synth.rand() < dt * 4) {
      const p = this.synth.place(r.x, r.y + 0.4, r.z, 4);
      this.synth.burst(p, t, { type: 'bandpass', f: 300 + this.synth.rand() * 500, q: 1.5, gain: 0.18, decay: 0.03 });
      this.release(p, 0.3);
    }
  }

  private updateTyres(t: number, s: PlayerState, riding: boolean) {
    const r = s.ride;
    const ty = this.tyres;
    const v = Math.abs(r.speed);
    const down = riding && !r.airborne;
    ty.voice.at(r.x, r.y + 0.2, r.z);
    const sliding = down && v > 4 ? (r.drift ? 0.06 + 0.035 * r.tier : r.braking && v > 9 ? 0.05 : r.car ? 0.09 * Math.max(r.car.spin, Math.min(1, Math.abs(r.slide) * 5 - 0.3)) : 0) : 0;
    level(ty.squeal, sliding * smooth(v, 4, 10), t, 0.06);
    const wobble = 1 + (this.synth.rand() - 0.5) * 0.08;
    param(ty.squealF.frequency, (1750 + v * 18) * wobble, t, 0.03);
    param(ty.squealF2.frequency, (2700 + v * 25) * wobble, t, 0.03);
    const grass = down && v > 1 && surfaceAt(r.x, r.y, r.z) === 'grass';
    level(ty.roll, down ? Math.min(1, v / 22) * 0.5 : 0, t, 0.08);
    param(ty.rollF.frequency, 140 + v * 22, t, 0.1);
    level(ty.crunch, grass ? Math.min(1, v / 18) * 0.06 : 0, t, 0.1);
  }

  /** The three nearest cars get a voice each; a voice lets its car go (fading
      out) before taking another */
  private updateTraffic(dt: number, t: number) {
    const near: Car[] = [];
    for (const c of cars) {
      // (yours has its own engine; one left parked is switched off)
      if (c.far > 55 || c.driven || c.parked || arena.indoors) continue;
      near.push(c);
    }
    near.sort((a, b) => a.far - b.far);
    near.length = Math.min(near.length, this.traffic.length);
    for (const v of this.traffic) {
      if (v.car && !near.includes(v.car)) {
        v.fade -= dt;
        level(v.voice, 0, t, 0.04);
        if (v.fade <= 0) v.car = null;
      }
    }
    for (const c of near) {
      if (this.traffic.some((v) => v.car === c)) continue;
      const free = this.traffic.find((v) => !v.car);
      if (!free) break;
      free.car = c;
      free.fade = 0.15;
    }
    for (const v of this.traffic) {
      const c = v.car;
      if (!c || !near.includes(c)) continue;
      v.fade = 0.15;
      v.voice.at(c.x, c.y + 0.5, c.z);
      const bus = c.type === BUS;
      // mostly tyre roar on the road, a little engine; quiet when idling
      level(v.voice, 0.015 + Math.min(1, c.speed / 14) * 0.13 + (bus ? 0.04 : 0), t, 0.25);
      param(v.osc.frequency, (bus ? 18 : 26) + c.speed * (bus ? 2.2 : 3.4), t, 0.2);
      param(v.filter.frequency, 110 + c.speed * 22, t, 0.2);
    }
  }

  /* --- Short sounds ------------------------------------------------------------------- */

  /** Let a one-off sound's panner go once it's done */
  private release(p: AudioNode, after: number) {
    setTimeout(() => p.disconnect(), (after + 0.3) * 1000);
  }

  private play(ev: SfxEvent) {
    const dx = ev.x - this.cam.x;
    const dy = ev.y - this.cam.y;
    const dz = ev.z - this.cam.z;
    if (dx * dx + dy * dy + dz * dz > FAR * FAR) return;
    const sy = this.synth;
    const t = sy.now + 0.005;
    const k = ev.power;
    const r = () => sy.rand();
    const p = sy.place(ev.x, ev.y, ev.z, NEAR[ev.kind] ?? 4);
    const o = sy.ctx.createGain();
    o.gain.value = MIX[ev.kind] ?? 1;
    o.connect(p);
    let length = 1;
    switch (ev.kind) {
      case 'step': {
        const surface = surfaceAt(ev.x, ev.y, ev.z);
        const g = 0.45 + Math.min(1, k / 8) * 0.7;
        const pitch = 0.9 + r() * 0.2;
        if (surface === 'grass') {
          sy.burst(o, t, { type: 'lowpass', f: 1300 * pitch, gain: 0.11 * g, decay: 0.07 });
          sy.crackle(o, t, 3, 0.05, 2500, 6500, 0.025 * g);
          sy.thud(o, t, 0.06 * g, 75 * pitch, 0.05);
        } else if (surface === 'deck') {
          sy.thud(o, t, 0.13 * g, 135 * pitch, 0.09);
          sy.burst(o, t, { type: 'bandpass', f: 650 * pitch, q: 3, gain: 0.1 * g, decay: 0.06 });
        } else if (surface === 'roof') {
          sy.crackle(o, t, 5, 0.06, 1400, 5000, 0.05 * g);
          sy.thud(o, t, 0.08 * g, 95 * pitch, 0.05);
        } else {
          sy.burst(o, t, { type: 'bandpass', f: 2100 * pitch, q: 1.1, gain: 0.11 * g, decay: 0.03 });
          sy.thud(o, t, 0.1 * g, 105 * pitch, 0.05);
          sy.burst(o, t + 0.02, { type: 'highpass', f: 4200, gain: 0.025 * g, decay: 0.03 });
        }
        length = 0.2;
        break;
      }
      case 'splash':
        length = splashShot(sy, o, t, k);
        break;
      case 'stroke':
        length = strokeShot(sy, o, t, k);
        break;
      case 'gasp':
        length = gaspShot(sy, o, t, k);
        break;
      case 'jump':
        sy.burst(o, t, { type: 'bandpass', f: 1800, q: 1, gain: 0.08, decay: 0.05 });
        sy.burst(o, t, { type: 'bandpass', f: 800, f2: 1500, q: 1.2, gain: 0.04, attack: 0.03, decay: 0.12 });
        length = 0.3;
        break;
      case 'land': {
        const g = Math.min(2, k);
        const grass = surfaceAt(ev.x, ev.y, ev.z) === 'grass';
        sy.thud(o, t, 0.28 * g, 85, 0.12 + 0.05 * g);
        sy.burst(o, t, { type: grass ? 'lowpass' : 'bandpass', f: grass ? 1100 : 1700, q: 0.9, gain: 0.14 * g, decay: 0.08 });
        length = 0.5;
        break;
      }
      case 'throw':
        sy.burst(o, t, { type: 'bandpass', f: 500, f2: 1700, q: 1.4, gain: 0.16, attack: 0.03, decay: 0.16 });
        length = 0.3;
        break;
      case 'swing':
        // a sleeve through the air: lower and longer the more there is behind it
        sy.burst(o, t, { type: 'bandpass', f: 420 / k, f2: 1500 / k, q: 1.6, gain: 0.13 * k, attack: 0.02, decay: 0.07 + 0.06 * k });
        length = 0.3;
        break;
      case 'punch':
        // the smack of it, and the weight under that
        sy.burst(o, t, { type: 'bandpass', f: 1900 + r() * 500, f2: 700, q: 0.8, gain: 0.5 * k, decay: 0.045 });
        sy.burst(o, t, { type: 'lowpass', f: 620, gain: 0.45 * k, decay: 0.08, brown: true });
        sy.thud(o, t, 0.42 * k, 120, 0.1);
        length = 0.35;
        break;
      case 'smash':
        // the crack as it lands, a boom under it, and them leaving
        sy.burst(o, t, { type: 'highpass', f: 2400, gain: 0.42, decay: 0.035 });
        sy.burst(o, t, { type: 'bandpass', f: 1300, f2: 380, q: 0.7, gain: 0.75, decay: 0.12 });
        sy.thud(o, t, 0.95, 74, 0.34);
        sy.thud(o, t + 0.012, 0.5, 150, 0.1);
        sy.burst(o, t + 0.15, { type: 'bandpass', f: 900, f2: 2600, q: 2.4, gain: 0.13, attack: 0.04, decay: 0.4 });
        length = 0.8;
        break;
      case 'snowHit': {
        const g = 0.5 + Math.min(1.5, k) * 0.5;
        sy.burst(o, t, { type: 'lowpass', f: 1500, f2: 320, gain: 0.32 * g, decay: 0.11 });
        sy.thud(o, t, 0.12 * g, 130, 0.06);
        sy.crackle(o, t, 4, 0.06, 2200, 5500, 0.05 * g);
        length = 0.3;
        break;
      }
      case 'treeHit':
        sy.burst(o, t, { type: 'bandpass', f: 2600, q: 0.9, gain: 0.6, decay: 0.05 });
        sy.thud(o, t, 0.32, 115, 0.12);
        sy.crackle(o, t, 10, 0.35, 900, 3500, 0.35, 3);
        sy.tone(o, t + 0.05, { type: 'sawtooth', f: 78, f2: 52, glide: 0.7, gain: 0.1, attack: 0.08, decay: 0.7, filter: 700 });
        sy.burst(o, t, { type: 'highpass', f: 2800, gain: 0.14, attack: 0.15, decay: 0.6 });
        length = 1.1;
        break;
      case 'treeLand': {
        const g = clamp(k, 0.7, 1.6);
        sy.thud(o, t, 0.7 * g, 62, 0.45);
        sy.burst(o, t, { type: 'lowpass', f: 320, gain: 0.45 * g, decay: 0.5, brown: true });
        sy.burst(o, t, { type: 'highpass', f: 2500, gain: 0.32, attack: 0.02, decay: 0.9 });
        sy.crackle(o, t, 14, 0.5, 700, 3000, 0.22);
        length = 1.2;
        break;
      }
      case 'lampHit':
        sy.clang(o, t, 360, 0.32, 1.2);
        sy.thud(o, t, 0.24, 140, 0.1);
        length = 1.4;
        break;
      case 'lampLand':
        sy.clang(o, t, 250, 0.26, 0.8);
        sy.thud(o, t, 0.36, 90, 0.18);
        sy.crackle(o, t + 0.01, 18, 0.35, 3000, 9000, 0.28, 6);
        for (let i = 0; i < 6; i++)
          sy.tone(o, t + r() * 0.3, { type: 'sine', f: 3000 + r() * 4000, gain: 0.05, decay: 0.05 + r() * 0.1 });
        length = 1.1;
        break;
      case 'fenceHit':
        sy.burst(o, t, { type: 'bandpass', f: 1400, q: 1, gain: 0.5, decay: 0.08 });
        sy.crackle(o, t, 12, 0.3, 600, 2600, 0.35, 2.5);
        sy.thud(o, t, 0.35, 100, 0.14);
        length = 0.6;
        break;
      case 'knock':
        sy.oof(o, t + 0.02, 0.16, 110 + r() * 120);
        sy.thud(o, t, 0.34, 90, 0.12);
        sy.burst(o, t, { type: 'bandpass', f: 1300, q: 0.8, gain: 0.08, decay: 0.1 });
        length = 0.5;
        break;
      case 'bump':
        sy.thud(o, t, 0.16, 115, 0.07);
        sy.burst(o, t, { type: 'bandpass', f: 1500, q: 0.8, gain: 0.06, decay: 0.08 });
        if (r() < 0.5) sy.oof(o, t + 0.03, 0.06, 120 + r() * 110);
        length = 0.4;
        break;
      case 'squish':
        // harder the faster you were going, but even a jog sounds wet
        sy.squish(o, t, clamp(0.35 + k * 0.75, 0.35, 1.8));
        length = 0.6;
        break;
      case 'yell': {
        // the person you ran into: louder the harder they were hit, each
        // with their own voice (and a touch of wobble so no two are alike)
        const g = clamp(0.09 + k * 0.06, 0.09, 0.2);
        sy.yell(o, t + 0.06, g, (ev.voice ?? 170) * (0.94 + r() * 0.12), ev.word ?? 'hey');
        length = 1.1;
        break;
      }
      case 'crash':
      case 'carHit': {
        const g = clamp(k, 0.3, 1.5);
        sy.thud(o, t, 0.6 * g, 70, 0.28);
        sy.burst(o, t, { type: 'bandpass', f: 1100, q: 0.6, gain: 0.5 * g, decay: 0.35 });
        sy.crackle(o, t, 14, 0.4, 1500, 6000, 0.3 * g);
        sy.clang(o, t, 170 + r() * 90, 0.18 * g, 0.6);
        if (ev.kind === 'carHit') sy.crackle(o, t + 0.02, 10, 0.3, 3500, 9000, 0.22, 6);
        length = 1;
        break;
      }
      case 'ignite':
        // it catches: a whoomph, and it's away
        sy.burst(o, t, { type: 'lowpass', f: 900, f2: 260, gain: 0.6, attack: 0.05, decay: 0.5, brown: true });
        sy.burst(o, t + 0.05, { type: 'bandpass', f: 500, f2: 1600, q: 0.7, gain: 0.22, attack: 0.09, decay: 0.45 });
        sy.crackle(o, t + 0.15, 8, 0.5, 1200, 5000, 0.12);
        length = 1;
        break;
      case 'burn':
        // a third of a second of flames, each running into the next
        sy.burst(o, t, { type: 'lowpass', f: 420 + r() * 160, gain: 0.2 * (0.4 + k), attack: 0.16, decay: 0.42, brown: true });
        sy.crackle(o, t, 4, 0.45, 1300, 6000, 0.09 * (0.4 + k), 3);
        length = 0.8;
        break;
      case 'explode': {
        // the crack of it, the boom under that, rolling off round the campus, and bits coming down
        sy.burst(o, t, { type: 'highpass', f: 1800, gain: 0.9, attack: 0.001, decay: 0.09 });
        sy.burst(o, t, { type: 'lowpass', f: 2600, f2: 180, gain: 1.7, attack: 0.002, decay: 0.85 });
        sy.tone(o, t, { type: 'sine', f: 78, f2: 24, glide: 0.7, gain: 1.5, attack: 0.003, decay: 1.2 });
        sy.burst(o, t + 0.04, { type: 'lowpass', f: 300, f2: 70, gain: 1.5, attack: 0.02, decay: 1.7, brown: true });
        for (let i = 0; i < 3; i++) sy.burst(o, t + 0.45 + i * 0.4 + r() * 0.12, { type: 'lowpass', f: 380 - i * 80, f2: 70, gain: 0.4 / (i + 1), attack: 0.09, decay: 1.1, brown: true });
        sy.crackle(o, t + 0.5, 22, 1.8, 900, 6500, 0.22, 4);
        for (let i = 0; i < 4; i++) sy.clang(o, t + 0.8 + r() * 1.1, 190 + r() * 380, 0.07, 0.4);
        length = 3.4;
        break;
      }
      case 'door':
        // the latch's click, then the door's thunk
        sy.burst(o, t, { type: 'bandpass', f: 2400, q: 2, gain: 0.08, decay: 0.03 });
        sy.thud(o, t + 0.05, 0.32, 85, 0.12);
        sy.clang(o, t + 0.05, 260 + r() * 60, 0.04, 0.12);
        length = 0.4;
        break;
      case 'spool':
      case 'blowoff':
      case 'gear':
      case 'backfire':
        length = playCar(sy, o, t, ev.kind, k);
        break;
      case 'hop':
        sy.tone(o, t, { type: 'sine', f: 260, f2: 520, glide: 0.07, gain: 0.12, decay: 0.12 });
        sy.tone(o, t + 0.02, { type: 'triangle', f: 1300, f2: 900, gain: 0.025, decay: 0.08 });
        length = 0.3;
        break;
      case 'turbo': {
        const notes = k >= 3 ? [1047, 1397, 2093] : k >= 2 ? [988, 1319] : [880];
        notes.forEach((f, i) => sy.tone(o, t + i * 0.05, { type: 'triangle', f, gain: 0.08, decay: 0.2 }));
        sy.crackle(o, t, 6, 0.15, 5000, 10000, 0.03, 8);
        length = 0.4;
        break;
      }
      case 'boost':
        sy.burst(o, t, { type: 'bandpass', f: 300, f2: 2600, q: 1.2, gain: 0.32, attack: 0.05, decay: 0.6 });
        sy.tone(o, t, { type: 'sawtooth', f: 55, f2: 95, gain: 0.1, decay: 0.5, filter: 400 });
        sy.thud(o, t, 0.18, 160, 0.05);
        length = 0.8;
        break;
      case 'pop':
      case 'flick':
      case 'clack':
      case 'clank':
      case 'score':
        length = skateShot(sy, o, t, ev.kind, k);
        break;
      case 'rideLand': {
        const g = clamp(k, 0.3, 1.6);
        sy.thud(o, t, 0.42 * g, 75, 0.2);
        sy.clang(o, t, 520, 0.05 * g, 0.15);
        sy.burst(o, t, { type: 'lowpass', f: 600, gain: 0.18 * g, decay: 0.12 });
        length = 0.5;
        break;
      }
      case 'bounce': {
        // a ball on the ground: a hollow boom off a court, softer on grass
        const g = clamp(k, 0.15, 1.5);
        sy.thud(o, t, 0.22 * g, 150 + r() * 30, 0.1);
        sy.tone(o, t, { type: 'sine', f: 310 + r() * 40, f2: 260, gain: 0.07 * g, decay: 0.12 });
        sy.burst(o, t, { type: 'bandpass', f: 900, q: 1.2, gain: 0.05 * g, decay: 0.04 });
        length = 0.3;
        break;
      }
      case 'hoopsBounce': {
        // a basketball on a court: a deep thump with the ball's hollow ring
        const g = clamp(k, 0.15, 1.5);
        const pitch = 0.95 + r() * 0.1;
        sy.thud(o, t, 0.26 * g, 112 * pitch, 0.09);
        sy.tone(o, t, { type: 'triangle', f: 235 * pitch, f2: 205 * pitch, gain: 0.06 * g, decay: 0.13 });
        sy.tone(o, t, { type: 'sine', f: 540 * pitch, f2: 490 * pitch, gain: 0.035 * g, decay: 0.08 });
        sy.burst(o, t, { type: 'bandpass', f: 1700, q: 1.4, gain: 0.09 * g, decay: 0.018 });
        length = 0.3;
        break;
      }
      case 'tennisBounce': {
        // a tennis ball: a quick, high pock
        const g = clamp(k, 0.15, 1.3);
        sy.burst(o, t, { type: 'bandpass', f: 2300 + r() * 300, q: 2, gain: 0.28 * g, decay: 0.02 });
        sy.tone(o, t, { type: 'sine', f: 880 + r() * 60, f2: 650, gain: 0.09 * g, decay: 0.04 });
        sy.thud(o, t, 0.1 * g, 210, 0.04);
        length = 0.2;
        break;
      }
      case 'board': {
        // off the backboard: a flat thwack, and the frame humming behind it
        const g = clamp(k, 0.2, 1.4);
        sy.burst(o, t, { type: 'bandpass', f: 950, q: 0.9, gain: 0.26 * g, decay: 0.05 });
        sy.thud(o, t, 0.22 * g, 135, 0.1);
        sy.clang(o, t + 0.005, 205 + r() * 20, 0.05 * g, 0.3);
        length = 0.6;
        break;
      }
      case 'catch':
        // the ball smacked into two hands
        sy.burst(o, t, { type: 'bandpass', f: 1250, q: 1, gain: 0.24 * clamp(k, 0.3, 1.2), decay: 0.03 });
        sy.thud(o, t, 0.14 * clamp(k, 0.3, 1.2), 165, 0.05);
        length = 0.2;
        break;
      case 'steal': {
        // a hand slapping it away, and the ball hitting the floor after
        const g = clamp(k, 0.4, 1.5) * 0.45;
        sy.burst(o, t, { type: 'highpass', f: 1600, gain: 0.09 * g, decay: 0.022 });
        sy.burst(o, t, { type: 'bandpass', f: 800, q: 1.2, gain: 0.06 * g, decay: 0.04 });
        sy.thud(o, t + 0.14, 0.14 * g, 112, 0.09);
        sy.tone(o, t + 0.14, { type: 'triangle', f: 230, f2: 205, gain: 0.05 * g, decay: 0.12 });
        length = 0.5;
        break;
      }
      case 'squeak': {
        // rubber on a hard court: a quick chirp that wavers up
        const g = clamp(k, 0.3, 1.3);
        const f = 1500 + r() * 900;
        sy.tone(o, t, { type: 'sawtooth', f, f2: f * (1.15 + r() * 0.25), glide: 0.07, gain: 0.075 * g, attack: 0.01, decay: 0.08 + r() * 0.05, filter: 4200 });
        sy.burst(o, t, { type: 'bandpass', f: f * 2, q: 8, gain: 0.07 * g, attack: 0.01, decay: 0.06 });
        length = 0.25;
        break;
      }
      case 'net': {
        // into the net: a soft thump, and the mesh and its cord rattling
        const g = clamp(k, 0.3, 1.4);
        sy.burst(o, t, { type: 'lowpass', f: 650, gain: 0.3 * g, decay: 0.12, brown: true });
        sy.thud(o, t, 0.15 * g, 95, 0.1);
        sy.crackle(o, t, 7, 0.16, 1100, 3200, 0.08 * g, 3);
        length = 0.4;
        break;
      }
      case 'lineCall':
        // the line judge, short and sharp
        sy.shout(o, t, 0.085, 210 + r() * 25, k >= 2 ? 'fault' : 'out');
        length = 0.6;
        break;
      case 'point':
        // a point over: up two notes for yours, down for theirs
        (k > 0.5 ? [659, 988] : [494, 370]).forEach((f, i) =>
          sy.tone(o, t + 0.05 + i * 0.11, { type: 'triangle', f, gain: 0.035, attack: 0.005, decay: 0.28 }),
        );
        length = 0.6;
        break;
      case 'kick':
        sy.thud(o, t, 0.3 * clamp(k, 0.2, 1.5), 120, 0.08);
        sy.burst(o, t, { type: 'bandpass', f: 1400, q: 1, gain: 0.12 * clamp(k, 0.2, 1.5), decay: 0.04 });
        length = 0.3;
        break;
      case 'rim': {
        // the iron: a clank, and a little rattle as it settles
        const g = clamp(k, 0.2, 1.5);
        sy.clang(o, t, 520 + r() * 60, 0.16 * g, 0.45);
        sy.thud(o, t, 0.06 * g, 190, 0.04);
        if (g > 0.5) sy.clang(o, t + 0.07 + r() * 0.04, 560 + r() * 60, 0.04 * g, 0.2);
        length = 0.8;
        break;
      }
      case 'racket': {
        // the strings: a pock with a ping in it; a charged shot (power past
        // 1.4) lands a heavier thwack and rips away with a whoosh, a comet
        // (past 2) crackling too
        const g = clamp(k, 0.3, 2.4);
        const hard = clamp((g - 1.4) / 0.8, 0, 1);
        sy.burst(o, t, { type: 'bandpass', f: 2000 - hard * 500, q: 2.5, gain: 0.28 * Math.min(1.3, g), decay: 0.03 + hard * 0.02 });
        sy.tone(o, t, { type: 'triangle', f: 1150 + r() * 80, f2: 960, gain: 0.045, decay: 0.06 });
        sy.thud(o, t, 0.1 + 0.2 * hard, 240 - hard * 100, 0.04 + 0.05 * hard);
        if (hard > 0) sy.burst(o, t + 0.01, { type: 'bandpass', f: 500, f2: 2600, q: 1.1, gain: 0.13 * hard, attack: 0.04, decay: 0.28 });
        if (g > 2) sy.crackle(o, t, 8, 0.2, 3000, 9000, 0.05, 5);
        length = 0.5;
        break;
      }
      case 'pickle': {
        // a hollow plastic pock
        const g = clamp(k, 0.4, 1.4);
        sy.burst(o, t, { type: 'bandpass', f: 1250 + r() * 120, q: 5, gain: 0.5 * g, decay: 0.022 });
        sy.tone(o, t, { type: 'triangle', f: 1180 + r() * 90, f2: 900, gain: 0.13 * g, decay: 0.035 });
        sy.thud(o, t, 0.12 * g, 420, 0.02);
        length = 0.2;
        break;
      }
      case 'bell':
        // the gripman's bell: two quick, two quick, one
        for (const at of [0, 0.17, 0.42, 0.59, 0.86]) {
          for (const [f, g, d] of [[1244, 0.11, 0.55], [2090, 0.05, 0.3], [3480, 0.03, 0.16], [5210, 0.015, 0.08]]) sy.tone(o, t + at, { type: 'sine', f, gain: g, decay: d });
          sy.burst(o, t + at, { type: 'highpass', f: 4200, gain: 0.05, decay: 0.012 });
        }
        length = 1.8;
        break;
      case 'sealion': {
        const n = 2 + Math.floor(r() * 4);
        const f = 230 + r() * 130;
        for (let i = 0; i < n; i++) {
          const at = t + i * (0.27 + r() * 0.05);
          sy.tone(o, at, { type: 'sawtooth', f: f * 1.15, f2: f * 0.8, gain: 0.05, attack: 0.02, decay: 0.16 });
          sy.burst(o, at, { type: 'bandpass', f: 760 + r() * 160, q: 1.4, gain: 0.12, attack: 0.015, decay: 0.15 });
        }
        length = 2;
        break;
      }
      case 'foghorn': {
        const f = k >= 1.5 ? 98 : 147;
        for (const [m, g] of [[1, 0.2], [2, 0.09], [3, 0.045], [1.006, 0.12]]) sy.tone(o, t, { type: m === 1 ? 'triangle' : 'sine', f: f * m, gain: g, attack: 0.16, decay: 2.3 });
        length = 3.2;
        break;
      }
      case 'swish':
        // through the net, and a little chime for the basket
        sy.burst(o, t, { type: 'highpass', f: 2600, f2: 1400, gain: 0.22, attack: 0.02, decay: 0.28 });
        [880, 1319].forEach((f, i) => sy.tone(o, t + 0.12 + i * 0.09, { type: 'triangle', f, gain: 0.06, decay: 0.3 }));
        length = 0.8;
        break;
      case 'wings':
        // fabric catching the air: a snap, and a rush
        sy.burst(o, t, { type: 'bandpass', f: 2400, q: 1.6, gain: 0.2, decay: 0.03 });
        sy.burst(o, t + 0.05, { type: 'bandpass', f: 1300, q: 1.2, gain: 0.12, decay: 0.04 });
        sy.burst(o, t, { type: 'bandpass', f: 500, f2: 1400, q: 0.8, gain: 0.1, attack: 0.05, decay: 0.35 });
        length = 0.6;
        break;
      case 'buzzer':
        [196, 247].forEach((f) => sy.tone(o, t, { type: 'square', f, gain: 0.05, attack: 0.01, decay: 0.9 }));
        length = 1.2;
        break;
      case 'volley': {
        // a hand or forearms on a volleyball: a hollow pop off the panels,
        // and a sharp slap of skin on it the harder it's hit (a spike's a crack)
        const g = clamp(k, 0.2, 1.6);
        sy.thud(o, t, 0.12 + 0.12 * g, 170 - 30 * Math.min(1, g), 0.07 + 0.03 * g);
        sy.burst(o, t, { type: 'bandpass', f: 1200 + 900 * g, q: 1.3, gain: 0.08 + 0.16 * g, decay: 0.025 + 0.02 * g });
        if (g > 1.1) sy.burst(o, t, { type: 'highpass', f: 3200, gain: 0.1 * (g - 1), decay: 0.03 });
        length = 0.35;
        break;
      }
      case 'turf': {
        // a ball dropping onto grass: a soft dull thump and a brush of blades
        const g = clamp(k, 0.15, 1.5);
        sy.thud(o, t, 0.16 * g, 85 + r() * 15, 0.09);
        sy.burst(o, t, { type: 'bandpass', f: 2600, q: 0.7, gain: 0.025 * g, decay: 0.06 });
        length = 0.3;
        break;
      }
      case 'netPop': {
        // off the trampoline of a spikeball net: a springy low boing as the
        // net gives, the rattle of its cords, and the pop of the ball
        const g = clamp(k, 0.3, 1.5);
        sy.tone(o, t, { type: 'sine', f: 120, f2: 70, gain: 0.16 * g, attack: 0.005, decay: 0.16 });
        sy.tone(o, t, { type: 'triangle', f: 260 + r() * 30, f2: 180, gain: 0.05 * g, decay: 0.12 });
        sy.burst(o, t + 0.01, { type: 'bandpass', f: 1700, q: 3, gain: 0.07 * g, decay: 0.09 });
        sy.burst(o, t, { type: 'bandpass', f: 900, q: 1.5, gain: 0.1 * g, decay: 0.03 });
        length = 0.4;
        break;
      }
      case 'rimClack':
        // off the hard plastic rim: a click and a short knock
        sy.burst(o, t, { type: 'bandpass', f: 2800, q: 4, gain: 0.22 * clamp(k, 0.3, 1.4), decay: 0.02 });
        sy.clang(o, t, 410 + r() * 40, 0.06, 0.12);
        length = 0.3;
        break;
      case 'slap': {
        // an open hand on the little ball: a sharp smack
        const g = clamp(k, 0.3, 1.5);
        sy.burst(o, t, { type: 'bandpass', f: 1800 + 600 * g, q: 1.4, gain: 0.14 + 0.12 * g, decay: 0.03 });
        sy.thud(o, t, 0.07 * g, 220, 0.04);
        length = 0.25;
        break;
      }
      case 'chime':
        // a move done in the guide: two bell notes up a fifth, soft
        [784, 1175].forEach((f, i) => {
          sy.tone(o, t + i * 0.09, { type: 'sine', f, gain: 0.05, attack: 0.005, decay: 0.5 });
          sy.tone(o, t + i * 0.09, { type: 'sine', f: f * 2.01, gain: 0.012, attack: 0.005, decay: 0.25 });
        });
        length = 0.8;
        break;
      case 'whistle':
        // a pea whistle, twice: a quick warble round 3 kHz, and the breath in it
        for (const [at, len] of [
          [0, 0.16],
          [0.24, 0.32],
        ]) {
          for (let n = 0; n * 0.035 < len; n++) sy.tone(o, t + at + n * 0.035, { type: 'sine', f: n % 2 ? 3150 : 2750, gain: 0.035 * clamp(k, 0.4, 1.2), attack: 0.004, decay: 0.04 });
          sy.burst(o, t + at, { type: 'bandpass', f: 2900, q: 3, gain: 0.03, attack: 0.01, decay: len });
        }
        length = 0.8;
        break;
      case 'cheer': {
        const g = clamp(k, 0.3, 1.5);
        // a crowd: a swell of noise in the voice band, and a couple of whoops
        sy.burst(o, t, { type: 'bandpass', f: 900, f2: 1300, q: 0.7, gain: 0.12 * g, attack: 0.15, decay: 0.9 });
        sy.burst(o, t + 0.1, { type: 'bandpass', f: 2200, f2: 1600, q: 2, gain: 0.05 * g, attack: 0.08, decay: 0.5 });
        [620, 760].forEach((f, i) => sy.tone(o, t + 0.1 + i * 0.22, { type: 'sine', f, f2: f * 1.4, gain: 0.025 * g, attack: 0.04, decay: 0.25 }));
        length = 1.4;
        break;
      }
      case 'doink':
        sy.clang(o, t, 620, 0.3, 1.1);
        sy.clang(o, t, 931, 0.12, 0.7);
        sy.thud(o, t, 0.12, 180, 0.05);
        length = 1.3;
        break;
      case 'horn': {
        const notes = k >= 2 ? [233, 294] : [415, 523];
        // a polite tap: one or two short beeps, never the long lean
        const twice = r() < 0.4;
        const beeps: [number, number][] = twice ? [[0, 0.1], [0.17, 0.12]] : [[0, 0.22]];
        for (const [at, len] of beeps) for (const f of notes) this.hornNote(o, t + at, f, len);
        length = 0.8;
        break;
      }
      case 'topGun':
        // the starter's pistol: a sharp crack and its echo off the stands
        sy.burst(o, t, { type: 'highpass', f: 900, gain: 0.5, decay: 0.05 });
        sy.thud(o, t, 0.3, 140, 0.08);
        sy.burst(o, t + 0.16, { type: 'bandpass', f: 1500, q: 0.6, gain: 0.12, attack: 0.01, decay: 0.35 });
        length = 0.7;
        break;
      case 'topSlap': {
        // a bare-ish foot on the rubber: a flat smack, pitched by how hard
        const g = clamp(k, 0.3, 2.5);
        sy.burst(o, t, { type: 'bandpass', f: 1600 + r() * 500, q: 1.4, gain: 0.09 * g, decay: 0.035 });
        sy.thud(o, t, 0.07 * g, 120 + r() * 30, 0.05);
        length = 0.2;
        break;
      }
      case 'topKnock': {
        const g = clamp(k, 0.3, 2.5);
        sy.thud(o, t, 0.12 * g, 160 + r() * 60, 0.06);
        sy.burst(o, t, { type: 'bandpass', f: 900, q: 2, gain: 0.05 * g, decay: 0.04 });
        length = 0.2;
        break;
      }
      case 'topThud': {
        const g = clamp(k, 0.4, 2.5);
        sy.thud(o, t, 0.22 * g, 80, 0.18);
        sy.burst(o, t, { type: 'lowpass', f: 700, gain: 0.1 * g, decay: 0.1 });
        length = 0.4;
        break;
      }
      case 'topFall':
        // down: a cartoon slide whistle falling, an oof, and a flump
        sy.tone(o, t, { type: 'sine', f: 1500, f2: 260, glide: 0.55, gain: 0.05, attack: 0.02, decay: 0.6 });
        sy.oof(o, t + 0.12, 0.09, 150 + r() * 40);
        sy.thud(o, t + 0.5, 0.25, 70, 0.22);
        length = 1;
        break;
      case 'topGroan':
        // the stands: a falling "ohhh"
        sy.burst(o, t, { type: 'bandpass', f: 700, f2: 420, q: 1.2, gain: 0.12, attack: 0.12, decay: 1.1 });
        sy.burst(o, t + 0.05, { type: 'bandpass', f: 1100, f2: 650, q: 2.5, gain: 0.05, attack: 0.1, decay: 0.9 });
        length = 1.4;
        break;
      case 'topFinish':
        // over the line: a bright little four-note brass fanfare
        [523, 659, 784, 1047].forEach((f, i) => {
          sy.tone(o, t + i * 0.12, { type: 'sawtooth', f, gain: 0.035, attack: 0.01, decay: i === 3 ? 0.7 : 0.14, filter: 2400 });
          sy.tone(o, t + i * 0.12, { type: 'square', f: f / 2, gain: 0.012, attack: 0.01, decay: i === 3 ? 0.6 : 0.12, filter: 1200 });
        });
        length = 1.4;
        break;
    }
    this.release(o, length);
  }

  private hornNote(out: AudioNode, t: number, f: number, length: number) {
    const { ctx } = this.synth;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.012);
    g.gain.setValueAtTime(0.06, t + length);
    g.gain.linearRampToValueAtTime(0, t + length + 0.04);
    o.connect(lp).connect(g).connect(out);
    o.start(t);
    o.stop(t + length + 0.06);
  }

  /** The engine catching: the starter's whirr, then the first cough */
  private starter(x: number, y: number, z: number, body: Spec['body']) {
    const sy = this.synth;
    const t = sy.now + 0.01;
    const p = sy.place(x, y + 0.5, z, 4);
    sy.tone(p, t, { type: 'sawtooth', f: 26, f2: 34, gain: 0.08, attack: 0.02, decay: 0.32, filter: 600 });
    sy.burst(p, t + 0.3, { type: 'lowpass', f: body === 'scooter' ? 900 : 500, gain: 0.2, decay: 0.1, brown: true });
    this.engine.rpm = 0.6;
    this.release(p, 0.6);
  }

  /** The jetpack lighting: a whump of gas */
  private ignite(x: number, y: number, z: number) {
    const sy = this.synth;
    const t = sy.now + 0.005;
    const p = sy.place(x, y, z, 4);
    sy.burst(p, t, { type: 'lowpass', f: 700, f2: 2600, gain: 0.26 * IGNITE_LOUD, decay: 0.16, brown: true });
    sy.crackle(p, t, 4, 0.08, 1500, 4000, 0.05 * IGNITE_LOUD);
    this.release(p, 0.4);
  }

  /** A bird somewhere in the trees around: a few chirps, a trill or a whistle */
  private bird(amount: number) {
    const sy = this.synth;
    const a = sy.rand() * Math.PI * 2;
    const d = 14 + sy.rand() * 30;
    const p = sy.place(this.cam.x + Math.cos(a) * d, this.cam.y + 4 + sy.rand() * 6, this.cam.z + Math.sin(a) * d, 6);
    const gain = 0.05 * amount;
    let t = sy.now + 0.01;
    const song = sy.rand();
    const f0 = 2600 + sy.rand() * 2400;
    if (song < 0.4) {
      // chirps
      const n = 2 + Math.floor(sy.rand() * 4);
      for (let i = 0; i < n; i++) {
        sy.tone(p, t, { type: 'sine', f: f0, f2: f0 * (1.25 + sy.rand() * 0.3), glide: 0.05, gain, attack: 0.005, decay: 0.06 });
        t += 0.09 + sy.rand() * 0.06;
      }
    } else if (song < 0.7) {
      // a trill
      for (let i = 0; i < 9; i++) {
        sy.tone(p, t, { type: 'sine', f: f0 * 1.1, f2: f0 * 0.85, glide: 0.025, gain: gain * 0.8, attack: 0.003, decay: 0.03 });
        t += 0.045;
      }
    } else {
      // a two-note whistle, falling
      sy.tone(p, t, { type: 'sine', f: f0 * 0.9, f2: f0 * 0.95, gain, attack: 0.02, decay: 0.22 });
      sy.tone(p, t + 0.3, { type: 'sine', f: f0 * 0.72, f2: f0 * 0.7, gain, attack: 0.02, decay: 0.28 });
      t += 0.6;
    }
    this.release(p, t - sy.now + 0.3);
  }
}
