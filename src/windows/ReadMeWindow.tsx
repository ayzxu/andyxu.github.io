/* ReadMeWindow — the intro window, opened by default when the desktop boots.
   Mirrors the old Home hero: greeting, blurb, portrait and social links. */

import { intro, socials } from '../data/experience';
import MacImg from '../components/MacImg';
import type { WindowId } from '../components/windowConfig';
import { README_CHECKLIST } from '../lib/readmeChecklist';
import { useViewport } from '../hooks/useViewport';
import { isCompactIcons } from '../lib/windowBounds';

type ReadMeWindowProps = {
  onOpenWindow: (id: WindowId) => void;
  /** Windows the visitor has already opened — checked off automatically */
  visited: Set<WindowId>;
};

const TOUR = README_CHECKLIST;

export default function ReadMeWindow({ onOpenWindow, visited }: ReadMeWindowProps) {
  const done = TOUR.filter((t) => visited.has(t.id)).length;
  const phone = isCompactIcons(useViewport());
  return (
    <div className="readme-content">
      {/* Two columns when the window is wide enough (container query);
          stacked intro-then-checklist otherwise. */}
      <div className="readme-columns">
        <div className="readme-intro">
          <div className="win-h">{intro.heading}</div>

          <MacImg
            src={intro.portrait}
            alt="Andy Xu"
            decoding="async"
            className="bw-img pixelated readme-portrait"
          />

          <p>{intro.body}</p>
        </div>

        <div className="readme-tour-pane">
          <hr className="mac-rule readme-tour-rule" />
          <div className="win-sub">
            Things to check out{' '}
            <span className="readme-tour-count">
              ({done}/{TOUR.length})
            </span>
          </div>
          <div className="readme-tour">
            {TOUR.map((item) => {
              const checked = visited.has(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`tour-item${checked ? ' done' : ''}`}
                  onClick={() => onOpenWindow(item.id)}
                >
                  <span
                    className={`tour-box${checked ? ' checked' : ''}`}
                    aria-hidden
                  />
                  <span className="tour-label">{item.label}</span>
                </button>
              );
            })}
          </div>
          {done === TOUR.length && (
            <p className="win-meta" style={{ marginTop: 6 }}>
              You&apos;ve seen it all.
            </p>
          )}
        </div>
      </div>

      <hr className="mac-rule" />

      <div className="readme-links-row">
        <button
          type="button"
          className="mac-button default"
          onClick={() => onOpenWindow('resume')}
        >
          View Résumé
        </button>
        <p style={{ margin: 0 }}>
          {socials.map((s, i) => (
            <span key={s.name}>
              <a
                href={s.url}
                target={s.url.startsWith('http') ? '_blank' : undefined}
                rel={s.url.startsWith('http') ? 'noreferrer' : undefined}
              >
                {s.name}
              </a>
              {i < socials.length - 1 ? '  •  ' : ''}
            </span>
          ))}
        </p>
      </div>

      <p className="win-meta" style={{ marginTop: 14 }}>
        {phone
          ? 'Tap an app on the home screen to explore.'
          : 'Double-click a folder on the desktop to explore.'}
      </p>
    </div>
  );
}
