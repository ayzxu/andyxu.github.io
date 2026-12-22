/* skateRun — a score run in the skate park: a minute and a bit, everything
   landed in it added up (skate.ts scores each line), against your best.

   It starts from a count of three, with you already rolling if you like. A
   line that's still open when the time's up is allowed to finish: it's the
   landing of it that ends the run. Off the board, or out of the park, it's
   off. Best score and best line are kept on this device. Pure, but for the
   saving. */

import type { SkateState } from './skate';

/** How long a run is, and its count-in, seconds */
export const RUN_TIME = 75;
const COUNT = 3;
/** The longest a last line's waited for, seconds */
const LAST_LINE = 12;
const KEY = 'campus-skate-best';

export type RunPhase = 'off' | 'ready' | 'on' | 'done';
export type SkateRun = {
  phase: RunPhase;
  /** seconds: to go of the count, or of the run; or since it was over */
  t: number;
  score: number;
  /** the best line of this run, and what it was */
  line: number;
  words: string;
  /** beaten this run */
  record: boolean;
  best: number;
  bestLine: number;
  /** what the board had scored in all when it started */
  from: number;
};

function saved(): { best: number; bestLine: number } {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { best?: unknown; bestLine?: unknown };
    return { best: n(s?.best), bestLine: n(s?.bestLine) };
  } catch {
    return { best: 0, bestLine: 0 };
  }
}
function save(run: SkateRun) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ best: run.best, bestLine: run.bestLine }));
  } catch {
    // private browsing: this visit only
  }
}

export const freshRun = (): SkateRun => ({ phase: 'off', t: 0, score: 0, line: 0, words: '', record: false, from: 0, ...saved() });

/** The one going on */
export const skateRun: SkateRun = freshRun();

export function startRun(run: SkateRun) {
  Object.assign(run, { phase: 'ready', t: COUNT, score: 0, line: 0, words: '', record: false });
}
export function endRun(run: SkateRun) {
  run.phase = 'off';
}

/** A frame of it. `here`: on a skateboard, in the park. */
export function stepRun(run: SkateRun, sk: SkateState, here: boolean, dt: number) {
  if (run.phase === 'off') return;
  if (!here) {
    run.phase = 'off';
    return;
  }
  if (run.phase === 'done') {
    run.t += dt;
    return;
  }
  run.t -= dt;
  if (run.phase === 'ready') {
    if (run.t > 0) return;
    run.phase = 'on';
    run.t += RUN_TIME;
    // (what was landed in the count doesn't count, nor a line begun in it)
    run.from = sk.total;
    sk.line = null;
    return;
  }
  run.score = Math.max(0, sk.total - run.from);
  if (sk.line && sk.line.points > run.line) {
    run.line = sk.line.points;
    run.words = sk.call?.text ?? run.words;
  }
  if (run.t > 0) return;
  const open = !!sk.line || !!sk.trick || !!sk.manual || !!sk.board?.rail || sk.airT > 0;
  if (open && run.t > -LAST_LINE) return;
  run.phase = 'done';
  run.t = 0;
  run.record = run.score > run.best;
  if (run.record || run.line > run.bestLine) {
    run.best = Math.max(run.best, run.score);
    run.bestLine = Math.max(run.bestLine, run.line);
    save(run);
  }
}
