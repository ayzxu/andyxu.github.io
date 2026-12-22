/* Rail — a list of headings down the left, and the one picked beside it:
   how the sheet (Sheet.tsx) fits a long page (every key, every setting) in
   the view without a scroll bar a mile long. Every pane is in the page all
   along, the ones not picked hidden, so a search of it finds them. */
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { railStep } from './sheetTabs';

export type RailGroup = {
  id: string;
  title: string;
  /** a word beside the title ("now") */
  note?: string;
  body: ReactNode;
};

export function Rail({ label, groups }: { label: string; groups: RailGroup[] }) {
  const base = useId();
  const [picked, setPicked] = useState(groups[0]?.id);
  // (a heading that's gone, as the page changes under it: the first again)
  const at = Math.max(0, groups.findIndex((g) => g.id === picked));
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = railStep(at, groups.length, e.key);
    if (next === at) return;
    e.preventDefault();
    setPicked(groups[next].id);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div className="campus-rail">
      <div className="campus-rail-list" role="tablist" aria-label={label} aria-orientation="vertical" onKeyDown={onKeyDown}>
        {groups.map((g, i) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            id={`${base}-tab-${g.id}`}
            aria-selected={i === at}
            aria-controls={`${base}-pane-${g.id}`}
            tabIndex={i === at ? 0 : -1}
            onClick={() => setPicked(g.id)}
          >
            <span>{g.title}</span>
            {g.note && <em>{g.note}</em>}
          </button>
        ))}
      </div>
      {groups.map((g, i) => (
        <section key={g.id} className="campus-rail-pane" role="tabpanel" id={`${base}-pane-${g.id}`} aria-labelledby={`${base}-tab-${g.id}`} hidden={i !== at}>
          {g.body}
        </section>
      ))}
    </div>
  );
}
