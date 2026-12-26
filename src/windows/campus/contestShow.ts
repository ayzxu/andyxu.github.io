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
  /** what's being jumped: how far to either side of the run it reaches (m) */
  broad: number;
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
    case 'pick': {
      // over their shoulder: the rim, and what's in the way of it
      const k = 0.12 * Math.sin(c.t * 0.5);
      // (what there is to choose is down the left of a wide window: all this to the right of it. In a tall one it's along the bottom)
      return { at: on(u + 3.5 * room, lerp(-1.9, -1.4, tall) + k, 1.95 + 0.5 * tall), look: on(u * 0.3, lerp(-1.55, 0.2, tall), lerp(1.75, 1.0, tall)), fov: lerp(43, 58, tall) };
    }
    case 'go': {
      // beside them as they come, holding them and the rim both; then in, and down, and looking up at it
      const air = ease(c.up / 0.55);
      const half = (Math.max(u, 1.2) + 2.1) / 2;
      // (and never with a car right in front of it)
      const side = Math.max(lerp(lerp(8.6, 6.6, c.run), 5.1, air), c.broad + 4.3) * lerp(1, 1.25, tall);
      const mid = Math.max(0.5, (u - 0.8) / 2);
      const at = on(mid + lerp(0.8, 0.5, air), -side, lerp(1.75, 1.5, Math.max(air, c.run * 0.5)));
      const fov = clamp(wide(half + 0.5, side, aspect), 30, 66);
      const up = clamp(2 * Math.atan(Math.tan((fov * Math.PI) / 360)) * (180 / Math.PI), 30, 66);
      return { at, look: on(mid, 0, lerp(1.6, lerp(1.8, 1.85 + wy * 0.26, air), Math.max(air, c.run * 0.4))), fov: lerp(up, Math.max(39, up * 0.96), air) };
    }
    case 'down': {
      // from under the basket and out to the side: the slam, the hang, and them coming down
      const k = ease(c.t / 1.2);
      return { at: on(lerp(-0.9, -0.5, k), lerp(-3.3, -3.7, k) * room, lerp(1.25, 1.5, k)), look: on(0.45, 0.1, lerp(2.7, clamp(wy + 1.15, 1.25, 2.7), 0.85)), fov: 52 };
    }
    case 'after': {
      const [fs, fd] = c.way;
      const far = (3.3 + 0.12 * c.t) * room;
      return { at: [ws + fs * far + fd * 1.1, 0.95, wd + fd * far - fs * 1.1], look: [ws, 1.22 + wy * 0.6, wd], fov: 40 };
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
      return { at: on(-1.7, -0.75, 4.35), look: on(clamp(u * 0.6, 0.35, 2.4), 0, clamp(wy + 1.2, 1.5, 2.6)), fov: 56 * lerp(1, 1.15, tall) };
    case 'again front':
      // straight on, low, under what's in the way
      return { at: on(-3.4 * room, 0.9, 1.05), look: on(clamp(u * 0.4, 0.2, 2), 0, clamp(wy + 1.1, 1.2, 2.5)), fov: 46 };
  }
}
