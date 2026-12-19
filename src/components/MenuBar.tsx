/* MenuBar — the System 1 menu bar: Apple / File menus plus a live clock. The
   menus that do real work are Apple and File. */

import { useEffect, useRef, useState } from 'react';
import { AppleIcon, SpeakerOffIcon, SpeakerOnIcon } from './PixelIcons';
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

type MenuEntry =
  | { kind: 'item'; label: string; onClick?: () => void; disabled?: boolean }
  | { kind: 'sep' };

type MenuBarProps = {
  onOpenWindow: (id: WindowId) => void;
  onCloseActive: () => void;
  onShutDown: () => void;
  /** Stands the camera back, with everything in orbit */
  onOrbit: () => void;
  /** Replays the AndyAI tutorial (ShadowUser / ShadowOrb) from the top */
  onReplayTour: () => void;
  hasActiveWindow: boolean;
};

export default function MenuBar({
  onOpenWindow,
  onCloseActive,
  onShutDown,
  onOrbit,
  onReplayTour,
  hasActiveWindow,
}: MenuBarProps) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const settings = useSettings();
  const modern = settings.theme === 'modern';
  const [clock, setClock] = useState(() => formatClock(getSettings().clock24h));
  // The modern look shows the date beside the time, as a Mac does
  const [date, setDate] = useState(formatDate);
  const [muted, setMuted] = useState(isSfxMuted);
  const [volume, setVolume] = useState(getSfxVolume);
  const [volumeOpen, setVolumeOpen] = useState(false);


  // Volume and mute can also change in Settings
  useEffect(
    () =>
      subscribeSfx(() => {
        setMuted(isSfxMuted());
        setVolume(getSfxVolume());
      }),
    [],
  );

  const toggleMute = () => {
    const next = !muted;
    setSfxMuted(next);
    setMuted(next);
  };

  // Dragging the slider always takes effect immediately, so it also unmutes.
  const changeVolume = (value: number) => {
    setSfxVolume(value);
    setVolume(value);
    if (muted && value > 0) {
      setSfxMuted(false);
      setMuted(false);
    }
  };

  // Live clock — checked every second so the minute flips promptly; React
  // bails out of re-rendering while the formatted string is unchanged.
  useEffect(() => {
    const tick = () => {
      setClock(formatClock(getSettings().clock24h));
      setDate(formatDate());
    };
    tick(); // a new 12/24-hour choice shows at once
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [settings.clock24h]);

  // Each menu is keyed by title; "apple" uses the icon instead of text.
  // desktopOnly menus are hidden on phone-sized screens (see .menu-title--desktop-only).
  // A menu with `action` (and no `entries`) is a direct-open title: clicking it
  // opens a window immediately instead of dropping a menu. These give recruiters
  // a one-click path to the Resume and Experience without hunting through File.
  const menus: {
    key: string;
    label: React.ReactNode;
    entries?: MenuEntry[];
    action?: () => void;
    desktopOnly?: boolean;
  }[] =
    [
      {
        key: 'apple',
        label: modern ? (
          <ModernAppleGlyph />
        ) : (
          <AppleIcon className="h-3.5 w-3.5" />
        ),
        entries: [
          {
            kind: 'item',
            label: 'About This Macintosh',
            onClick: () => onOpenWindow('aboutmac'),
          },
          {
            kind: 'item',
            // A desk accessory in 1984; System Settings… on a modern Mac
            label:
              settings.theme === 'modern'
                ? `${settingsTitle('modern')}…`
                : settingsTitle('classic'),
            onClick: () => onOpenWindow('settings'),
          },
          { kind: 'sep' },
          // System 1's desk accessories lived here, not on the desktop
          { kind: 'item', label: 'Calculator', onClick: () => onOpenWindow('calc') },
          { kind: 'item', label: 'Puzzle', onClick: () => onOpenWindow('puzzle') },
          { kind: 'sep' },
          {
            kind: 'item',
            label: 'Read Me',
            onClick: () => onOpenWindow('readme'),
          },
          {
            kind: 'item',
            label: 'Replay Tour',
            onClick: onReplayTour,
          },
          { kind: 'sep' },
          { kind: 'item', label: 'Orbit', onClick: onOrbit },
          { kind: 'item', label: 'Shut Down', onClick: onShutDown },
        ],
      },
      {
        key: 'File',
        label: 'File',
        desktopOnly: true,
        entries: [
          { kind: 'item', label: 'Open Projects', onClick: () => onOpenWindow('projects') },
          { kind: 'item', label: 'Open Writings', onClick: () => onOpenWindow('writings') },
          { kind: 'item', label: 'Open About Me', onClick: () => onOpenWindow('about') },
          { kind: 'item', label: 'Open Fun', onClick: () => onOpenWindow('fun') },
          { kind: 'item', label: 'Open Apps', onClick: () => onOpenWindow('apps') },
          { kind: 'sep' },
          {
            kind: 'item',
            label: 'Close Window',
            onClick: onCloseActive,
            disabled: !hasActiveWindow,
          },
        ],
      },
      // Recruiter fast-path - top-level, one-click, no dropdown. Sits to the
      // right of the File menu.
      {
        key: 'Résumé',
        label: 'Résumé',
        desktopOnly: true,
        action: () => onOpenWindow('resume'),
      },
      {
        key: 'Experience',
        label: 'Experience',
        desktopOnly: true,
        action: () => onOpenWindow('about'),
      },
    ];

  const close = () => setOpenMenu(null);

  /* --- Keyboard ------------------------------------------------------------
     Tab reaches each menu title; Enter, Space or Down opens a menu on its
     first item, Up on its last. In an open menu Up/Down move, Enter picks,
     Escape backs out to the title, Left/Right step to the next menu. */
  const titleRefs = useRef(new Map<string, HTMLSpanElement>());
  const dropdownRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<'first' | 'last' | null>(null);

  const enabledItems = () => enabledMenuItems(dropdownRef.current);
  const focusItem = (which: 'first' | 'last') =>
    focusMenuItem(dropdownRef.current, which);

  // A menu opened from the keyboard lands on an item once it has rendered
  useEffect(() => {
    if (!openMenu || !pendingFocus.current) return;
    focusMenuItem(dropdownRef.current, pendingFocus.current);
    pendingFocus.current = null;
  }, [openMenu]);

  // Escape closes a menu however it was opened
  useEffect(() => {
    if (!openMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openMenu]);

  const openWithFocus = (key: string, which: 'first' | 'last') => {
    if (openMenu === key) {
      focusItem(which);
      return;
    }
    pendingFocus.current = which;
    setOpenMenu(key);
  };

  // Titles hidden on phones (display: none) have no offsetParent
  const visibleTitleKeys = () =>
    menus
      .map((m) => m.key)
      .filter((k) => titleRefs.current.get(k)?.offsetParent != null);

  const stepTitle = (from: string, dir: 1 | -1, keepOpen: boolean) => {
    const keys = visibleTitleKeys();
    const next = keys[(keys.indexOf(from) + dir + keys.length) % keys.length];
    if (!next) return;
    titleRefs.current.get(next)?.focus();
    const nextMenu = menus.find((m) => m.key === next);
    if (keepOpen && nextMenu?.entries) openWithFocus(next, 'first');
    else setOpenMenu(null);
  };

  const onTitleKeyDown = (
    e: React.KeyboardEvent<HTMLSpanElement>,
    menu: (typeof menus)[number],
  ) => {
    // Keys pressed inside the open dropdown bubble up here; they're its own
    if (e.target !== e.currentTarget) return;
    switch (e.key) {
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (menu.action) {
          setOpenMenu(null);
          menu.action();
        } else {
          openWithFocus(menu.key, 'first');
        }
        break;
      case 'ArrowDown':
      case 'ArrowUp':
        if (!menu.entries) return;
        e.preventDefault();
        openWithFocus(menu.key, e.key === 'ArrowDown' ? 'first' : 'last');
        break;
      case 'ArrowRight':
      case 'ArrowLeft':
        e.preventDefault();
        stepTitle(menu.key, e.key === 'ArrowRight' ? 1 : -1, false);
        break;
    }
  };

  const onDropdownKeyDown = (e: React.KeyboardEvent, menuKey: string) => {
    const items = enabledItems();
    const i = items.indexOf(document.activeElement as HTMLElement);
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        items[(i + 1) % items.length]?.focus();
        break;
      case 'ArrowUp':
        e.preventDefault();
        items[(i - 1 + items.length) % items.length]?.focus();
        break;
      case 'Home':
        e.preventDefault();
        focusItem('first');
        break;
      case 'End':
        e.preventDefault();
        focusItem('last');
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        items[i]?.click();
        titleRefs.current.get(menuKey)?.focus();
        break;
      case 'Escape':
        e.preventDefault();
        close();
        titleRefs.current.get(menuKey)?.focus();
        break;
      case 'ArrowRight':
      case 'ArrowLeft':
        e.preventDefault();
        stepTitle(menuKey, e.key === 'ArrowRight' ? 1 : -1, true);
        break;
      case 'Tab':
        close();
        break;
    }
  };

  return (
    <>
      {/* Transparent catcher closes any open menu on an outside click */}
      {openMenu && (
        <div
          onClick={close}
          style={{ position: 'fixed', inset: 0, zIndex: 'var(--z-menu-catcher)' }}
        />
      )}

      <div className="menu-bar">
        {menus.map((menu) => (
          <div
            key={menu.key}
            className={`menu-title${
              menu.desktopOnly ? ' menu-title--desktop-only' : ''
            }${openMenu === menu.key ? ' open' : ''}`}
            style={{ position: 'relative' }}
            onClick={() => {
              if (menu.action) {
                // Direct-open title: fire the action and dismiss any open menu.
                setOpenMenu(null);
                menu.action();
                return;
              }
              setOpenMenu(openMenu === menu.key ? null : menu.key);
            }}
            // Hovering a direct-open title while another menu is open should
            // close that menu (there's nothing to switch to here).
            onMouseEnter={() =>
              openMenu && setOpenMenu(menu.action ? null : menu.key)
            }
          >
            {/* The focusable part is the label alone: a button's contents are
                hidden from screen readers, and the dropdown lives in here */}
            <span
              ref={(el) => {
                if (el) titleRefs.current.set(menu.key, el);
                else titleRefs.current.delete(menu.key);
              }}
              className="menu-title-label"
              role="button"
              tabIndex={0}
              aria-label={menu.key === 'apple' ? 'Apple menu' : undefined}
              aria-haspopup={menu.entries ? 'menu' : undefined}
              aria-expanded={menu.entries ? openMenu === menu.key : undefined}
              onKeyDown={(e) => onTitleKeyDown(e, menu)}
            >
              {menu.label}
            </span>

            {openMenu === menu.key && menu.entries && (
              <div
                ref={dropdownRef}
                className="menu-dropdown"
                role="menu"
                aria-label={menu.key === 'apple' ? 'Apple' : menu.key}
                style={{ left: 0 }}
                onKeyDown={(e) => onDropdownKeyDown(e, menu.key)}
              >
                {menu.entries.map((entry, i) =>
                  entry.kind === 'sep' ? (
                    <div key={i} className="menu-separator" role="separator" />
                  ) : (
                    <div
                      key={i}
                      role="menuitem"
                      tabIndex={-1}
                      aria-disabled={entry.disabled || undefined}
                      className={`menu-item${
                        entry.disabled ? ' disabled' : ''
                      }`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (entry.disabled) return;
                        entry.onClick?.();
                        close();
                      }}
                    >
                      {entry.label}
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
        ))}

        <div
          className="menu-sfx-wrap"
          onMouseEnter={() => setVolumeOpen(true)}
          onMouseLeave={() => setVolumeOpen(false)}
        >
          <button
            type="button"
            className="menu-sfx"
            onClick={toggleMute}
            title={muted ? 'Unmute sound effects' : 'Mute sound effects'}
            aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
          >
            {modern ? (
              <ModernSpeakerGlyph off={muted || volume === 0} />
            ) : muted || volume === 0 ? (
              <SpeakerOffIcon className="h-3.5 w-3.5" />
            ) : (
              <SpeakerOnIcon className="h-3.5 w-3.5" />
            )}
          </button>

          {volumeOpen && (
            <div className="menu-volume-panel">
              <input
                type="range"
                className="menu-volume-slider"
                min={0}
                max={100}
                step={1}
                value={Math.round(volume * 100)}
                onChange={(e) => changeVolume(Number(e.target.value) / 100)}
                aria-label="Sound effects volume"
                // The modern slider fills its track up to the thumb
                style={
                  { '--m-chrome-fill': `${Math.round(volume * 100)}%` } as React.CSSProperties
                }
              />
              <div className="menu-volume-label">
                {muted ? (modern ? 'Muted' : 'MUTE') : `${Math.round(volume * 100)}%`}
              </div>
            </div>
          )}
        </div>

        {/* The look, Classic or Modern, one press from anywhere */}
        <button
          type="button"
          className="menu-sfx menu-theme"
          onClick={(e) => switchTheme(modern ? 'classic' : 'modern', centreOf(e.currentTarget))}
          title={modern ? 'Switch to the Classic look (`)' : 'Switch to the Modern look (`)'}
          aria-keyshortcuts="`"
          aria-label={modern ? 'Switch to the Classic look' : 'Switch to the Modern look'}
        >
          {modern ? <ModernAppearanceGlyph /> : <ClassicAppearanceGlyph />}
        </button>

        <div className="menu-clock">
          {modern && <span className="menu-clock-date">{date}</span>}
          {clock}
        </div>
      </div>
    </>
  );
}

/* The items of an open dropdown that can be picked */
function enabledMenuItems(dropdown: HTMLElement | null): HTMLElement[] {
  return Array.from(
    dropdown?.querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not([aria-disabled="true"])',
    ) ?? [],
  );
}

function focusMenuItem(dropdown: HTMLElement | null, which: 'first' | 'last') {
  const items = enabledMenuItems(dropdown);
  items[which === 'first' ? 0 : items.length - 1]?.focus();
}

/* "Sat Dec 5" — the modern menu bar's date, in the visitor's locale */
function formatDate(): string {
  return new Date()
    .toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
    .replace(/,/g, '');
}

/* "10:30 PM" (classic 12-hour) or "22:30" */
function formatClock(h24: boolean): string {
  return new Date().toLocaleTimeString([], {
    hour: h24 ? '2-digit' : 'numeric',
    minute: '2-digit',
    hour12: !h24,
  });
}

/* --- Modern glyphs ---------------------------------------------------------
   Smooth vector stand-ins for the pixel icons, drawn for this site. */

function ModernAppleGlyph() {
  return (
    <svg className="menu-glyph menu-glyph--apple" viewBox="0 0 14 17" aria-hidden>
      <path
        fill="currentColor"
        d="M9.6.5c.1 1.3-.4 2.5-1.3 3.3-.8.8-1.9 1.2-2.8 1.1-.1-1.2.4-2.4 1.2-3.2C7.6.9 8.7.5 9.6.5z"
      />
      <path
        fill="currentColor"
        d="M7 5.2C6.2 4.6 5.2 4.3 4.2 4.3 2 4.3.5 6.2.5 9c0 3.5 2.1 7.5 3.9 7.5.9 0 1.4-.5 2.6-.5s1.6.5 2.6.5c1.6 0 3-2.3 3.7-4.1-1.5-.7-2.4-2-2.4-3.5 0-1.3.7-2.3 1.7-3-.8-1.1-2-1.6-3-1.6s-1.8.4-2.6.9z"
      />
    </svg>
  );
}

/* Appearance: a circle half dark, half light. Classic draws it on the
   pixel grid; Modern draws it smooth. */
function ClassicAppearanceGlyph() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 14 14" aria-hidden shapeRendering="crispEdges">
      <path
        fill="currentColor"
        d="M5 0h4v1h-4zM3 1h2v1h-2zM7 1h4v1h-4zM2 2h1v1h-1zM7 2h5v1h-5zM1 3h1v1h-1zM7 3h6v1h-6zM1 4h1v1h-1zM7 4h6v1h-6zM0 5h1v1h-1zM7 5h7v1h-7zM0 6h1v1h-1zM7 6h7v1h-7zM0 7h1v1h-1zM7 7h7v1h-7zM0 8h1v1h-1zM7 8h7v1h-7zM1 9h1v1h-1zM7 9h6v1h-6zM1 10h1v1h-1zM7 10h6v1h-6zM2 11h1v1h-1zM7 11h5v1h-5zM3 12h2v1h-2zM7 12h4v1h-4zM5 13h4v1h-4z"
      />
    </svg>
  );
}

function ModernAppearanceGlyph() {
  return (
    <svg className="menu-glyph menu-glyph--appearance" viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path fill="currentColor" d="M8 1.4a6.6 6.6 0 0 1 0 13.2z" />
    </svg>
  );
}

function ModernSpeakerGlyph({ off }: { off: boolean }) {
  return (
    <svg className="menu-glyph menu-glyph--speaker" viewBox="0 0 20 16" aria-hidden>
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
