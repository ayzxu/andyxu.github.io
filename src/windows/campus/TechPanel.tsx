/* Under the hood: the cleverest things in the campus (tech.ts), a tab of the
   sheet. What each is, how it's done, how to try it, and for the ones with
   a place of their own a button that takes you there. */
import type { ActivityId } from './activities';
import { Rail } from './Rail';
import { TECH } from './tech';

type Props = {
  /** (on a phone the keys to try it with mean nothing: only the way there is offered) */
  touch?: boolean;
  /** Take me there (not while a game or a race is on) */
  onGo?: (id: ActivityId) => void;
  onDone: () => void;
};

export function TechPanel({ touch, onGo, onDone }: Props) {
  return (
    <div className="campus-sheet-body campus-tech" id="campus-tech" role="tabpanel" aria-label="Under the hood">
      <Rail
        label="Under the hood"
        groups={TECH.map((g) => ({
          id: g.id,
          title: g.title,
          note: String(g.entries.length),
          body: (
            <>
              {g.entries.map((e) => (
                <article key={e.id} className="campus-tech-card">
                  <h3>{e.title}</h3>
                  <p>{e.what}</p>
                  <p className="campus-tech-how">
                    <b>How</b>
                    {e.how}
                  </p>
                  <p className="campus-tech-try" hidden={touch && !e.go}>
                    {!touch && (
                      <span>
                        <b>Try it</b>
                        {e.try}
                      </span>
                    )}
                    {e.go && (
                      <button
                        type="button"
                        className="mac-button"
                        disabled={!onGo}
                        title={onGo ? undefined : 'Once you’ve finished what you’re doing'}
                        onClick={() => onGo?.(e.go!)}
                      >
                        Take me there
                      </button>
                    )}
                  </p>
                  <p className="campus-tech-from">{e.from}</p>
                </article>
              ))}
            </>
          ),
        }))}
      />
      <div className="campus-sheet-foot">
        <button type="button" className="mac-button default" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
