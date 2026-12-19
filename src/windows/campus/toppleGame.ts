/* toppleGame — Tartan Topple on the stadium's track: where the sprint runs
   (lane 4, from the 100 m start round the bend to the real finish line),
   which side the camera watches from, the run that's on, your best, and
   the noises it makes. The physics is in topple.ts; the scene draws it
   (ToppleScene.tsx) and the window holds the keys and the panel. */

import { trackLoop, pitchLocal, type Track } from './pitches';
import { TRACK, groundAt } from './world';
import { sfx } from './sfx';
import { RACE, distance, newRunner, stepRunner, P, type Keys, type Runner } from './topple';

/* --- The lane ----------------------------------------------------------------- */

/** Lane 4: in the middle of the eight */
export const LANE = 4;

export type Lane = {
  pts: { x: number; z: number; s: number }[];
  /** once round */
  length: number;
  /** where the 100 m starts, along the loop (the finish is at the end of
      the first straight) */
  start: number;
  /** the track's middle, to tell out from in */
  cx: number;
  cz: number;
};

export function laneFor(t: Track): Lane {
  const pts = trackLoop(t, (LANE - 0.5) * t.lane, 1);
  const length = pts[pts.length - 1].s + Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].z - pts[pts.length - 1].z);
  return { pts, length, start: t.straight - RACE + length, cx: t.x, cz: t.z };
}

export const LANE_PATH: Lane | null = TRACK ? laneFor(TRACK) : null;

export type Frame = { x: number; z: number; tx: number; tz: number; nx: number; nz: number };

/** A point on the lane `d` metres from the start: where, which way along
    (t), and which way out from the track's middle (n) */
export function laneAt(l: Lane, d: number, out: Frame = { x: 0, z: 0, tx: 1, tz: 0, nx: 0, nz: 1 }): Frame {
  let s = (l.start + d) % l.length;
  if (s < 0) s += l.length;
  const pts = l.pts;
  // (one metre apart: straight to the right one)
  let i = Math.min(pts.length - 1, Math.max(0, Math.floor(s)));
  while (i > 0 && pts[i].s > s) i--;
  while (i < pts.length - 1 && pts[i + 1].s <= s) i++;
  const a = pts[i];
  const b = pts[(i + 1) % pts.length];
  const span = (i + 1 < pts.length ? b.s : l.length) - a.s || 1;
  const k = Math.max(0, Math.min(1, (s - a.s) / span));
  out.x = a.x + (b.x - a.x) * k;
  out.z = a.z + (b.z - a.z) * k;
  const tl = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  out.tx = (b.x - a.x) / tl;
  out.tz = (b.z - a.z) / tl;
  // out from the middle: the side of the lane away from the track's centre
  let nx = out.tz;
  let nz = -out.tx;
  if (nx * (out.x - l.cx) + nz * (out.z - l.cz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  out.nx = nx;
  out.nz = nz;
  return out;
}

/** On the track (any lane, a couple of metres either side of it) */
export function onTrack(x: number, z: number, t: Track | null = TRACK): boolean {
  if (!t) return false;
  const [u, v] = pitchLocal(t, x, z);
  const half = t.straight / 2;
  const d = Math.hypot(u - Math.max(-half, Math.min(half, u)), v);
  return d > t.radius - 1.5 && d < t.radius + t.lanes * t.lane + 2.5;
}

/* --- The run ------------------------------------------------------------------ */

const STORE = 'campus-topple';

type Record = { best: number; time: number | null };

function load(): Record {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Partial<Record> | null;
    return {
      best: typeof raw?.best === 'number' && Number.isFinite(raw.best) ? Math.max(0, Math.min(raw.best, RACE)) : 0,
      time: typeof raw?.time === 'number' && Number.isFinite(raw.time) && raw.time > 0 ? raw.time : null,
    };
  } catch {
    return { best: 0, time: null };
  }
}

function save(r: Record) {
  try {
    localStorage.setItem(STORE, JSON.stringify(r));
  } catch {
    // (private mode: the record lasts the visit)
  }
}

export type Result = { kind: 'down' | 'won'; distance: number; time: number; best: boolean; previous: number; previousTime: number | null };

export const topple = {
  on: false,
  runner: newRunner(),
  /** your best distance, and best time for the 100 m */
  record: { best: 0, time: null } as Record,
  /** how the last run went */
  result: null as Result | null,
  /** which side of the lane the camera's on: +1 out, −1 in (chosen so the
      runner goes left to right) */
  side: 1,
  /** where the camera's looking, along the lane (eased) */
  camD: 0,
  /** bumped on every change the panel shows */
  version: 0,
  /** runs started this visit (the first gets the how-to) */
  runs: 0,
};

const listeners = new Set<() => void>();
export function subscribeTopple(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}
function changed() {
  topple.version++;
  for (const f of listeners) f();
}

export function startTopple() {
  if (!LANE_PATH) return false;
  topple.record = load();
  topple.on = true;
  // the camera on the side that has the runner going left to right: its
  // right (forward × up) along the lane
  const f = laneAt(LANE_PATH, 0);
  const fx = -f.nx;
  const fz = -f.nz;
  topple.side = -fz * f.tx + fx * f.tz > 0 ? 1 : -1;
  restartTopple();
  return true;
}

export function restartTopple() {
  topple.runner = newRunner();
  topple.result = null;
  topple.camD = 0;
  topple.runs++;
  changed();
}

export function leaveTopple() {
  if (!topple.on) return;
  topple.on = false;
  topple.result = null;
  changed();
}

/** Where a spot on the runner's plane is in the world: `d` along the lane
    from the start, `y` up, `lat` to the runner's right */
export function worldAt(d: number, y: number, lat = 0): [number, number, number] {
  if (!LANE_PATH) return [0, 0, 0];
  const f = laneAt(LANE_PATH, d);
  const x = f.x - f.tz * lat;
  const z = f.z + f.tx * lat;
  return [x, groundAt(x, z) + y, z];
}

/** A frame: the physics, and what came of it */
export function stepTopple(keys: Keys, dt: number) {
  if (!topple.on) return;
  const r = topple.runner;
  const was = r.phase;
  stepRunner(r, keys, dt);
  if (was === 'ready' && r.phase !== 'ready') {
    // the gun
    const [x, y, z] = worldAt(distance(r), 1.6, 0);
    sfx('topGun', x, y, z, 1);
    changed();
  }
  noises(r);
  if (r.phase !== was && (r.phase === 'down' || r.phase === 'won')) finish(r);
}

/** Feet slapping the track, knees knocking, the thump of a fall */
function noises(r: Runner) {
  for (const [i, hard] of r.hits) {
    if (hard < 0.25) continue;
    const b = r.bodies[i];
    const [x, y, z] = worldAt(b.x - r.x0, b.y, 0);
    const foot = i === P.FootR || i === P.FootL;
    const big = i === P.Torso || i === P.Head;
    sfx(foot ? 'topSlap' : big ? 'topThud' : 'topKnock', x, y, z, Math.min(3, hard));
  }
  r.hits.length = 0;
}

function finish(r: Runner) {
  const d = Math.max(0, distance(r));
  const prev = topple.record;
  const won = r.phase === 'won';
  const best = d > prev.best + 0.05;
  const fastest = won && (prev.time === null || r.time < prev.time);
  topple.record = { best: Math.max(prev.best, Math.min(d, RACE)), time: fastest ? r.time : prev.time };
  save(topple.record);
  topple.result = { kind: won ? 'won' : 'down', distance: Math.min(d, RACE), time: r.time, best: best || fastest, previous: prev.best, previousTime: prev.time };
  const [x, y, z] = worldAt(d, 1, 0);
  if (won) {
    sfx('cheer', x, y, z, 1.5);
    sfx('topFinish', x, y, z, 1);
  } else {
    sfx('topFall', x, y, z, 1);
    // the stands: a groan, or a cheer if it was your best
    sfx(best ? 'cheer' : 'topGroan', x, y + 3, z, best ? 0.8 : 1);
  }
  changed();
}

/** Metres to show: one decimal, never below zero */
export const metres = (d: number) => `${Math.max(0, d).toFixed(1)} m`;
