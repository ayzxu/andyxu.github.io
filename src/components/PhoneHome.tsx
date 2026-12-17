/* PhoneHome — the phone's home screen: Andy's hello widget, a grid of app
   tiles and a dock, laid out by lib/phoneLayout. A tap opens an app (it
   zooms out of its tile; see MacWindow). Nothing drags and nothing
   rubber-bands: it's a phone, not a desktop. */

import { useRef, useState } from 'react';
import type { DesktopIconId } from '../lib/iconLayout';
import { DOCK_IDS, GRID_IDS, type PhoneLayout } from '../lib/phoneLayout';
import { ModernIcon } from './ModernIcons';
import MacImg from './MacImg';
import { intro } from '../data/experience';
import type { Theme } from '../lib/settings';

/** Modern icons that are already an app tile; the rest (folders, pages,
    the can) sit on a white plate, as the Files app does on iOS */
const TILE_ART = new Set<DesktopIconId>(['chess', 'campus', 'derby', 'settings']);

export type PhoneApp = {
  id: DesktopIconId;
  label: string;
  /** The classic 1-bit glyph */
  icon: React.ReactNode;
};

type PhoneHomeProps = {
  layout: PhoneLayout;
  apps: PhoneApp[];
  theme: Theme;
  /** Tiles the tour is pressing */
  pressed: Set<DesktopIconId>;
  /** How many of the Read Me's checklist the visitor has done */
  checklist: { done: number; total: number };
  /** Open an app; `from` is the tile's centre on screen, for the zoom */
  onOpen: (id: DesktopIconId, from: { x: number; y: number }) => void;
};

export default function PhoneHome({ layout, apps, theme, pressed, checklist, onOpen }: PhoneHomeProps) {
  const byId = new Map(apps.map((a) => [a.id, a]));
  const modern = theme === 'modern';

  const tileFor = (id: DesktopIconId) => {
    const app = byId.get(id);
    if (!app) return null;
    if (!modern) return <span className="phone-tile phone-tile--classic">{app.icon}</span>;
    return TILE_ART.has(id) ? (
      <span className="phone-tile phone-tile--art">
        <ModernIcon id={id} className="phone-tile-art" />
      </span>
    ) : (
      <span className="phone-tile phone-tile--plate">
        <ModernIcon id={id} className="phone-tile-art" />
      </span>
    );
  };

  const appButton = (id: DesktopIconId, inDock: boolean) => {
    const app = byId.get(id);
    const c = layout.centres[id];
    if (!app || !c) return null;
    return (
      <PhoneTileButton
        key={id}
        id={id}
        label={app.label}
        showLabel={!inDock}
        pressed={pressed.has(id)}
        style={{
          left: c.x - layout.cell / 2,
          top: c.y - layout.tile / 2 - 4,
          width: layout.cell,
        }}
        onOpen={onOpen}
      >
        {tileFor(id)}
      </PhoneTileButton>
    );
  };

  return (
    <div
      className={`phone-home phone-home--${theme}`}
      style={
        {
          '--phone-tile': `${layout.tile}px`,
          '--phone-label': `${layout.label}px`,
        } as React.CSSProperties
      }
    >
      {layout.widget && (
        <button
          type="button"
          className="phone-widget"
          data-window="readme"
          style={{
            left: layout.widget.x,
            top: layout.widget.y,
            width: layout.widget.w,
            height: layout.widget.h,
          }}
          onClick={(e) => onOpen('readme', centreOf(e.currentTarget))}
          aria-label={`${intro.heading} Open the Read Me`}
        >
          <MacImg
            src={intro.portrait}
            alt=""
            decoding="async"
            className="phone-widget-photo bw-img pixelated"
          />
          <span className="phone-widget-text">
            <span className="phone-widget-heading">{intro.heading}</span>
            <span className="phone-widget-body">{intro.body}</span>
            <span className="phone-widget-meta">
              Things to check out · {checklist.done}/{checklist.total}
            </span>
          </span>
        </button>
      )}

      {GRID_IDS.map((id) => appButton(id, false))}

      <div
        className="phone-dock"
        style={{
          left: layout.dock.x,
          top: layout.dock.y,
          width: layout.dock.w,
          height: layout.dock.h,
        }}
        aria-hidden
      />
      {DOCK_IDS.map((id) => appButton(id, true))}
    </div>
  );
}

type PhoneTileButtonProps = {
  id: DesktopIconId;
  label: string;
  showLabel: boolean;
  pressed: boolean;
  style: React.CSSProperties;
  onOpen: PhoneHomeProps['onOpen'];
  children: React.ReactNode;
};

/** A tile that dims while a finger is on it and opens on release, unless
    the finger moved off (a scroll or a change of mind) */
function PhoneTileButton({ id, label, showLabel, pressed, style, onOpen, children }: PhoneTileButtonProps) {
  const [down, setDown] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <button
      type="button"
      className={`phone-app${down || pressed ? ' is-pressed' : ''}`}
      style={style}
      data-window={id}
      aria-label={label}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, y: e.clientY };
        setDown(true);
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 12) setDown(false);
      }}
      onPointerLeave={() => setDown(false)}
      onPointerCancel={() => setDown(false)}
      onPointerUp={() => setDown(false)}
      onClick={(e) => onOpen(id, centreOf(e.currentTarget.querySelector('.phone-tile') ?? e.currentTarget))}
    >
      {children}
      {showLabel && <span className="phone-app-label">{label}</span>}
    </button>
  );
}

function centreOf(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
