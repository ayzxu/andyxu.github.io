/* dribble — the ball in your hands in the 2-on-2, put where your hands
   are. The scene poses your arms (runner.ts poseArena) and says where the
   palms ended up (arena.hands); this puts the ball there: between them
   held in both, on top of one held in one (a tomahawk, a windmill, a shot
   on its way out), or bounced along under one. A crossover takes it low
   across in front from one hand to the other in a single bounce. How it's
   had is said too (`dribbleState.how`), for yourBall.ts to put the hands on
   it where it's drawn. Before the scene has drawn you (and in the tests,
   with no scene) it falls back to the old fixed spots. */

import { arena } from './arena';
import { armsAt, byRim, slamAt } from './dunks';
import { floorAt } from './world';
import { sfx } from './sfx';
import { turnHeld, type Ball } from './ballPhysics';
import { Scoop, SoftBall } from './softBall';

export type Holder = { x: number; y: number; z: number; vx: number; vz: number; facing: number; airborne: boolean };

/** How you have it: in both hands (at the chest, or up to shoot), in one, bounced,
    on its way across to the other hand, or against the hip up in the air with it */
export type Had = 'both' | 'shot' | 'left' | 'right' | 'bounce' | 'cross' | 'hip';

/** The dribble's own clock: the bounce's phase, and where a crossover's
    from-hand was (from you). How you had the ball when it was last put in your hands, how
    high the bounce goes (the ball's middle at the top of it) and the floor's
    under it; and whether that's been done already this frame */
export const dribbleState = { phase: Math.PI / 2, from: [0, 0, 0] as [number, number, number], how: 'both' as Had, top: 1, floor: 0, done: false, /** and it's been eased to where it's drawn */ eased: false };

/** The game's ball as it's drawn: brought round, not put, from one pair of hands to the next (softBall.ts) */
export const softHeld = new SoftBall();
/** and picked up out of a bounce, whoever's it is */
export const scoop = new Scoop();

/** One bounce of a crossover, seconds */
const CROSS = 0.3;

/** Where the ball is held in the hands for a pose: in both, in one, or
    bounced (null) */
export function gripOf(): 'both' | 'left' | 'right' | null {
  switch (arena.pose) {
    case 'ballUp':
    case 'hold':
    case 'catch':
    case 'lob':
    case 'pass':
      return 'both';
    // (a shot still on its way out: up on the shooting hand)
    case 'release':
      return 'right';
    case 'dunk': {
      const f = arena.flight;
      return armsAt(arena.dunk, f && !f.hang ? f.t / f.T : 1).ball;
    }
    default:
      return null;
  }
}

/** Start a crossover to the other hand, for you at (x, z) */
export function crossOver(x: number, z: number) {
  if (arena.cross >= 0) return;
  const h = arena.hands[arena.hand === 1 ? 1 : 0];
  // (kept from where you are, so it goes with you)
  dribbleState.from = [h[0] - x, h[1], h[2] - z];
  arena.hand = arena.hand === 1 ? -1 : 1;
  arena.cross = 0;
}

export function placeHeldBall(b: Ball, s: Holder, dt: number) {
  // (by yourBall.ts, as you were posed: once a frame)
  if (dribbleState.done) {
    dribbleState.done = false;
    return;
  }
  const bounced = place(b, s, dt);
  turnHeld(b, dt, bounced, -Math.sin(s.facing), -Math.cos(s.facing), Math.hypot(s.vx, s.vz));
}

/** (true: it's being bounced, not held) */
function place(b: Ball, s: Holder, dt: number): boolean {
  const fx = -Math.sin(s.facing);
  const fz = -Math.cos(s.facing);
  // (handsAt −1: not drawn at all, however early in the page's life it is)
  const fresh = arena.handsAt >= 0 && performance.now() - arena.handsAt < 250;
  const grip = gripOf();
  // (on its way to the rim in a dunk)
  const f = arena.flight;
  const going = f?.dunk && !f.hang ? { ...f.dunk, at: slamAt(Math.min(1, f.t / f.T)) } : null;
  const [hl, hr] = arena.hands;
  const [al, ar] = arena.arms;
  /** against a palm: out along the forearm from it, clear of the fingers */
  const off = b.r * 0.92;
  b.vx = s.vx;
  b.vz = s.vz;
  b.vy = 0;
  if (grip) {
    dribbleState.how = grip === 'both' && arena.pose === 'ballUp' ? 'shot' : grip;
    if (!fresh) {
      // (no hands drawn yet) over the head going up, at the chest otherwise
      const up = arena.pose === 'ballUp' || arena.pose === 'dunk';
      b.x = s.x + fx * (up ? 0.12 : 0.38);
      b.z = s.z + fz * (up ? 0.12 : 0.38);
      b.y = s.y + (up ? 2.32 : 1.12);
      if (going) {
        const p = byRim(going.rim, going.ax, going.az, going.at.ball);
        b.x += (p[0] - b.x) * going.at.w;
        b.y += (p[1] - b.y) * going.at.w;
        b.z += (p[2] - b.z) * going.at.w;
      }
      return false;
    }
    if (grip === 'both') {
      // between the palms, a little out in front of them
      b.x = (hl[0] + hr[0]) / 2 + fx * 0.06;
      b.y = (hl[1] + hr[1]) / 2;
      b.z = (hl[2] + hr[2]) / 2 + fz * 0.06;
    } else {
      // palmed: on the end of the arm, the way it points
      const h = grip === 'left' ? hl : hr;
      const a = grip === 'left' ? al : ar;
      b.x = h[0] + a[0] * off;
      b.y = h[1] + a[1] * off;
      b.z = h[2] + a[2] * off;
    }
    // (over the rim in a dunk: the hand's on top of it, not behind)
    if (going && going.at.over > 0) {
      const { ball, palm, over } = going.at;
      const h = grip === 'both' ? [(hl[0] + hr[0]) / 2, (hl[1] + hr[1]) / 2 + 0.06, (hl[2] + hr[2]) / 2] : grip === 'left' ? hl : hr;
      const out = ball[0] - palm[0];
      b.x += (h[0] + going.ax * out - b.x) * over;
      b.y += (h[1] + ball[1] - palm[1] - b.y) * over;
      b.z += (h[2] + going.az * out - b.z) * over;
    }
    return false;
  }

  /* bounced along, in step with how fast you go */
  // (from the top of a bounce, up in the hand, whenever it's begun)
  const was = dribbleState.how;
  if (was !== 'bounce' && was !== 'cross') dribbleState.phase = Math.PI / 2;
  dribbleState.how = s.airborne ? 'hip' : arena.cross >= 0 ? 'cross' : 'bounce';
  const sp = Math.hypot(s.vx, s.vz);
  if (!fresh) {
    const bounced = sp > 0.6 && !s.airborne;
    if (bounced) {
      const before = Math.sin(dribbleState.phase);
      dribbleState.phase += dt * (5 + sp * 0.45);
      const k = Math.abs(Math.sin(dribbleState.phase));
      const x = s.x + fx * 0.55 - fz * 0.22;
      const z = s.z + fz * 0.55 + fx * 0.22;
      b.x = x;
      b.z = z;
      b.y = floorAt(x, z, s.y + 0.5).y + b.r + k * 0.85;
      if (Math.sign(before) !== Math.sign(Math.sin(dribbleState.phase))) sfx('hoopsBounce', x, b.y, z, 0.45);
    } else {
      b.x = s.x + fx * 0.38;
      b.z = s.z + fz * 0.38;
      b.y = s.y + 1.12;
    }
    return bounced;
  }
  const floorY = (x: number, z: number) => floorAt(x, z, s.y + 0.5).y;
  if (s.airborne) {
    // up in the air with it (a jump, a stumble): held to the hip
    const h = arena.hand === 1 ? hr : hl;
    const a = arena.hand === 1 ? ar : al;
    b.x = h[0] + a[0] * off;
    b.y = h[1] + a[1] * off;
    b.z = h[2] + a[2] * off;
    return false;
  }
  if (arena.cross >= 0) {
    // low across in front, one bounce, hand to hand
    const before = arena.cross;
    arena.cross = Math.min(1, arena.cross + dt / CROSS);
    const u = arena.cross;
    const to = arena.hand === 1 ? hr : hl;
    const from = dribbleState.from;
    const x = s.x + from[0] + (to[0] - s.x - from[0]) * u;
    const z = s.z + from[2] + (to[2] - s.z - from[2]) * u;
    const top = Math.min(from[1], to[1]) - b.r;
    const fl = floorY(x, z) + b.r;
    b.x = x;
    b.z = z;
    b.y = fl + Math.abs(Math.cos(Math.PI * u)) * Math.max(0, top - fl);
    arena.bounce = Math.abs(Math.cos(Math.PI * u));
    dribbleState.top = Math.max(fl, top);
    dribbleState.floor = fl;
    if (before < 0.5 && u >= 0.5) sfx('hoopsBounce', x, b.y, z, 0.5);
    if (u >= 1) {
      arena.cross = -1;
      dribbleState.phase = Math.PI / 2;
    }
    return true;
  }
  const before = Math.sin(dribbleState.phase);
  // a quick low pound standing still, a longer one on the run
  dribbleState.phase += dt * (sp > 0.6 ? 5 + sp * 0.45 : 6.2);
  const k = Math.abs(Math.sin(dribbleState.phase));
  arena.bounce = k;
  const h = arena.hand === 1 ? hr : hl;
  const a = arena.hand === 1 ? ar : al;
  // under the fingers (out along the forearm from the palm, not through
  // the hand), carried forward a touch on the run so it's out in front
  const lead = Math.min(0.18, sp * 0.025);
  const x = h[0] + a[0] * off + fx * lead;
  const z = h[2] + a[2] * off + fz * lead;
  const fl = floorY(x, z) + b.r;
  const top = h[1] + Math.min(0, a[1]) * off - b.r * 0.15;
  b.x = x;
  b.z = z;
  b.y = fl + k * Math.max(0, top - fl);
  dribbleState.top = Math.max(fl, top);
  dribbleState.floor = fl;
  if (Math.sign(before) !== Math.sign(Math.sin(dribbleState.phase))) sfx('hoopsBounce', x, b.y, z, 0.45);
  return true;
}
