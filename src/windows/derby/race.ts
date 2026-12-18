/* race — the rules of a race, kept apart from the physics and the drawing
   so they can be tested on their own: how far round each racer has got,
   when a lap counts, who's ahead, when someone's going the wrong way, and
   when they're too far off the circuit to carry on.

   Progress is a distance run from the start line, unwrapped: lap n starts
   at n × the circuit's length, the grid is a few metres behind 0. Each
   frame a racer can only move along it by about as far as they could
   drive, and only by following the line, so a shortcut across the middle
   of the circuit counts for nothing. A lap counts the first time the run
   passes its end; driving back over the line and forward again doesn't
   count it twice. */

import { wrapAngle, type Track } from './track';

export type Progress = {
  /** the route they're on (0 the main loop), its nearest sample, and how far along it */
  lane: number;
  i: number;
  u: number;
  /** the main loop's distance that counts as (0…length), as last seen */
  s: number;
  /** metres run since the start line (negative on the grid) */
  run: number;
  /** metres left (positive) or right of the line */
  lateral: number;
  /** laps completed */
  laps: number;
  /** race time each lap was completed at */
  splits: number[];
  /** race time at the finish, or null while still racing */
  finished: number | null;
  /** seconds spent heading the wrong way (decays when back on track) */
  backwards: number;
};

/** Seconds of going the wrong way before it's called */
export const WRONG_WAY_AFTER = 0.9;
/** Most a racer can move along the line in one step, metres (a long frame at full boost) */
const MAX_STEP = 6;

export function startProgress(track: Track, x: number, z: number, startRun: number): Progress {
  const p = track.locate(x, z);
  return { lane: p.lane, i: p.i, u: p.u, s: p.s, run: startRun, lateral: p.lateral, laps: 0, splits: [], finished: null, backwards: 0 };
}

/** The sample a racer is nearest, on their route */
export const sampleOf = (track: Track, p: Progress) => track.lanes[p.lane].pts[p.i];

export type ProgressEvent = { lap?: number; finished?: boolean };

/**
 * Move a racer's progress on to where they are now. `heading` and `speed`
 * are their ride's (for the wrong-way check), `clock` the race time.
 * Returns what happened: a lap completed, the race finished.
 */
export function advance(
  p: Progress,
  track: Track,
  x: number,
  z: number,
  heading: number,
  speed: number,
  clock: number,
  dt: number,
  laps: number,
): ProgressEvent {
  const L = track.length;
  const at = track.locate(x, z, { lane: p.lane, s: p.s });
  // the shorter way round from where they were
  const ds = Math.max(-MAX_STEP, Math.min(MAX_STEP, track.gap(p.s, at.s)));
  p.lane = at.lane;
  p.i = at.i;
  p.u = at.u;
  p.s = at.s;
  p.lateral = at.lateral;
  p.run += ds;

  // pointing against the line while moving
  const along = Math.cos(wrapAngle(heading - sampleOf(track, p).heading));
  const wrong = (speed > 2 && along < -0.3) || (speed < -2 && along > 0.3);
  p.backwards = wrong ? p.backwards + dt : Math.max(0, p.backwards - dt * 2);

  const out: ProgressEvent = {};
  if (p.finished !== null) return out;
  const done = Math.floor(p.run / L);
  if (done > p.laps) {
    p.laps = done;
    p.splits.push(clock);
    out.lap = done;
    if (done >= laps) {
      p.finished = clock;
      out.finished = true;
    }
  }
  return out;
}

export const wrongWay = (p: Progress) => p.backwards >= WRONG_WAY_AFTER;

/** The lap they're on (1-based, never past the last) */
export const lapOf = (p: Progress, laps: number) => Math.min(laps, p.laps + 1);

/** Each lap's time, from the splits (the first from the start, 0) */
export function lapTimes(p: Progress): number[] {
  return p.splits.map((t, k) => t - (k ? p.splits[k - 1] : 0));
}

/** Racers in order, first to last: those who've finished by their time,
    then everyone else by how far they've run */
export function standings(ps: Progress[]): number[] {
  return ps
    .map((_, k) => k)
    .sort((a, b) => {
      const fa = ps[a].finished;
      const fb = ps[b].finished;
      if (fa !== null || fb !== null) {
        if (fa === null) return 1;
        if (fb === null) return -1;
        return fa - fb;
      }
      return ps[b].run - ps[a].run || a - b;
    });
}

/** 1st, 2nd, 3rd, 4th… */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** A time as m:ss.cc */
export function formatTime(t: number): string {
  // round to hundredths first, so 59.996 reads 1:00.00 and not 0:60.00
  const cs = Math.round(Math.max(0, t) * 100);
  const m = Math.floor(cs / 6000);
  const s = (cs - m * 6000) / 100;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}

/* --- Records, kept in localStorage --------------------------------------------- */

export type Records = { bestLap: number | null; bestRace: number | null };

const KEY = 'andyos-derby-v1';

type Stored = Record<string, Records>;

function readAll(): Stored {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Stored) : {};
  } catch {
    return {};
  }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

export function loadRecords(trackId: string): Records {
  const r = readAll()[trackId] as Partial<Records> | undefined;
  return { bestLap: num(r?.bestLap), bestRace: num(r?.bestRace) };
}

/** Keep the better of what's stored and this race's; returns which are new */
export function saveRecords(trackId: string, lap: number | null, race: number | null): { lap: boolean; race: boolean } {
  const all = readAll();
  const was = loadRecords(trackId);
  const newLap = lap !== null && (was.bestLap === null || lap < was.bestLap);
  const newRace = race !== null && (was.bestRace === null || race < was.bestRace);
  all[trackId] = { bestLap: newLap ? lap : was.bestLap, bestRace: newRace ? race : was.bestRace };
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* private mode: kept for this visit only */
  }
  return { lap: newLap, race: newRace };
}
