/* The controls page: opened with H or the ? button, it lists every key (or,
   on a phone, every button), what you're doing now first */
import { controlsPage, type SectionId } from './controls';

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
  return (
    <div className="campus-panel campus-controls" id="campus-controls" role="dialog" aria-label="Controls">
      {controlsPage(now, touch, canFull).map((sec) => (
        <section key={sec.id} aria-label={sec.title}>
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
        </section>
      ))}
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
  );
}
