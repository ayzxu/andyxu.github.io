/* contestShow — where the cameras are at the dunk contest. Low over the
   floor from the side for the run, coming in and under as they go up, so
   the rim, the dunker and whatever they're clearing are all in it; from
   under the basket as they come down; the judges' table for the cards; and
   the good ones again, slowly, from beside the rim, from the floor, and
   through the glass.

   Each is a place, something to look at and an angle of view, in the hall's
   frame (contestDunk.ts: s across, y up, d out from under the rim), or for
   a dunk in the run's own: `u` out from the rim along it, `v` to the side
   (+ to the dunker's right as they come in). Plain numbers. */

export type View = 'sweep' | 'face' | 'pick' | 'go' | 'down' | 'after' | 'judges' | 'table' | 'cup' | 'again side' | 'again floor' | 'again glass' | 'again front';
export type Shot = { at: [number, number, number]; look: [number, number, number]; fov: number };
export type Scene = {
  view: View;
  /** seconds it's been up */
  t: number;
  /** the window's width over its height */
  aspect: number;
  /** the way the run comes in: radians round from straight out */
  angle: number;
  /** whoever it's on: across, up, out; which way they face (s, d); and the ball */
  who: [number, number, number];
  way: [number, number];
  ball: [number, number, number];
  /** how far into the run (0 … 1 at the mark), and into the air (0 … 1 as it goes down; past it after) */
  run: number;
  up: number;
  /** how far out they go up from (m) */
  mark: number;
  /** what's being jumped: how far to either side of the run it reaches (m) */
  broad: number;
  /** and how high it is */
  high: number;
  /** where whoever's just been stops, after, and which way they look (s, d) */
  spot: [number, number];
  out: [number, number];
};

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (k: number) => {
  const u = clamp(k, 0, 1);
  return u * u * (3 - 2 * u);
};
const wide = (half: number, far: number, aspect: number) => (2 * Math.atan(half / (far * aspect)) * 180) / Math.PI;

/** Where the judges sit: across, and the first one's and how far apart, out (m) */
export const TABLE = { s: 8.3, from: 1.9, gap: 1.18 };
/** and where whoever isn't dunking stands */
export const BENCH = { s: -8.4, from: 2.6, gap: 1.25 };

export function shotOn(c: Scene): Shot {
  const aspect = c.aspect > 0.2 ? c.aspect : 1.6;
  /** 0 in a window that's wider than it's high … 1 in a phone's held up */
  const tall = clamp((1.25 - aspect) / 0.7, 0, 1);
  const room = lerp(1, 1.5, tall);
  const [ws, wy, wd] = c.who;
  const [sin, cos] = [Math.sin(c.angle), Math.cos(c.angle)];
  /** the run's own frame to the hall's */
  const on = (u: number, v: number, y: number): [number, number, number] => [sin * u + cos * v, y, cos * u - sin * v];
  /** how far out along the run they are */
  const u = ws * sin + wd * cos;
  /** over their shoulder: the rim, and what's in the way of it */
  const shoulder = (k: number): Shot =>
    // (what there is to choose is down the left of a wide window: all this to the right of it. In a tall one it's along the bottom)
    ({ at: on(u + 3.5 * room, lerp(-1.9, -1.4, tall) + k, 1.95 + 0.5 * tall), look: on(u * 0.3, lerp(-1.55, 0.2, tall), lerp(1.75, 1.0, tall)), fov: lerp(43, 58, tall) });
  switch (c.view) {
    case 'sweep': {
      // down out of the lights, round over the crowd to the basket
      const k = ease(c.t / 5.2);
      const a = lerp(-0.75, 0.22, k);
      const r = lerp(21, 9.5, k);
      return { at: [Math.sin(a) * r, lerp(11.5, 2.1, k), Math.cos(a) * r], look: [0, lerp(1.5, 3.1, k), lerp(2, 0, k)], fov: lerp(54, 40, k) * lerp(1, 1.3, tall) };
    }
    case 'face': {
      const [fs, fd] = c.way;
      const far = (2.5 - 0.1 * c.t) * room;
      return { at: [ws + fs * far + fd * 0.75, 1.18, wd + fd * far - fs * 0.75], look: [ws, 1.32, wd], fov: 33 };
    }
    case 'pick':
      return shoulder(0.12 * Math.sin(c.t * 0.5));
    case 'go': {
      // off with them, from over their shoulder: close in behind and to the side, the rim up ahead; out wide as
      // they get to it, and there it stays, low, looking up at them going past it and in
      const near = ease((u - c.mark - 0.2) / 5.2);
      const air = ease(c.up / 0.8);
      const back = lerp(0.35 + c.mark * 0.42, u + 1.75, near);
      // (and never with a car right in front of it)
      const wall = c.broad > 1.5 ? c.high : 0;
      const side = Math.max(lerp(lerp(4.3, 3.9, air), 2.35, near), (c.broad + 2.5 + Math.max(0, wall - 1.3) * 1.6) * (1 - near * 0.75)) * lerp(1, 1.2, tall);
      // (nor behind it: over the top of one that's as high as it is)
      const at = on(back, -side, Math.max(lerp(lerp(1.2, 1.45, near), 1.05, air), (wall > 1.3 ? wall + 0.25 : 0) * (1 - near)));
      // (them, and enough of what's ahead of them to see it coming)
      const ahead = lerp(0.3, 0.13, near);
      const look = on(lerp(u, 0.3, lerp(ahead, 0.55, air)), lerp(0, 0.1, near), lerp(lerp(1.7, 1.45, near), 1.35 + wy * 0.72, air));
      const far = Math.hypot(back - u, side);
      const fov = clamp(wide(lerp(2.5, 2.05, near), far, Math.min(aspect, 1.7)) + lerp(10, 4, air), 40, 64) * lerp(1, 1.12, tall);
      const go: Shot = { at, look, fov };
      // (one move out of the last shot into this)
      const k = ease(c.t / 0.8);
      if (k >= 1) return go;
      const was = shoulder(0);
      const mixed = (p: Shot['at'], q: Shot['at']): Shot['at'] => [lerp(p[0], q[0], k), lerp(p[1], q[1], k), lerp(p[2], q[2], k)];
      return { at: mixed(was.at, go.at), look: mixed(was.look, go.look), fov: lerp(was.fov, go.fov, k) };
    }
    case 'down': {
      // from under the basket and out to the side: the slam, the hang, and them coming down
      const k = ease(c.t / 1.2);
      return { at: on(lerp(-0.9, -0.5, k), lerp(-3.3, -3.7, k) * room, lerp(1.25, 1.5, k)), look: on(0.45, 0.1, lerp(2.7, clamp(wy + 1.15, 1.25, 2.7), 0.85)), fov: 52 };
    }
    case 'after': {
      // where they're going to stop and look up: they come round and walk into it
      const [fs, fd] = c.out;
      const [ss, sd] = c.spot;
      const far = (3.7 - 0.16 * Math.min(4, c.t)) * room;
      const k = ease(c.t / 1.7);
      // (this side of the judges' table)
      return { at: [clamp(ss + fs * far - fd * 0.8, -7, 6.9), 1.1, sd + fd * far + fs * 0.8], look: [lerp(ws, ss, 0.25), lerp(1.12, 1.28, k) + wy * 0.6, lerp(wd, sd, 0.25)], fov: lerp(46, 38, k) };
    }
    case 'judges': {
      const mid = TABLE.from + TABLE.gap * 2;
      const back = lerp(6.0, 9.0, tall);
      const at: Shot['at'] = [TABLE.s - back, 1.62, mid + 1.1 - 0.16 * c.t];
      return { at, look: [TABLE.s, 1.12, mid], fov: clamp(wide(TABLE.gap * 2 + 0.8, back, aspect), 22, 62) };
    }
    case 'table': {
      const a = -0.55 + 0.05 * c.t;
      return { at: [Math.sin(a) * 15.5, 7.4 - 0.12 * c.t, Math.cos(a) * 15.5], look: [0.6, 2.2, 1.5], fov: lerp(44, 58, tall) };
    }
    case 'cup': {
      const a = Math.atan2(c.way[0], c.way[1]) + 0.5 * Math.sin(c.t * 0.3);
      const far = 4.1 * room;
      return { at: [ws + Math.sin(a) * far, 0.85, wd + Math.cos(a) * far], look: [ws, 1.4 - 0.2 * tall, wd], fov: 44 };
    }
    case 'again side': {
      // alongside them, up by the rim, going in with them
      const m = lerp(u, 0.55, 0.45);
      return { at: on(m + 0.5, -4.1 * room, lerp(1.9, 2.75, ease(c.up))), look: on(m, 0, clamp(wy + 1.2, 1.3, 2.75)), fov: 44 };
    }
    case 'again floor': {
      // sat on the baseline with the photographers
      return { at: on(-1.7, 3.5 * room, 0.62), look: on(lerp(u, 0.35, 0.5), 0, clamp(wy + 0.85, 1.1, 2.35)), fov: lerp(50, 44, ease(c.up)) };
    }
    case 'again glass':
      // over the top of the board, looking down their throat
      return { at: on(-0.85, -0.95, 5.15), look: on(clamp(u * 0.6, 0.45, 2.4), 0, clamp(wy + 1.2, 1.5, 2.5)), fov: 54 * lerp(1, 1.15, tall) };
    case 'again front':
      // from the end line, low, up at them coming over it (to the side of the basket's own legs, which are in the middle)
      return { at: on(-1.15, -2.7 * room, Math.max(0.8, c.high * 0.62)), look: on(clamp(u * 0.62, 0.3, 2.6), 0, clamp(wy + 1.05, 1.2, 2.6)), fov: lerp(56, 48, ease(c.up)) };
  }
}
