/* sheetTabs — the sheet's tabs (Sheet.tsx) and how its rails step (Rail.tsx):
   the parts with no drawing in them. */

export type SheetTab = 'controls' | 'settings' | 'tech';

export const SHEET_TABS: { id: SheetTab; label: string }[] = [
  { id: 'controls', label: 'Controls' },
  { id: 'settings', label: 'Settings' },
  { id: 'tech', label: 'Under the hood' },
];

export const isSheetTab = (p: string | null): p is SheetTab => SHEET_TABS.some((t) => t.id === p);

/** Which heading the arrow keys move to from `at`, among `count` (they stop at the ends) */
export function railStep(at: number, count: number, key: string): number {
  if (key === 'ArrowDown' || key === 'ArrowRight') return Math.min(count - 1, at + 1);
  if (key === 'ArrowUp' || key === 'ArrowLeft') return Math.max(0, at - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return at;
}
