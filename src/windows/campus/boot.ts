/* The campus's opening, as the loading screen shows it (CampusLoader.tsx).

   Four stages, each ended by something real, not by a timer:
     code    the window's code and three.js arriving, and the world being
             built from them (until CampusWindow mounts)
     scene   the first frames being drawn: the GPU compiles every shader
             in the first one, which can hold the page for seconds
     people  the walkers (humans.ts) arriving and their first frames, so
             they don't pop in, or a short wait for them at most
     ready   in: the loading screen lifts off the world

   Nothing here imports three or React, so the desktop can show the
   loading screen while the campus's code is still on its way. */

export type BootStage = 'code' | 'scene' | 'people' | 'ready';

export interface StageInfo {
  /** What the screen says while this stage runs */
  label: string;
  /** Where the bar stands as the stage begins (0..1) */
  at: number;
  /** Where the bar heads while it runs, never quite reaching the next stage */
  to: number;
  /** About how long the stage takes (ms): how long the bar takes to get there */
  est: number;
}

export const STAGES: Record<BootStage, StageInfo> = {
  code: { label: 'Fetching the campus', at: 0, to: 0.56, est: 6000 },
  scene: { label: 'Lighting the scene', at: 0.6, to: 0.86, est: 4000 },
  people: { label: 'Waking everyone up', at: 0.9, to: 0.97, est: 1600 },
  ready: { label: 'Here we go', at: 1, to: 1, est: 450 },
};

export const ORDER: readonly BootStage[] = ['code', 'scene', 'people', 'ready'];

/** Little touches while it loads, one after another (CSS runs the cycle,
    campusLoader.css's 15.6 s = 6 × 2.6 s) */
export const TICKER = [
  'Painting the Fence',
  'Sweeping the Cut',
  'Waxing the buggies',
  'Raising the Ferris wheel',
  'Lighting the lamps on the Mall',
  'Setting up Booth',
];

/** Frames (useFrame calls) before the world counts as drawn: the first
    call comes before the first render, so 3 means two whole frames */
export const FIRST_FRAMES = 3;
/** Frames after the people arrive before they count as on screen */
export const PEOPLE_FRAMES = 3;
/** The longest the screen waits for the people once the world is drawn
    (ms); after that they walk in on their own. (You're one of them: a little
    longer here beats watching yourself turn from one body into another) */
export const PEOPLE_WAIT = 6000;

/** The longest it waits, opened out in a city, for the ground there to be
    fetched and drawn (ms): before that you'd be standing on nothing */
export const GROUND_WAIT = 25000;

export interface BootState {
  stage: BootStage;
  /** When the current stage began (ms, any clock) */
  since: number;
  /** Frames drawn since the window mounted */
  frames: number;
  /** The people have arrived (or failed to: either way, no more waiting) */
  peopleIn: boolean;
  /** Frames drawn since they did */
  peopleFrames: number;
}

export type BootEvent =
  | { type: 'mounted'; now: number }
  | { type: 'frame'; now: number }
  | { type: 'people' };

export const startState = (now: number): BootState => ({
  stage: 'code',
  since: now,
  frames: 0,
  peopleIn: false,
  peopleFrames: 0,
});

/** The next state: pure, and never back to an earlier stage */
export function stepBoot(s: BootState, e: BootEvent): BootState {
  if (s.stage === 'ready') return s;
  switch (e.type) {
    case 'mounted':
      return s.stage === 'code' ? { ...s, stage: 'scene', since: e.now, frames: 0 } : s;
    case 'people':
      return s.peopleIn ? s : { ...s, peopleIn: true, peopleFrames: 0 };
    case 'frame': {
      // frames only count once the window is up (the canvas is in it)
      if (s.stage === 'code') return s;
      let n: BootState = { ...s, frames: s.frames + 1, peopleFrames: s.peopleIn ? s.peopleFrames + 1 : 0 };
      if (n.stage === 'scene' && n.frames >= FIRST_FRAMES) n = { ...n, stage: 'people', since: e.now };
      if (n.stage === 'people' && ((n.peopleIn && n.peopleFrames >= PEOPLE_FRAMES) || e.now - n.since >= PEOPLE_WAIT)) {
        n = { ...n, stage: 'ready', since: e.now };
      }
      return n;
    }
  }
}

/** Index of a stage in ORDER */
export const stageIndex = (s: BootStage) => ORDER.indexOf(s);

/** One opening of the campus window: the state, and who's watching it */
export interface Boot {
  get(): BootState;
  subscribe(fn: () => void): () => void;
  mounted(): void;
  frame(): void;
  people(): void;
}

const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function createBoot(now = clock): Boot {
  let state = startState(now());
  const listeners = new Set<() => void>();
  const send = (e: BootEvent) => {
    const next = stepBoot(state, e);
    // a frame that changes no stage tells the screen nothing
    if (next === state) return;
    const told = next.stage !== state.stage;
    state = next;
    if (told) listeners.forEach((fn) => fn());
  };
  return {
    get: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    mounted: () => send({ type: 'mounted', now: now() }),
    frame: () => {
      if (state.stage !== 'ready') send({ type: 'frame', now: now() });
    },
    people: () => send({ type: 'people' }),
  };
}

/* --- Whether a campus is opening -------------------------------------------
   While a loading screen is up (CampusBoot), the desktop behind it holds
   back what nobody can see yet: its next wallpapers and the other windows'
   code. On a slow connection they'd share the line with the campus's own
   files, which are far bigger and wanted now. */
let openings = 0;
const openingListeners = new Set<() => void>();

/** Whether any campus's loading screen is up */
export const isOpening = () => openings > 0;

/** `fn` once the campuses opening now are all in (or closed); call what
    comes back to cancel. Nothing re-renders for any of this: the desktop
    only asks when it's about to fetch something. */
export function afterOpening(fn: () => void): () => void {
  const once = () => {
    openingListeners.delete(once);
    fn();
  };
  openingListeners.add(once);
  return () => openingListeners.delete(once);
}

/** One more campus opening; call what comes back once it's in (or closed) */
export function holdOpening(): () => void {
  openings++;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    openings--;
    if (!openings) [...openingListeners].forEach((fn) => fn());
  };
}

/** For a campus window opened without the loading screen around it */
const DONE: BootState = { ...startState(0), stage: 'ready' };
export const NO_BOOT: Boot = {
  get: () => DONE,
  subscribe: () => () => {},
  mounted: () => {},
  frame: () => {},
  people: () => {},
};
