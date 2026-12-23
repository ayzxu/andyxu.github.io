/* penaltyShow — where the cameras are at a penalty shootout. It's filmed as
   a big night on television is: high over the ground to begin with, along
   the backs of the two teams arm in arm on halfway, then for every kick the
   taker's face and the keeper's, and the kick itself from low behind the
   ball with the goal filling the picture. After it, whoever's glad running
   at the camera or whoever isn't with their head in their hands, and the
   best of them again from behind the net.

   Each view is a place and something to look at in the goal's frame
   (goal.ts: s across to a kicker's right, y up, d out from the line), and
   an angle of view. penalty.ts says what's on; a new view is a cut. */

import { GOAL } from './pitches';

export type View =
  | 'sweep'
  | 'line'
  | 'you'
  | 'keeper'
  | 'taker'
  | 'you in goal'
  | 'kick'
  | 'goalie'
  | 'off you go'
  | 'off they go'
  | 'dejected'
  | 'saved it'
  | 'their keeper'
  | 'cup'
  | 'beaten'
  | 'again low'
  | 'again net'
  | 'again post';

export type Shot = { at: [number, number, number]; look: [number, number, number]; fov: number };

/** What the cameras need to know */
export type Scene = {
  view: View;
  /** seconds this view's been up */
  t: number;
  /** the window's width over its height */
  aspect: number;
  /** you, whoever's taking theirs, and the ball: across, up, out */
  you: [number, number, number];
  them: [number, number, number];
  ball: [number, number, number];
  /** the kick: 0 stood over it … 1 as it's struck, and seconds since */
  run: number;
  gone: number;
  /** which way whoever's celebrating is running (across, out) */
  way: [number, number];
  /** which side of the goal it went */
  side: 1 | -1;
  /** how far along the line their keeper is */
  keeper: number;
};

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (k: number) => {
  const u = clamp(k, 0, 1);
  return u * u * (3 - 2 * u);
};
/** the angle of view (degrees, up and down) that has `half` metres either side at `far` */
const wide = (half: number, far: number, aspect: number) => (2 * Math.atan(half / (far * aspect)) * 180) / Math.PI;

/** Behind the ball for a kick, as far as it takes to have the goal across
    half the picture (nearly all of it, in a tall window) and the taker's
    run in it too */
export const KICK_CAM = { back: 21.5, tall: 27.5, up: 1.95 };

export function shotOn(c: Scene): Shot {
  const aspect = c.aspect > 0.2 ? c.aspect : 1.6;
  /** 0 in a window that's wider than it's high … 1 in a phone's held up */
  const tall = clamp((1.3 - aspect) / 0.7, 0, 1);
  /** a portrait (someone's face and shoulders, or all of them) wants more room in a tall window */
  const room = lerp(1, 1.45, tall);
  const [ys, , yd] = c.you;
  switch (c.view) {
    case 'sweep': {
      // down over the ground from high at the back, the whole of it lit up
      const k = ease(c.t / 3.4);
      return { at: [lerp(-20, -9, k), lerp(15.5, 7.5, k), lerp(54, 44, k)], look: [lerp(3, 0, k), lerp(1.5, 2.6, k), 2], fov: lerp(48, 42, k) * lerp(1, 1.25, tall) };
    }
    case 'line': {
      // along behind the two teams, the goal and the crowd past them
      const k = c.t / 3;
      return { at: [lerp(-4.6, 2.6, k), 1.62, 37.4 + 2.5 * tall], look: [lerp(-2.4, 0.8, k), 1.35, 24], fov: 42 };
    }
    case 'you': {
      // low by the ball and off to the side, looking up at you
      const k = c.t;
      return { at: [ys + (1.9 - 0.14 * k) * room, 0.8, yd - 2.35 * room], look: [ys - 0.05, 1.3, yd], fov: 38 };
    }
    case 'taker': {
      const [s, , d] = c.them;
      const k = c.t;
      return { at: [s + (1.75 - 0.14 * k) * room, 0.84, d - 2.45 * room], look: [s - 0.05, 1.32, d], fov: 38 };
    }
    case 'keeper':
      return { at: [-0.9 + 0.3 * c.t, 1.0, 6.2 * room], look: [0, 1.16, 0.2], fov: 31 };
    case 'you in goal':
      return { at: [1.0 - 0.3 * c.t, 1.0, 6.2 * room], look: [ys * 0.7, 1.16, 0.2], fov: 31 };
    case 'kick': {
      // coming in after them as they run at it, then settling on the goal
      const go = ease(c.gone / 0.8);
      const far = lerp(KICK_CAM.back, KICK_CAM.tall, tall) - 1.5 * ease(c.run) - 1.2 * go;
      const half = GOAL.half / lerp(0.54, 0.84, tall);
      const at: Shot['at'] = [lerp(0.35, 0.6, c.run) * (1 - tall), lerp(KICK_CAM.up, 1.7, c.run) + 0.5 * tall, far];
      const s = clamp(c.ball[0], -4, 4);
      return {
        at,
        look: [lerp(-0.75 * (1 - tall), 0.02, c.run) + s * 0.3 * go, lerp(lerp(0.72, 0.85, c.run), 0.95 + 0.1 * clamp(c.ball[1], 0, 3), go), 0],
        fov: clamp(wide(half, KICK_CAM.back + 6 * tall - 0.8, aspect) * lerp(1, 0.94, go), 22, 62),
      };
    }
    case 'goalie': {
      // from well behind you, over your head, the stand there taken away:
      // on a long lens, so the taker and the ball are as big as they can be
      // with the whole goal still in it. Coming in a little as they run up
      const back = lerp(13.5, 19, tall) - 0.8 * ease(c.run);
      const across = clamp(c.ball[0], -4, 4) * ease(c.gone / 0.5);
      return {
        at: [ys * 0.3 - 0.35, lerp(4.15, 5, tall), -back],
        look: [ys * 0.3 + across * 0.18, lerp(1.6, 2.5, tall), 3],
        fov: clamp(wide(GOAL.half + 0.75, back, aspect), 20, 62),
      };
    }
    case 'off you go':
    case 'off they go': {
      // backing off in front of them, the goal and the stand behind
      const [s, u, d] = c.view === 'off you go' ? c.you : c.them;
      const [ws, wd] = c.way;
      const ahead = 3.3 * room;
      return { at: [s + ws * ahead + wd * 0.9, 0.92, d + wd * ahead - ws * 0.9], look: [s, 1.12 + Math.min(0, u) * 0.75 + Math.max(0, u) * 0.4, d], fov: 42 };
    }
    case 'dejected':
      // past your shoulder, the keeper having the time of their life in the goal behind
      return { at: [ys + 2.3 * room, 1.25, yd + 1.9 * room + 0.12 * c.t], look: [ys - 0.35, 1.32, yd - 0.6], fov: 40 };
    case 'their keeper':
      return { at: [c.keeper - c.side * 1.3, 0.8, 5.4 * room - 0.2 * c.t], look: [c.keeper, 0.95, 0.2], fov: 38 };
    case 'saved it':
      return { at: [ys * 0.55 - c.side * 1.1, 0.78, 5.1 * room - 0.25 * c.t], look: [ys, 1.02, 0.2], fov: 38 };
    case 'cup': {
      // round you and your side slowly, looking up at it held over your head
      const a = 0.42 * Math.sin(c.t * 0.32);
      const far = 4.7 * room;
      return { at: [ys + far * Math.sin(a), 0.8, yd + far * Math.cos(a)], look: [ys, 1.3 - 0.25 * tall, yd], fov: 44 };
    }
    case 'beaten': {
      const a = 0.35 + 0.12 * Math.sin(c.t * 0.3);
      const far = 4.6 * room;
      return { at: [ys + far * Math.sin(a), 0.9, yd + far * Math.cos(a)], look: [ys, 0.95 - 0.2 * tall, yd], fov: 42 };
    }
    case 'again low': {
      // from down by the ball, as it's struck and goes away from you
      const k = ease(c.gone / 0.5);
      return { at: [-2.5, 0.62, 12.5], look: [lerp(0.1, c.ball[0] * 0.75, k), lerp(0.75, 1.1, k), lerp(11.2, 1, k)], fov: lerp(50, 40, k) * lerp(1, 1.3, tall) };
    }
    case 'again net': {
      // in behind the net, the ball coming straight at you
      const s = clamp(c.ball[0], -3.1, 3.1);
      return { at: [c.side * 1.5, 0.95, -4.4], look: [s * 0.62, lerp(1.0, 0.85 + 0.3 * c.ball[1], 0.5), 2.5], fov: 54 * lerp(1, 1.25, tall) };
    }
    case 'again post':
      // off the near post, along the line: the hands and the ball
      return { at: [c.side * 0.1, 0.72, 4.7], look: [clamp(c.ball[0], -3.4, 3.4) * 0.6 + c.side * 0.75, 0.55 + 0.35 * clamp(c.ball[1], 0, 2.6), 0.2], fov: 37 * lerp(1, 1.4, tall) };
  }
}
