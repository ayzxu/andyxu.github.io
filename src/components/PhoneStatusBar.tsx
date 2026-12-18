/* PhoneStatusBar — the phone's status bar, in place of the Mac's menu bar:
   the time on the left, signal, Wi-Fi and battery on the right. Tapping it
   (or pulling down from it) opens Control Center, which holds what the
   Apple menu holds on a computer: sound, the look, the tour, Orbit and
   shutting down. */

import { useEffect, useRef, useState } from 'react';
import {
  getSfxVolume,
  isSfxMuted,
  setSfxMuted,
  setSfxVolume,
  subscribeSfx,
} from '../lib/sounds';
import { getSettings, settingsTitle, useSettings } from '../lib/settings';
import { centreOf, switchTheme } from '../lib/themeSwitch';
import type { WindowId } from './windowConfig';

type PhoneStatusBarProps = {
  /** An app fills the screen (the bar takes the app's colours) */
  inApp: boolean;
  onOpenWindow: (id: WindowId) => void;
  onShutDown: () => void;
  onOrbit: () => void;
  onReplayTour: () => void;
};

/** How far a finger must pull down from the bar to open Control Center */
const PULL_PX = 24;

export default function PhoneStatusBar({
  inApp,
  onOpenWindow,
  onShutDown,
  onOrbit,
  onReplayTour,
}: PhoneStatusBarProps) {
  const settings = useSettings();
  const [clock, setClock] = useState(() => formatClock(getSettings().clock24h));
  const [open, setOpen] = useState(false);
  const pull = useRef<number | null>(null);

  useEffect(() => {
    const tick = () => setClock(formatClock(getSettings().clock24h));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [settings.clock24h]);

  return (
    <>
      <button
        type="button"
        className={`phone-status${inApp ? ' phone-status--app' : ''}`}
        aria-label="Control Center"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        onPointerDown={(e) => {
          pull.current = e.clientY;
        }}
        onPointerMove={(e) => {
          if (pull.current !== null && e.clientY - pull.current > PULL_PX) {
            pull.current = null;
            setOpen(true);
          }
        }}
        onPointerUp={() => {
          pull.current = null;
        }}
      >
        <span className="phone-status-time">{clock}</span>
        <span className="phone-status-icons" aria-hidden>
          <SignalGlyph />
          <WifiGlyph />
          <BatteryGlyph />
        </span>
      </button>

      {open && (
        <ControlCenter
          onClose={() => setOpen(false)}
          onOpenWindow={onOpenWindow}
          onShutDown={onShutDown}
          onOrbit={onOrbit}
          onReplayTour={onReplayTour}
        />
      )}
    </>
  );
}

type ControlCenterProps = Omit<PhoneStatusBarProps, 'inApp'> & { onClose: () => void };

function ControlCenter({ onClose, onOpenWindow, onShutDown, onOrbit, onReplayTour }: ControlCenterProps) {
  const settings = useSettings();
  const modern = settings.theme === 'modern';
  const [muted, setMuted] = useState(isSfxMuted);
  const [volume, setVolume] = useState(getSfxVolume);
  const panelRef = useRef<HTMLDivElement>(null);
  const swipe = useRef<number | null>(null);

  useEffect(
    () =>
      subscribeSfx(() => {
        setMuted(isSfxMuted());
        setVolume(getSfxVolume());
      }),
    [],
  );

  // Escape closes it; focus goes in (once, on open), so the keyboard and
  // screen readers land there. onClose is read through a ref: it's a new
  // function every render, and re-running this would steal focus back.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const changeVolume = (value: number) => {
    setSfxVolume(value);
    setVolume(value);
    if (muted && value > 0) {
      setSfxMuted(false);
      setMuted(false);
    }
  };

  /** Close first, so the app opens on a clear screen */
  const then = (fn: () => void) => () => {
    onClose();
    fn();
  };

  const silent = muted || volume === 0;

  return (
    <div
      className="phone-cc"
      onClick={onClose}
      onPointerDown={(e) => {
        swipe.current = e.clientY;
      }}
      onPointerUp={(e) => {
        // a swipe up anywhere puts it away, as on iOS
        const onSlider = e.target instanceof HTMLInputElement;
        if (!onSlider && swipe.current !== null && swipe.current - e.clientY > 40) onClose();
        swipe.current = null;
      }}
    >
      <div
        ref={panelRef}
        className="phone-cc-panel"
        role="dialog"
        aria-label="Control Center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="phone-cc-grid">
          <button
            type="button"
            className={`phone-cc-tile phone-cc-tile--round${silent ? '' : ' is-on'}`}
            aria-pressed={!silent}
            onClick={() => {
              const next = !muted;
              setSfxMuted(next);
              setMuted(next);
            }}
          >
            <SpeakerGlyph off={silent} />
            <span className="phone-cc-label">{silent ? 'Sounds off' : 'Sounds on'}</span>
          </button>
          <button
            type="button"
            className="phone-cc-tile phone-cc-tile--round"
            onClick={(e) => switchTheme(modern ? 'classic' : 'modern', centreOf(e.currentTarget))}
          >
            <AppearanceGlyph />
            <span className="phone-cc-label">{modern ? '1984 look' : 'Modern look'}</span>
          </button>

          <label className="phone-cc-slider">
            <span className="phone-cc-label">Sound effects</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(volume * 100)}
              onChange={(e) => changeVolume(Number(e.target.value) / 100)}
              onClick={(e) => e.stopPropagation()}
              aria-label="Sound effects volume"
              style={{ '--phone-cc-fill': `${Math.round(volume * 100)}%` } as React.CSSProperties}
            />
          </label>

          <button type="button" className="phone-cc-tile" onClick={then(() => onOpenWindow('settings'))}>
            <span className="phone-cc-name">{settingsTitle(settings.theme)}</span>
          </button>
          <button type="button" className="phone-cc-tile" onClick={then(() => onOpenWindow('calc'))}>
            <span className="phone-cc-name">Calculator</span>
          </button>
          <button type="button" className="phone-cc-tile" onClick={then(() => onOpenWindow('puzzle'))}>
            <span className="phone-cc-name">Puzzle</span>
          </button>
          <button type="button" className="phone-cc-tile" onClick={then(onReplayTour)}>
            <span className="phone-cc-name">Replay Tour</span>
          </button>
          <button type="button" className="phone-cc-tile" onClick={then(onOrbit)}>
            <span className="phone-cc-name">Orbit</span>
          </button>
          <button type="button" className="phone-cc-tile phone-cc-tile--power" onClick={then(onShutDown)}>
            <span className="phone-cc-name">Shut Down</span>
          </button>
        </div>
        <p className="phone-cc-hint">Tap outside or swipe up to close</p>
      </div>
    </div>
  );
}

/* "8:23" — a phone leaves off AM and PM — or "20:23" */
function formatClock(h24: boolean): string {
  const d = new Date();
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return h24 ? `${String(h).padStart(2, '0')}:${m}` : `${h % 12 || 12}:${m}`;
}

/* --- Glyphs, drawn for this site ----------------------------------------- */

function SignalGlyph() {
  return (
    <svg className="phone-glyph phone-glyph--signal" viewBox="0 0 18 12">
      <rect x="0" y="8" width="3" height="4" rx="0.8" fill="currentColor" />
      <rect x="5" y="5.5" width="3" height="6.5" rx="0.8" fill="currentColor" />
      <rect x="10" y="3" width="3" height="9" rx="0.8" fill="currentColor" />
      <rect x="15" y="0" width="3" height="12" rx="0.8" fill="currentColor" />
    </svg>
  );
}

function WifiGlyph() {
  return (
    <svg className="phone-glyph phone-glyph--wifi" viewBox="0 0 16 12">
      <path fill="currentColor" d="M8 12 5.6 9.4a3.4 3.4 0 0 1 4.8 0z" />
      <path fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" d="M3.6 6.9a6.2 6.2 0 0 1 8.8 0" />
      <path fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" d="M1.1 4.2a9.8 9.8 0 0 1 13.8 0" />
    </svg>
  );
}

function BatteryGlyph() {
  return (
    <svg className="phone-glyph phone-glyph--battery" viewBox="0 0 27 13">
      <rect x="0.6" y="0.6" width="22.8" height="11.8" rx="3.4" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.1" />
      <rect x="2.3" y="2.3" width="16.5" height="8.4" rx="1.9" fill="currentColor" />
      <path fill="currentColor" fillOpacity="0.45" d="M25 4.4v4.2a2.2 2.2 0 0 0 0-4.2z" />
    </svg>
  );
}

function SpeakerGlyph({ off }: { off: boolean }) {
  return (
    <svg className="phone-cc-glyph" viewBox="0 0 20 16" aria-hidden>
      <path
        fill="currentColor"
        d="M2.5 5.4h2.6L8.8 2.3c.6-.5 1.4-.1 1.4.7v10c0 .8-.8 1.2-1.4.7l-3.7-3.1H2.5c-.6 0-1-.4-1-1V6.4c0-.6.4-1 1-1z"
      />
      <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        {off ? (
          <path d="m13.4 5.6 4.2 4.8m0-4.8-4.2 4.8" />
        ) : (
          <>
            <path d="M12.9 5.4c.7.7 1.1 1.6 1.1 2.6s-.4 1.9-1.1 2.6" />
            <path d="M15.2 3.3c1.2 1.2 1.9 2.9 1.9 4.7s-.7 3.5-1.9 4.7" />
          </>
        )}
      </g>
    </svg>
  );
}

function AppearanceGlyph() {
  return (
    <svg className="phone-cc-glyph" viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path fill="currentColor" d="M8 1.4a6.6 6.6 0 0 1 0 13.2z" />
    </svg>
  );
}
