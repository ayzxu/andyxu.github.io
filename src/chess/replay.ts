/* replay — stepping back and forward through a game's moves (ChessWindow).

   A "view" is the ply being looked at: 0 is the starting position, n the
   position after the n-th move. `null` means the live game, which follows the
   latest move as it's played. Only the board shows the past; the game itself
   always carries on from the live position. */

export type ReplayAction = 'start' | 'back' | 'forward' | 'live';

/** Where an action takes the view, given `total` plies played so far. */
export function stepView(view: number | null, total: number, action: ReplayAction): number | null {
  const at = view === null ? total : Math.max(0, Math.min(view, total));
  let next: number;
  switch (action) {
    case 'start':
      next = 0;
      break;
    case 'back':
      next = Math.max(0, at - 1);
      break;
    case 'forward':
      next = at + 1;
      break;
    case 'live':
      return null;
  }
  // Stepping onto (or past) the latest move is the live game again.
  return next >= total ? null : next;
}

/** The ply the board shows: the view, or the latest move when live. */
export function shownPly(view: number | null, total: number): number {
  return view === null ? total : Math.max(0, Math.min(view, total));
}

/** Arrow keys as on chess.com and lichess: left and right step one move, up
    (or Home) goes to the start, down (or End) back to the live game. */
export function keyAction(key: string): ReplayAction | null {
  switch (key) {
    case 'ArrowLeft':
      return 'back';
    case 'ArrowRight':
      return 'forward';
    case 'ArrowUp':
    case 'Home':
      return 'start';
    case 'ArrowDown':
    case 'End':
      return 'live';
    default:
      return null;
  }
}

/** True for a field that wants the arrow keys for itself (typing, a slider). */
export function isEditable(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'image', 'color', 'file'].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

/** "12." for White's move at this ply (1-based), "12…" for Black's. */
export function plyLabel(ply: number): string {
  const n = Math.ceil(ply / 2);
  return ply % 2 === 1 ? `${n}.` : `${n}…`;
}
