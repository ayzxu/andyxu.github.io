/* pose — the whole of how somebody's drawn, packed small enough to send a
   dozen times a second, and played back smoothly at the other end.

   What goes to the other people on campus (online.ts) isn't what you're
   doing (running, on a kickflip, up for a dunk) for their page to have a go
   at acting out: it's how you came out. Every joint of your rig (runner.ts)
   as it was drawn on your own screen, whatever put it there, what you're
   riding, and the ball you're playing with. So whatever anybody does is
   seen just as they see it, and anything new they can do is too, without
   its having to be thought of here.

   A pose is about a hundred bytes. Turns are quaternions with their biggest
   part left out (the other three say what it is); where you are is to the
   millimetre, and the rest is from there. Plain numbers and arrays, no
   scene: yourself.ts reads your rig into one, Visitors.tsx puts one on
   somebody else's. */

/** The joints that turn, in the order they're packed (yourself.ts has the rig's) */
export const JOINTS = ['body', 'pelvis', 'spine', 'neck', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR'] as const;
export const JOINT_COUNT = JOINTS.length;

export const HAS = {
  /** what's on your back, and in your hand */
  jet: 1,
  pack: 2,
  racket: 4,
  /** writing something to say */
  typing: 8,
  /** what follows the body: a ride, a ball, a snowball that's just left your hand */
  ride: 16,
  ball: 32,
  thrown: 64,
  /** gone somewhere else at once (Go to, put on a court): not to be drawn sliding there */
  jump: 128,
} as const;

/** What's being ridden */
export type RidePose = {
  /** which: a body from the garage (0 …), or CAR + the sort of car, taken off the road */
  kind: number;
  x: number;
  y: number;
  z: number;
  q: Float32Array;
  /** how far the front's turned (rad), and how fast it's rolling forward (m/s) */
  steer: number;
  speed: number;
  /** RIDE.* */
  flags: number;
  /** which way it's drifting (−1, 0, 1), the turbo that's charged (0 … 3), and the one that's let go */
  drift: number;
  tier: number;
  boostTier: number;
  /** a car's body on its springs (rad: nose down, over to its left), and its doors (0 … 1, left and right) */
  squat: number;
  roll: number;
  doors: [number, number];
  /** a skateboard's deck, in the board's own space */
  deck: [number, number, number];
  deckQ: Float32Array;
};
export const CAR = 32;
export const RIDE = { braking: 1, boost: 2, airborne: 4, deck: 8, car: 16 } as const;

export type Pose = {
  /** when it was, by the clock of whoever it is (s) */
  at: number;
  flags: number;
  x: number;
  y: number;
  z: number;
  /** the root's turn */
  q: Float32Array;
  /** where the body hangs from it (m) */
  body: [number, number, number];
  /** every joint's turn, four numbers each */
  joints: Float32Array;
  wrists: [number, number];
  /** the jetpack: its wings' spread, their push, and its own (0 … 1) */
  open: number;
  boost: number;
  thrust: number;
  ride: RidePose;
  /** the ball in play: what sort, and where */
  ball: { kind: number; x: number; y: number; z: number };
  /** a snowball: which (it counts up), from where and how fast */
  thrown: { n: number; x: number; y: number; z: number; vx: number; vy: number; vz: number };
};

export const newPose = (): Pose => ({
  at: 0,
  flags: 0,
  x: 0,
  y: 0,
  z: 0,
  q: unit(1),
  body: [0, 0, 0],
  joints: unit(JOINT_COUNT),
  wrists: [0, 0],
  open: 0,
  boost: 0,
  thrust: 0,
  ride: { kind: 0, x: 0, y: 0, z: 0, q: unit(1), steer: 0, speed: 0, flags: 0, drift: 0, tier: 0, boostTier: 0, squat: 0, roll: 0, doors: [0, 0], deck: [0, 0, 0], deckQ: unit(1) },
  ball: { kind: 0, x: 0, y: 0, z: 0 },
  thrown: { n: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
});
function unit(n: number) {
  const q = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) q[i * 4 + 3] = 1;
  return q;
}

/* --- Packing ------------------------------------------------------------------------------------ */

/** how far from the middle of campus anyone can be, metres: far enough for
    the cities set down round it (outskirts.ts) */
export const BOUND = 60000;
/** the clock goes round every so often (ms) */
const ROUND = 65536;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const buffer = new ArrayBuffer(256);
const view = new DataView(buffer);
const bytes = new Uint8Array(buffer);
let at = 0;
const u8 = (v: number) => view.setUint8(at++, clamp(Math.round(v), 0, 255));
const i8 = (v: number) => view.setInt8(at++, clamp(Math.round(v), -127, 127));
const i16 = (v: number) => {
  view.setInt16(at, clamp(Math.round(v), -32767, 32767));
  at += 2;
};
const f32 = (v: number) => {
  view.setFloat32(at, v);
  at += 4;
};
/** A turn: which part's biggest, and the other three, to `bits` each (10: four bytes, 15: six) */
const HALF = Math.SQRT1_2;
function turn(q: ArrayLike<number>, i: number, fine: boolean) {
  let big = 0;
  for (let k = 1; k < 4; k++) if (Math.abs(q[i + k]) > Math.abs(q[i + big])) big = k;
  const s = q[i + big] < 0 ? -1 : 1;
  const most = fine ? 32767 : 1023;
  let a = 0;
  let b = 0;
  let c = 0;
  for (let k = 0, n = 0; k < 4; k++) {
    if (k === big) continue;
    const v = Math.round(clamp((s * q[i + k]) / HALF / 2 + 0.5, 0, 1) * most);
    if (n === 0) a = v;
    else if (n === 1) b = v;
    else c = v;
    n++;
  }
  if (fine) {
    // (two spare bits for which is missing, at the top of the first two)
    view.setUint16(at, (a | ((big & 1) << 15)) >>> 0);
    view.setUint16(at + 2, (b | ((big >> 1) << 15)) >>> 0);
    view.setUint16(at + 4, c);
    at += 6;
  } else {
    view.setUint32(at, ((big << 30) | (a << 20) | (b << 10) | c) >>> 0);
    at += 4;
  }
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const VALUE = new Uint8Array(128).fill(255);
for (let i = 0; i < 64; i++) VALUE[ALPHABET.charCodeAt(i)] = i;
/** (base 64, without the padding) */
function toText(n: number): string {
  let s = '';
  for (let i = 0; i < n; i += 3) {
    const v = (bytes[i] << 16) | ((i + 1 < n ? bytes[i + 1] : 0) << 8) | (i + 2 < n ? bytes[i + 2] : 0);
    s += ALPHABET[v >> 18] + ALPHABET[(v >> 12) & 63];
    if (i + 1 < n) s += ALPHABET[(v >> 6) & 63];
    if (i + 2 < n) s += ALPHABET[v & 63];
  }
  return s;
}

/** the longest a pose comes out (characters): with everything there could be */
export const POSE_MOST = 220;
/** Whether it could be a pose at all (all the room asks: it passes them on unopened) */
export const looksLikePose = (v: unknown): v is string => typeof v === 'string' && v.length >= 80 && v.length <= POSE_MOST && /^[A-Za-z0-9+/]+$/.test(v);

export function packPose(p: Pose): string {
  at = 0;
  u8(p.flags);
  view.setUint16(at, Math.round(p.at * 1000) % ROUND);
  at += 2;
  f32(p.x);
  f32(p.y);
  f32(p.z);
  turn(p.q, 0, true);
  for (const v of p.body) i16(v * 5000);
  for (let j = 0; j < JOINT_COUNT; j++) turn(p.joints, j * 4, false);
  i8(p.wrists[0] * 80);
  i8(p.wrists[1] * 80);
  if (p.flags & HAS.jet) {
    u8(p.open * 255);
    u8(p.boost * 255);
    u8(p.thrust * 255);
  }
  if (p.flags & HAS.ride) {
    const r = p.ride;
    u8(r.kind);
    u8(r.flags);
    u8((r.drift + 1) | (r.tier << 2) | (r.boostTier << 4));
    i16((r.x - p.x) * 2000);
    i16((r.y - p.y) * 2000);
    i16((r.z - p.z) * 2000);
    turn(r.q, 0, true);
    i8(r.steer * 120);
    i16(r.speed * 200);
    if (r.flags & RIDE.car) {
      i8(r.squat * 400);
      i8(r.roll * 400);
      u8(r.doors[0] * 255);
      u8(r.doors[1] * 255);
    }
    if (r.flags & RIDE.deck) {
      for (const v of r.deck) i16(v * 5000);
      turn(r.deckQ, 0, false);
    }
  }
  if (p.flags & HAS.ball) {
    u8(p.ball.kind);
    i16((p.ball.x - p.x) * 300);
    i16((p.ball.y - p.y) * 300);
    i16((p.ball.z - p.z) * 300);
  }
  if (p.flags & HAS.thrown) {
    const t = p.thrown;
    u8(t.n & 255);
    i16((t.x - p.x) * 2000);
    i16((t.y - p.y) * 2000);
    i16((t.z - p.z) * 2000);
    i16(t.vx * 200);
    i16(t.vy * 200);
    i16(t.vz * 200);
  }
  return toText(at);
}

const inBytes = new Uint8Array(256);
const inView = new DataView(inBytes.buffer);
/** What was packed, into `p` (its `at` within the clock's round); false if it makes no sense */
export function readPose(text: string, p: Pose): boolean {
  if (!looksLikePose(text)) return false;
  let n = 0;
  for (let i = 0; i < text.length; i += 4) {
    const c = [0, 1, 2, 3].map((k) => (i + k < text.length ? VALUE[text.charCodeAt(i + k)] : 0));
    const v = (c[0] << 18) | (c[1] << 12) | (c[2] << 6) | c[3];
    const more = text.length - i;
    inBytes[n++] = v >> 16;
    if (more > 2) inBytes[n++] = (v >> 8) & 255;
    if (more > 3) inBytes[n++] = v & 255;
  }
  let o = 0;
  const left = (k: number) => o + k <= n;
  const U8 = () => inView.getUint8(o++);
  const I8 = () => inView.getInt8(o++);
  const I16 = () => ((o += 2), inView.getInt16(o - 2));
  const F32 = () => ((o += 4), inView.getFloat32(o - 4));
  const turned = (q: Float32Array, i: number, fine: boolean) => {
    let big: number;
    let v: [number, number, number];
    if (fine) {
      const [a, b, c] = [inView.getUint16(o), inView.getUint16(o + 2), inView.getUint16(o + 4)];
      o += 6;
      big = (a >> 15) | ((b >> 15) << 1);
      v = [(a & 32767) / 32767, (b & 32767) / 32767, (c & 32767) / 32767];
    } else {
      const w = inView.getUint32(o);
      o += 4;
      big = w >>> 30;
      v = [((w >>> 20) & 1023) / 1023, ((w >>> 10) & 1023) / 1023, (w & 1023) / 1023];
    }
    let rest = 1;
    for (let k = 0, m = 0; k < 4; k++) {
      if (k === big) continue;
      const x = (v[m++] - 0.5) * 2 * HALF;
      q[i + k] = x;
      rest -= x * x;
    }
    q[i + big] = Math.sqrt(Math.max(0, rest));
  };
  if (!left(21 + 6 + JOINT_COUNT * 4 + 2)) return false;
  p.flags = U8();
  o += 2;
  p.at = inView.getUint16(o - 2) / 1000;
  p.x = F32();
  p.y = F32();
  p.z = F32();
  if (![p.x, p.y, p.z].every(Number.isFinite) || Math.abs(p.x) > BOUND || Math.abs(p.z) > BOUND || Math.abs(p.y) > 4000) return false;
  turned(p.q, 0, true);
  for (let k = 0; k < 3; k++) p.body[k] = I16() / 5000;
  for (let j = 0; j < JOINT_COUNT; j++) turned(p.joints, j * 4, false);
  p.wrists[0] = I8() / 80;
  p.wrists[1] = I8() / 80;
  p.open = p.boost = p.thrust = 0;
  if (p.flags & HAS.jet) {
    if (!left(3)) return false;
    p.open = U8() / 255;
    p.boost = U8() / 255;
    p.thrust = U8() / 255;
  }
  if (p.flags & HAS.ride) {
    if (!left(18)) return false;
    const r = p.ride;
    r.kind = U8();
    r.flags = U8();
    const d = U8();
    r.drift = (d & 3) - 1;
    r.tier = (d >> 2) & 3;
    r.boostTier = (d >> 4) & 3;
    r.x = p.x + I16() / 2000;
    r.y = p.y + I16() / 2000;
    r.z = p.z + I16() / 2000;
    turned(r.q, 0, true);
    r.steer = I8() / 120;
    r.speed = I16() / 200;
    if (r.flags & RIDE.car) {
      if (!left(4)) return false;
      r.squat = I8() / 400;
      r.roll = I8() / 400;
      r.doors[0] = U8() / 255;
      r.doors[1] = U8() / 255;
    }
    if (r.flags & RIDE.deck) {
      if (!left(10)) return false;
      for (let k = 0; k < 3; k++) r.deck[k] = I16() / 5000;
      turned(r.deckQ, 0, false);
    }
  }
  if (p.flags & HAS.ball) {
    if (!left(7)) return false;
    p.ball.kind = U8();
    p.ball.x = p.x + I16() / 300;
    p.ball.y = p.y + I16() / 300;
    p.ball.z = p.z + I16() / 300;
  }
  if (p.flags & HAS.thrown) {
    if (!left(13)) return false;
    const t = p.thrown;
    t.n = U8();
    t.x = p.x + I16() / 2000;
    t.y = p.y + I16() / 2000;
    t.z = p.z + I16() / 2000;
    t.vx = I16() / 200;
    t.vy = I16() / 200;
    t.vz = I16() / 200;
  }
  return o === n;
}

/* --- When it's worth saying again --------------------------------------------------------------- */

/** a dozen times a second on the go, more in the thick of it, more again as something's struck or thrown, and now and then stood still (s between) */
export const GAP = { strike: 1 / 30, quick: 1 / 18, going: 1 / 12, still: 1 } as const;
/** any joint come this far round since the last (rad) is a strike; turning this fast (rad/s), the thick of it; and any less than this, with the rest of you, is stood still */
const STRUCK = 0.5;
const QUICK = 8;
const STILL = 0.35;
/** How long after the last one the next should go, from how much has changed since */
export function gapFor(a: Pose, b: Pose): number {
  const dt = Math.max(1e-3, b.at - a.at);
  const had = HAS.ride | HAS.jet | HAS.racket | HAS.typing | HAS.pack | HAS.thrown | HAS.ball;
  if (b.flags & HAS.jump || (a.flags & had) !== (b.flags & had) || (b.flags & HAS.thrown && a.thrown.n !== b.thrown.n)) return 0;
  let most = apart(a.q, b.q, 0);
  for (let j = 0; j < JOINT_COUNT; j++) most = Math.max(most, apart(a.joints, b.joints, j * 4));
  if (b.flags & HAS.ride) {
    if (b.ride.flags & RIDE.deck) most = Math.max(most, apart(a.ride.deckQ, b.ride.deckQ, 0));
    most = Math.max(most, Math.abs(b.ride.steer - a.ride.steer), Math.abs(b.ride.doors[0] - a.ride.doors[0]), Math.abs(b.ride.doors[1] - a.ride.doors[1]));
  }
  let moved = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z, b.body[0] - a.body[0], b.body[1] - a.body[1], b.body[2] - a.body[2]);
  if (b.flags & HAS.ball) moved = Math.max(moved, Math.hypot(b.ball.x - a.ball.x, b.ball.y - a.ball.y, b.ball.z - a.ball.z));
  // (a slow breath in and out isn't going anywhere; but it's not nothing for ever)
  if (most < 0.02 && moved < 0.01) return GAP.still;
  if (most > STRUCK) return GAP.strike;
  if (most / dt > QUICK) return GAP.quick;
  return most / dt < STILL && moved / dt < 0.05 ? GAP.still / 2 : GAP.going;
}
/** Whether they've got going all at once: `b`, a frame before `c`, was still much as they were at `a` */
export function startling(a: Pose, b: Pose, c: Pose): boolean {
  let late = apart(b.q, c.q, 0);
  let early = apart(a.q, b.q, 0);
  for (let j = 0; j < JOINT_COUNT; j++) {
    late = Math.max(late, apart(b.joints, c.joints, j * 4));
    early = Math.max(early, apart(a.joints, b.joints, j * 4));
  }
  // (most of the change in this last frame, for how long it's been)
  return late / Math.max(1e-3, c.at - b.at) > 2 * (early / Math.max(1e-3, b.at - a.at)) + 2;
}
/** All of one, into another */
export function copyPose(p: Pose, out: Pose) {
  copy(p, out);
  out.at = p.at;
}
/** The angle between two turns (rad) */
export function apart(a: ArrayLike<number>, b: ArrayLike<number>, i: number): number {
  const d = Math.abs(a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3]);
  return 2 * Math.acos(Math.min(1, d));
}

/* --- Played back -------------------------------------------------------------------------------- */

/** How far behind it's shown (s): long enough that the next pose, and the one after, are nearly always here */
export const DELAY = 0.2;
/** nothing heard in this long, they're not shown (s): stalled, or gone */
const STALE = 4;
const KEEP = 24;
/** poses further apart than this (s) aren't eased between: they stood still, till just before the second */
const PAUSE = 0.3;
/** nor any that are further apart than anyone goes in that time (m/s, and that much to spare) */
const FASTEST = 140;

/** Somebody's last few poses, and them as they were a moment ago.

    When each was is by their clock, not by when it got here: the wire holds
    one up and hurries the next along, and legs timed by that would stutter.
    How far their clock is from ours is as near as the quickest of them have
    had it (the rest were held up). */
export class Track {
  private readonly kept: Pose[] = [];
  private readonly spare: Pose[] = [];
  /** the round of their clock we're on, and ours less theirs */
  private round = 0;
  private off = Infinity;
  private heard = -Infinity;
  /** the last snowball seen leaving their hand */
  private lastThrow = -1;

  /** One's come, at `now` (our clock); false if it makes no sense */
  hear(text: string, now: number): boolean {
    const p = this.spare.pop() ?? newPose();
    if (!readPose(text, p)) {
      this.spare.push(p);
      return false;
    }
    const last = this.kept[this.kept.length - 1];
    if (last) {
      const was = (last.at * 1000) % ROUND;
      const ms = p.at * 1000;
      if (ms < was - ROUND / 2) this.round++;
      p.at += (this.round * ROUND) / 1000;
      // (quiet for longer than a round of it, or out of order: start again)
      if (p.at <= last.at || now - this.heard > ROUND / 2000) {
        this.clear();
        p.at = ms / 1000;
      }
    }
    // (theirs may run a hair fast or slow of ours: let it come back up, very slowly)
    this.off = Math.min(this.off + (now - this.heard < 5 ? (now - this.heard) * 0.004 : 0), now - p.at);
    this.heard = now;
    this.kept.push(p);
    if (this.kept.length > KEEP) this.spare.push(this.kept.shift()!);
    return true;
  }
  private clear() {
    this.spare.push(...this.kept.splice(0));
    this.round = 0;
    this.off = Infinity;
  }

  /** the latest of them, if there's one (for where they are, near enough) */
  get latest(): Pose | null {
    return this.kept[this.kept.length - 1] ?? null;
  }

  /** Them as they were DELAY ago, into `out`; false if they're not to be shown
      (`away`: they've said there'll be nothing from them for a while, so what there was still holds) */
  play(now: number, out: Pose, away = false): boolean {
    const k = this.kept;
    const n = k.length;
    if (!n || (!away && now - this.heard > STALE)) return false;
    const t = now - this.off - DELAY;
    let i = n - 1;
    while (i > 0 && k[i - 1].at > t) i--;
    const b = k[i];
    if (i === 0 || b.at <= t) {
      copy(b, out);
      return true;
    }
    const a = k[i - 1];
    const gap = b.at - a.at;
    let f = (t - a.at) / gap;
    const far = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (b.flags & HAS.jump || far > 3 + FASTEST * gap) {
      // (somewhere else at once: there, when it's time)
      copy(a, out);
      return true;
    }
    if (gap > PAUSE) f = Math.max(0, 1 - (b.at - t) / 0.12);
    // the ones either side of those, for which way everything was going
    const before = i > 1 && a.at - k[i - 2].at < PAUSE && !(a.flags & HAS.jump) && gap <= PAUSE ? k[i - 2] : null;
    const after = i < n - 1 && k[i + 1].at - b.at < PAUSE && !(k[i + 1].flags & HAS.jump) && gap <= PAUSE ? k[i + 1] : null;
    between(before, a, b, after, f, out);
    return true;
  }

  /** The snowball that's just left their hand, if one has (once each) */
  threw(p: Pose): boolean {
    if (!(p.flags & HAS.thrown) || p.thrown.n === this.lastThrow) return false;
    this.lastThrow = p.thrown.n;
    return true;
  }
}

function copy(p: Pose, out: Pose) {
  between(null, p, p, null, 0, out);
  Object.assign(out.thrown, p.thrown);
}

/** The weights of four in a row for a smooth line through the middle two, `f` of the way from one to the other */
const W = [0, 0, 0, 0];
function weigh(before: Pose | null, a: Pose, b: Pose, after: Pose | null, f: number) {
  const f2 = f * f;
  const f3 = f2 * f;
  const h = b.at - a.at || 1;
  // (Hermite: each end's slope from its neighbours, or straight to the other)
  const s0 = f3 - 2 * f2 + f;
  const s1 = f3 - f2;
  W[0] = W[3] = 0;
  W[1] = 2 * f3 - 3 * f2 + 1;
  W[2] = -2 * f3 + 3 * f2;
  if (before) {
    const k = (s0 * h) / (b.at - before.at);
    W[0] -= k;
    W[2] += k;
  } else {
    W[1] -= s0;
    W[2] += s0;
  }
  if (after) {
    const k = (s1 * h) / (after.at - a.at);
    W[1] -= k;
    W[3] += k;
  } else {
    W[1] -= s1;
    W[2] += s1;
  }
}
const mixed = (z: number, a: number, b: number, c: number) => W[0] * z + W[1] * a + W[2] * b + W[3] * c;
/** (turns, each the same way round as the second: the two ways of writing one are the same turn) */
function turns(z: Float32Array | null, a: Float32Array, b: Float32Array, c: Float32Array | null, i: number, out: Float32Array) {
  const same = (q: Float32Array | null) => (q && q[i] * a[i] + q[i + 1] * a[i + 1] + q[i + 2] * a[i + 2] + q[i + 3] * a[i + 3] < 0 ? -1 : 1);
  const [sz, sb] = [same(z), same(b)];
  // (and the last, as the third: they may be a long way round from the second)
  const sc = c ? (c[i] * b[i] + c[i + 1] * b[i + 1] + c[i + 2] * b[i + 2] + c[i + 3] * b[i + 3] < 0 ? -sb : sb) : 1;
  let l = 0;
  for (let k = i; k < i + 4; k++) {
    const v = W[0] * sz * (z ? z[k] : 0) + W[1] * a[k] + W[2] * sb * b[k] + W[3] * sc * (c ? c[k] : 0);
    out[k] = v;
    l += v * v;
  }
  l = Math.sqrt(l) || 1;
  for (let k = i; k < i + 4; k++) out[k] /= l;
}

function between(z: Pose | null, a: Pose, b: Pose, c: Pose | null, f: number, out: Pose) {
  weigh(z, a, b, c, f);
  const at = f < 0.5 ? a : b;
  out.at = a.at + (b.at - a.at) * f;
  out.flags = at.flags;
  const [Z, C] = [z ?? a, c ?? b];
  out.x = mixed(Z.x, a.x, b.x, C.x);
  out.y = mixed(Z.y, a.y, b.y, C.y);
  out.z = mixed(Z.z, a.z, b.z, C.z);
  for (let k = 0; k < 3; k++) out.body[k] = mixed(Z.body[k], a.body[k], b.body[k], C.body[k]);
  turns(z?.q ?? null, a.q, b.q, c?.q ?? null, 0, out.q);
  for (let j = 0; j < JOINT_COUNT; j++) turns(z?.joints ?? null, a.joints, b.joints, c?.joints ?? null, j * 4, out.joints);
  out.wrists[0] = a.wrists[0] + (b.wrists[0] - a.wrists[0]) * f;
  out.wrists[1] = a.wrists[1] + (b.wrists[1] - a.wrists[1]) * f;
  out.open = a.open + (b.open - a.open) * f;
  out.boost = a.boost + (b.boost - a.boost) * f;
  out.thrust = a.thrust + (b.thrust - a.thrust) * f;
  if (at.flags & HAS.thrown) Object.assign(out.thrown, at.thrown);
  // what they're on, and playing with: only between two that both have it, and the same
  if (at.flags & HAS.ride) {
    const both = a.flags & b.flags & HAS.ride && a.ride.kind === b.ride.kind;
    const has = (p: Pose | null) => (p && p.flags & HAS.ride && p.ride.kind === at.ride.kind ? p : null);
    const [z2, c2] = [has(z), has(c)];
    if (both) weigh(z2, a, b, c2, f);
    else weigh(null, at, at, null, 0);
    const [p, q] = both ? [a.ride, b.ride] : [at.ride, at.ride];
    const [P, Q] = both ? [(z2 ?? a).ride, (c2 ?? b).ride] : [at.ride, at.ride];
    const r = out.ride;
    r.kind = at.ride.kind;
    r.flags = at.ride.flags;
    r.drift = at.ride.drift;
    r.tier = at.ride.tier;
    r.boostTier = at.ride.boostTier;
    r.x = mixed(P.x, p.x, q.x, Q.x);
    r.y = mixed(P.y, p.y, q.y, Q.y);
    r.z = mixed(P.z, p.z, q.z, Q.z);
    turns(both && z2 ? P.q : null, p.q, q.q, both && c2 ? Q.q : null, 0, r.q);
    r.steer = p.steer + (q.steer - p.steer) * f;
    r.speed = p.speed + (q.speed - p.speed) * f;
    r.squat = p.squat + (q.squat - p.squat) * f;
    r.roll = p.roll + (q.roll - p.roll) * f;
    r.doors[0] = p.doors[0] + (q.doors[0] - p.doors[0]) * f;
    r.doors[1] = p.doors[1] + (q.doors[1] - p.doors[1]) * f;
    for (let k = 0; k < 3; k++) r.deck[k] = mixed(P.deck[k], p.deck[k], q.deck[k], Q.deck[k]);
    turns(both && z2 ? P.deckQ : null, p.deckQ, q.deckQ, both && c2 ? Q.deckQ : null, 0, r.deckQ);
  }
  if (at.flags & HAS.ball) {
    const both = a.flags & b.flags & HAS.ball && a.ball.kind === b.ball.kind;
    const [p, q] = both ? [a.ball, b.ball] : [at.ball, at.ball];
    out.ball.kind = at.ball.kind;
    // (straight: a bounce is a corner, and a curve through it would go through the floor)
    out.ball.x = p.x + (q.x - p.x) * f;
    out.ball.y = p.y + (q.y - p.y) * f;
    out.ball.z = p.z + (q.z - p.z) * f;
  }
}
