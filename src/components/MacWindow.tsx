/* MacWindow — a draggable, resizable, closable System 1 window shell.
   Wraps any content in the classic chrome: striped title bar, close box,
   bottom-right size box and an internally scrolling body. Position and size
   are owned together by useWindowGeometry so the window can be resized from
   any edge or corner; z-order, focus and lifecycle are owned by the Desktop.

   On compact (phone) viewports the desktop runs in "iPhone mode": windows
   render as fullscreen standalone apps — no dragging, no resizing, no close
   box — with a home button at the top right that returns to the icon grid.

   The modern theme swaps the close box for the red, yellow and green window
   controls (see WindowControls): red closes, green zooms, yellow is drawn
   but inert. Its phone layout puts a "Home" back button at the top left. */

import { useEffect, useRef, useState } from 'react';
import { useWindowGeometry, type Point } from './useWindowGeometry';
import { MENU_TOP, type Size, type Viewport } from '../lib/windowBounds';
import { useSettings } from '../lib/settings';

type MacWindowProps = {
  title: string;
  initial: Point;
  width: number;
  height: number;
  maxSize: Size;
  viewport: Viewport;
  /** Place in the window stack — 0 is rearmost */
  z: number;
  active: boolean;
  onClose: () => void;
  onFocus: () => void;
  /** Render as a fullscreen standalone app (compact / touch layout) */
  fullscreen?: boolean;
  /** Home button handler in fullscreen mode — falls back to onClose */
  onHome?: () => void;
  /** Fullscreen: the point on screen the app zooms out of (its tile) */
  origin?: { x: number; y: number };
  /** Fullscreen: the app is shrinking back into its tile on its way out */
  closing?: boolean;
  children: React.ReactNode;
};

/** How long the modern zoom glides between frames (matches --m-dur) */
const ZOOM_ANIM_MS = 260;

export default function MacWindow({
  title,
  initial,
  width,
  height,
  maxSize,
  viewport,
  z,
  active,
  onClose,
  onFocus,
  fullscreen = false,
  onHome,
  origin,
  closing = false,
  children,
}: MacWindowProps) {
  const { pos, size, zoomed, onDragStart, onResizeStart, toggleZoom } =
    useWindowGeometry(initial, { w: width, h: height }, maxSize, viewport);
  const modern = useSettings().theme === 'modern';

  // The zoom glides only while this is set (a CSS transition on the frame);
  // dragging and resizing must track the pointer exactly.
  const [zooming, setZooming] = useState(false);
  const zoomTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(zoomTimer.current), []);

  const zoom = () => {
    onFocus();
    setZooming(true);
    toggleZoom();
    window.clearTimeout(zoomTimer.current);
    zoomTimer.current = window.setTimeout(() => setZooming(false), ZOOM_ANIM_MS);
  };

  const stackZ = `calc(var(--z-windows) + ${z})`;

  /* --- fullscreen "standalone app" (iPhone mode) ------------------------- */
  if (fullscreen) {
    const home = onHome ?? onClose;
    const goHome = (e: React.MouseEvent) => {
      e.stopPropagation();
      home();
    };
    const top = MENU_TOP - 1;
    return (
      <div
        className={`mac-window mac-window--full${closing ? ' mac-window--closing' : ''}`}
        role="dialog"
        aria-label={title}
        style={
          {
            left: 0,
            top,
            width: viewport.w,
            height: viewport.h - MENU_TOP + 1,
            zIndex: stackZ,
            // the app grows out of its tile, and shrinks back into it
            '--app-origin': origin
              ? `${Math.round(origin.x)}px ${Math.round(origin.y - top)}px`
              : '50% 50%',
          } as React.CSSProperties
        }
        onPointerDown={onFocus}
      >
        {modern ? (
          /* A navigation bar: back to the home screen on the left */
          <div className={`title-bar${active ? ' active' : ''}`}>
            <button
              type="button"
              className="close-box home-box"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={goHome}
            >
              <svg
                className="home-box-chevron"
                viewBox="0 0 12 20"
                width="12"
                height="20"
                aria-hidden
              >
                <path
                  d="M10 2 2 10l8 8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="home-box-label">Home</span>
            </button>
            <div className="title-bar-text">
              <span>{title}</span>
            </div>
            <div className="home-box-balance" />
          </div>
        ) : (
          <div className={`title-bar${active ? ' active' : ''}`}>
            {/* balances the home button so the title stays centred */}
            <div className="home-box-balance" />
            <div className="title-bar-text">
              <span>{title}</span>
            </div>
            <button
              type="button"
              className="close-box home-box"
              aria-label="Home"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={goHome}
            >
              <span className="home-box-label">HOME</span>
            </button>
          </div>
        )}

        <div className="window-body mac-scroll">{children}</div>
        <HomeIndicator onHome={home} />
      </div>
    );
  }

  /* --- classic draggable window ------------------------------------------ */
  return (
    <div
      className={`mac-window${zooming ? ' mac-window--zooming' : ''}`}
      // Non-modal dialogs: screen readers announce each window by its title.
      role="dialog"
      aria-label={title}
      style={{ left: pos.x, top: pos.y, width: size.w, height: size.h, zIndex: stackZ }}
      onPointerDown={onFocus}
    >
      <div
        className={`title-bar${active ? ' active' : ''}`}
        onPointerDown={onDragStart}
        // A Mac zooms a window when its title bar is double-clicked
        onDoubleClick={
          modern
            ? (e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                zoom();
              }
            : undefined
        }
      >
        {modern ? (
          <WindowControls
            closeLabel={`Close ${title}`}
            onClose={onClose}
            zoomLabel={`Zoom ${title}`}
            zoomed={zoomed}
            onZoom={zoom}
          />
        ) : (
          <button
            type="button"
            className="close-box"
            aria-label={`Close ${title}`}
            // A real <button> fires `click` reliably on tap across every mobile
            // browser (unlike a <div>, and unlike pointer-capture which iOS Safari
            // drops for touch). The button itself is a generously sized, invisible
            // tap target; the small classic close box is the inner glyph — so it's
            // easy to hit without changing the look. stopPropagation on pointer/
            // mouse down keeps the title-bar drag + focus from kicking in.
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
          >
            <span className="close-box-glyph" />
          </button>
        )}
        <div className="title-bar-text">
          <span>{title}</span>
        </div>
        <div style={{ width: 15, flexShrink: 0 }} />
      </div>

      <div className="window-body mac-scroll">{children}</div>

      {/* Resize zones: four edges + four corners. The bottom-right keeps the
          classic visible "size box"; the rest are invisible grab strips. */}
      <div className="resize-edge resize-n" onPointerDown={onResizeStart('n')} />
      <div className="resize-edge resize-s" onPointerDown={onResizeStart('s')} />
      <div className="resize-edge resize-e" onPointerDown={onResizeStart('e')} />
      <div className="resize-edge resize-w" onPointerDown={onResizeStart('w')} />
      <div className="resize-corner resize-ne" onPointerDown={onResizeStart('ne')} />
      <div className="resize-corner resize-nw" onPointerDown={onResizeStart('nw')} />
      <div className="resize-corner resize-sw" onPointerDown={onResizeStart('sw')} />
      {/* Pointer-only, so it is hidden from assistive tech rather than
          announced as a button that the keyboard can't operate. */}
      <div
        className="resize-handle"
        onPointerDown={onResizeStart('se')}
        aria-hidden
      />
    </div>
  );
}

type WindowControlsProps = {
  closeLabel: string;
  onClose: () => void;
  /** Without these the green light is drawn but inert, like the yellow one */
  zoomLabel?: string;
  zoomed?: boolean;
  onZoom?: () => void;
};

/* The modern theme's red, yellow and green window controls. The close light
   keeps the classic .close-box classes, so it sits where the tour expects a
   close box. Their glyphs show while the pointer is over the group or one
   has keyboard focus. */
export function WindowControls({
  closeLabel,
  onClose,
  zoomLabel,
  zoomed = false,
  onZoom,
}: WindowControlsProps) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div className="window-controls">
      <button
        type="button"
        className="close-box"
        aria-label={closeLabel}
        onPointerDown={stop}
        onMouseDown={stop}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        <span className="close-box-glyph">
          <svg className="window-control-glyph" viewBox="0 0 12 12" aria-hidden>
            <path
              d="M3.8 3.8l4.4 4.4M8.2 3.8 3.8 8.2"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>
        </span>
      </button>
      {/* Minimize: drawn so the trio reads right, but windows here don't
          minimize, so it is decoration, not a button */}
      <span className="window-control window-control--minimize" aria-hidden />
      {onZoom ? (
        <button
          type="button"
          className="window-control window-control--zoom"
          aria-label={zoomLabel}
          aria-pressed={zoomed}
          onPointerDown={stop}
          onMouseDown={stop}
          onClick={(e) => {
            e.stopPropagation();
            onZoom();
          }}
        >
          <span className="window-control-dot">
            <svg className="window-control-glyph" viewBox="0 0 12 12" aria-hidden>
              <path d="M3.4 3.4h4.1L3.4 7.5zM8.6 8.6H4.5l4.1-4.1z" fill="currentColor" />
            </svg>
          </span>
        </button>
      ) : (
        <span className="window-control window-control--zoom-off" aria-hidden />
      )}
    </div>
  );
}

/** How far up the home indicator must be swiped to go home */
const HOME_SWIPE_PX = 28;

/* The bar along the bottom of a phone app: swipe it up (or tap it) to go
   back to the home screen, as on an iPhone without a home button */
function HomeIndicator({ onHome }: { onHome: () => void }) {
  const from = useRef<number | null>(null);
  const done = useRef(false);
  return (
    <button
      type="button"
      className="phone-home-indicator"
      aria-label="Home screen"
      onPointerDown={(e) => {
        e.stopPropagation();
        from.current = e.clientY;
        done.current = false;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (from.current === null || done.current) return;
        if (from.current - e.clientY > HOME_SWIPE_PX) {
          done.current = true;
          from.current = null;
          onHome();
        }
      }}
      onPointerUp={() => {
        from.current = null;
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (!done.current) onHome();
        done.current = false;
      }}
    >
      <span className="phone-home-indicator-bar" />
    </button>
  );
}
