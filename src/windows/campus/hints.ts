/* On a phone, each line of help over the view shows a couple of times a
   visit and then stops: the buttons are labelled, and the controls page (?)
   has the rest. TouchHint.tsx draws the line. */

/** how many times each line shows in a visit */
export const HINT_SHOWS = 2;

const seen = new Map<string, number>();

/** whether a line may show again, counting this showing */
export function takeHint(text: string): boolean {
  const n = seen.get(text) ?? 0;
  if (n >= HINT_SHOWS) return false;
  seen.set(text, n + 1);
  return true;
}

/** (for tests) */
export function resetHints() {
  seen.clear();
}
