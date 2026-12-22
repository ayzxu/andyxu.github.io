/* Sheet — the campus's menu, drawn in the view itself: the controls, the
   settings, and what's under the hood, a tab each, in one card in the
   middle of the picture (not a column squeezed in under the buttons). H or
   the ? opens it on the controls, the gear on the settings, Esc shuts it. */
import type { ReactNode } from 'react';
import { CONTROLS_KEY } from './controls';
import { SHEET_TABS, type SheetTab } from './sheetTabs';

type Props = {
  tab: SheetTab;
  onTab: (tab: SheetTab) => void;
  onDone: () => void;
  /** above the page whichever tab is up (paused in full screen: Resume, and the way out) */
  top?: ReactNode;
  children: ReactNode;
};

export function Sheet({ tab, onTab, onDone, top, children }: Props) {
  return (
    <div
      className={`campus-sheet is-${tab}`}
      role="dialog"
      aria-label="Menu"
      onKeyDown={(e) => {
        // (the view's own keys don't reach it from in here: H still shuts the page)
        if (e.code !== CONTROLS_KEY || e.metaKey || e.ctrlKey || e.altKey) return;
        const el = e.target as HTMLElement;
        if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'text') return;
        e.preventDefault();
        onDone();
      }}
    >
      <div className="campus-sheet-bar">
        <div className="campus-sheet-tabs" role="tablist" aria-label="Menu">
          {SHEET_TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} aria-controls={`campus-${t.id}`} onClick={() => onTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <button type="button" className="campus-sheet-close" aria-label="Close" title="Close (Esc)" onClick={onDone}>
          ×
        </button>
      </div>
      {top}
      {children}
    </div>
  );
}
