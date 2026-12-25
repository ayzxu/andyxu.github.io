/* The campus's loading screen: dusk over a campus skyline, people walking
   up Walking to the Sky, and a buggy rolling down the progress bar as the
   world gets ready (boot.ts says how far along it really is).

   It sits over the window from the first click until the world has drawn
   its first frames, then lifts off it. While the code is fetched and the
   world built, and while the GPU compiles the shaders, the page itself can
   stall for seconds: everything that moves here is a transform or an
   opacity, which the browser keeps animating through a stall, and the bar
   is a CSS transition aimed at where the stage ends, so it never freezes.

   Light: no images, no three.js, a few hundred bytes of SVG. */
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { createBoot, holdOpening, ORDER, STAGES, TICKER, stageIndex, type Boot } from './boot';
import { BootContext } from './bootContext';
import './campusLoader.css';

/** How long the screen takes to lift off (ms); CSS has the same numbers */
const LEAVE_MS = 760;
const LEAVE_MS_REDUCED = 260;

/** Stars: [left %, top %, size px, delay s] (fixed, so every opening matches) */
const STARS: [number, number, number, number][] = [
  [6, 12, 2, 0.2], [14, 30, 1.5, 1.4], [22, 8, 2.5, 2.1], [31, 22, 1.5, 0.7], [38, 5, 2, 2.8],
  [46, 16, 1.5, 1.1], [53, 28, 2, 3.3], [61, 10, 2.5, 0.4], [68, 24, 1.5, 2.4], [74, 6, 2, 1.7],
  [81, 18, 1.5, 0.9], [88, 9, 2.5, 3.0], [94, 26, 1.5, 1.9], [10, 42, 1.5, 2.6], [57, 40, 1.5, 0.1],
  [85, 38, 2, 1.3], [27, 36, 1.5, 3.6], [42, 32, 2, 2.2],
];

/** Wrap a campus window: the loading screen over it until it's ready */
export function CampusBoot({ children }: { children: ReactNode }) {
  // made while rendering, so it exists before the window inside reports in
  const [boot] = useState(createBoot);
  // The desktop holds back while this is up (boot.ts), until the world is
  // in or the window closes first.
  useLayoutEffect(() => {
    const release = holdOpening();
    const check = () => {
      if (boot.get().stage === 'ready') release();
    };
    check();
    const off = boot.subscribe(check);
    return () => {
      off();
      release();
    };
  }, [boot]);
  return (
    <BootContext.Provider value={boot}>
      <div className="campus-boot">
        {children}
        <CampusLoader boot={boot} />
      </div>
    </BootContext.Provider>
  );
}

function reducedMotion() {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}

export function CampusLoader({ boot }: { boot: Boot }) {
  const state = useSyncExternalStore(boot.subscribe, boot.get, boot.get);
  const stage = state.stage;
  const info = STAGES[stage];
  // the bar starts at 0 and is aimed at the stage's end a frame later, so
  // the first stage has something to travel from
  const [armed, setArmed] = useState(false);
  const [gone, setGone] = useState(false);

  useLayoutEffect(() => {
    let a = 0;
    let b = 0;
    a = requestAnimationFrame(() => {
      b = requestAnimationFrame(() => setArmed(true));
    });
    return () => {
      cancelAnimationFrame(a);
      cancelAnimationFrame(b);
    };
  }, []);

  const leaving = stage === 'ready';
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => setGone(true), reducedMotion() ? LEAVE_MS_REDUCED : LEAVE_MS);
    return () => window.clearTimeout(t);
  }, [leaving]);

  if (gone) return null;

  const target = armed ? info.to : 0;
  const style = {
    '--p': target,
    '--dur': `${armed ? info.est : 0}ms`,
  } as CSSProperties;
  const now = stageIndex(stage);

  return (
    <div className={`campus-loader${leaving ? ' is-leaving' : ''}`} style={style} aria-hidden={leaving || undefined}>
      <div className="cl-sky" aria-hidden>
        {STARS.map(([x, y, r, d], i) => (
          <span key={i} className="cl-star" style={{ left: `${x}%`, top: `${y}%`, width: r, height: r, animationDelay: `${d}s` }} />
        ))}
        <span className="cl-shooting" />
      </div>

      <div className="cl-card">
        <p className="cl-kicker">Carnegie Mellon</p>
        <p className="cl-stage" role="status">
          {info.label}
        </p>
        <div
          className="cl-track"
          role="progressbar"
          aria-label="Opening the campus"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(info.at * 100)}
          aria-valuetext={info.label}
        >
          <span className="cl-bar">
            <span className="cl-fill" />
          </span>
          {ORDER.slice(1).map((s, i) => (
            <span key={s} className={`cl-tick${i + 1 <= now ? ' is-done' : ''}`} style={{ left: `${STAGES[s].at * 100}%` }} />
          ))}
          <span className="cl-rider">
            <Buggy />
          </span>
        </div>
        <div className="cl-ticker" aria-hidden>
          {TICKER.map((line, i) => (
            <span key={line} style={{ animationDelay: `${i * 2.6}s` }}>
              {line}…
            </span>
          ))}
        </div>
      </div>

      <div className="cl-ground" aria-hidden>
        <Skyline />
        <div className="cl-pole">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="cl-walker" style={{ animationDelay: `${i * -2.25}s` }}>
              <Walker />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A Sweepstakes buggy: a low torpedo on three small wheels */
function Buggy() {
  return (
    <svg className="cl-buggy" viewBox="0 0 48 18" width="48" height="18" aria-hidden>
      <path className="cl-buggy-trail" d="M0 10h9M2 6h8M3 14h6" />
      <path className="cl-buggy-body" d="M10 12c0-5 6-8 16-8 9 0 17 3 21 7 1 1 0 2-1 2H11c-1 0-1 0-1-1Z" />
      <path className="cl-buggy-glass" d="M30 6c4 0 8 1 11 4h-9c-1-1-2-3-2-4Z" />
      <circle className="cl-buggy-wheel" cx="16" cy="14.5" r="2.5" />
      <circle className="cl-buggy-wheel" cx="40" cy="14.5" r="2.5" />
    </svg>
  );
}

/** One of the figures on the pole */
function Walker() {
  return (
    <svg viewBox="0 0 10 20" width="5" height="10" aria-hidden>
      <circle cx="5" cy="3" r="2.6" />
      <path d="M5 6v7M5 13l-3 6M5 13l3 6M5 8l-3 4M5 8l3 3" />
    </svg>
  );
}

/** The skyline along the bottom: Margaret Morrison, Baker Hall, Hamerschlag
    with its rotunda, Hunt Library's fins, the College of Fine Arts, trees and
    the Fence. 1200 × 200, standing on y = 200. */
function Skyline() {
  return (
    <svg className="cl-skyline" viewBox="0 0 1200 200" preserveAspectRatio="xMidYMax slice" aria-hidden>
      <g className="cl-bldg">
        {/* Margaret Morrison */}
        <path d="M0 200V150h20v-14h96v14h30v50Z" />
        {/* Baker Hall, long and low */}
        <path d="M146 200V146h40v-8h200v8h40v54Z" />
        {/* Hamerschlag: the hall, its rotunda, the drum and the little dome */}
        <path d="M440 200V122h120V86h22V58h36v28h22v36h120v78Z" />
        <path d="M588 58v-10h24v10Z" />
        <path d="M590 48a10 10 0 0 1 20 0Z" />
        <path d="M599 38h2v-16h-2Z" />
        {/* Hunt Library */}
        <path d="M786 200V104h118v96Z" />
        {/* College of Fine Arts, with its pediment */}
        <path d="M930 200V132h180v68Z" />
        <path d="M920 134l100-30 100 30Z" />
        <path d="M1110 200v-40h90v40Z" />
        {/* trees */}
        <circle cx="132" cy="180" r="18" />
        <circle cx="426" cy="176" r="20" />
        <circle cx="764" cy="178" r="20" />
        <circle cx="918" cy="182" r="16" />
        <circle cx="1124" cy="178" r="20" />
        <path d="M0 196h1200v4H0Z" />
      </g>
      <g className="cl-lit">
        {[200, 236, 272, 308, 344].map((x) => (
          <rect key={`b${x}`} x={x} y="160" width="8" height="12" />
        ))}
        {[470, 500, 530, 670, 700, 730, 584, 608].map((x, i) => (
          <rect key={`h${x}`} x={x} y={i > 5 ? 96 : 140} width="8" height="14" />
        ))}
        {[796, 816, 836, 856, 876].map((x) => (
          <rect key={`u${x}`} x={x} y="116" width="6" height="70" className="cl-fin" />
        ))}
        {[956, 996, 1036, 1076].map((x) => (
          <rect key={`c${x}`} x={x} y="148" width="10" height="16" />
        ))}
      </g>
      {/* the Fence, painted */}
      <g className="cl-fence">
        <path className="cl-fence-a" d="M30 184h86v6H30Z" />
        <path className="cl-fence-b" d="M30 190h86v6H30Z" />
        <path className="cl-fence-post" d="M30 180h4v16h-4ZM58 180h4v16h-4ZM84 180h4v16h-4ZM112 180h4v16h-4Z" />
      </g>
    </svg>
  );
}
