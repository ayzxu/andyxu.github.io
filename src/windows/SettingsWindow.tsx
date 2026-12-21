/* SettingsWindow — the Control Panel (System Settings in the modern look).
   The controls a Mac has always had, applied to this one: how it looks, the
   desktop picture, sound, the menu bar, the screen saver and double-click
   speed. Every change applies at once and is remembered (lib/settings). */

import { useEffect, useState } from 'react';
import {
  SCREENSAVER_CHOICES,
  updateSettings,
  useSettings,
  type DoubleClickSpeed,
  type Theme,
} from '../lib/settings';
import { WALLPAPERS } from '../lib/wallpapers';
import { thumbFor } from '../lib/thumbs';
import { centreOf, switchTheme } from '../lib/themeSwitch';
import {
  getSfxVolume,
  isSfxMuted,
  setSfxMuted,
  setSfxVolume,
  subscribeSfx,
} from '../lib/sounds';

type SettingsWindowProps = {
  /** Starts the AndyAI tour over (owned by the Desktop) */
  onReplayTour: () => void;
};

const THEMES: { id: Theme; name: string; blurb: string }[] = [
  { id: 'classic', name: 'Classic', blurb: 'The 1984 Macintosh, in black and white' },
  { id: 'modern', name: 'Modern', blurb: 'A Mac from today, in full color' },
];

const DOUBLE_CLICK: { id: DoubleClickSpeed; name: string }[] = [
  { id: 'slow', name: 'Slow' },
  { id: 'medium', name: 'Medium' },
  { id: 'fast', name: 'Fast' },
];

function minutesLabel(m: number): string {
  return m === 0 ? 'Never' : `${m} min`;
}

export default function SettingsWindow({ onReplayTour }: SettingsWindowProps) {
  const settings = useSettings();

  const [volume, setVolume] = useState(getSfxVolume);
  const [muted, setMuted] = useState(isSfxMuted);
  useEffect(
    () =>
      subscribeSfx(() => {
        setVolume(getSfxVolume());
        setMuted(isSfxMuted());
      }),
    [],
  );

  return (
    <div className="settings">
      {/* --- Appearance: the classic / modern switch ------------------------ */}
      <fieldset className="settings-section settings-section--wide settings-appearance">
        <legend className="settings-heading">Appearance</legend>
        <div className="settings-theme-choices">
          {THEMES.map((t) => (
            <label
              key={t.id}
              className={`settings-theme${settings.theme === t.id ? ' is-selected' : ''}`}
            >
              <input
                type="radio"
                name="settings-theme"
                value={t.id}
                checked={settings.theme === t.id}
                onChange={(e) => switchTheme(t.id, centreOf(e.currentTarget.closest('label')))}
              />
              <ThemePreview theme={t.id} />
              <span className="settings-theme-name">{t.name}</span>
              <span className="settings-theme-blurb">{t.blurb}</span>
            </label>
          ))}
        </div>
        <Toggle
          label="Surprise me: a random look each visit"
          checked={!settings.themeChosen}
          onChange={(random) => updateSettings({ themeChosen: !random })}
        />
      </fieldset>

      {/* --- Desktop picture ------------------------------------------------ */}
      <fieldset className="settings-section settings-section--wide">
        <legend className="settings-heading">Desktop picture</legend>
        <div className="settings-wallpapers">
          <label
            className={`settings-wallpaper settings-wallpaper--shuffle${
              settings.wallpaper === 'shuffle' ? ' is-selected' : ''
            }`}
          >
            <input
              type="radio"
              name="settings-wallpaper"
              checked={settings.wallpaper === 'shuffle'}
              onChange={() => updateSettings({ wallpaper: 'shuffle' })}
            />
            <span className="settings-wallpaper-shuffle" aria-hidden>
              {WALLPAPERS.slice(0, 4).map((w) => (
                <img key={w.src} src={thumbFor(w.src)} alt="" loading="lazy" decoding="async" />
              ))}
            </span>
            <span className="settings-wallpaper-name">Shuffle</span>
          </label>
          {WALLPAPERS.map((w, i) => (
            <label
              key={w.src}
              className={`settings-wallpaper${settings.wallpaper === i ? ' is-selected' : ''}`}
              title={w.credit ? `${w.label} · photo by ${w.credit.by} (${w.credit.licence})` : w.label}
            >
              <input
                type="radio"
                name="settings-wallpaper"
                checked={settings.wallpaper === i}
                onChange={() => updateSettings({ wallpaper: i })}
                aria-label={w.label}
              />
              <img
                className="settings-wallpaper-thumb"
                src={thumbFor(w.src)}
                alt=""
                loading="lazy"
                decoding="async"
                style={{ objectPosition: w.focus }}
              />
            </label>
          ))}
        </div>
        {/* the photos that aren't Andy's own, credited as their licences ask */}
        <p className="settings-credits">
          Scenic photos, resized, from Wikimedia Commons:{' '}
          {WALLPAPERS.filter((w) => w.credit).map((w, i) => (
            <span key={w.src}>
              {i > 0 && '; '}
              <a href={w.credit!.url} target="_blank" rel="noreferrer noopener">
                {w.label}
              </a>{' '}
              by {w.credit!.by} ({w.credit!.licence})
            </span>
          ))}
          .
        </p>
      </fieldset>

      {/* --- Sound ------------------------------------------------------------ */}
      <fieldset className="settings-section">
        <legend className="settings-heading">Sound</legend>
        <div className="settings-row settings-row--slider">
          <label className="settings-label" htmlFor="settings-volume">
            Alert volume
          </label>
          <input
            id="settings-volume"
            className="settings-slider"
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(volume * 100)}
            onChange={(e) => {
              const v = Number(e.target.value) / 100;
              setSfxVolume(v);
              if (muted && v > 0) setSfxMuted(false);
            }}
          />
          <span className="settings-value">{muted ? 'Muted' : `${Math.round(volume * 100)}%`}</span>
        </div>
        <Toggle
          label="Mute sound effects"
          checked={muted}
          onChange={(v) => setSfxMuted(v)}
        />
      </fieldset>

      {/* --- Menu bar --------------------------------------------------------- */}
      <fieldset className="settings-section">
        <legend className="settings-heading">Menu bar</legend>
        <Toggle
          label="24-hour clock"
          checked={settings.clock24h}
          onChange={(v) => updateSettings({ clock24h: v })}
        />
      </fieldset>

      {/* --- Screen ----------------------------------------------------------- */}
      <fieldset className="settings-section settings-section--wide">
        <legend className="settings-heading">Screen</legend>
        {settings.theme === 'classic' && (
          <Toggle
            label="CRT scanlines"
            checked={settings.crt}
            onChange={(v) => updateSettings({ crt: v })}
          />
        )}
        <div className="settings-row settings-row--choices" role="radiogroup" aria-labelledby="settings-saver-label">
          <span className="settings-label" id="settings-saver-label">
            Screen saver after
          </span>
          <span className="settings-segmented">
            {SCREENSAVER_CHOICES.map((m) => (
              <label key={m} className={settings.screensaverMinutes === m ? 'is-selected' : ''}>
                <input
                  type="radio"
                  name="settings-saver"
                  checked={settings.screensaverMinutes === m}
                  onChange={() => updateSettings({ screensaverMinutes: m })}
                />
                <span>{minutesLabel(m)}</span>
              </label>
            ))}
          </span>
        </div>
      </fieldset>

      {/* --- Mouse ------------------------------------------------------------ */}
      <fieldset className="settings-section settings-section--wide">
        <legend className="settings-heading">Mouse</legend>
        <div className="settings-row settings-row--choices" role="radiogroup" aria-labelledby="settings-dbl-label">
          <span className="settings-label" id="settings-dbl-label">
            Double-click speed
          </span>
          <span className="settings-segmented">
            {DOUBLE_CLICK.map((d) => (
              <label key={d.id} className={settings.doubleClick === d.id ? 'is-selected' : ''}>
                <input
                  type="radio"
                  name="settings-dbl"
                  checked={settings.doubleClick === d.id}
                  onChange={() => updateSettings({ doubleClick: d.id })}
                />
                <span>{d.name}</span>
              </label>
            ))}
          </span>
        </div>
      </fieldset>

      {/* --- Tour ------------------------------------------------------------- */}
      <div className="settings-section settings-section--wide settings-footer">
        <span className="settings-label">See how the desktop works again</span>
        <button type="button" className="mac-button" onClick={onReplayTour}>
          Replay Tour
        </button>
      </div>
    </div>
  );
}

/* A labelled on/off control: a checkbox in classic, a switch in modern
   (role="switch" so screen readers announce it as on/off either way) */
function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="settings-toggle">
      <span className="settings-label">{label}</span>
      <input
        type="checkbox"
        role="switch"
        className="settings-switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

/* Small drawings of each look, so the choice shows what it does */
function ThemePreview({ theme }: { theme: Theme }) {
  if (theme === 'classic') {
    return (
      <svg className="settings-theme-preview" viewBox="0 0 120 76" aria-hidden shapeRendering="crispEdges">
        <defs>
          <pattern id="settings-gray" width="2" height="2" patternUnits="userSpaceOnUse">
            <rect width="2" height="2" fill="#ffffff" />
            <rect width="1" height="1" fill="#000000" />
            <rect x="1" y="1" width="1" height="1" fill="#000000" />
          </pattern>
        </defs>
        <rect width="120" height="76" fill="url(#settings-gray)" />
        <rect width="120" height="8" fill="#ffffff" />
        <rect y="8" width="120" height="1" fill="#000000" />
        <rect x="18" y="18" width="70" height="46" fill="#ffffff" stroke="#000000" />
        <g fill="#000000">
          <rect x="18" y="18" width="70" height="7" />
          <rect x="24" y="31" width="40" height="2" />
          <rect x="24" y="37" width="54" height="2" />
          <rect x="24" y="43" width="46" height="2" />
          <rect x="99" y="16" width="12" height="9" />
          <rect x="99" y="34" width="12" height="9" />
        </g>
      </svg>
    );
  }
  return (
    <svg className="settings-theme-preview" viewBox="0 0 120 76" aria-hidden>
      <defs>
        <linearGradient id="settings-sky" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5b8def" />
          <stop offset="0.55" stopColor="#a77bf3" />
          <stop offset="1" stopColor="#f59fb4" />
        </linearGradient>
      </defs>
      <rect width="120" height="76" fill="url(#settings-sky)" />
      <rect width="120" height="7" fill="#ffffff" fillOpacity="0.35" />
      <rect x="16" y="15" width="74" height="46" rx="5" fill="#ffffff" fillOpacity="0.92" />
      <circle cx="22" cy="20" r="1.6" fill="#ff5f57" />
      <circle cx="27" cy="20" r="1.6" fill="#febc2e" />
      <circle cx="32" cy="20" r="1.6" fill="#28c840" />
      <g fill="#1d1d1f" fillOpacity="0.18">
        <rect x="22" y="29" width="40" height="3" rx="1.5" />
        <rect x="22" y="36" width="56" height="3" rx="1.5" />
        <rect x="22" y="43" width="48" height="3" rx="1.5" />
      </g>
      <rect x="30" y="66" width="60" height="8" rx="3" fill="#ffffff" fillOpacity="0.45" />
    </svg>
  );
}
