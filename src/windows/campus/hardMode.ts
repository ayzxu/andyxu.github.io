/* hardMode — the same games against people who are really good at them.

   Not quicker, stronger or luckier than anyone's allowed to be: the bodies and the
   rules are the ones you've got. They see the open man, hit where you aren't, get
   back to where they should be, and hardly ever give one away. What each game makes of it is in the game
   (hoopsGame.ts and the dunk contest's contestJudge.ts, volleyGame.ts, spikeballGame.ts, tennisGame.ts, penalty.ts,
   and the chess's andyBot.worker.ts); here's only whether it's on, for which, and
   whether you've ever beaten it. It's read as a match begins and kept to the end of it.
   With other people in a game it's off: whoever's page plays the computer's, everyone's got to
   have the same. */

export type HardGame = 'hoops' | 'volley' | 'tennis' | 'spike' | 'penalty' | 'chess';
export const HARD_GAMES: readonly HardGame[] = ['hoops', 'volley', 'tennis', 'spike', 'penalty', 'chess'];

const KEY = 'andyos-campus-hard-v1';

type Kept = { on: Record<HardGame, boolean>; beat: Record<HardGame, number> };
const none = (): Kept => ({
  on: { hoops: false, volley: false, tennis: false, spike: false, penalty: false, chess: false },
  beat: { hoops: 0, volley: 0, tennis: 0, spike: 0, penalty: 0, chess: 0 },
});

/** What was kept, whatever state it's in */
export function readHard(raw: string | null): Kept {
  const out = none();
  try {
    const got = JSON.parse(raw ?? '{}') as Partial<Record<keyof Kept, Partial<Record<HardGame, unknown>>>> | null;
    for (const k of HARD_GAMES) {
      if (typeof got?.on?.[k] === 'boolean') out.on[k] = got.on[k] as boolean;
      const n = got?.beat?.[k];
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) out.beat[k] = Math.floor(n);
    }
  } catch {
    // (not ours, or cut short: as if there were nothing)
  }
  return out;
}

function load(): Kept {
  try {
    return readHard(localStorage.getItem(KEY));
  } catch {
    return none();
  }
}

const kept = load();
let version = 0;
const listeners = new Set<() => void>();
export const subscribeHard = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const hardVersion = () => version;

function changed() {
  version++;
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // (no room, or not allowed: it's only for this visit)
  }
  listeners.forEach((f) => f());
}

/** Whether the next one of these is to be a hard one */
export const isHard = (game: HardGame) => kept.on[game];
export function setHard(game: HardGame, on: boolean) {
  if (kept.on[game] === on) return;
  kept.on[game] = on;
  changed();
}

/** How many times you've beaten it */
export const hardWins = (game: HardGame) => kept.beat[game];
/** You have, again. (True: for the first time) */
export function beatHard(game: HardGame): boolean {
  kept.beat[game]++;
  changed();
  return kept.beat[game] === 1;
}
