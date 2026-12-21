/* busking — people playing Andy's playlist around campus: a guitarist by
   the Fence and another by Hunt Library, a DJ at a folding table under
   Walking to the Sky, and a boombox on the Cut with a few friends sat round
   it. Each spot works through the top 10 (the Music window's list) in its
   own order, one 30-second preview after another.

   This file is the part that knows no sound or meshes: where the spots are,
   who stands at them (they're people in the crowd, crowdSim.ts), how they
   move while they play, which song each is on, and how loud a spot is from
   a distance. Buskers.tsx draws the instruments and plays the music. */

import * as THREE from 'three';
import { CHESS_TABLE, LANDMARKS, PITCHES, addPost, floorAt, groundAt, isFree } from './world';
import { onMidway } from './carnival';
import { pitchLocal } from './pitches';
import { Act, blank, people, type Person } from './crowdSim';

export type BuskKind = 'guitar' | 'dj' | 'boombox';

export type BuskSpot = {
  kind: BuskKind;
  /** where they stand (the boombox: where it sits), on the ground at `y` */
  x: number;
  z: number;
  y: number;
  /** which way they face (crowd yaw: forward = (sin, cos)) */
  yaw: number;
  /** their first song, as a place in the playlist */
  first: number;
};

/** What a person at a spot is doing there */
export type Busk = {
  spot: number;
  role: 'play' | 'listen';
  /** the person's body (position, turn, lean, size) as Crowd.tsx last drew
      it, for the instrument they hold; `seen` is when, in sim time */
  frame: THREE.Matrix4;
  seen: number;
  /** the figure they're drawn as (null: Crowd.tsx's simple one) */
  sk: Arms | null;
};

/** The parts of a figure's skeleton (humans.ts) the arms need */
export type Arms = { shoulder: [number, number, number]; upper: number; fore: number };
/** Crowd.tsx's simple figure, 1.75 m tall */
export const SIMPLE_ARMS: Arms = { shoulder: [0.2, 1.42, 0], upper: 0.28, fore: 0.26 };

/** Room in the crowd for the buskers and their friends */
export const BUSK_ROOM = 8;

/** Which landmark each spot is near, and how far from it to look */
const WANT: { kind: BuskKind; near: string; from: number; to: number; first: number }[] = [
  { kind: 'guitar', near: 'The Fence', from: 9, to: 45, first: 0 },
  { kind: 'boombox', near: 'The Cut', from: 0, to: 45, first: 3 },
  { kind: 'dj', near: 'Walking to the Sky', from: 8, to: 50, first: 6 },
  { kind: 'guitar', near: 'Hunt Library', from: 12, to: 55, first: 8 },
];

/** The ground a spot needs clear round it (a DJ's table and speakers need more) */
const ROOM: Record<BuskKind, number> = { guitar: 1.8, boombox: 2.2, dj: 2.8 };

let spots: BuskSpot[] | null = null;

/** Lawn here: level ground, not a path, a lot or a step */
function lawn(x: number, z: number, g: number) {
  return floorAt(x, z).y - groundAt(x, z) < 0.02 && Math.abs(groundAt(x, z) - g) < 0.35;
}

function onPitch(x: number, z: number) {
  return PITCHES.some((p) => {
    const [u, v] = pitchLocal(p, x, z);
    return Math.abs(u) < p.len / 2 + p.run[0] + 4 && Math.abs(v) < p.wid / 2 + p.run[1] + 4;
  });
}

/** A level patch of lawn near (cx, cz) with a path a few steps off to face:
    buskers play to the people going by */
function findSpot(kind: BuskKind, cx: number, cz: number, from: number, to: number, taken: BuskSpot[]): BuskSpot | null {
  const room = ROOM[kind];
  let fallback: Omit<BuskSpot, 'first'> | null = null;
  for (let r = from; r <= to; r += 1.5)
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2 + r * 0.37;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (!isFree(x, z, room + 0.6)) continue;
      if (onMidway(x, z, 6) || onPitch(x, z)) continue;
      if (CHESS_TABLE && Math.hypot(CHESS_TABLE.x - x, CHESS_TABLE.z - z) < 10) continue;
      if (taken.some((s) => Math.hypot(s.x - x, s.z - z) < 30)) continue;
      const g = groundAt(x, z);
      let ok = true;
      for (let j = 0; j < 12 && ok; j++) {
        const b = (j / 12) * Math.PI * 2;
        for (const d of [0.8, room * 0.6, room]) {
          if (!lawn(x + Math.cos(b) * d, z + Math.sin(b) * d, g)) {
            ok = false;
            break;
          }
        }
      }
      if (!ok) continue;
      // the nearest path, a few metres off: face it (the middle of it, where
      // it's as near in several directions)
      const reachOf: number[] = [];
      for (let j = 0; j < 24; j++) {
        const b = (j / 24) * Math.PI * 2;
        reachOf.push(Infinity);
        for (let d = room + 0.5; d <= room + 6; d += 0.5) {
          const px = x + Math.sin(b) * d;
          const pz = z + Math.cos(b) * d;
          if (floorAt(px, pz).y - groundAt(px, pz) > 0.02) {
            reachOf[j] = d;
            break;
          }
        }
      }
      const best = Math.min(...reachOf);
      let fx = 0;
      let fz = 0;
      reachOf.forEach((d, j) => {
        if (d > best + 0.6) return;
        fx += Math.sin((j / 24) * Math.PI * 2);
        fz += Math.cos((j / 24) * Math.PI * 2);
      });
      const face = best < Infinity && Math.hypot(fx, fz) > 1e-6 ? Math.atan2(fx, fz) : Math.atan2(cx - x, cz - z);
      const spot = { kind, x, z, y: g, yaw: face };
      if (best < Infinity) return { ...spot, first: 0 };
      fallback ??= spot;
    }
  return fallback ? { ...fallback, first: 0 } : null;
}

/** The spots, worked out once (the ground they need is fixed) */
export function buskSpots(): BuskSpot[] {
  if (spots) return spots;
  const out: BuskSpot[] = [];
  for (const w of WANT) {
    const l = LANDMARKS.find((m) => m.n === w.near);
    if (!l) continue;
    const s = findSpot(w.kind, l.x, l.z, w.from, w.to, out);
    if (!s) continue;
    s.first = w.first;
    out.push(s);
  }
  spots = out;
  // the DJ's table and speakers and the boombox are solid
  for (const s of out) {
    if (s.kind === 'dj') {
      const t = djTable(s);
      for (const k of [-0.5, 0, 0.5]) addPost(t.x + Math.cos(s.yaw) * k, t.z - Math.sin(s.yaw) * k, 0.3, 0.95, 'pier');
      for (const sp of t.speakers) addPost(sp[0], sp[1], 0.32, 1.7, 'pier');
    } else if (s.kind === 'boombox') addPost(s.x, s.z, 0.3, 0.3, 'pier');
  }
  return out;
}

/** Where a guitarist's case lies open, in front of them (world x, z) */
export const caseAt = (s: BuskSpot): [number, number] => [s.x + Math.sin(s.yaw) * 1.15, s.z + Math.cos(s.yaw) * 1.15];

/** The DJ's folding table, in front of them, and a speaker on a stand at
    each end of it (world x, z) */
export function djTable(s: BuskSpot) {
  const fx = Math.sin(s.yaw);
  const fz = Math.cos(s.yaw);
  // +x on a body is its left: left = (cos, −sin)
  const lx = Math.cos(s.yaw);
  const lz = -Math.sin(s.yaw);
  const x = s.x + fx * 0.62;
  const z = s.z + fz * 0.62;
  return {
    x,
    z,
    speakers: [
      [x + lx * 1.35 + fx * 0.15, z + lz * 1.35 + fz * 0.15],
      [x - lx * 1.35 + fx * 0.15, z - lz * 1.35 + fz * 0.15],
    ] as [number, number][],
  };
}

/** Where a spot's music comes from: the guitarist, the DJ's speakers, the
    boombox */
export function sourceOf(i: number, out: THREE.Vector3): THREE.Vector3 {
  const s = buskSpots()[i];
  const w = performer(i);
  if (s.kind === 'guitar' && w) return out.set(w.x, w.y + 1.1, w.z);
  if (s.kind === 'dj') {
    const t = djTable(s);
    return out.set(t.x, s.y + 1.3, t.z);
  }
  return out.set(s.x, s.y + 0.3, s.z);
}

/** Who plays at a spot (the boombox plays itself) */
export function performer(i: number): Person | null {
  for (const w of people) if (w.busk && w.busk.spot === i && w.busk.role === 'play') return w;
  return null;
}

/** Whether a spot is playing: a busker sprawled on the grass isn't */
export function playing(i: number): boolean {
  const w = performer(i);
  if (!w) return buskSpots()[i]?.kind === 'boombox';
  return w.fall < 0.15 && w.react !== Act.Knocked && w.react !== Act.Down && w.react !== Act.GetUp;
}

/** Put the buskers in the crowd: called after crowdSim's populate, which
    empties `people` */
export function joinBuskers() {
  buskSpots().forEach((s, i) => {
    const busk = (role: Busk['role']): Busk => ({ spot: i, role, frame: new THREE.Matrix4(), seen: -1, sk: null });
    if (s.kind === 'boombox') {
      // a few friends sat round it, facing in
      const n = 3;
      for (let k = 0; k < n; k++) {
        const b = s.yaw + Math.PI + (k - 1) * 1.15;
        const px = s.x + Math.sin(b) * 1.15;
        const pz = s.z + Math.cos(b) * 1.15;
        const w = blank('sit');
        // knees up, forearms on them (Crowd.tsx picks the sitting pose by seed)
        w.seed = (Math.floor(Math.random() * 6) * 2) / 13 + 0.01;
        w.home = [px, pz, Math.atan2(s.x - px, s.z - pz)];
        w.x = w.rx = px;
        w.z = w.rz = pz;
        w.y = groundAt(px, pz);
        w.yaw = w.home[2];
        w.busk = busk('listen');
        people.push(w);
      }
      return;
    }
    const w = blank('stand');
    w.look.pack = -1;
    w.home = [s.x, s.z, s.yaw];
    w.x = w.rx = s.x;
    w.z = w.rz = s.z;
    w.y = s.y;
    w.yaw = s.yaw;
    w.busk = busk('play');
    people.push(w);
  });
}

/* --- Playing ------------------------------------------------------------------------ */

type Limb = { rx: number; rz: number; bend: number; end: number };
type PoseLike = { legL: Limb; legR: Limb; armL: Limb; armR: Limb; nod: number; turn: number; lean: number; lift: number };

const set = (l: Limb, rx: number, rz: number, bend: number, end: number) => {
  l.rx = rx;
  l.rz = rz;
  l.bend = bend;
  l.end = end;
};

/** A beat to move to: about 122 a minute, the playlist's house tempo */
export const BEAT = 122 / 60;

/** How someone at a spot moves while it plays, over the pose they'd have
    standing or sitting there (Crowd.tsx then lets a knock take over) */
export function buskPose(w: Person, t: number, out: PoseLike) {
  const b = w.busk;
  if (!b) return;
  const s = buskSpots()[b.spot];
  if (!s) return;
  const on = playing(b.spot);
  const ph = t * BEAT * Math.PI * 2 + w.seed * 6;
  const bob = on ? Math.sin(ph) : 0;
  if (b.role === 'listen') {
    // heads nodding along
    out.nod += on ? 0.09 * Math.max(0, bob) : 0;
    return;
  }
  // a little bounce at the knees, the head nodding along
  out.legL.bend += on ? 0.06 * (1 + bob) : 0;
  out.legR.bend += on ? 0.06 * (1 + bob) : 0;
  out.legL.rx = -out.legL.bend * 0.4;
  out.legR.rx = -out.legR.bend * 0.4;
  out.legL.end = -(out.legL.rx + out.legL.bend);
  out.legR.end = -(out.legR.rx + out.legR.bend);
  out.lift -= on ? 0.018 * (1 + bob) : 0;
  out.nod = 0.12 + (on ? 0.07 * bob : 0);
  out.turn *= 0.5;
  const fit = fitArms(b.sk ?? SIMPLE_ARMS);
  if (s.kind === 'guitar') {
    // left hand up the neck, right hand strumming over the sound hole
    const { fret, strum } = fit;
    set(out.armL, fret.rx, fret.rz, fret.bend, fret.end);
    const k = on ? Math.sin(ph * 2) : 0;
    set(out.armR, strum.rx, strum.rz, strum.bend + 0.14 * k, strum.end);
  } else {
    // both hands on the decks, one riding a fader
    const ride = on ? Math.sin(ph * 0.5) : 0;
    const { deckL, deckR } = fit;
    set(out.armL, deckL.rx, deckL.rz, deckL.bend + 0.06 * bob, deckL.end);
    set(out.armR, deckR.rx + 0.08 * ride, deckR.rz, deckR.bend, deckR.end);
  }
}

/** The guitar, held against a 1.75 m body (metres, +x the body's left, +z
    ahead): the middle of its body, and the way the neck points. A smaller
    figure holds it lower, and a smaller guitar (heldBy). */
export const GUITAR = {
  body: [-0.12, 0.98, 0.17] as [number, number, number],
  neck: new THREE.Vector3(0.42, 0.2, 0.09).normalize(),
  /** from the body's middle to the nut */
  reach: 0.72,
  /** where the hands go: the fretting hand this far up the neck, the
      strumming hand over the sound hole, in front of the strings */
  fretAt: 0.58,
  holeAt: 0.1,
};

/** The guitar's own frame (the neck along +x, the top facing +z, the middle
    of its body at the origin) on a 1.75 m body */
const HELD = (() => {
  const x = GUITAR.neck.clone();
  const z = new THREE.Vector3(0, 0, 1).addScaledVector(x, -x.z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(...GUITAR.body);
})();

/** How much smaller (or bigger) a figure is than the simple one, by its shoulders */
const sizeOf = (sk: Arms) => sk.shoulder[1] / SIMPLE_ARMS.shoulder[1];

/** The guitar's frame on a body drawn as `sk` (into `out`) */
export function heldBy(sk: Arms, out: THREE.Matrix4): THREE.Matrix4 {
  const k = sizeOf(sk);
  return out.makeScale(k, k, k).multiply(HELD);
}

type Angles = { rx: number; rz: number; bend: number; end: number };

/** Where the middle of a hand is, on a body drawn as `sk`, with an arm's
    angles (the same chain Crowd.tsx poses: a turn at the shoulder, down the
    upper arm, the elbow's bend and the forearm's turn, down the forearm),
    the hand's middle a few centimetres past the wrist */
export function handAt(sk: Arms, side: 0 | 1, a: Angles, out: THREE.Vector3): THREE.Vector3 {
  const [x, y, z] = sk.shoulder;
  m1.makeTranslation(side ? -x : x, y, z);
  m2.makeRotationFromEuler(e.set(a.rx, 0, a.rz, 'XYZ'));
  m1.multiply(m2);
  m1.multiply(m2.makeTranslation(0, -sk.upper, 0));
  m1.multiply(m2.makeRotationFromEuler(e.set(a.bend, 0, a.end, 'XYZ')));
  m1.multiply(m2.makeTranslation(0, -sk.fore - 0.06, 0));
  return out.setFromMatrixPosition(m1);
}
const m1 = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const e = new THREE.Euler();

/** The angles that put a hand at `target`, starting from `from` and keeping
    close to it (so the elbow hangs where it did): a few rounds of trying
    each angle a little either way */
export function reach(sk: Arms, side: 0 | 1, target: THREE.Vector3, from: Angles): Angles {
  const a = { ...from };
  const v = new THREE.Vector3();
  const keys = ['rx', 'rz', 'bend', 'end'] as const;
  const cost = () => handAt(sk, side, a, v).distanceTo(target) + 0.006 * keys.reduce((s, k) => s + Math.abs(a[k] - from[k]), 0);
  let c = cost();
  for (let step = 0.2; step > 0.002; step *= 0.6)
    for (let round = 0; round < 40; round++) {
      let moved = false;
      for (const k of keys)
        for (const dir of [1, -1]) {
          a[k] += dir * step;
          const n = cost();
          if (n < c) {
            c = n;
            moved = true;
          } else a[k] -= dir * step;
        }
      if (!moved) break;
    }
  return a;
}

/** Where each hand goes, on a body drawn as `sk` (metres, the body's frame) */
export function handTargets(sk: Arms) {
  const g = heldBy(sk, new THREE.Matrix4());
  return {
    // round the neck, just under its middle line
    fret: new THREE.Vector3(GUITAR.fretAt, -0.035, 0.02).applyMatrix4(g),
    // over the sound hole, a hand's depth in front of the strings
    strum: new THREE.Vector3(GUITAR.holeAt, 0, 0.1).applyMatrix4(g),
    // on the decks, on the table in front (its top is 0.9 m up whoever's there)
    deckL: new THREE.Vector3(0.18, 1.0, 0.4),
    deckR: new THREE.Vector3(-0.18, 1.0, 0.4),
  };
}

/** Starting guesses: the elbows down by the sides, and bent (a straight
    arm is a poor place to start from) */
const FROM = {
  fret: { rx: 0.06, rz: 0.4, bend: -1.62, end: 0.35 },
  strum: { rx: -0.04, rz: 0.32, bend: -0.96, end: 0.05 },
  deckL: { rx: -0.45, rz: -0.04, bend: -0.6, end: 0 },
  deckR: { rx: -0.45, rz: 0.04, bend: -0.6, end: 0 },
};

const fits = new Map<Arms, Record<keyof typeof FROM, Angles>>();

/** The playing arms for a body drawn as `sk`, worked out once per figure */
export function fitArms(sk: Arms): Record<keyof typeof FROM, Angles> {
  let f = fits.get(sk);
  if (f) return f;
  const t = handTargets(sk);
  f = {
    fret: reach(sk, 0, t.fret, FROM.fret),
    strum: reach(sk, 1, t.strum, FROM.strum),
    deckL: reach(sk, 0, t.deckL, FROM.deckL),
    deckR: reach(sk, 1, t.deckR, FROM.deckR),
  };
  fits.set(sk, f);
  return f;
}

/* --- The playlist ------------------------------------------------------------------- */

/** Which song a spot is on, `turn` songs after its first, in a list of n */
export function songAt(spot: number, turn: number, n: number): number {
  if (n <= 0) return 0;
  const s = buskSpots()[spot];
  const first = s ? s.first : 0;
  return (((first + turn) % n) + n) % n;
}

/** How loud a spot is (0 … 1) from `d` metres: full close by, falling off
    like a voice in the open, and gone well before the next spot */
export function buskGain(d: number, kind: BuskKind): number {
  const near = kind === 'dj' ? 6 : kind === 'boombox' ? 3.5 : 3;
  const fade0 = kind === 'dj' ? 40 : 28;
  const fade1 = kind === 'dj' ? 62 : 48;
  const level = kind === 'dj' ? 1 : kind === 'boombox' ? 0.8 : 0.85;
  if (d >= fade1) return 0;
  const fall = d <= near ? 1 : Math.pow(near / d, 1.15);
  const edge = d <= fade0 ? 1 : 1 - THREE.MathUtils.smoothstep(d, fade0, fade1);
  return level * fall * edge;
}

/** Beyond this a spot's music isn't fetched (or is let go) */
export const HEAR = 70;
