/* DerbyWindow — Desktop Derby, a kart race made from the site's own
   pieces: the campus for a circuit, its rides for karts, its people for
   rivals. A title card with the grid, a countdown (rev just before GO for
   a rocket start; too soon and it floods), three laps, then the results,
   with your best lap kept.

   W/↑ go · S/↓ brake and reverse · A D or ←/→ steer · Shift or Space to
   hop, held through a corner to drift (let go for the mini-turbo) · R back
   onto the track · Esc pauses · F full screen. On a phone, buttons on
   the screen.

   Loaded only when opened (it brings Three.js and the campus with it). */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Canvas } from '@react-three/fiber';
import { useSettings } from '../../lib/settings';
import { getSfxVolume, isSfxMuted, subscribeSfx } from '../../lib/sounds';
import { isScreensaverUp, subscribeScreensaver } from '../../lib/screensaverState';
import { QUALITY, useCampusGraphics } from '../campus/graphics';
import { cars } from '../campus/trafficSim';
import { people } from '../campus/crowdSim';
import DerbyScene, { type DerbyHud } from './DerbyScene';
import { DerbyRace, PLAYER_SLOT, type Cue } from './sim';
import { formatTime, loadRecords, ordinal } from './race';
import { TRACKS, trackById } from './tracks';
import { Track } from './track';
import { setDerbySettings, useDerbySettings } from './settings';
import './derby.css';

/** Keys that drive, so they're kept from the page (no scrolling) */
const DRIVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space']);

type Banner = { text: string; kind: 'count' | 'go' | 'lap' | 'final' | 'good' | 'bad' | 'finish'; id: number };

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

const sfxVolume = () => (isSfxMuted() ? 0 : getSfxVolume());

/** The browser's Keyboard Lock (Chrome, Edge): in full screen, Esc comes to
    the page (and pauses) instead of leaving full screen (held, it still
    leaves), as in the campus */
type KeyboardLock = { lock?: (keys: string[]) => Promise<void>; unlock?: () => void };
const keyboardLock = () => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
const canFull = typeof document !== 'undefined' && !!document.fullscreenEnabled;

/** The full-screen button's mark: corners out, or (in full screen) in */
function FullIcon({ full }: { full: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      {full ? (
        <path d="M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      ) : (
        <path d="M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      )}
    </svg>
  );
}

export default function DerbyWindow() {
  const { theme } = useSettings();
  const graphics = useCampusGraphics();
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const touch = useMedia('(pointer: coarse)');
  const volume = useSyncExternalStore(subscribeSfx, sfxVolume, sfxVolume);
  const { assist, track } = useDerbySettings();
  // a new race (and the scene round it) for each track chosen
  const race = useMemo(() => new DerbyRace(trackById(track), undefined, Math.floor(Math.random() * 1e6)), [track]);
  useEffect(() => {
    race.assist = assist;
  }, [race, assist]);
  useSyncExternalStore(race.subscribe, race.getVersion, race.getVersion);
  const root = useRef<HTMLDivElement>(null);
  const hud = useRef<DerbyHud>({ place: null, lap: null, time: null, lapTime: null, speed: null, meter: null, map: null, standings: null, wrong: null, rush: null });
  const keys = useRef(new Set<string>());
  const [banner, setBanner] = useState<Banner | null>(null);
  const [wipe, setWipe] = useState(0);
  // the lights stay up, all green, for a moment after GO
  const [green, setGreen] = useState(false);

  /* --- Full screen: the race alone, filling the display --------------------- */
  const [full, setFull] = useState(false);
  // the race now (a new one for each track chosen), for the listener below,
  // which lives as long as the window: choosing a track mustn't leave full screen
  const current = useRef(race);
  useEffect(() => {
    current.current = race;
  }, [race]);
  useEffect(() => {
    const el = root.current;
    const onChange = () => {
      const on = !!el && document.fullscreenElement === el;
      setFull(on);
      if (on) void keyboardLock()?.lock?.(['Escape']).catch(() => {});
      else {
        keyboardLock()?.unlock?.();
        // thrown out of full screen mid-race (Esc, where the browser keeps it): paused
        const r = current.current;
        if (r.phase === 'racing' || r.phase === 'countdown') r.setPaused(true);
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      // only when the window closes
      if (el && document.fullscreenElement === el) void document.exitFullscreen().catch(() => {});
    };
  }, []);
  const toggleFull = () => {
    const el = root.current;
    if (!el) return;
    if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => {});
    else void el.requestFullscreen?.().catch(() => {});
    el.focus();
  };

  /* the campus's traffic and crowd stay off the closed circuit */
  useEffect(() => {
    const parked = cars.splice(0);
    const crowd = people.splice(0);
    return () => {
      cars.push(...parked);
      people.push(...crowd);
    };
  }, []);

  useEffect(() => {
    root.current?.focus();
  }, []);

  /* --- Keys and buttons to the kart -------------------------------------------- */
  const feed = useCallback(() => {
    const k = keys.current;
    const has = (...codes: string[]) => codes.some((c) => k.has(c));
    race.player.input = {
      throttle: has('KeyW', 'ArrowUp', 'TouchGas') ? 1 : 0,
      brake: has('KeyS', 'ArrowDown', 'TouchBrake') ? 1 : 0,
      steer: (has('KeyA', 'ArrowLeft', 'TouchLeft') ? 1 : 0) - (has('KeyD', 'ArrowRight', 'TouchRight') ? 1 : 0),
      drift: has('ShiftLeft', 'ShiftRight', 'Space', 'TouchDrift'),
    };
  }, [race]);
  const press = (code: string, on: boolean) => {
    if (on) keys.current.add(code);
    else keys.current.delete(code);
    feed();
  };

  const start = useCallback(() => {
    if (race.phase !== 'title') race.reset();
    setWipe((w) => w + 1);
    race.start();
    root.current?.focus();
  }, [race]);
  const toTitle = () => {
    race.reset();
    setBanner(null);
    root.current?.focus();
  };
  const pause = (on: boolean) => {
    if (on && race.phase !== 'countdown' && race.phase !== 'racing') return;
    race.setPaused(on);
    keys.current.clear();
    feed();
    if (!on) root.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (DRIVE_KEYS.has(e.code)) {
      e.preventDefault();
      press(e.code, true);
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      if (race.paused) pause(false);
      else pause(true);
    } else if (e.code === 'Enter') {
      // (a focused button takes Enter itself, as a click)
      if (e.target instanceof HTMLButtonElement) return;
      if (race.phase === 'title' || race.results) {
        e.preventDefault();
        start();
      }
    } else if (e.code === 'KeyR') {
      race.rescuePlayer();
    } else if (e.code === 'KeyF' && canFull) {
      e.preventDefault();
      toggleFull();
    }
  };
  const onKeyUp = (e: React.KeyboardEvent) => {
    if (DRIVE_KEYS.has(e.code)) press(e.code, false);
  };
  // clicking away mid-race pauses it (and lets go of the keys)
  const onBlur = (e: React.FocusEvent) => {
    if (root.current?.contains(e.relatedTarget as Node | null)) return;
    keys.current.clear();
    feed();
    if (race.phase === 'racing' || race.phase === 'countdown') race.setPaused(true);
  };
  // and so does its going out of sight: another tab, or the screensaver over
  // it (where nothing's drawn, so the race couldn't go on anyway)
  useEffect(() => {
    const away = () => {
      if ((document.hidden || isScreensaverUp()) && (race.phase === 'racing' || race.phase === 'countdown')) race.setPaused(true);
    };
    document.addEventListener('visibilitychange', away);
    const unsubscribe = subscribeScreensaver(away);
    return () => {
      document.removeEventListener('visibilitychange', away);
      unsubscribe();
    };
  }, [race]);

  /* --- What the race says ------------------------------------------------------------ */
  const bannerId = useRef(0);
  const onCue = useCallback((c: Cue) => {
    const show = (text: string, kind: Banner['kind']) => setBanner({ text, kind, id: ++bannerId.current });
    if (c.kind === 'count') show(String(c.n), 'count');
    else if (c.kind === 'go') {
      show('GO!', 'go');
      setGreen(true);
    } else if (c.kind === 'stunt') show('Big air! Boost', 'good');
    else if (c.kind === 'lap') show(c.final ? 'Final lap!' : `Lap ${c.lap}`, c.final ? 'final' : 'lap');
    else if (c.kind === 'rocket') show('Rocket start!', 'good');
    else if (c.kind === 'stall') show('Flooded it!', 'bad');
    else if (c.kind === 'finish') show(`Finish! ${ordinal(c.place)}`, 'finish');
  }, []);
  useEffect(() => {
    if (!green) return;
    const t = window.setTimeout(() => setGreen(false), 1000);
    return () => window.clearTimeout(t);
  }, [green]);
  useEffect(() => {
    if (!banner) return;
    const t = window.setTimeout(() => setBanner((b) => (b?.id === banner.id ? null : b)), banner.kind === 'count' ? 950 : banner.kind === 'finish' ? 2600 : 1500);
    return () => window.clearTimeout(t);
  }, [banner]);

  const modern = theme === 'modern';
  const q = QUALITY[graphics.quality];
  const phase = race.phase;
  const racing = phase === 'countdown' || phase === 'racing' || (phase === 'finished' && !race.results);
  const laps = race.track.def.laps;
  // the countdown's lamps: how many lit, and green on GO
  const lit = phase === 'countdown' ? Math.max(0, Math.min(3, Math.floor(race.clock + 4))) : 3;

  return (
    <div
      ref={root}
      className={`derby-content${touch ? ' is-touch' : ''}`}
      tabIndex={0}
      role="application"
      aria-roledescription="kart race"
      aria-label="Desktop Derby. W or the up arrow to go, S or down to brake, A and D or the left and right arrows to steer, Shift or Space to hop and, held through a corner, to drift; let go for a boost. R puts you back on the track, Escape pauses."
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={onBlur}
    >
      <Canvas
        className="derby-canvas"
        shadows="percentage"
        dpr={modern ? q.dpr : 1}
        gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }}
        camera={{ fov: graphics.fov, near: 0.2, far: 1500, position: [0, 80, 0] }}
      >
        <DerbyScene race={race} theme={theme} graphics={graphics} still={still} volume={volume} hud={hud} onCue={onCue} assist={assist} />
      </Canvas>

      {/* --- the HUD while racing --- */}
      {!still && (
        <div
          className="derby-rush"
          aria-hidden
          ref={(el) => {
            hud.current.rush = el;
          }}
        />
      )}
      <div className="derby-hud" hidden={!racing} aria-hidden={!racing}>
        <div className="derby-place">
          <b
            ref={(el) => {
              hud.current.place = el;
            }}
          >
            {ordinal(PLAYER_SLOT + 1)}
          </b>
          <small>/{race.racers.length}</small>
        </div>
        <div className="derby-lap">
          <small>Lap</small>
          <b
            ref={(el) => {
              hud.current.lap = el;
            }}
          >
            1/{laps}
          </b>
        </div>
        <div className="derby-clock">
          <b
            ref={(el) => {
              hud.current.time = el;
            }}
          >
            0:00.00
          </b>
          <small>
            Lap{' '}
            <span
              ref={(el) => {
                hud.current.lapTime = el;
              }}
            >
              0:00.00
            </span>
          </small>
          <small>Best {race.records.bestLap !== null ? formatTime(race.records.bestLap) : '—'}</small>
        </div>
        <div className="derby-item" title="Items arrive in the next update">
          <span aria-hidden />
          <small>Item</small>
        </div>
        <ol
          className="derby-standings"
          ref={(el) => {
            hud.current.standings = el;
          }}
        >
          {race.racers.map((r) => (
            <li key={r.index} />
          ))}
        </ol>
        <div
          className="derby-meter"
          ref={(el) => {
            hud.current.meter = el;
          }}
        >
          <b>Drift</b>
          <span className="derby-meter-bar" aria-hidden>
            <i />
            <em style={{ left: `${(0.65 / 2.3) * 100}%` }} />
            <em style={{ left: `${(1.4 / 2.3) * 100}%` }} />
          </span>
          <small>
            <span
              ref={(el) => {
                hud.current.speed = el;
              }}
            >
              0
            </span>{' '}
            km/h
          </small>
        </div>
        <canvas
          className="derby-map"
          width={150}
          height={150}
          ref={(el) => {
            hud.current.map = el;
          }}
          aria-hidden
        />
        <p
          className="derby-wrong"
          hidden
          ref={(el) => {
            hud.current.wrong = el;
          }}
        >
          Wrong way!
        </p>
      </div>

      {(phase === 'countdown' || (green && phase === 'racing')) && (
        <div className={`derby-lights${phase !== 'countdown' ? ' is-go' : ''}`} aria-hidden>
          {[0, 1, 2].map((k) => (
            <i key={k} className={k < lit ? 'on' : ''} />
          ))}
        </div>
      )}
      {banner && (
        <p key={`banner-${banner.id}`} className={`derby-banner derby-banner-${banner.kind}`} role="status">
          {banner.text}
        </p>
      )}
      {wipe > 0 && !still && <Wipe key={`wipe-${wipe}`} />}

      {canFull && !race.paused && (
        <button
          type="button"
          className={`derby-full${touch && racing ? ' is-touch' : ''}${racing ? '' : ' is-corner'}`}
          aria-pressed={full}
          aria-label={full ? 'Leave full screen' : 'Full screen'}
          title={full ? 'Leave full screen (F)' : 'Full screen (F)'}
          onClick={toggleFull}
        >
          <FullIcon full={full} />
        </button>
      )}

      {phase === 'title' && <TitleCard race={race} onStart={start} touch={touch} />}
      {race.paused && (
        <div className="derby-panel derby-pause" role="dialog" aria-label="Paused">
          <h2>Paused</h2>
          <div className="derby-buttons">
            <button type="button" className="mac-button default" onClick={() => pause(false)} autoFocus>
              Resume
            </button>
            <button
              type="button"
              className="mac-button"
              onClick={() => {
                race.setPaused(false);
                start();
              }}
            >
              Restart
            </button>
            <button
              type="button"
              className="mac-button"
              onClick={() => {
                race.setPaused(false);
                toTitle();
              }}
            >
              Quit to title
            </button>
            {canFull && (
              <button type="button" className="mac-button" onClick={toggleFull}>
                {full ? 'Exit full screen' : 'Full screen'}
              </button>
            )}
          </div>
          <AssistToggle />
          <Controls touch={touch} />
        </div>
      )}
      {race.results && <Results race={race} onAgain={start} onTitle={toTitle} />}

      {touch && racing && !race.paused && (
        <div className="derby-touch">
          <div className="derby-touch-steer">
            <TouchButton code="TouchLeft" label="Steer left" press={press}>
              ◀
            </TouchButton>
            <TouchButton code="TouchRight" label="Steer right" press={press}>
              ▶
            </TouchButton>
          </div>
          <div className="derby-touch-pedals">
            <TouchButton code="TouchDrift" label="Hop and drift" press={press}>
              Drift
            </TouchButton>
            <TouchButton code="TouchBrake" label="Brake" press={press}>
              Brake
            </TouchButton>
            <TouchButton code="TouchGas" label="Go" press={press} big>
              Go
            </TouchButton>
          </div>
        </div>
      )}
      {touch && racing && !race.paused && (
        <button type="button" className="derby-touch-pause" aria-label="Pause" onClick={() => pause(true)}>
          II
        </button>
      )}
    </div>
  );
}

function TouchButton({ code, label, press, big, children }: { code: string; label: string; press: (code: string, on: boolean) => void; big?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className={`derby-touch-btn${big ? ' is-big' : ''}`}
      aria-label={label}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        press(code, true);
      }}
      onPointerUp={() => press(code, false)}
      onPointerCancel={() => press(code, false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}

/** The steering assist, on or off (a switch, kept between visits) */
function AssistToggle() {
  const { assist } = useDerbySettings();
  return (
    <label className="derby-assist">
      <input type="checkbox" checked={assist} onChange={(e) => setDerbySettings({ assist: e.target.checked })} />
      <span>
        <b>Steering assist</b> <small>{assist ? 'on: an antenna on your kart steers you off the barriers' : 'off'}</small>
      </span>
    </label>
  );
}

function Controls({ touch }: { touch: boolean }) {
  return touch ? (
    <p className="derby-controls">◀ ▶ steer · Go · Brake · hold Drift through a corner, let go to boost</p>
  ) : (
    <p className="derby-controls">
      <kbd>W</kbd> go · <kbd>S</kbd> brake · <kbd>A</kbd> <kbd>D</kbd> steer · hold <kbd>Shift</kbd> through a corner to drift, let go to boost · <kbd>R</kbd> back on track · <kbd>Esc</kbd> pause{canFull && (
        <>
          {' '}
          · <kbd>F</kbd> full screen
        </>
      )}
    </p>
  );
}

/** The title card: the derby's name, the circuit, the grid, and the go */
/** A track's line, small, as an SVG path fitted to a box */
function outline(def: (typeof TRACKS)[number], size: number): string {
  const t = new Track(def);
  const pts = t.lanes.flatMap((L) => L.pts);
  const xs = pts.map((p) => p.x);
  const zs = pts.map((p) => p.z);
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const span = Math.max(Math.max(...xs) - x0, Math.max(...zs) - z0) || 1;
  const k = (size - 8) / span;
  const ox = (size - (Math.max(...xs) - x0) * k) / 2;
  const oz = (size - (Math.max(...zs) - z0) * k) / 2;
  return t.lanes
    .map((L) => {
      const d = L.pts.filter((_, i) => i % 3 === 0).map((p, i) => `${i ? 'L' : 'M'}${(ox + (p.x - x0) * k).toFixed(1)} ${(oz + (p.z - z0) * k).toFixed(1)}`);
      return d.join('') + (L.closed ? 'Z' : '');
    })
    .join('');
}
const OUTLINES = new Map<string, string>();
const outlineOf = (def: (typeof TRACKS)[number]) => {
  if (!OUTLINES.has(def.id)) OUTLINES.set(def.id, outline(def, 64));
  return OUTLINES.get(def.id)!;
};
const TIME_WORD: Record<string, string> = { morning: 'Morning', afternoon: 'Afternoon', golden: 'Golden hour', night: 'Night' };

/** The three tracks, to pick from: each one's line, laps, time of day and your best lap there */
function TrackPicker({ chosen }: { chosen: string }) {
  return (
    <div className="derby-tracks" role="radiogroup" aria-label="Track">
      {TRACKS.map((def) => {
        const best = loadRecords(def.id).bestLap;
        return (
          <button
            key={def.id}
            type="button"
            role="radio"
            aria-checked={def.id === chosen}
            className="derby-track-pick"
            data-time={def.time ?? 'afternoon'}
            onClick={() => setDerbySettings({ track: def.id })}
          >
            <svg viewBox="0 0 64 64" aria-hidden>
              <path d={outlineOf(def)} />
            </svg>
            <b>{def.name}</b>
            <small>
              {def.laps} laps · {TIME_WORD[def.time ?? 'afternoon']}
            </small>
            <small>{best !== null ? `Best lap ${formatTime(best)}` : 'No lap yet'}</small>
          </button>
        );
      })}
    </div>
  );
}

function TitleCard({ race, onStart, touch }: { race: DerbyRace; onStart: () => void; touch: boolean }) {
  const def = race.track.def;
  const rec = race.records;
  // the grid, pole first
  const grid = [...race.racers].sort((a, b) => a.slot - b.slot);
  return (
    <div className="derby-panel derby-title" role="dialog" aria-label="Desktop Derby">
      <h1 className="derby-logo">
        <span>Desktop</span>
        <span>Derby</span>
      </h1>
      <TrackPicker chosen={def.id} />
      <p className="derby-track">
        <b>
          {def.name} · {def.laps} laps
        </b>
        <small>{def.blurb}</small>
      </p>
      <ol className="derby-grid">
        {grid.map((r) => (
          <li key={r.index} data-you={r === race.player ? 'yes' : 'no'} style={{ '--racer': r.profile.colour } as React.CSSProperties}>
            <span className="derby-grid-slot">P{r.slot + 1}</span>
            <b>{r.profile.name}</b>
            <small>{r.profile.note}</small>
          </li>
        ))}
      </ol>
      <p className="derby-records">
        {rec.bestLap === null ? 'No records yet: set one.' : `Best lap ${formatTime(rec.bestLap)}${rec.bestRace !== null ? ` · best race ${formatTime(rec.bestRace)}` : ''}`}
      </p>
      <div className="derby-buttons">
        <button type="button" className="mac-button default derby-go" onClick={onStart} autoFocus>
          Start race
        </button>
      </div>
      <AssistToggle />
      <Controls touch={touch} />
      <p className="derby-tip">Hold the throttle just before GO for a rocket start.</p>
    </div>
  );
}

function Results({ race, onAgain, onTitle }: { race: DerbyRace; onAgain: () => void; onTitle: () => void }) {
  const results = race.results!;
  const you = results.find((r) => r.you);
  const laps = race.player.progress.splits.map((t, k, a) => t - (k ? a[k - 1] : 0));
  return (
    <div className="derby-panel derby-results" role="dialog" aria-label="Results">
      <h2>{you ? `You finished ${ordinal(you.place)}` : 'Results'}</h2>
      <table className="derby-table">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Racer</th>
            <th scope="col">Time</th>
            <th scope="col">Best lap</th>
          </tr>
        </thead>
        <tbody>
          {results.map((r) => (
            <tr key={r.index} data-you={r.you ? 'yes' : 'no'} style={{ '--racer': r.colour } as React.CSSProperties}>
              <td>{r.place}</td>
              <td>
                <i className="derby-chip" aria-hidden />
                {r.name}
              </td>
              <td>{r.time === null ? '—' : r.done ? formatTime(r.time) : <span title="Still racing: a guess from their pace">≈ {formatTime(r.time)}</span>}</td>
              <td>{r.bestLap !== null ? formatTime(r.bestLap) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="derby-laps">
        Your laps: {laps.map((t) => formatTime(t)).join(' · ')}
        {race.newRecord.lap && <b className="derby-new"> New best lap!</b>}
        {race.newRecord.race && <b className="derby-new"> New best race!</b>}
      </p>
      <div className="derby-buttons">
        <button type="button" className="mac-button default" onClick={onAgain} autoFocus>
          Race again
        </button>
        <button type="button" className="mac-button" onClick={onTitle}>
          Title
        </button>
      </div>
    </div>
  );
}

/** Into the race: checks flipping away, a diagonal at a time */
function Wipe() {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setDone(true), 1100);
    return () => window.clearTimeout(t);
  }, []);
  if (done) return null;
  const cols = 12;
  const rows = 8;
  return (
    <div className="derby-wipe" aria-hidden>
      {Array.from({ length: cols * rows }, (_, i) => {
        const c = i % cols;
        const r = Math.floor(i / cols);
        return <span key={i} className={(c + r) % 2 ? 'dark' : 'light'} style={{ animationDelay: `${(c + r) * 0.035}s` }} />;
      })}
    </div>
  );
}
