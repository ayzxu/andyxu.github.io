/* trialState — the buggy time trial, on the Sweepstakes course that CMU's buggies
   have raced at Spring Carnival since 1920. Pushers run you up Tech Street
   (Hill 1) and on to the top of Schenley Drive (Hill 2); then the freeroll,
   no pushers and no engine, all the way down Schenley Drive to the Chute,
   the hard right onto Frew Street; then pushers again, up Hills 3, 4 and 5
   to the finish. The course follows the map's roads. Gates every so often
   keep the time honest (miss one and you go back for it), and you race a
   ghost: your best run, kept in localStorage and replayed alongside. The
   state lives out here, like photo mode's, for the scene and the HUD to
   share. */

import { initialRide, syncRider, type RideInput, type RideState } from './drive';
import type { PlayerState } from './runner';
import { floorAt, groundAt } from './world';
import { pushing, resetPushers, stepPushers } from './pushers';

/* --- The course --------------------------------------------------------------- */

/** The centreline, from the map's roads: Tech Street up from Margaret
    Morrison Street, Schenley Drive west and down to the Chute, Frew Street
    back east and up */
const LINE = [
  104.5, 159.5, 101.9, 169.6, 59.3, 293.4, 58.1, 297.1, 54.9, 304.9, 49.3, 325.8, 46.3, 337.4, 33.5, 334, 21.3, 333.5, 13.3, 334,
  5.4, 335.2, -3.2, 337.5, -14.3, 341.6, -23.5, 346.5, -33.3, 353.2, -40.2, 359.7, -46.3, 366.6, -60.3, 388.2, -78.6, 411.2, -97.1,
  436, -99.7, 439.5, -111.2, 454.7, -119.6, 463, -130, 470.8, -138.8, 475.7, -148.6, 479.9, -163.7, 484.9, -209, 497.3, -227.5,
  501.1, -235.6, 502.2, -244.6, 502.5, -254.2, 501.7, -272.7, 493.8, -288.5, 487, -300, 479, -308.1, 473.2, -314.6, 465.9, -319.3,
  454.4, -326.8, 433.6, -330.8, 421.5, -334.6, 405.6, -336.8, 396.5, -335.1, 391.4, -333.8, 385.1, -336.4, 373.3, -339.8, 361.2,
  -343.5, 349.7, -347.5, 340.7, -352.9, 332.7, -359.5, 327.8, -377, 314.1, -429.3, 278.7, -448.9, 267, -456.7, 266.5, -446.5,
  254.7, -434, 241.5, -413.1, 222.4, -394.9, 202.6, -379.6, 189.8, -370.4, 187.6, -362, 187.5, -355.8, 188.2, -317.3, 200.1, -300,
  204.6, -152, 243.2, -148.9, 244, -126.6, 249.6, -114.9, 252.7, -54.8, 269.3, -15.4, 280.2, 34.4, 295, 41.5, 297.1, 54.9, 304.9,
];

/** Metres between the points the course is sampled at */
const STEP = 2;

export type CoursePoint = { x: number; z: number; d: number; y: number };

/** The course every STEP metres, its corners rounded off a little, with
    the distance along it and the height of the road */
export const COURSE: CoursePoint[] = (() => {
  let pts: [number, number][] = [];
  for (let i = 0; i < LINE.length; i += 2) pts.push([LINE[i], LINE[i + 1]]);
  // Chaikin, twice: each corner cut to a short curve
  for (let pass = 0; pass < 2; pass++) {
    const next: [number, number][] = [pts[0]];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      next.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  const out: CoursePoint[] = [];
  let d = 0;
  let want = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    while (want <= d + len) {
      const k = len ? (want - d) / len : 0;
      const x = ax + (bx - ax) * k;
      const z = az + (bz - az) * k;
      out.push({ x, z, d: want, y: groundAt(x, z) });
      want += STEP;
    }
    d += len;
  }
  return out;
})();

export const LENGTH = COURSE[COURSE.length - 1].d;
/** The start and finish lines, metres along the course */
export const START = 14;
export const FINISH = LENGTH - 18;

/** Where the course is a distance along it, and the way it runs there */
export function pointAt(d: number): { x: number; z: number; heading: number } {
  const i = Math.max(0, Math.min(COURSE.length - 2, Math.floor(d / STEP)));
  const a = COURSE[i];
  const b = COURSE[i + 1];
  const k = Math.max(0, Math.min(1, (d - a.d) / STEP));
  // heading 0 is north (−z), positive turning west, as the ride's
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, heading: Math.atan2(-(b.x - a.x), -(b.z - a.z)) };
}

/** The roads are closed for the race: whether (x, z) is on the course, to
    within a few metres of its edges */
const CELL = 5;
const CLOSED = (() => {
  const out = new Set<number>();
  const reach = 10;
  for (const c of COURSE) {
    for (let x = c.x - reach; x <= c.x + reach; x += CELL) {
      for (let z = c.z - reach; z <= c.z + reach; z += CELL) out.add(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
    }
  }
  return out;
})();
export const onCourse = (x: number, z: number) => CLOSED.has(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));

/* --- Its sections -------------------------------------------------------------- */

export type Section = { name: string; from: number; push: boolean; hint: string };

const near = (x: number, z: number) => COURSE.reduce((best, c) => (Math.hypot(c.x - x, c.z - z) < Math.hypot(best.x - x, best.z - z) ? c : best)).d;

export const SECTIONS: Section[] = (() => {
  // the top of Schenley Drive, where the freeroll starts, and the bottom, the Chute
  const top = COURSE.filter((c) => c.d > START && c.d < 450).reduce((a, b) => (b.y > a.y ? b : a)).d;
  const chute = COURSE.filter((c) => c.d > top).reduce((a, b) => (b.y < a.y ? b : a)).d;
  const hill2 = Math.min(near(54.9, 304.9), top - 20);
  const back = chute + 30;
  const third = (FINISH - back) / 3;
  return [
    { name: 'Hill 1', from: 0, push: true, hint: 'Push! Your pushers run you up Tech Street' },
    { name: 'Hill 2', from: hill2, push: true, hint: 'Keep pushing, to the top of Schenley Drive' },
    { name: 'Freeroll', from: top, push: false, hint: 'No pushers now: hold your line and let the hill carry you' },
    { name: 'The Chute', from: chute - 55, push: false, hint: 'Brake, and swing hard right onto Frew Street' },
    { name: 'Hill 3', from: back, push: true, hint: 'Push! Up Frew Street' },
    { name: 'Hill 4', from: back + third, push: true, hint: 'Push!' },
    { name: 'Hill 5', from: back + third * 2, push: true, hint: 'Last hill: push to the line' },
  ];
})();

export function sectionAt(d: number): Section {
  let s = SECTIONS[0];
  for (const x of SECTIONS) if (d >= x.from) s = x;
  return s;
}

/** The gates, metres along the course: the start, one every GATE metres,
    and the finish */
const GATE = 45;
export const GATES: number[] = (() => {
  const out: number[] = [];
  for (let d = START + GATE; d < FINISH - GATE / 2; d += GATE) out.push(d);
  out.push(FINISH);
  return out;
})();

/* --- The race ------------------------------------------------------------------ */

export type Phase = 'off' | 'ready' | 'racing' | 'done';
/** A finished run: its time, the time at each gate, and where it was every GHOST_DT */
export type Run = { time: number; splits: number[]; ghost: number[] };

/** Seconds of countdown, and between ghost samples */
export const COUNTDOWN = 3;
const GHOST_DT = 0.1;
/** Further off the course than this, metres, and you're off it */
const OFF = 20;

/* v2: the buggy stopped flying off crests, so v1's bests aren't comparable */
const KEY = 'andyos-campus-buggy-v2';

function loadBest(): Run | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Run | null;
    if (!r || typeof r.time !== 'number' || !Array.isArray(r.splits) || !Array.isArray(r.ghost)) return null;
    if (r.splits.length !== GATES.length || r.ghost.length % 3 !== 0) return null;
    return r;
  } catch {
    return null;
  }
}

function saveBest(r: Run) {
  try {
    localStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    /* private mode: for this visit only */
  }
}

export const trial = {
  phase: 'off' as Phase,
  /** seconds since the start: negative while counting down */
  clock: 0,
  /** metres along the course reached, and the sample nearest the buggy */
  progress: START,
  at: 0,
  /** metres from the centreline */
  off: 0,
  /** the next gate */
  gate: 0,
  splits: [] as number[],
  /** this run so far, x, z, heading every GHOST_DT */
  ghost: [] as number[],
  sample: 0,
  best: loadBest(),
  /** ahead (negative) or behind the best at the last gate, seconds */
  delta: null as number | null,
  /** how the last run went */
  result: null as { time: number; previous: number | null; record: boolean } | null,
  /** how hard you're asking for a push, 0 … 1 (the pushers lean in to it) */
  throttle: 0,
  /** and for the brake (held on a hill, a pusher lets it back up) */
  brake: 0,
  /** bumped whenever the phase changes, for the HUD */
  version: 0,
};

/** Put the buggy on the start line and count down */
export function startTrial(s: PlayerState) {
  const p = pointAt(START);
  Object.assign(s.ride, initialRide(p.x, p.z, p.heading), { held: true });
  Object.assign(s, { mode: 'ride', vx: 0, vz: 0, vy: 0, airborne: false, jump: false, yaw: p.heading, facing: p.heading, pitch: -0.12 });
  s.jet.thrust = 0;
  syncRider(s);
  Object.assign(trial, {
    phase: 'ready',
    clock: -COUNTDOWN,
    progress: START,
    at: Math.round(START / STEP),
    off: 0,
    gate: 0,
    splits: [],
    ghost: [],
    sample: 0,
    delta: null,
    result: null,
  });
  resetPushers(s.ride);
  trial.version++;
}

export function leaveTrial() {
  trial.phase = 'off';
  // (nobody left holding the bar)
  resetPushers();
  trial.version++;
}

/** The keys, as the race allows them: held at the line while counting
    down; on the freeroll and the Chute nobody pushes (only a buggy stopped
    dead gets a shove, so it can't be stranded); on the hills, only with a
    pusher on the bar */
export function trialInput(inp: RideInput, r: RideState): RideInput {
  trial.throttle = trial.phase === 'racing' ? inp.throttle : 0;
  trial.brake = trial.phase === 'racing' ? inp.brake : 0;
  if (trial.phase === 'ready') return { throttle: 0, brake: 0, steer: 0, drift: false };
  // (over the line, it's braked to a stop: no rolling back down Hill 5)
  if (trial.phase === 'done') return { throttle: 0, brake: r.speed > 0.3 ? 1 : 0, steer: inp.steer, drift: false };
  // (and on the hills the push is the pusher's: nobody on the bar, no push)
  if (trial.phase === 'racing' && (!sectionAt(trial.progress).push || !pushing()) && r.speed > 1.5) return { ...inp, throttle: 0 };
  return inp;
}

/** The race's clock, progress, gates and ghost, each frame */
export function stepTrial(s: PlayerState, dt: number) {
  if (trial.phase === 'off') return;
  if (trial.phase === 'done') {
    // stopped past the line, it's held there
    if (s.mode === 'ride' && s.ride.speed < 0.3) s.ride.speed = 0;
    stepPushers(s.ride, dt);
    return;
  }
  // off the buggy, out of the race
  if (s.mode !== 'ride') {
    leaveTrial();
    return;
  }
  const r = s.ride;
  trial.clock += dt;
  if (trial.phase === 'ready') {
    // held on the line
    const p = pointAt(START);
    Object.assign(r, { x: p.x, z: p.z, y: floorAt(p.x, p.z).y, vy: 0, airborne: false, heading: p.heading, speed: 0, slide: 0, yawRate: 0 });
    if (trial.clock >= 0) {
      trial.phase = 'racing';
      trial.clock = 0;
      trial.version++;
    }
    stepPushers(r, dt);
    return;
  }

  // the nearest point of the course, looking a little back and a way ahead
  let best = Infinity;
  let at = trial.at;
  for (let i = Math.max(0, trial.at - 8); i < Math.min(COURSE.length, trial.at + 40); i++) {
    const c = COURSE[i];
    const d2 = (c.x - r.x) ** 2 + (c.z - r.z) ** 2;
    if (d2 < best) {
      best = d2;
      at = i;
    }
  }
  trial.off = Math.sqrt(best);
  if (trial.off < OFF) {
    trial.at = at;
    trial.progress = Math.max(trial.progress, COURSE[at].d);
  }

  while (trial.clock >= trial.sample) {
    trial.ghost.push(Math.round(r.x * 100) / 100, Math.round(r.z * 100) / 100, Math.round(r.heading * 1000) / 1000);
    trial.sample += GHOST_DT;
  }

  while (trial.gate < GATES.length && trial.progress >= GATES[trial.gate]) {
    trial.splits.push(trial.clock);
    const was = trial.best?.splits[trial.gate];
    trial.delta = was === undefined ? null : trial.clock - was;
    trial.gate++;
  }
  if (trial.gate >= GATES.length) {
    const time = trial.clock;
    const previous = trial.best?.time ?? null;
    const record = previous === null || time < previous;
    if (record) {
      trial.best = { time, splits: trial.splits.slice(), ghost: trial.ghost.slice() };
      saveBest(trial.best);
    }
    trial.result = { time, previous, record };
    trial.phase = 'done';
    trial.version++;
  }
  stepPushers(r, dt);
}

/** Where the best run was, t seconds in: x, z, heading (null with no best run) */
export function ghostAt(t: number): { x: number; z: number; heading: number } | null {
  const g = trial.best?.ghost;
  if (!g || g.length < 6) return null;
  const n = g.length / 3;
  const f = Math.max(0, Math.min(n - 1.001, t / GHOST_DT));
  const i = Math.floor(f);
  const k = f - i;
  const a = i * 3;
  const b = a + 3;
  let dh = g[b + 2] - g[a + 2];
  dh -= Math.round(dh / (Math.PI * 2)) * Math.PI * 2;
  return { x: g[a] + (g[b] - g[a]) * k, z: g[a + 1] + (g[b + 1] - g[a + 1]) * k, heading: g[a + 2] + dh * k };
}

/** A time as m:ss.cc */
export function formatTime(t: number): string {
  // round to hundredths first, so 59.996 reads 1:00.00 and not 0:60.00
  const cs = Math.round(Math.max(0, t) * 100);
  const m = Math.floor(cs / 6000);
  const s = (cs - m * 6000) / 100;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}
