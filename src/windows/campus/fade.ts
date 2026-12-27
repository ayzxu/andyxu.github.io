/* fade — a fade to black and back, for going somewhere the walk there
   isn't shown (into the dunk contest's hall, and out of it): down, then
   whatever's to be changed is changed behind it, and up again once it's
   ready to be looked at.

   It goes by the page's own clock, not the campus's, so slow motion and a
   paused world are nothing to it. Curtain.tsx draws it. */

export type Drawn = 'open' | 'closing' | 'shut' | 'opening';
export const curtain = { drawn: 'open' as Drawn };

/** How long it takes to come down, and to go up again; the least it's shut for, and the most (ms: something that never loads isn't waited for) */
export const CLOSES = 420;
export const OPENS = 750;
const SHUT = 260;
const AT_MOST = 6000;

const listeners = new Set<() => void>();
export const subscribeCurtain = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const curtainDrawn = () => curtain.drawn;
function now(drawn: Drawn) {
  curtain.drawn = drawn;
  listeners.forEach((f) => f());
}

let turn = 0;
/** Down; `then`, behind it; and up again when `ready` says so (`up`, as it starts to). Asked for again before it's done, the last one asked for is the one that happens */
export function drawCurtain(then: () => void, ready: () => boolean = () => true, up: () => void = () => {}) {
  const mine = ++turn;
  const shut = curtain.drawn === 'shut';
  if (!shut) now('closing');
  setTimeout(
    () => {
      if (mine !== turn) return;
      now('shut');
      then();
      const since = Date.now();
      const wait = () => {
        if (mine !== turn) return;
        const been = Date.now() - since;
        if ((been < SHUT || !ready()) && been < AT_MOST) {
          setTimeout(wait, 40);
          return;
        }
        now('opening');
        up();
        setTimeout(() => {
          if (mine === turn) now('open');
        }, OPENS);
      };
      wait();
    },
    shut ? 0 : CLOSES,
  );
}
