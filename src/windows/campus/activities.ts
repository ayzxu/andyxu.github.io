/* activities — the things to do on campus, as places Go to… can set you down.

   Each one puts you where its own button shows (Play basketball, Kick a
   field goal, Ride the Ferris wheel…), facing the thing, on a spot clear of
   walls and posts. Where the venues are comes from the map, so each spot is
   worked out when it's asked for, and a venue the map doesn't have gives
   null. */

import { CHESS_SEAT, CHESS_TABLE, FENCE_CENTRE, PITCHES, TRACK, floorAt, groundAt, isFree, viewpointFor, type Viewpoint } from './world';
import { pitchLocal, pitchWorld, type Pitch } from './pitches';
import { ENCLOSURES, HOOPS } from './venues';
import { SPIKE, VOLLEY, lawnCourts } from './lawn';
import { MIDWAY_ARRIVE, WHEEL } from './carnival';
import { goalWorld, goals } from './goal';
import { PARK_ARRIVE, PARK_NAME, parkX, parkZ } from './skatepark';

export type ActivityId = '__chess' | '__carnival' | '__hoops' | '__dunk' | '__tennis' | '__volley' | '__spike' | '__penalty' | '__kick' | '__topple' | '__skate' | '__ferris' | '__fence';

export type Activity = {
  id: ActivityId;
  /** in the Go to… list */
  label: string;
  /** what the place line calls it once you're there */
  place: string;
  arrive: () => Viewpoint | null;
};

/** About how far behind you the camera sits, for spots with a fence at their back (m) */
const CAMERA_BACK = 6;

/** Standing at (x, z), looking at (tx, tz) */
function facing(x: number, z: number, tx: number, tz: number, pitch = -0.12): Viewpoint {
  return { x, z, yaw: Math.atan2(-(tx - x), -(tz - z)), pitch };
}

/** Level all round: nobody's set down standing on a bench, or with a foot in one */
const level = (x: number, z: number) => {
  const y = groundAt(x, z);
  for (let k = 0; k < 9; k++) {
    const r = k ? 0.6 : 0;
    const px = x + Math.cos((k * Math.PI) / 4) * r;
    const pz = z + Math.sin((k * Math.PI) / 4) * r;
    if (floorAt(px, pz).y > Math.max(y, groundAt(px, pz)) + 0.2) return false;
  }
  return true;
};

/** The first of these spots (in a pitch's own frame) that's clear to stand on, looking at its middle */
function beside(p: { x: number; z: number; ux: number; uz: number }, spots: [number, number][], ok: (x: number, z: number) => boolean = () => true): Viewpoint | null {
  for (const [u, v] of spots) {
    const [x, z] = pitchWorld(p, u, v);
    if (isFree(x, z) && level(x, z) && ok(x, z)) return facing(x, z, p.x, p.z);
  }
  return null;
}

/** The court a game can be joined on: the first with a hoop at each end */
export const hoopsCourt = (): Pitch | null => PITCHES.find((c) => c.kind === 'basketball' && HOOPS.some((h) => h.court === c && h.side === 1)) ?? null;
export const tennisCourt = (): Pitch | null => PITCHES.find((c) => c.kind === 'tennis') ?? null;
/** The gridiron inside the track if there is one, or any other */
export const kickField = (): Pitch | null => {
  const fields = PITCHES.filter((p) => p.kind === 'football');
  return (TRACK && fields.find((p) => Math.hypot(p.x - TRACK!.x, p.z - TRACK!.z) < 1)) ?? fields[0] ?? null;
};

export const ACTIVITIES: Activity[] = [
  {
    id: '__hoops',
    label: 'Basketball',
    place: 'The basketball court',
    // at half court, a step off the sideline
    arrive: () => {
      const c = hoopsCourt();
      return c && beside(c, [[0, c.wid / 2 + 1.5], [0, -c.wid / 2 - 1.5], [0, c.wid / 4], [0, 0]]);
    },
  },
  {
    id: '__dunk',
    label: 'Slam dunk contest',
    place: 'The basketball court',
    // out in front of a basket, looking at it
    arrive: () => {
      const c = hoopsCourt();
      const h = c && HOOPS.find((o) => o.court === c && o.side === -1);
      return h ? facing(h.x + h.nx * 7, h.z + h.nz * 7, h.x, h.z, -0.02) : null;
    },
  },
  {
    id: '__tennis',
    label: 'Tennis',
    place: 'The tennis courts',
    // beside a court or on it, where the camera behind you is inside the fence too
    arrive: () => {
      const c = tennisCourt();
      if (!c) return null;
      const cage = ENCLOSURES.find((e) => {
        const [u, v] = pitchLocal(e, c.x, c.z);
        return Math.abs(u) < e.hu && Math.abs(v) < e.hv;
      });
      const inside = (x: number, z: number) => {
        if (!cage) return true;
        const [u, v] = pitchLocal(cage, x, z);
        return Math.abs(u) < cage.hu - 0.8 && Math.abs(v) < cage.hv - 0.8;
      };
      // (the camera sits about this far back from you, m)
      const behind = (x: number, z: number) => {
        const d = Math.hypot(c.x - x, c.z - z) || 1;
        return inside(x - ((c.x - x) / d) * CAMERA_BACK, z - ((c.z - z) / d) * CAMERA_BACK);
      };
      const side = c.wid / 2 + 1.5;
      const ok = (x: number, z: number) => inside(x, z) && behind(x, z);
      return beside(c, [[c.len / 4, side], [c.len / 4, -side], [-c.len / 4, side], [-c.len / 4, -side], [c.len / 4, 0], [-c.len / 4, 0]], ok) ?? beside(c, [[c.len / 4, 0]]);
    },
  },
  {
    id: '__volley',
    label: 'Volleyball',
    place: 'The volleyball court',
    // by a sideline, clear of the net's poles
    arrive: () => {
      const c = lawnCourts().volley;
      return c && beside(c, [[VOLLEY.hu / 2, VOLLEY.hv + 2], [-VOLLEY.hu / 2, VOLLEY.hv + 2], [VOLLEY.hu / 2, -VOLLEY.hv - 2], [VOLLEY.hu + 2, 0]]);
    },
  },
  {
    id: '__spike',
    label: 'Spikeball',
    place: 'The spikeball net',
    // just outside the players' ring
    arrive: () => {
      const c = lawnCourts().spike;
      const out = SPIKE.room + 1;
      return c && beside(c, [[out, 0], [-out, 0], [0, out], [0, -out]]);
    },
  },
  {
    id: '__chess',
    label: 'Chess',
    place: 'The chess table',
    // a step behind your seat, facing it, in reach of a game
    arrive: () =>
      CHESS_TABLE && {
        x: CHESS_TABLE.x + Math.sin(CHESS_TABLE.yaw) * (CHESS_SEAT + 1),
        z: CHESS_TABLE.z + Math.cos(CHESS_TABLE.yaw) * (CHESS_SEAT + 1),
        yaw: CHESS_TABLE.yaw,
        pitch: -0.28,
      },
  },
  {
    id: '__penalty',
    label: 'Penalty shootout',
    place: 'The soccer pitch',
    // behind the spot, looking at the goal with the ball left out by it
    arrive: () => {
      const g = goals().find((o) => o.end === 1) ?? goals()[0];
      if (!g) return null;
      const [x, z] = goalWorld(g, 0, 17);
      return facing(x, z, g.x, g.z, -0.05);
    },
  },
  {
    id: '__kick',
    label: 'Field goals',
    place: 'The football field',
    // on the 50, looking at the uprights
    arrive: () => {
      const f = kickField();
      if (!f) return null;
      const [x, z] = pitchWorld(f, 0, 0);
      const [tx, tz] = pitchWorld(f, f.len / 2, 0);
      return facing(x, z, tx, tz, 0);
    },
  },
  {
    id: '__topple',
    label: 'Tartan Topple',
    place: 'The track',
    // in the middle lanes of the straight, looking down it
    arrive: () => {
      if (!TRACK) return null;
      const out = TRACK.radius + (TRACK.lanes * TRACK.lane) / 2;
      const [x, z] = pitchWorld(TRACK, -TRACK.straight / 4, out);
      const [tx, tz] = pitchWorld(TRACK, TRACK.straight / 2, out);
      return facing(x, z, tx, tz, -0.05);
    },
  },
  {
    id: '__skate',
    label: 'Skatepark',
    place: PARK_NAME,
    // on the open concrete between the bowl and the spine, the lot ahead of you
    arrive: () => facing(parkX(PARK_ARRIVE.u, PARK_ARRIVE.v), parkZ(PARK_ARRIVE.u, PARK_ARRIVE.v), parkX(-2, -6), parkZ(-2, -6), -0.16),
  },
  {
    id: '__ferris',
    label: 'Ferris wheel',
    place: 'The Ferris wheel',
    // at its foot, looking up at it
    arrive: () => {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = WHEEL.x + Math.cos(a) * 5.5;
        const z = WHEEL.z + Math.sin(a) * 5.5;
        if (isFree(x, z)) return facing(x, z, WHEEL.x, WHEEL.z, 0.4);
      }
      return null;
    },
  },
  {
    id: '__fence',
    label: 'Paint the Fence',
    place: 'The Fence',
    arrive: () => FENCE_CENTRE && viewpointFor(FENCE_CENTRE[0], FENCE_CENTRE[1], 'The Fence'),
  },
  {
    id: '__carnival',
    label: 'Spring Carnival',
    place: 'Spring Carnival',
    // the west end of the Midway, looking down the aisle between the booths
    arrive: () => MIDWAY_ARRIVE,
  },
];

export const activityFor = (id: string): Activity | undefined => ACTIVITIES.find((a) => a.id === id);
