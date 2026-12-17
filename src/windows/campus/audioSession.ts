/* audioSession — whether the campus asks an iPhone to play through the
   ring/silent switch. Web Audio on an iPhone stays silent while the switch
   is on, unless the page says it's playing (Safari's audioSession, 16.4+).
   More than one part of the campus wants that at times (a busker you're
   standing by, a tennis or basketball game you're in), so each says so
   here, and the page says 'playback' while any of them does and goes back
   to the default once none does, so the campus doesn't cut off music from
   other apps for nothing. A page that set its own type is left alone. */

type AudioSession = { type: string };

const session = (): AudioSession | null =>
  (typeof navigator !== 'undefined' && (navigator as unknown as { audioSession?: AudioSession }).audioSession) || null;

const holders = new Set<string>();
/** this set 'playback' (and so may put it back) */
let ours = false;

/** `who` wants the campus heard through the silent switch, or no longer does */
export function holdPlayback(who: string, on: boolean) {
  if (on) holders.add(who);
  else holders.delete(who);
  const s = session();
  if (!s) return;
  try {
    if (holders.size > 0) {
      if (s.type !== 'playback') s.type = 'playback';
      ours = true;
    } else if (ours) {
      if (s.type === 'playback') s.type = 'auto';
      ours = false;
    }
  } catch {
    /* not allowed here */
  }
}

/** Who's holding it now (for tests) */
export const playbackHolders = () => [...holders];
