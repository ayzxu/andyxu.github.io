/* phoneLayout — where everything sits on the phone's home screen.

   A phone's home screen, not a desktop: a widget across the top (Andy's
   hello), a grid of app tiles four across, and a dock of four favourites
   along the bottom. Pure maths on the viewport, so the tour (ShadowOrb) and
   the screen agree on where every tile is.

   Positions use the desktop's convention (see iconLayout): the top-left of a
   108×88 box, relative to the icon layer under the status bar. On the phone
   that box is centred on the tile, so `x + ICON_W / 2` is the tile's centre
   and the tour's maths needs no special case. */

import { ICON_W, type DesktopIconId, type IconPositions } from './iconLayout';
import { MENU_TOP, type Viewport } from './windowBounds';

/** The four in the dock, left to right: what a visitor most likely wants */
export const DOCK_IDS = ['projects', 'resume', 'chess', 'campus'] as const satisfies readonly DesktopIconId[];

/** Everything else, in home-screen order */
export const GRID_IDS = [
  'readme',
  'about',
  'writings',
  'fun',
  'derby',
  'apps',
  'settings',
  'trash',
] as const satisfies readonly DesktopIconId[];

export type Rect = { x: number; y: number; w: number; h: number };

export type PhoneLayout = {
  /** Side margin of the grid */
  margin: number;
  /** Width of one grid column */
  cell: number;
  /** Side of an app tile */
  tile: number;
  /** Label size under a tile */
  label: number;
  cols: number;
  /** The hello widget, or null when the screen is too short for it */
  widget: Rect | null;
  /** The dock's glass, in icon-layer coordinates */
  dock: Rect;
  /** Top-left of each icon's 108×88 box (centred on its tile) */
  positions: IconPositions;
  /** Where each tile's centre is, in icon-layer coordinates */
  centres: Record<DesktopIconId, { x: number; y: number }>;
};

/** Distance from a box's top to its tile's centre — the tour points here */
export const TILE_CENTRE_Y = 33;

const MIN_MARGIN = 14;
const MAX_MARGIN = 28;
/** Narrowest column before we drop to fewer per row */
const MIN_CELL = 66;
const MAX_COLS = 6;
const DOCK_PAD = 10;
const DOCK_BOTTOM = 8;
const WIDGET_TOP = 14;
const WIDGET_H = 150;

export function phoneLayout(viewport: Viewport): PhoneLayout {
  const w = viewport.w;
  const h = Math.max(0, viewport.h - MENU_TOP);
  const landscape = w > viewport.h;

  const margin = Math.round(Math.min(MAX_MARGIN, Math.max(MIN_MARGIN, w * 0.06)));
  const inner = w - margin * 2;
  // Four across on a phone held upright, as iOS does; more when there's room
  // sideways, so a landscape phone still fits on one screen.
  const fit = Math.max(1, Math.floor(inner / MIN_CELL));
  const cols = landscape ? Math.min(MAX_COLS + 2, fit) : Math.min(4, fit);
  const cell = inner / cols;
  const tile = Math.round(Math.min(62, Math.max(44, cell - 22)));
  const label = tile >= 56 ? 12 : 11;

  // Row height: tile, gap, label line, breathing room
  const rowH = Math.round(tile + label + 26);

  // Dock: one row of tiles on frosted glass along the bottom
  const dockH = tile + DOCK_PAD * 2 + 4;
  const dockW = Math.min(inner + 8, DOCK_IDS.length * cell + 8);
  const dock: Rect = {
    x: Math.round((w - dockW) / 2),
    y: Math.round(h - dockH - DOCK_BOTTOM),
    w: Math.round(dockW),
    h: dockH,
  };

  const rows = Math.ceil(GRID_IDS.length / cols);
  const gridH = rows * rowH;
  const room = dock.y - WIDGET_TOP;
  // The widget only when it fits with the grid above the dock
  const widget: Rect | null =
    room >= WIDGET_H + 18 + gridH
      ? { x: margin + 4, y: WIDGET_TOP, w: inner - 8, h: WIDGET_H }
      : null;
  const gridTop = widget ? widget.y + widget.h + 18 : Math.min(WIDGET_TOP, Math.max(4, room - gridH));

  const positions = {} as IconPositions;
  const centres = {} as PhoneLayout['centres'];
  const place = (id: DesktopIconId, cx: number, cy: number) => {
    centres[id] = { x: Math.round(cx), y: Math.round(cy) };
    positions[id] = { x: Math.round(cx - ICON_W / 2), y: Math.round(cy - TILE_CENTRE_Y) };
  };

  GRID_IDS.forEach((id, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    place(id, margin + cell * (col + 0.5), gridTop + row * rowH + tile / 2 + 4);
  });

  const dockCell = (dock.w - 8) / DOCK_IDS.length;
  DOCK_IDS.forEach((id, i) => {
    place(id, dock.x + 4 + dockCell * (i + 0.5), dock.y + dock.h / 2);
  });

  return { margin, cell, tile, label, cols, widget, dock, positions, centres };
}
