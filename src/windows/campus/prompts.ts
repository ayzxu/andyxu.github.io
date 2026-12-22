/* prompts — the line of what matters right now ("E take the car", "H
   controls"), as key caps rather than a sentence: each part's key, if it
   starts with one, apart from what it does. The window still writes the
   parts as words; this only reads them. */

export type Prompt = { key?: string; text: string };

/** What a part can start with that's a key (or the mouse's button) */
const KEY = /^(?:[A-Z]|Shift|Tab|Esc|Space|Enter|Click)$/;
/** Two that go together, as steering's do */
const PAIR = /^([A-Z] [A-Z]) (.+)$/;

export function promptOf(part: string): Prompt {
  const pair = PAIR.exec(part);
  if (pair) return { key: pair[1], text: pair[2] };
  const gap = part.indexOf(' ');
  if (gap > 0 && KEY.test(part.slice(0, gap))) return { key: part.slice(0, gap), text: part.slice(gap + 1) };
  return { text: part };
}

/** The line's parts, the empty ones dropped (and a part that's two, "M
    unmute · H controls", as two) */
export const promptsOf = (parts: (string | false | null | undefined)[]): Prompt[] =>
  parts
    .filter((p): p is string => !!p)
    .flatMap((p) => p.split(' · '))
    .filter(Boolean)
    .map(promptOf);
