/* softBall — a ball that changes hands without jumping. A game says where its
   ball is, frame by frame, and that's a plain fact: one frame it's flying,
   the next it's in somebody's hands. Drawn so, it's in one place and then
   another, and turns on the spot. This is where it's drawn instead: still
   going the way it was, and brought round, in a few hundredths of a second,
   to where it is.

   Plain numbers, nothing allocated a frame. (The volleyball, the basketball.) */

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** How quickly a ball that's struck is off again (per second), and the furthest it gives on the way (m) */
export type GiveOf = readonly [quick: number, most: number];

/** One pair of hands to another (picked up, tossed, dropped): how quickly it's all theirs (per second), and the most of its speed it's carried on at (m/s) */
const OVER = 17;
const FLUNG = 9;
/** the fastest it goes on into them at (m/s) */
const CARRIED = 14;
/** and the fastest it crosses to them (m/s) */
const FASTEST = 24;

/**
 * Where the ball's drawn: where it is, and as far off that as it still has
 * to go from how it was going before (a critically damped spring, so it's
 * neither jerked nor bounced about).
 */
export class SoftBall {
  /** how far off (m), and how fast that's changing */
  private readonly o = [0, 0, 0];
  private readonly v = [0, 0, 0];
  private quick = OVER;
  private over = OVER;
  private flung = FLUNG;
  /** where it was drawn, and how fast that was going */
  private readonly was = [0, 0, 0];
  private readonly going = [0, 0, 0];
  /** and where it was, whoever's it is */
  private readonly own = [0, 0, 0];
  private live = false;
  private handed = false;
  /** (and how fast that's going isn't known till the frame after) */
  private meeting = false;
  private still = false;
  /** (and it's a moment before whoever it's going to has it: how long since it was said, s) */
  private since = 9;

  /** Nothing drawn yet: it starts where it is */
  reset() {
    this.live = this.handed = this.meeting = this.still = false;
    this.o.fill(0);
    this.v.fill(0);
    this.going.fill(0);
  }

  /** It's somebody else's from this frame, wherever that puts it: eased over, still going as it was
      (this quickly, per second; and at no more than `flung`, m/s, against how they're going: taken softly) */
  hand(quick = OVER, flung = FLUNG) {
    this.handed = true;
    this.over = quick;
    this.flung = flung;
    this.still = false;
    this.since = 0;
  }

  /** It's struck, where it is: `d` how much its speed's just been changed by (m/s, old less new) */
  struck(dx: number, dy: number, dz: number, [quick, most]: GiveOf) {
    if (!this.live) return;
    this.meeting = false;
    this.v[0] += dx;
    this.v[1] += dy;
    this.v[2] += dz;
    // (sent off at v, a spring this quick's furthest out at v / (e × quick))
    this.quick = Math.max(quick, Math.hypot(this.v[0], this.v[1], this.v[2]) / (Math.E * most));
    // (and this frame's the moment itself: it's right there, in the hands)
    this.still = true;
  }

  /** The ball where it is, `b`, moved to where it's drawn (`y`: just as high as this, eased only along the ground) */
  draw(b: { x: number; y: number; z: number }, dt: number, y = NaN) {
    const { o, v, was, going, own } = this;
    now[0] = b.x;
    now[1] = b.y;
    now[2] = b.z;
    this.since += dt;
    if (this.live && !this.handed && this.since < 0.12 && Math.hypot(now[0] - own[0], now[1] - own[1], now[2] - own[2]) > 0.08 + 12 * dt) {
      // (once: hands that go on moving with it aren't another pair)
      this.handed = true;
      this.since = 9;
    }
    if (this.meeting && !this.handed && dt > 0) {
      // (still going as it was, against how it's being taken)
      this.meeting = false;
      for (let i = 0; i < 3; i++) v[i] = clamp(going[i] - (now[i] - own[i]) / dt, -this.flung, this.flung);
    }
    if (!this.live) {
      this.live = true;
      this.handed = this.still = false;
      going.fill(0);
    } else if (this.handed) {
      this.handed = false;
      this.meeting = true;
      // (one still being hurried to the last pair of hands isn't flung on at that)
      const k = Math.min(1, CARRIED / Math.max(1e-3, Math.hypot(going[0], going[1], going[2])));
      for (let i = 0; i < 3; i++) {
        going[i] *= k;
        o[i] = was[i] + going[i] * dt - now[i];
        v[i] = 0;
      }
      // (a long way off, it's thrown, not shot: a spring from rest is quickest at the way there is to go × quick / e)
      this.quick = Math.min(this.over, (FASTEST * Math.E) / Math.max(1e-3, this.off));
    } else if (this.still) this.still = false;
    else if (dt > 0) {
      const e = Math.exp(-this.quick * dt);
      for (let i = 0; i < 3; i++) {
        const j = v[i] + this.quick * o[i];
        o[i] = (o[i] + j * dt) * e;
        v[i] = (v[i] - j * this.quick * dt) * e;
      }
    }
    own[0] = now[0];
    own[1] = now[1];
    own[2] = now[2];
    if (y === y) {
      o[1] = y - now[1];
      v[1] = 0;
    }
    b.x += o[0];
    b.y += o[1];
    b.z += o[2];
    if (dt > 0) {
      going[0] = (b.x - was[0]) / dt;
      going[1] = (b.y - was[1]) / dt;
      going[2] = (b.z - was[2]) / dt;
    }
    was[0] = b.x;
    was[1] = b.y;
    was[2] = b.z;
  }

  /** Where it is turns out to be somewhere else, this same frame: `b`, moved to where it's drawn */
  settle(b: { x: number; y: number; z: number }) {
    this.own[0] = b.x;
    this.own[1] = b.y;
    this.own[2] = b.z;
    b.x += this.o[0];
    b.y += this.o[1];
    b.z += this.o[2];
    this.was[0] = b.x;
    this.was[1] = b.y;
    this.was[2] = b.z;
  }

  /** How high it was drawn (m), and how fast it was going up (m/s) */
  get height(): number {
    return this.was[1];
  }
  get rising(): number {
    return this.going[1];
  }

  /** How far that is from (x, y, z) (m) */
  from(x: number, y: number, z: number): number {
    return Math.hypot(x - this.was[0], y - this.was[1], z - this.was[2]);
  }

  /** How far off where it is it's drawn (m) */
  get off(): number {
    return Math.hypot(this.o[0], this.o[1], this.o[2]);
  }
}

const now = [0, 0, 0];

/** The least a ball picked up out of a bounce goes at (m/s), and how high off the floor (its middle) your hands can get to it as it is (m) */
const SCOOPS = 9;
const PICKED = 0.22;

/**
 * A dribble picked up. Whenever it's asked for, the ball's somewhere in its
 * bounce, and nobody plucks it off the floor: a low one finishes going down,
 * comes back up, and that's when it's in the hands. How high it is, till then.
 */
export class Scoop {
  on = false;
  private y = 0;
  private v = 0;
  private top = 0;

  /** From `y`, going up at `vy`: up to `top` in no more than `within` seconds */
  start(y: number, vy: number, floor: number, top: number, within: number) {
    this.on = y < Math.min(top - 0.08, floor + PICKED);
    if (!this.on) return;
    this.y = Math.max(y, floor);
    this.top = top;
    const up = vy > 0;
    const far = (up ? 0 : this.y - floor) + top - (up ? this.y : floor);
    this.v = Math.max(SCOOPS, far / within) * (up ? 1 : -1);
  }

  /** (`top` goes up with whoever's going up with it) */
  step(dt: number, floor: number, top: number): number {
    this.y += this.v * dt + (this.v > 0 ? Math.max(0, top - this.top) : 0);
    this.top = top;
    if (this.y < floor) {
      this.y = 2 * floor - this.y;
      this.v = Math.abs(this.v);
    }
    if (this.v > 0 && this.y >= top) this.on = false;
    return this.y;
  }
}
