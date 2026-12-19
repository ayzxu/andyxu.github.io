/* themeSwitch — changes the look (Classic ↔ Modern) with a quick reveal:
   the new look spreads out in a circle from whatever was pressed until it
   covers the screen, every open window included, in under half a second.

   It uses the View Transitions API: the browser snapshots the page, the
   theme is applied underneath, and the new page is revealed through a
   growing circle over the old snapshot. Without View Transitions, or
   when reduced motion is asked for, the look simply changes at once. */

import { flushSync } from 'react-dom';
import { getSettings, updateSettings, type Theme } from './settings';

const REVEAL_MS = 380;
const EASE = 'cubic-bezier(0.3, 0.6, 0.2, 1)';

/** Where the reveal starts: the centre of an element on screen */
export function centreOf(el: Element | null): { x: number; y: number } | undefined {
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

export function switchTheme(next: Theme, from?: { x: number; y: number }): void {
  // picking the look you're in keeps it, from now on
  if (getSettings().theme === next) {
    if (!getSettings().themeChosen) updateSettings({ themeChosen: true });
    return;
  }
  // The DOM must show the new look before the callback returns, so the
  // browser photographs the right page
  const apply = () => flushSync(() => updateSettings({ theme: next, themeChosen: true }));
  // no reveal without View Transitions, or when reduced motion is asked for
  if (typeof document.startViewTransition !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    apply();
    return;
  }

  const w = window.innerWidth;
  const h = window.innerHeight;
  const x = from?.x ?? w - 60;
  const y = from?.y ?? 12;
  const radius = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));

  const root = document.documentElement;
  root.classList.add('theme-switching');
  const transition = document.startViewTransition(apply);
  transition.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: REVEAL_MS, easing: EASE, pseudoElement: '::view-transition-new(root)' },
      );
    })
    .catch(() => {
      /* skipped (say the tab was hidden): the theme still changed */
    });
  transition.finished
    .catch(() => {})
    .finally(() => root.classList.remove('theme-switching'));
}

/** The key that changes the look from anywhere on the desktop: ` (grave),
    top left of the keyboard, which nothing else here answers to */
export const THEME_KEY = 'Backquote';

/** Whether a key press is that key, pressed on its own and not typed into
    something: a ` in the terminal or a document is just a ` */
export function isThemeKey(e: KeyboardEvent): boolean {
  if (e.code !== THEME_KEY || e.repeat || e.defaultPrevented) return false;
  // with ⌘ or Ctrl it's the system's (⌘` goes round an app's windows)
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const t = e.target as (Partial<HTMLElement> & object) | null;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName ?? ''))) return false;
  return true;
}

/** For a keydown listener on the window: ` flips the look, opening out from
    the menu bar's own switch where there is one */
export function themeKeyDown(e: KeyboardEvent): void {
  if (!isThemeKey(e)) return;
  switchTheme(getSettings().theme === 'modern' ? 'classic' : 'modern', centreOf(document.querySelector('.menu-theme')));
}
