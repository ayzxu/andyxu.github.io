/* The controls page: opened with H or the ? button, it lists every key (or,
   on a phone, every button), what you're doing now first. A tab of the
   sheet (Sheet.tsx): the things you can be doing down the side, the keys
   for the one picked beside them. */
import { controlsPage, type SectionId } from './controls';
import { Rail } from './Rail';

type Props = {
  now: SectionId;
  touch: boolean;
  canFull: boolean;
  full: boolean;
  onFull: () => void;
  /** Kit's guide again (when nothing's on that it would get in the way of) */
  onGuide?: () => void;
  onDone: () => void;
};

export function ControlsPanel({ now, touch, canFull, full, onFull, onGuide, onDone }: Props) {
  const page = controlsPage(now, touch, canFull);
  return (
    <div className="campus-sheet-body campus-controls" id="campus-controls" role="tabpanel" aria-label="Controls">
      <Rail
        // (what you're doing changes under the page: it opens on that again)
        key={now}
        label="Controls for"
        groups={page.map((sec) => ({
          id: sec.id,
          title: sec.title,
          note: sec.id === now ? 'now' : undefined,
          body: (
            <>
              <p className="campus-panel-title">{sec.title}</p>
              <dl className="campus-keys">
                {sec.rows.map((r, i) => (
                  <div key={i}>
                    <dt>
                      {r.keys.map((k, j) => (
                        <kbd key={j}>{k}</kbd>
                      ))}
                    </dt>
                    <dd>{r.what}</dd>
                  </div>
                ))}
              </dl>
            </>
          ),
        }))}
      />
      <div className="campus-sheet-foot">
        {onGuide && (
          <button type="button" className="mac-button" onClick={onGuide}>
            Show me with Kit
          </button>
        )}
        {canFull && (
          <button type="button" className="mac-button" aria-pressed={full} onClick={onFull}>
            {full ? 'Leave full screen' : 'Full screen'}
          </button>
        )}
        <button type="button" className="mac-button default" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
