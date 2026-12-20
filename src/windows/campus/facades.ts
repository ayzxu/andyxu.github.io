/* facades — what the buildings' walls and flat roofs look like. Each style
   is painted once on a canvas (256 px on balanced, 512 on high and ultra)
   holding 4 × 4 window bays (world.ts: 3.3 m wide, 3.8 m a floor): the
   brick laid unit by unit in its own variegated colours with mortar between,
   stone sills and lintels, deep window reveals, dark glass with the sky
   reflected at its head. A second canvas holds roughness and metalness (and
   in red, where the glass is), a third the light of every window after dark.

   In the modern look a little shader work on top decides, window by window
   and building by building, which windows have their blinds down by day and
   which are lit at night, so the 13 m texture doesn't repeat itself; colours
   the cornices, copings and plinths world.ts builds in dressed stone; and on
   high and ultra looks into each window's reveal at an angle, so the glass
   sits a hand's depth behind the wall. */

import * as THREE from 'three';
import type { BuildingStyle } from './world';

type Pattern = 'grid' | 'fins' | 'scatter' | 'curtain' | 'ribbon';

/** How a wall is built: 0 smooth (render, concrete), 1 brick, 2 ashlar, 3 metal panels */
type Grain = 0 | 1 | 2 | 3;

type Facade = {
  pattern: Pattern;
  /** the wall's colour; for brick the average unit */
  wall: string;
  grain: Grain;
  /** brick: the lightest and darkest units, and the mortar */
  units?: [string, string, string];
  /** dressed stone or terra-cotta: sills, lintels, belt course, cornice */
  trim: string;
  /** the window opening inside one 64-unit bay × floor cell (grid) */
  win: { x: number; y: number; w: number; h: number };
  frame: string;
  /** panes across and up in each window (grid) */
  panes?: [number, number];
  /** a keystone over each window (Hornbostel) */
  keystone?: boolean;
  /** a belt course above the ground floor */
  belt?: boolean;
  /** the wall's roughness and metalness, 0…255 */
  rough?: number;
  metal?: number;
  /** the glass: at its head (the sky in it), in the middle, at the sill */
  glass?: [string, string, string];
  /** the share of windows lit after dark, and of blinds drawn by day */
  lit?: number;
  blinds?: number;
};

const OLD_GLASS: [string, string, string] = ['#7d8c97', '#46525a', '#2c3338'];

/* Colours from the reference pack: Hornbostel's buff "factory" brick
   (#C9A66B, units #A9834F…#D8BC86, mortar #BDB3A0) with cream terra-cotta
   trim (#E2D6BC) and near-black green frames (#2E3530); Gates' blue-grey
   zinc (#7E858A); Hunt's satin aluminium (#B7B9B6) on near-black glass;
   Wean's warm concrete (#A7A196) streaked darker under the sills. */
const FACADES: Record<BuildingStyle, Facade> = {
  // Hornbostel's campus (Baker, Porter, Doherty, Hamerschlag, Margaret
  // Morrison, CFA): tall many-paned steel windows between brick piers
  cmu: {
    pattern: 'grid',
    wall: '#c9a66b',
    grain: 1,
    units: ['#d8bc86', '#a9834f', '#bdb3a0'],
    trim: '#e2d6bc',
    win: { x: 16, y: 9, w: 32, h: 41 },
    frame: '#2e3530',
    panes: [3, 4],
    keystone: true,
    belt: true,
    glass: OLD_GLASS,
  },
  // Oakland's grey stone: Pitt, the museum, churches
  stone: {
    pattern: 'grid',
    wall: '#bcb3a1',
    grain: 2,
    trim: '#d6cebd',
    win: { x: 22, y: 10, w: 20, h: 38 },
    frame: '#3d423f',
    panes: [2, 3],
    belt: true,
    glass: OLD_GLASS,
  },
  // Pittsburgh's red-brick houses: white sashes
  house: {
    pattern: 'grid',
    wall: '#94503f',
    grain: 1,
    units: ['#ad6550', '#76392c', '#b9ad9c'],
    trim: '#cfc6b6',
    win: { x: 20, y: 16, w: 24, h: 28 },
    frame: '#ece7de',
    panes: [2, 2],
    glass: ['#8b98a1', '#4b555b', '#30373b'],
  },
  // a suburb's houses (the worlds beyond the campus): pale stucco, a
  // picture window a room, white frames
  stucco: {
    pattern: 'grid',
    wall: '#ddd0b8',
    grain: 0,
    trim: '#efe9dc',
    win: { x: 18, y: 20, w: 28, h: 22 },
    frame: '#f1ede4',
    panes: [2, 1],
    glass: ['#8b98a1', '#4b555b', '#30373b'],
  },
  // everything else: render with wide windows
  plain: {
    pattern: 'grid',
    wall: '#c9c1af',
    grain: 0,
    trim: '#a19d95',
    win: { x: 6, y: 14, w: 52, h: 26 },
    frame: '#8f897d',
    panes: [3, 1],
    glass: ['#8796a0', '#4c5860', '#2f363b'],
  },
  // the Cohon Center, Purnell, Posner: the campus's yellow brick again, a
  // touch paler, with tall paired windows and cast-stone bands
  limestone: {
    pattern: 'grid',
    wall: '#cdb07a',
    grain: 1,
    units: ['#dcc290', '#ae8d58', '#c4baa7'],
    trim: '#e4dac4',
    win: { x: 13, y: 6, w: 38, h: 46 },
    frame: '#3a4440',
    panes: [2, 4],
    belt: true,
    glass: OLD_GLASS,
  },
  // Hunt Library: anodised aluminium fins, floor to roof, on black glass
  aluminium: {
    pattern: 'fins',
    wall: '#b7b9b6',
    grain: 0,
    trim: '#c4c8ca',
    win: { x: 0, y: 0, w: 0, h: 0 },
    frame: '#cfd2d0',
    rough: 140,
    metal: 20,
    glass: ['#56616a', '#353d43', '#262c30'],
    lit: 0.5,
    blinds: 0.08,
  },
  // the Gates and Hillman Centers: pre-weathered blue-grey zinc with long
  // strip windows and slots in thin dark frames
  zinc: {
    pattern: 'scatter',
    wall: '#7e858a',
    grain: 3,
    trim: '#6f767b',
    win: { x: 0, y: 0, w: 0, h: 0 },
    frame: '#3a3f43',
    rough: 150,
    metal: 70,
    glass: ['#8a9aa5', '#5e6e78', '#3d4950'],
    lit: 0.55,
    blinds: 0,
  },
  // the new glass buildings: vision glass between slim light mullions
  glass: {
    pattern: 'curtain',
    wall: '#4a545b',
    grain: 0,
    trim: '#b7b9b6',
    win: { x: 0, y: 0, w: 0, h: 0 },
    frame: '#c3cbd1',
    rough: 90,
    metal: 60,
    glass: ['#93a5b1', '#6a7c86', '#45535b'],
    lit: 0.6,
    blinds: 0.12,
  },
  // Wean Hall: concrete, ribbon windows
  concrete: {
    pattern: 'ribbon',
    wall: '#a7a196',
    grain: 0,
    trim: '#a7a196',
    win: { x: 0, y: 22, w: 64, h: 20 },
    frame: '#4d4a44',
    glass: OLD_GLASS,
    lit: 0.45,
  },
};

/** The stone a style's cornice, coping and plinth are dressed in */
export const TRIM: Record<BuildingStyle, string> = Object.fromEntries(
  Object.entries(FACADES).map(([s, f]) => [s, f.trim]),
) as Record<BuildingStyle, string>;

export type FacadeMaps = {
  /** the colour picture */
  map: THREE.CanvasTexture;
  /** red: glass; green: roughness; blue: metalness */
  orm: THREE.CanvasTexture;
  /** every window lit after dark (the shader chooses which are) */
  glow: THREE.CanvasTexture;
};

const cache = new Map<string, FacadeMaps>();

/** Deterministic noise, so the facades are the same on every visit */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const hex = (c: string): [number, number, number] => {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const css = (r: number, g: number, b: number) => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
const mix = (a: string, b: string, t: number) => {
  const [r0, g0, b0] = hex(a);
  const [r1, g1, b1] = hex(b);
  return css(r0 + (r1 - r0) * t, g0 + (g1 - g0) * t, b0 + (b1 - b0) * t);
};
const shade = (c: string, k: number) => {
  const [r, g, b] = hex(c);
  return css(Math.min(255, r * k), Math.min(255, g * k), Math.min(255, b * k));
};

const NIGHT_LIGHTS = ['#ffd08a', '#ffe2b0', '#ffc36e', '#e9f0ff', '#fff3d6', '#ffdca0'];

/** Window-cell grids for the shader's choices, per pattern: cells across
    and up one texture */
const CELLS: Record<Pattern, [number, number]> = { grid: [4, 4], fins: [16, 4], scatter: [8, 4], curtain: [16, 4], ribbon: [16, 4] };

function paint(style: BuildingStyle, size: number, maxAnisotropy: number): FacadeMaps {
  const f = FACADES[style];
  const S = 256; // painted in 256 units, whatever the canvas
  const cell = S / 4;
  const k = size / S;
  const make = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d')!;
    g.setTransform(k, 0, 0, k, 0, 0);
    return { canvas, g };
  };
  const colour = make();
  const orm = make();
  const glow = make();
  const g = colour.g;
  const rand = rng(style.length * 7919 + style.charCodeAt(0) * 31 + 17);
  const glassCols = f.glass ?? OLD_GLASS;
  const wallRough = f.rough ?? 232;
  const wallMetal = f.metal ?? 0;
  /** one unit in canvas pixels' terms: fine lines need at least a pixel */
  const px = 1 / k;

  g.fillStyle = f.wall;
  g.fillRect(0, 0, S, S);
  orm.g.fillStyle = css(0, wallRough, wallMetal);
  orm.g.fillRect(0, 0, S, S);
  glow.g.fillStyle = '#000';
  glow.g.fillRect(0, 0, S, S);

  /* --- the wall ---------------------------------------------------------- */
  if (f.grain === 1) {
    // a course every 2.3 units (about 13 cm: half again a real brick, so it
    // holds up at a distance), units three courses long, in running bond
    const [light, dark, mortar] = f.units ?? [f.wall, f.wall, '#b0a898'];
    g.fillStyle = mortar;
    g.fillRect(0, 0, S, S);
    const course = S / 112;
    const len = course * 3;
    const joint = Math.max(0.42, px * 0.75);
    for (let row = 0; row < 112; row++) {
      const y = row * course;
      const off = row % 2 ? len / 2 : 0;
      for (let x = -off; x < S; x += len) {
        // most units near the average, a few at either end of the kiln
        const r = rand();
        const t = r < 0.08 ? 0.85 + rand() * 0.15 : r > 0.94 ? rand() * 0.15 : 0.3 + rand() * 0.45;
        g.fillStyle = mix(light, dark, t);
        g.fillRect(x + joint * 0.5, y + joint * 0.5, len - joint, course - joint);
      }
    }
    // soft weathering: broad patches lighter and darker
    for (let i = 0; i < 26; i++) {
      const x = rand() * S;
      const y = rand() * S;
      const r = 10 + rand() * 30;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, rand() < 0.5 ? 'rgba(60,40,20,0.06)' : 'rgba(255,245,220,0.05)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  } else if (f.grain === 2) {
    // ashlar: courses of 10 units (60 cm), blocks of 22 to 34 units
    g.fillStyle = shade(f.wall, 0.82);
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 10) {
      let x = -rand() * 20;
      while (x < S) {
        const w = 22 + rand() * 12;
        const t = rand();
        g.fillStyle = shade(f.wall, 0.94 + t * 0.1);
        g.fillRect(x + 0.5, y + 0.5, w - 0.8, 9.2);
        // the block's face a touch lighter at its top
        g.fillStyle = 'rgba(255,255,255,0.05)';
        g.fillRect(x + 0.5, y + 0.5, w - 0.8, 2);
        x += w;
      }
    }
  } else if (f.grain === 3) {
    // zinc panels: horizontal seams every 9.5 units (about 57 cm), vertical
    // joints staggered, each panel a little different in its weathering
    for (let y = 0; y < S; y += 9.5) {
      let x = -rand() * 40;
      while (x < S) {
        const w = 30 + rand() * 26;
        g.fillStyle = shade(f.wall, 0.95 + rand() * 0.09);
        g.fillRect(x, y, w, 9.5);
        g.fillStyle = 'rgba(0,0,0,0.14)';
        g.fillRect(x, y, Math.max(0.4, px * 0.6), 9.5);
        x += w;
      }
      g.fillStyle = 'rgba(20,24,28,0.35)';
      g.fillRect(0, y + 8.8, S, Math.max(0.55, px * 0.7));
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.fillRect(0, y, S, Math.max(0.5, px * 0.6));
    }
  } else {
    // render or concrete: a fine speckle and broad unevenness
    for (let i = 0; i < 2200; i++) {
      g.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + rand() * 0.05})`;
      g.fillRect(rand() * S, rand() * S, 0.6 + rand() * 1.4, 0.6 + rand() * 1.4);
    }
    for (let i = 0; i < 18; i++) {
      const x = rand() * S;
      const y = rand() * S;
      const r = 14 + rand() * 30;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(40,36,30,0.06)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  }

  /* --- windows ----------------------------------------------------------- */

  /** paint a rectangle on the colour map and the matching roughness/metal */
  const solid = (x: number, y: number, w: number, h: number, c: string, rough: number, metal = 0) => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
    orm.g.fillStyle = css(0, rough, metal);
    orm.g.fillRect(x, y, w, h);
    glow.g.fillStyle = '#000';
    glow.g.fillRect(x, y, w, h);
  };
  /** dressed stone: sills, lintels, belt courses */
  const stone = (x: number, y: number, w: number, h: number) => {
    solid(x, y, w, h, f.trim, 210);
    // lit on top, a shadow cast below
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(x, y, w, Math.min(h, 0.8));
    g.fillStyle = 'rgba(30,22,12,0.28)';
    g.fillRect(x, y + h, w, 1.1);
  };
  /** a pane of glass: the sky in it at the head, darker toward the sill,
      in shadow under the head of its reveal. Smooth; red marks it glass. */
  const pane = (x: number, y: number, w: number, h: number) => {
    const [top, mid, low] = glassCols;
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, top);
    grad.addColorStop(0.42, mid);
    grad.addColorStop(1, low);
    g.fillStyle = grad;
    g.fillRect(x, y, w, h);
    // something of the room behind: a darker, warmer lower half here and there
    if (rand() < 0.5) {
      g.fillStyle = `rgba(${rand() < 0.5 ? '70,58,44' : '40,44,48'},${0.12 + rand() * 0.18})`;
      g.fillRect(x, y + h * (0.45 + rand() * 0.2), w, h * 0.4);
    }
    // the head of the reveal shades the top of the glass
    const sh = g.createLinearGradient(0, y, 0, y + Math.min(6, h * 0.3));
    sh.addColorStop(0, 'rgba(10,12,14,0.55)');
    sh.addColorStop(1, 'rgba(10,12,14,0)');
    g.fillStyle = sh;
    g.fillRect(x, y, w, Math.min(6, h * 0.3));
    orm.g.fillStyle = 'rgb(255, 48, 40)';
    orm.g.fillRect(x, y, w, h);
    const tone = NIGHT_LIGHTS[Math.floor(rand() * NIGHT_LIGHTS.length)];
    const lg = glow.g.createLinearGradient(0, y, 0, y + h);
    lg.addColorStop(0, tone);
    lg.addColorStop(1, mix(tone, '#6a5030', 0.55));
    glow.g.globalAlpha = 0.6 + rand() * 0.4;
    glow.g.fillStyle = lg;
    glow.g.fillRect(x, y, w, h);
    glow.g.globalAlpha = 1;
  };
  /** a bar of frame or mullion */
  const bar = (x: number, y: number, w: number, h: number, c = f.frame, rough = 170, metal = 30) => solid(x, y, w, h, c, rough, metal);
  const thin = Math.max(0.9, px);

  if (f.pattern === 'grid') {
    for (let fy = 0; fy < 4; fy++) {
      for (let bx = 0; bx < 4; bx++) {
        const { w, h } = f.win;
        const x = bx * cell + f.win.x;
        const y = fy * cell + f.win.y;
        // the reveal: the opening's jambs and head in shadow
        solid(x - 2, y - 2, w + 4, h + 4, shade(f.wall, 0.48), 230);
        g.fillStyle = 'rgba(0,0,0,0.18)';
        g.fillRect(x - 2, y - 2, 1.4, h + 4);
        // the frame, then the glass inside it
        bar(x - 0.8, y - 0.8, w + 1.6, h + 1.6);
        pane(x + 0.6, y + 0.6, w - 1.2, h - 1.2);
        // the panes' bars
        const [across, up] = f.panes ?? [w > 26 ? 2 : 1, h > 30 ? 2 : 1];
        for (let i = 1; i < across; i++) bar(x + (w * i) / across - thin / 2, y, thin, h);
        for (let j = 1; j < up; j++) bar(x, y + (h * j) / up - thin / 2, w, thin);
        // the sill, and the lintel over the opening (a keystone in it)
        stone(x - 3, y + h + 2, w + 6, 2.4);
        stone(x - 3, y - 5.5, w + 6, 3.3);
        if (f.keystone) stone(x + w / 2 - 2.2, y - 7, 4.4, 5);
      }
    }
    // a belt course of stone over the ground floor (the bottom row of cells)
    if (f.belt) stone(0, 3 * cell - 3, S, 2.6);
  } else if (f.pattern === 'fins') {
    // a slot of glass floor to floor every other gap between fins (every
    // 8 units), the fins catching the light on one side
    for (let x = 0; x < S; x += 16) for (let fy = 0; fy < 4; fy++) pane(x + 3.5, fy * cell, 5, cell);
    for (let x = 0; x < S; x += 8) {
      // satin aluminium: the fins are what you see of Hunt from the Cut
      bar(x, 0, 3.6, S, '#dcdedb', 120, 20);
      g.fillStyle = '#f1f2f0';
      g.fillRect(x, 0, 1.1, S);
      g.fillStyle = '#6f767b';
      g.fillRect(x + 3.2, 0, 0.8, S);
    }
  } else if (f.pattern === 'scatter') {
    // per floor: long strips and narrow slots at irregular places
    for (let fy = 0; fy < 4; fy++) {
      let x = rand() * 20;
      while (x < S - 12) {
        const slot = rand() < 0.3;
        const w = slot ? 5 + rand() * 4 : 26 + rand() * 60;
        const h = slot ? 30 + rand() * 18 : 11 + rand() * 9;
        if (x + w > S - 4) break;
        const y = fy * cell + (slot ? 6 + rand() * (cell - h - 12) : 14 + rand() * (cell - h - 26));
        solid(x - 1.6, y - 1.6, w + 3.2, h + 3.2, shade(f.wall, 0.5), 200);
        bar(x - 0.7, y - 0.7, w + 1.4, h + 1.4);
        pane(x, y, w, h);
        // mullions along a strip every 9 units or so
        if (!slot) for (let mx = x + 9; mx < x + w - 3; mx += 9 + rand() * 4) bar(mx, y, thin, h);
        x += w + 10 + rand() * 34;
      }
    }
  } else if (f.pattern === 'curtain') {
    for (let fy = 0; fy < 4; fy++) {
      const y = fy * cell;
      // vision glass between mullions every 16 units, a spandrel at the floor
      for (let x = 0; x < S; x += 16) pane(x, y, 16, cell - 12);
      solid(0, y + cell - 12, S, 12, f.wall, 110, 80);
      g.fillStyle = 'rgba(255,255,255,0.06)';
      g.fillRect(0, y + cell - 12, S, 2);
      for (let x = 0; x < S; x += 16) bar(x, y, 1.6, cell, f.frame, 90, 140);
      bar(0, y + cell - 13, S, 1.6, f.frame, 90, 140);
    }
  } else if (f.pattern === 'ribbon') {
    for (let fy = 0; fy < 4; fy++) {
      const y = fy * cell + f.win.y;
      for (let x = 0; x < S; x += 16) pane(x, y, 16, f.win.h);
      for (let x = 0; x < S; x += 16) bar(x, y, 2, f.win.h);
      // the deep spandrel over the glass casts a shadow into it
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(0, y, S, 3);
      // rain streaks down the concrete from the sill
      for (let i = 0; i < 22; i++) {
        const sx = rand() * S;
        const len = 6 + rand() * 18;
        const gr = g.createLinearGradient(0, y + f.win.h, 0, y + f.win.h + len);
        gr.addColorStop(0, 'rgba(110,104,94,0.35)');
        gr.addColorStop(1, 'rgba(110,104,94,0)');
        g.fillStyle = gr;
        g.fillRect(sx, y + f.win.h, 1 + rand() * 2.5, len);
      }
      // the sill's lip
      stone(0, y + f.win.h, S, 1.6);
      // board-formed concrete: faint horizontal lines
      for (let j = 0; j < 4; j++) {
        g.fillStyle = 'rgba(0,0,0,0.05)';
        g.fillRect(0, fy * cell + 46 + j * 4, S, 0.7);
      }
    }
  }

  const texture = (canvas: HTMLCanvasElement, srgb: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = maxAnisotropy;
    return tex;
  };
  return { map: texture(colour.canvas, true), orm: texture(orm.canvas, false), glow: texture(glow.canvas, true) };
}

/** A style's facade, painted at `size` pixels square (once, then shared) */
export function facadeMaps(style: BuildingStyle, maxAnisotropy = 8, size = 256): FacadeMaps {
  const key = `${style}:${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const maps = paint(style, size, maxAnisotropy);
  cache.set(key, maps);
  return maps;
}

/* --- The shader on top --------------------------------------------------------- */

/** Teach a modern wall material its window-by-window choices, its dressed
    stone, and (with `depth`) the depth of its window reveals. `night` is
    shared with the scene: 0 by day, 1 after dark. */
export function facadePatch(material: THREE.MeshStandardMaterial, style: BuildingStyle, depth: boolean) {
  const f = FACADES[style];
  const [cx, cy] = CELLS[f.pattern];
  // the window's foot and head within its cell, 0 at the floor line
  const win =
    f.pattern === 'grid'
      ? [1 - (f.win.y + f.win.h) / 64, 1 - f.win.y / 64]
      : f.pattern === 'curtain'
        ? [12 / 64, 1]
        : f.pattern === 'ribbon'
          ? [1 - (f.win.y + f.win.h) / 64, 1 - f.win.y / 64]
          : [0, 1];
  const uniforms = {
    uTrim: { value: new THREE.Color(f.trim) },
    uReveal: { value: new THREE.Color(f.wall).multiplyScalar(0.42) },
    uCells: { value: new THREE.Vector2(cx, cy) },
    uWin: { value: new THREE.Vector2(win[0], win[1]) },
    uLitShare: { value: f.lit ?? 0.58 },
    uBlindShare: { value: f.blinds ?? 0.2 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 trim;
        varying vec2 vTrim;
        varying vec3 vFacadeAt;
        varying vec3 vFacadeN;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTrim = trim;
        vFacadeAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vFacadeN = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uTrim;
        uniform vec3 uReveal;
        uniform vec2 uCells;
        uniform vec2 uWin;
        uniform float uLitShare;
        uniform float uBlindShare;
        varying vec2 vTrim;
        varying vec3 vFacadeAt;
        varying vec3 vFacadeN;
        float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float fNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 u = fract(p);
          u = u * u * (3.0 - 2.0 * u);
          return mix(mix(fHash(i), fHash(i + vec2(1.0, 0.0)), u.x), mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float fTrim = vTrim.x;
        float fGlass = step(0.5, texture2D(roughnessMap, vRoughnessMapUv).r) * (1.0 - fTrim);
        vec2 fCell = floor(vMapUv * uCells);
        float fH = fHash(fCell);
        float fH2 = fHash(fCell + 17.31);
        float fLit = step(fHash(fCell + 5.7), uLitShare);
        // blinds part-way down some windows, the others a little lighter
        // or darker inside
        float fV = fract(vMapUv.y * uCells.y);
        float fBlind = fGlass * step(fH, uBlindShare) * step(uWin.y - (0.2 + 0.75 * fH2) * (uWin.y - uWin.x), fV);
        diffuseColor.rgb *= mix(1.0, 0.82 + 0.36 * fH2, fGlass);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.23, 0.2) * (0.88 + 0.12 * step(0.5, fract(fV * 60.0))), fBlind);
        float fReveal = 0.0;
        #ifdef FACADE_DEPTH
          // the glass a quarter-metre in: where the eye's ray meets the
          // reveal instead, draw the reveal's jamb, head or sill in shadow
          if (fGlass > 0.5 && abs(vFacadeN.y) < 0.5) {
            vec3 fN = normalize(vFacadeN);
            vec3 fT = vec3(-fN.z, 0.0, fN.x);
            vec3 fE = normalize(cameraPosition - vFacadeAt);
            float fZ = max(dot(fE, fN), 0.18);
            vec2 fOff = vec2(dot(fE, fT), fE.y) / fZ * 0.26 / vec2(13.2, 15.2);
            fReveal = 1.0 - step(0.5, texture2D(roughnessMap, vRoughnessMapUv - fOff).r);
            diffuseColor.rgb = mix(diffuseColor.rgb, uReveal * (fE.y > 0.0 ? 0.8 : 1.15), fReveal);
          }
        #endif
        // dressed stone: the cornice, the coping, the plinth
        float fGrain = fNoise(vFacadeAt.xz * 1.7 + vFacadeAt.y * 2.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, uTrim * vTrim.y * (0.93 + 0.1 * fGrain), fTrim);
        // weathering across a whole building, so no two bays match
        diffuseColor.rgb *= 0.93 + 0.12 * fNoise(vFacadeAt.xz * 0.045 + vec2(vFacadeAt.y * 0.03, 0.0)) * (1.0 - fGlass);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        float fMatte = max(max(fTrim, fBlind), fReveal);
        roughnessFactor = mix(roughnessFactor, 0.86, fMatte);
        metalnessFactor = mix(metalnessFactor, 0.0, fMatte);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance *= fGlass * fLit * (1.0 - fReveal) * (1.0 - 0.45 * fBlind) * (0.65 + 0.45 * fH2);`,
      );
    if (depth) shader.fragmentShader = '#define FACADE_DEPTH\n' + shader.fragmentShader;
  };
  material.customProgramCacheKey = () => `campus-facade-${style}-${depth ? 1 : 0}`;
  material.needsUpdate = true;
}

/* --- Flat roofs ------------------------------------------------------------------ */

const roofCache = new Map<number, THREE.CanvasTexture>();

/** A flat roof (world.ts ROOF_SPAN metres square, multiplied by the
    style's roof colour): a grey membrane with its seams, gravel and ponding
    stains, a few rooftop units with their shadows, skylights and drains */
export function roofMembrane(size = 256, maxAnisotropy = 8): THREE.CanvasTexture {
  const hit = roofCache.get(size);
  if (hit) return hit;
  const S = 256;
  const k = size / S;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.setTransform(k, 0, 0, k, 0, 0);
  const rand = rng(424242);
  g.fillStyle = '#e4e3df';
  g.fillRect(0, 0, S, S);
  // gravel and grit
  for (let i = 0; i < 9000; i++) {
    const v = rand();
    g.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.04 + rand() * 0.08})` : `rgba(255,255,255,${0.05 + rand() * 0.08})`;
    g.fillRect(rand() * S, rand() * S, 0.5 + rand(), 0.5 + rand());
  }
  // the membrane's rolls, a metre wide, lapped
  for (let y = 0; y < S; y += 7.1) {
    g.fillStyle = 'rgba(0,0,0,0.07)';
    g.fillRect(0, y, S, 0.7);
    g.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,255,255'},0.03)`;
    g.fillRect(0, y + 0.7, S, 6.4);
  }
  // ponding stains
  for (let i = 0; i < 14; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 8 + rand() * 26;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(70,66,58,0.14)');
    gr.addColorStop(1, 'rgba(70,66,58,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  /** a box seen from above, its shadow cast to the north-east */
  const unit = (x: number, y: number, w: number, h: number, body: string, top: string) => {
    g.fillStyle = 'rgba(20,20,22,0.32)';
    g.fillRect(x + 2.2, y - 2.2, w, h);
    g.fillStyle = body;
    g.fillRect(x, y, w, h);
    g.fillStyle = top;
    g.fillRect(x + 0.8, y + 0.8, w - 1.6, h - 1.6);
  };
  // rooftop units: air handlers with fans, condensers
  const spots: [number, number, number, number][] = [
    [30, 40, 26, 16],
    [150, 30, 18, 18],
    [200, 150, 30, 14],
    [60, 180, 14, 22],
    [120, 120, 12, 10],
  ];
  for (const [x, y, w, h] of spots) {
    unit(x, y, w, h, '#6b6e71', '#9a9ea1');
    // fans
    const n = Math.max(1, Math.floor(w / 9));
    for (let i = 0; i < n; i++) {
      g.fillStyle = '#4a4d50';
      g.beginPath();
      g.arc(x + (w / n) * (i + 0.5), y + h / 2, Math.min(w / n, h) * 0.32, 0, Math.PI * 2);
      g.fill();
    }
  }
  // skylights: glass in a light frame
  for (const [x, y, w, h] of [
    [95, 70, 30, 10],
    [20, 110, 10, 26],
  ] as [number, number, number, number][]) {
    unit(x, y, w, h, '#b9bcbd', '#53636e');
    g.fillStyle = 'rgba(200,215,225,0.35)';
    g.fillRect(x + 1, y + 1, w - 2, 1.4);
    for (let i = x + 5; i < x + w - 2; i += 5) {
      g.fillStyle = '#b9bcbd';
      g.fillRect(i, y, 0.8, h);
    }
  }
  // vents and drains
  for (let i = 0; i < 16; i++) {
    const x = rand() * S;
    const y = rand() * S;
    g.fillStyle = 'rgba(20,20,22,0.3)';
    g.fillRect(x + 0.8, y - 0.8, 2.2, 2.2);
    g.fillStyle = i % 3 ? '#8d9092' : '#3d3f41';
    g.fillRect(x, y, 2.2, 2.2);
  }
  // a walkway of pavers to the units
  for (let x = 40; x < 150; x += 3.4) {
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(x, 60, 2.8, 2.8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  roofCache.set(size, tex);
  return tex;
}
