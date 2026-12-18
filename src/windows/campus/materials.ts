/* materials — what the campus is made of. Facades are painted on canvases,
   one per building style, with roughness and metal maps so the glass
   reflects the sky and a glow map for the windows lit after dark. The
   ground colours itself from the map's mask (world.ts): crisp lawn edges,
   mottled grass, woods. Blades of grass grow only on the lawns, in a tile
   that follows the camera, bent by the wind. Tree crowns are spheres pushed
   into lumps of foliage by noise, in three shapes, swaying a little. The
   seasons colour the leaves, and in winter snow settles on the lawns, the
   roofs and the tops of the trees, and the trees that drop their leaves go
   bare. */

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundMask, terrainTexture, type BuildingStyle } from './world';
import type { Season } from './graphics';

/* --- Facades ------------------------------------------------------------------ */

/* Each facade is a 256 px canvas holding 4 × 4 window bays (world.ts: 3.3 m
   wide, 3.8 m a floor), painted from photographs of the buildings that wear
   it. A pattern says how its windows are laid out:
     grid     a window centred in every bay (brick and stone buildings)
     fins     tall slits between vertical aluminium fins (Hunt Library)
     scatter  square windows in thick white frames, never two bays alike,
              on dark zinc (the Gates and Hillman Centers)
     curtain  floor-to-floor glass between mullions, a dark spandrel at each
              floor (Scott, TCS, Tepper, the CIC)
     ribbon   a continuous band of windows along each floor in concrete
              (Wean Hall) */

type Pattern = 'grid' | 'fins' | 'scatter' | 'curtain' | 'ribbon';

type Facade = {
  pattern: Pattern;
  wall: string;
  /** brick or stone texture: 0 smooth, 1 brick, 2 ashlar blocks, 3 panels */
  grain: 0 | 1 | 2 | 3;
  /** the window opening inside one 64-px bay × floor cell (grid) */
  win: { x: number; y: number; w: number; h: number };
  frame: string;
  /** panes across and up in each window (grid) */
  panes?: [number, number];
  /** a band of trim at each floor line */
  band?: string;
  /** the wall's roughness and metalness, 0…255 */
  rough?: number;
  metal?: number;
  /** how many windows are lit after dark */
  lit?: number;
};

const FACADES: Record<BuildingStyle, Facade> = {
  // Hornbostel's campus (Baker, Porter, Doherty, Hamerschlag, Margaret
  // Morrison, CFA): pale buff brick, dark green-framed windows of many panes,
  // stone trim at the floor lines
  cmu: { pattern: 'grid', wall: '#d7c49c', grain: 1, win: { x: 17, y: 9, w: 30, h: 40 }, frame: '#3e4b45', panes: [2, 3], band: '#e9dfc6' },
  // Oakland's grey stone: Pitt, the museum, churches
  stone: { pattern: 'grid', wall: '#a9a397', grain: 2, win: { x: 22, y: 10, w: 20, h: 38 }, frame: '#cfc9bc' },
  // Pittsburgh's red-brick houses
  house: { pattern: 'grid', wall: '#9a4c3d', grain: 1, win: { x: 20, y: 16, w: 24, h: 28 }, frame: '#efeae2', panes: [2, 2] },
  // everything else: render with ribbon windows
  plain: { pattern: 'grid', wall: '#cdc5b3', grain: 0, win: { x: 6, y: 14, w: 52, h: 26 }, frame: '#a39c8e' },
  // the Cohon Center, Purnell, Posner: smooth cream limestone, tall windows
  // in pairs, dark frames
  limestone: { pattern: 'grid', wall: '#dcd0b0', grain: 2, win: { x: 14, y: 6, w: 36, h: 46 }, frame: '#4f5a56', panes: [2, 4], band: '#e6dcc2' },
  // Hunt Library: anodised aluminium fins, floor to roof
  aluminium: { pattern: 'fins', wall: '#c2c8cd', grain: 0, win: { x: 0, y: 0, w: 0, h: 0 }, frame: '#e2e6e9', rough: 120, metal: 60, lit: 0.5 },
  // the Gates and Hillman Centers: dark zinc, white-framed windows
  zinc: { pattern: 'scatter', wall: '#2f3236', grain: 3, win: { x: 0, y: 0, w: 22, h: 26 }, frame: '#eceeee', rough: 120, metal: 150, lit: 0.55 },
  // the new glass buildings
  glass: { pattern: 'curtain', wall: '#3b434a', grain: 0, win: { x: 0, y: 0, w: 0, h: 0 }, frame: '#c3cbd1', rough: 60, metal: 120, lit: 0.6 },
  // Wean Hall: concrete, ribbon windows
  concrete: { pattern: 'ribbon', wall: '#a39b8e', grain: 0, win: { x: 0, y: 22, w: 64, h: 20 }, frame: '#5c5850', lit: 0.45 },
};

export type FacadeMaps = {
  /** the colour picture */
  map: THREE.CanvasTexture;
  /** roughness in green, metalness in blue: the glass is smooth and mirror-like */
  orm: THREE.CanvasTexture;
  /** the windows that are lit after dark */
  glow: THREE.CanvasTexture;
};

const cache = new Map<BuildingStyle, FacadeMaps>();

/** Deterministic noise, so the facades are the same on every visit */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const NIGHT_LIGHTS = ['#ffd08a', '#ffe2b0', '#ffc36e', '#e9f0ff', '#fff3d6'];

function paint(style: BuildingStyle, maxAnisotropy: number): FacadeMaps {
  const f = FACADES[style];
  const size = 256;
  const cell = size / 4;
  const make = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    return { canvas, g: canvas.getContext('2d')! };
  };
  const colour = make();
  const orm = make();
  const glow = make();
  const g = colour.g;
  const rand = rng(style.length * 7919 + style.charCodeAt(0) * 31 + 17);

  g.fillStyle = f.wall;
  g.fillRect(0, 0, size, size);
  // walls: rough, not metal (unless they're aluminium or zinc)
  orm.g.fillStyle = `rgb(0, ${f.rough ?? 232}, ${f.metal ?? 0})`;
  orm.g.fillRect(0, 0, size, size);
  glow.g.fillStyle = '#000';
  glow.g.fillRect(0, 0, size, size);

  // the wall's grain
  if (f.grain === 1) {
    for (let y = 0; y < size; y += 4) {
      const off = (y / 4) % 2 ? 4 : 0;
      for (let x = -off; x < size; x += 8) {
        g.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,255,255'},${0.03 + rand() * 0.06})`;
        g.fillRect(x, y, 7, 3);
      }
    }
  } else if (f.grain === 2) {
    for (let y = 0; y < size; y += 16) {
      const off = (y / 16) % 2 ? 12 : 0;
      for (let x = -off; x < size; x += 24) {
        g.fillStyle = `rgba(0,0,0,${0.03 + rand() * 0.05})`;
        g.fillRect(x, y, 23, 15);
      }
    }
  } else if (f.grain === 3) {
    // standing-seam panels: a seam every 16 px, each panel a touch different
    for (let x = 0; x < size; x += 16) {
      g.fillStyle = `rgba(255,255,255,${0.02 + rand() * 0.04})`;
      g.fillRect(x, 0, 16, size);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x, 0, 1, size);
    }
  }

  /** a pane of glass: the sky at the top, darker below; a few lit or shaded.
      Lit after dark with probability `night`. */
  const pane = (x: number, y: number, w: number, h: number, night: number) => {
    const grad = g.createLinearGradient(0, y, 0, y + h);
    const lit = rand() < 0.1;
    const shade = rand() < 0.18;
    grad.addColorStop(0, lit ? '#e9d9a6' : shade ? '#c9c4b8' : '#9fb4c4');
    grad.addColorStop(0.45, lit ? '#d1b878' : shade ? '#b7b1a3' : '#4f6576');
    grad.addColorStop(1, lit ? '#b89654' : shade ? '#a59f91' : '#2c3b48');
    g.fillStyle = grad;
    g.fillRect(x, y, w, h);
    // the glass is smooth and reflects (blinds drawn are matte)
    orm.g.fillStyle = shade ? 'rgb(0, 150, 40)' : 'rgb(0, 26, 150)';
    orm.g.fillRect(x, y, w, h);
    if (lit || rand() < night) {
      const tone = NIGHT_LIGHTS[Math.floor(rand() * NIGHT_LIGHTS.length)];
      const lg = glow.g.createLinearGradient(0, y, 0, y + h);
      lg.addColorStop(0, tone);
      lg.addColorStop(1, shade ? '#5a4a30' : '#8a6a3a');
      glow.g.globalAlpha = 0.55 + rand() * 0.45;
      glow.g.fillStyle = lg;
      glow.g.fillRect(x, y, w, h);
      glow.g.globalAlpha = 1;
    }
  };
  /** a bar of frame across every map */
  const bar = (x: number, y: number, w: number, h: number, colour = f.frame) => {
    g.fillStyle = colour;
    g.fillRect(x, y, w, h);
    orm.g.fillStyle = 'rgb(0, 200, 0)';
    orm.g.fillRect(x, y, w, h);
    glow.g.fillStyle = '#000';
    glow.g.fillRect(x, y, w, h);
  };
  const night = f.lit ?? 0.4;

  if (f.pattern === 'grid') {
    for (let fy = 0; fy < 4; fy++) {
      // trim at the floor line
      if (f.band) {
        g.fillStyle = f.band;
        g.fillRect(0, fy * cell + cell - 4, size, 3);
      }
      for (let bx = 0; bx < 4; bx++) {
        const { w, h } = f.win;
        const x = bx * cell + f.win.x;
        const y = fy * cell + f.win.y;
        // frame / surround
        g.fillStyle = f.frame;
        g.fillRect(x - 2, y - 2, w + 4, h + 4);
        pane(x, y, w, h, night);
        // the panes' bars
        const [across, up] = f.panes ?? [w > 26 ? 2 : 1, h > 30 ? 2 : 1];
        for (let i = 1; i < across; i++) bar(x + (w * i) / across - 1, y, 2, h);
        for (let j = 1; j < up; j++) bar(x, y + (h * j) / up - 1, w, 1.5);
        // stone sill
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fillRect(x - 3, y + h + 2, w + 6, 2);
      }
    }
  } else if (f.pattern === 'fins') {
    // a slot of glass floor to floor every other gap between fins (every
    // 8 px), the fins catching the light on one side
    for (let x = 0; x < size; x += 16) for (let fy = 0; fy < 4; fy++) pane(x + 3, fy * cell, 6, cell, night);
    for (let x = 0; x < size; x += 8) {
      bar(x, 0, 3, size, '#eef1f3');
      orm.g.fillStyle = 'rgb(0, 110, 70)';
      orm.g.fillRect(x, 0, 3, size);
      g.fillStyle = '#7b848b';
      g.fillRect(x + 3, 0, 1, size);
    }
  } else if (f.pattern === 'scatter') {
    // a window or two in each bay, at a different place in each: the frames
    // read as white squares on the dark zinc
    for (let fy = 0; fy < 4; fy++) {
      for (let bx = 0; bx < 4; bx++) {
        const n = rand() < 0.3 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const w = f.win.w - (n === 2 ? 6 : 0);
          const h = f.win.h - (n === 2 ? 8 : 0);
          const x = bx * cell + 4 + Math.floor(rand() * (cell - w - 8));
          const y = fy * cell + 6 + (n === 2 ? k * (h + 10) : Math.floor(rand() * (cell - h - 14)));
          bar(x - 4, y - 4, w + 8, h + 8);
          pane(x, y, w, h, night);
        }
      }
    }
  } else if (f.pattern === 'curtain') {
    for (let fy = 0; fy < 4; fy++) {
      const y = fy * cell;
      // vision glass between mullions every 16 px, a spandrel at the floor
      for (let x = 0; x < size; x += 16) pane(x, y, 16, cell - 12, night);
      bar(0, y + cell - 12, size, 12, f.wall);
      for (let x = 0; x < size; x += 16) bar(x, y, 2, cell);
      bar(0, y + cell - 13, size, 2);
    }
  } else if (f.pattern === 'ribbon') {
    for (let fy = 0; fy < 4; fy++) {
      const y = fy * cell + f.win.y;
      // the recess above the windows in shadow, then the band of glass
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(0, y - 5, size, 5);
      for (let x = 0; x < size; x += 16) pane(x, y, 16, f.win.h, night);
      for (let x = 0; x < size; x += 16) bar(x, y, 2, f.win.h);
      // board-formed concrete: faint horizontal lines
      for (let k = 0; k < 4; k++) {
        g.fillStyle = 'rgba(0,0,0,0.05)';
        g.fillRect(0, fy * cell + 46 + k * 4, size, 1);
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

export function facadeMaps(style: BuildingStyle, maxAnisotropy = 8): FacadeMaps {
  const hit = cache.get(style);
  if (hit) return hit;
  const maps = paint(style, maxAnisotropy);
  cache.set(style, maps);
  return maps;
}

/* --- Pitched roofs ------------------------------------------------------------ */

type Tiling = { base: [number, number, number]; spread: number; rows: number; cols: number; barrel: boolean };

/* CMU's Hornbostel buildings wear red clay barrel tile; Oakland's stone
   churches and halls slate; the houses asphalt shingle */
const TILINGS: Record<BuildingStyle, Tiling> = {
  cmu: { base: [158, 78, 54], spread: 26, rows: 12, cols: 16, barrel: true },
  stone: { base: [86, 90, 98], spread: 12, rows: 16, cols: 10, barrel: false },
  house: { base: [88, 80, 76], spread: 14, rows: 18, cols: 12, barrel: false },
  plain: { base: [104, 102, 98], spread: 10, rows: 18, cols: 12, barrel: false },
  limestone: { base: [158, 78, 54], spread: 26, rows: 12, cols: 16, barrel: true },
  aluminium: { base: [120, 124, 128], spread: 8, rows: 18, cols: 12, barrel: false },
  zinc: { base: [60, 63, 66], spread: 8, rows: 18, cols: 12, barrel: false },
  glass: { base: [104, 102, 98], spread: 10, rows: 18, cols: 12, barrel: false },
  concrete: { base: [104, 102, 98], spread: 10, rows: 18, cols: 12, barrel: false },
};

const tileCache = new Map<BuildingStyle, THREE.CanvasTexture>();

/** A roof's covering, 4 m square: courses of tiles or shingles running
    along the eave (u), overlapping up the slope (v) */
export function roofTiles(style: BuildingStyle, maxAnisotropy = 8): THREE.CanvasTexture {
  const hit = tileCache.get(style);
  if (hit) return hit;
  const t = TILINGS[style];
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const rand = rng(style.length * 104729 + 3);
  const [r, gr, b] = t.base;
  g.fillStyle = `rgb(${r * 0.55},${gr * 0.55},${b * 0.55})`;
  g.fillRect(0, 0, size, size);
  const rh = size / t.rows;
  const cw = size / t.cols;
  for (let row = 0; row < t.rows; row++) {
    const y = size - (row + 1) * rh; // courses from the eave up
    const off = t.barrel ? 0 : (row % 2) * cw * 0.5;
    for (let col = -1; col < t.cols; col++) {
      const x = col * cw + off;
      const d = (rand() - 0.5) * t.spread;
      const weathered = rand() < 0.08 ? -18 : 0;
      const c = (k: number, v: number) => Math.max(0, Math.min(255, Math.round((v + d + weathered) * k)));
      if (t.barrel) {
        // a half-round tile: lit along its crown, shaded at its sides
        const grad = g.createLinearGradient(x, 0, x + cw, 0);
        grad.addColorStop(0, `rgb(${c(0.62, r)},${c(0.62, gr)},${c(0.62, b)})`);
        grad.addColorStop(0.45, `rgb(${c(1.08, r)},${c(1.08, gr)},${c(1.08, b)})`);
        grad.addColorStop(1, `rgb(${c(0.58, r)},${c(0.58, gr)},${c(0.58, b)})`);
        g.fillStyle = grad;
        g.fillRect(x + 1, y, cw - 2, rh + 2);
      } else {
        g.fillStyle = `rgb(${c(1, r)},${c(1, gr)},${c(1, b)})`;
        g.fillRect(x + 0.5, y, cw - 1, rh);
      }
      // the shadow the course above casts on this one
      const sh = g.createLinearGradient(0, y, 0, y + rh * 0.35);
      sh.addColorStop(0, 'rgba(0,0,0,0.38)');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sh;
      g.fillRect(x, y, cw, rh * 0.35);
    }
  }
  // streaks of grime down the slope
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(30,26,20,${0.03 + rand() * 0.05})`;
    g.fillRect(rand() * size, rand() * size, 1 + rand() * 3, 20 + rand() * 60);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tileCache.set(style, tex);
  return tex;
}

export const ROOF_COLOURS: Record<BuildingStyle, string> = {
  cmu: '#8c8f8f', // grey membrane, some copper-green trim reads as grey from afar
  stone: '#7e7a72',
  house: '#5f5048',
  plain: '#9b9a95',
  limestone: '#8e8f8c',
  aluminium: '#9ca1a5',
  zinc: '#44474b',
  glass: '#7f868b',
  concrete: '#8e887e',
};

/* --- Trees ------------------------------------------------------------------- */

/** Smooth 3D value noise, enough for lumps */
function noise3(x: number, y: number, z: number, seed: number): number {
  const h = (i: number, j: number, k: number) => {
    const n = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + seed * 13.3) * 43758.5453;
    return n - Math.floor(n);
  };
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t);
  const u = f(x - xi);
  const v = f(y - yi);
  const w = f(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

export type CrownShape = { seed: number; scale: [number, number, number] };

export const CROWN_SHAPES: CrownShape[] = [
  { seed: 1, scale: [1, 0.92, 1] }, // round
  { seed: 2, scale: [0.82, 1.18, 0.82] }, // tall
  { seed: 3, scale: [1.2, 0.78, 1.15] }, // spreading
];

/** A unit-ish crown, centred on the origin, with vertex colours for shading */
export function crownGeometry(shape: CrownShape): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 2);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const colour = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const big = noise3(v.x * 1.6 + 5, v.y * 1.6, v.z * 1.6, shape.seed);
    const small = noise3(v.x * 4.2, v.y * 4.2 + 3, v.z * 4.2, shape.seed + 7);
    const r = 0.78 + 0.32 * big + 0.12 * small;
    // flatter underneath, as a crown is
    const y = v.y < 0 ? v.y * 0.72 : v.y;
    pos.setXYZ(i, v.x * r * shape.scale[0], y * r * shape.scale[1], v.z * r * shape.scale[2]);
    const shade = THREE.MathUtils.clamp(0.55 + 0.32 * (v.y * 0.5 + 0.5) + 0.35 * (r - 0.95), 0.35, 1.05);
    colour[i * 3] = colour[i * 3 + 1] = colour[i * 3 + 2] = shade;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  g.computeVertexNormals();
  return g;
}

/** A trunk 1 unit of scale tall to the crown, forking into three limbs */
export function trunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.15, 0.27, 3.6, 8, 1);
  trunk.translate(0, 1.8, 0);
  parts.push(trunk);
  for (const [a, lean] of [
    [0.3, 0.55],
    [2.4, 0.5],
    [4.3, 0.62],
  ]) {
    const limb = new THREE.CylinderGeometry(0.06, 0.12, 2.2, 6, 1);
    limb.translate(0, 1.1, 0);
    limb.rotateZ(lean);
    limb.rotateY(a);
    limb.translate(0, 3.1, 0);
    parts.push(limb);
  }
  const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** The season on campus, set by the scene: the leaves (and the debris of a
    crown knocked flying) take their colours from it */
export const SEASON: { now: Season } = { now: 'summer' };

/** Leaf colours for each season. The first `evergreen` of winter's are the
    pines and hollies that keep theirs; the rest are bare twigs. */
const LEAVES: Record<Season, { common: string[]; rare: string[]; share: number }> = {
  spring: { common: ['#79ac46', '#6a9f3d', '#88b852', '#71a548'], rare: ['#f0c3d3', '#f3e9ee', '#e7a9c0'], share: 0.13 },
  summer: { common: ['#5f8f3a', '#4f7f31', '#6e9a45', '#587f36', '#7a9d3f'], rare: ['#c58a2a', '#b35a24', '#d2a43a'], share: 0.14 },
  autumn: { common: ['#c8862c', '#b5542a', '#d6a23a', '#a8462a', '#c9703a', '#8f9a3c'], rare: ['#5f8f3a', '#6e7f34'], share: 0.18 },
  winter: { common: ['#8a7d71', '#958779', '#7f7268', '#8f8276'], rare: ['#2f4a30', '#36553a', '#2b4430'], share: 0.2 },
};
export const LEAF_CLASSIC = ['#6a6a6a', '#5a5a5a', '#747474', '#626262'];
const BARE_CLASSIC = ['#8a8a8a', '#808080', '#909090'];

/** The leaf colour of tree i this season: mostly the season's colour, a few
    trees ahead or behind it (turning early in summer, still green in autumn,
    in blossom in spring, evergreen in winter) */
export function leafColour(i: number, modern: boolean, season: Season = SEASON.now): string {
  const h = ((i * 2654435761) >>> 0) % 1000;
  const set = LEAVES[season];
  const rare = h < set.share * 1000;
  if (!modern) return season === 'winter' && !rare ? BARE_CLASSIC[h % BARE_CLASSIC.length] : LEAF_CLASSIC[h % LEAF_CLASSIC.length];
  return rare ? set.rare[h % set.rare.length] : set.common[h % set.common.length];
}

/** Sway a material's vertices with the wind, more the higher they are.
    `time` is shared and updated by the caller. */
export function windPatch(material: THREE.Material, time: { value: number }, amount: number, key: string) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 rootPos = instanceMatrix[3].xyz;
        #else
          vec3 rootPos = vec3(0.0);
        #endif
        float sway = sin(uWindTime * 1.15 + rootPos.x * 0.07 + rootPos.z * 0.05) * 0.6
                   + sin(uWindTime * 2.3 + rootPos.z * 0.11) * 0.3;
        float lift = max(0.0, transformed.y + 1.0);
        transformed.x += sway * ${amount.toFixed(3)} * lift;
        transformed.z += cos(uWindTime * 1.7 + rootPos.x * 0.09) * ${(amount * 0.6).toFixed(3)} * lift;`,
      );
  };
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
}

/* --- Snow ------------------------------------------------------------------------ */

/** How much snow lies on the campus, 0…1, and its colour. Shared by every
    material that can carry it; the scene eases the amount with the light. */
export const SNOW = { amount: { value: 0 }, colour: { value: new THREE.Color('#f2f5f9') } };

const SNOW_NOISE = /* glsl */ `
  float sHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float sNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(sHash(i), sHash(i + vec3(1, 0, 0)), u.x), mix(sHash(i + vec3(0, 1, 0)), sHash(i + vec3(1, 1, 0)), u.x), u.y),
      mix(mix(sHash(i + vec3(0, 0, 1)), sHash(i + vec3(1, 0, 1)), u.x), mix(sHash(i + vec3(0, 1, 1)), sHash(i + vec3(1, 1, 1)), u.x), u.y),
      u.z);
  }
`;

/** Let snow settle on whatever in a material faces up: flat roofs whole,
    pitched ones in drifts, the tops of tree crowns. With `bare` (a uniform,
    1 in winter) a crown thins to twigs unless it is an evergreen, told by its
    green. Keeps any patch the material already has (the wind's). */
export function snowPatch(material: THREE.Material, key: string, bare?: { value: number }) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uSnow = SNOW.amount;
    shader.uniforms.uSnowColour = SNOW.colour;
    shader.uniforms.uBare = bare ?? { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowUp;\nvarying vec3 vSnowAt;\nvarying vec3 vSnowLocal;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 snowN = objectNormal;
        vec4 snowP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          snowN = mat3(instanceMatrix) * snowN;
          snowP = instanceMatrix * snowP;
        #endif
        vSnowUp = normalize(mat3(modelMatrix) * snowN).y;
        vSnowAt = (modelMatrix * snowP).xyz;
        vSnowLocal = transformed;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSnow;
        uniform vec3 uSnowColour;
        uniform float uBare;
        varying float vSnowUp;
        varying vec3 vSnowAt;
        varying vec3 vSnowLocal;
        ${SNOW_NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float bareTwig = 0.0;
        #ifdef USE_COLOR
          if (uBare > 0.5 && vColor.g < vColor.r * 1.15) {
            // twigs: a fine haze of them, thinning toward the crown's edge
            float twig = sNoise(vSnowLocal * 13.0) * 0.55 + sNoise(vSnowLocal * 37.0) * 0.45;
            if (twig < 0.57) discard;
            bareTwig = 1.0;
          }
        #endif
        float settle = smoothstep(0.42, 0.82, vSnowUp) * (0.72 + 0.28 * sNoise(vSnowAt * 0.6));
        // (bare twigs hold none of it)
        diffuseColor.rgb = mix(diffuseColor.rgb, uSnowColour, uSnow * settle * (1.0 - bareTwig));`,
      );
  };
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
}

/* --- The ground and the grass ---------------------------------------------------- */

const NOISE = /* glsl */ `
  float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float gNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float gFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * gNoise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
`;

export type GroundColours = { pavement: THREE.Color; lawn: THREE.Color; lawnDry: THREE.Color; woods: THREE.Color };

/* Colours the modern ground, paths and lots reach for beyond their palette
   (linear, as THREE.Color keeps them): worn turf at path edges, soil at a
   tree's foot, wet concrete and asphalt under a thaw, slush, brick pavers,
   paint. */
const SURFACE = {
  worn: new THREE.Color('#7a7458'),
  soil: new THREE.Color('#5a4a38'),
  dormant: new THREE.Color('#8a8a5c'),
  wetConcrete: new THREE.Color('#8e8a84'),
  slush: new THREE.Color('#b9bcbe'),
  wetAsphalt: new THREE.Color('#33353a'),
  brick: new THREE.Color('#8f5a45'),
  kerb: new THREE.Color('#a9a49b'),
  lineWhite: new THREE.Color('#d8d6cf'),
  lineYellow: new THREE.Color('#c9a640'),
  /** what the sky's light does to snow in shade: cold, and brighter than it
      would be on grass, for all the light snow scatters about */
  snowShade: new THREE.Vector3(0.88, 0.98, 1.2).multiplyScalar(1.95),
};

/** The lie of the snow (and, gently, of the turf): long low drifts, in
    metres, with their slope from the noise's own derivative, so a normal can
    lean with them without sampling the noise again */
const DRIFTS = /* glsl */ `
  vec3 gNoiseD(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    vec2 du = 6.0 * f * (1.0 - f);
    float a = gHash(i);
    float b = gHash(i + vec2(1.0, 0.0));
    float c = gHash(i + vec2(0.0, 1.0));
    float d = gHash(i + vec2(1.0, 1.0));
    float k = a - b - c + d;
    return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * vec2(b - a + k * u.y, c - a + k * u.x));
  }
  /* height (x) and slope (yz) */
  vec3 drifts(vec2 p) {
    vec3 n = gNoiseD(p * 0.05) * vec3(1.0, 0.05, 0.05) * 1.15;
    // (the second turned a little, so the two grids never line up)
    vec3 m = gNoiseD(mat2(0.8, -0.6, 0.6, 0.8) * p * 0.16 + 3.1) * vec3(1.0, 0.16, 0.16) * 0.32;
    n += vec3(m.x, mat2(0.8, 0.6, -0.6, 0.8) * m.yz);
    #ifdef GROUND_FINE
      n += gNoiseD(p * 0.6 + 7.7) * vec3(1.0, 0.6, 0.6) * 0.045;
    #endif
    return n;
  }
`;

/** Teach a ground material to colour itself from the mask, with mottling
    so a lawn isn't a flat sheet of green. The modern look adds the rest:
    mowing stripes and lusher patches, turf worn thin beside the paths, and
    in winter snow that lies in drifts, banks up along the paths, thins at
    the foot of trees and walls, glints in the sun and goes cold blue in
    shade. `fine` adds the smallest ripple of the drifts. */
export function patchGroundMaterial(material: THREE.MeshStandardMaterial, colours: GroundColours, modern = false, fine = true) {
  const m = groundMask();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMask = { value: m.texture };
    shader.uniforms.uMaskOrigin = { value: m.origin };
    shader.uniforms.uMaskSize = { value: m.size };
    shader.uniforms.uPave = { value: colours.pavement };
    shader.uniforms.uLawn = { value: colours.lawn };
    shader.uniforms.uLawnDry = { value: colours.lawnDry };
    shader.uniforms.uWoods = { value: colours.woods };
    shader.uniforms.uSnow = SNOW.amount;
    shader.uniforms.uSnowColour = SNOW.colour;
    shader.uniforms.uWorn = { value: SURFACE.worn };
    shader.uniforms.uSoil = { value: SURFACE.soil };
    shader.uniforms.uDormant = { value: SURFACE.dormant };
    shader.uniforms.uSlush = { value: SURFACE.slush };
    shader.uniforms.uSnowShade = { value: SURFACE.snowShade };
    if (modern) shader.defines = { ...shader.defines, GROUND_MODERN: '' };
    if (modern && fine) shader.defines = { ...shader.defines, GROUND_FINE: '' };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vGround;
        uniform sampler2D uMask;
        uniform vec2 uMaskOrigin;
        uniform vec2 uMaskSize;
        uniform vec3 uPave;
        uniform vec3 uLawn;
        uniform vec3 uLawnDry;
        uniform vec3 uWoods;
        uniform float uSnow;
        uniform vec3 uSnowColour;
        uniform vec3 uWorn;
        uniform vec3 uSoil;
        uniform vec3 uDormant;
        uniform vec3 uSlush;
        uniform vec3 uSnowShade;
        ${NOISE}
        #ifdef GROUND_MODERN
          ${DRIFTS}
          /* the mask's A: above a half, beside a path or lot; below, a foot */
          float gBeside(vec2 p) { return texture2D(uMask, (p - uMaskOrigin) / uMaskSize).a; }
        #endif`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec4 groundMask = texture2D(uMask, (vGround - uMaskOrigin) / uMaskSize);
        float broad = gFbm(vGround * 0.045);
        float fine = gNoise(vGround * 0.9);
        #ifdef GROUND_MODERN
          float gNear = 1.0 - smoothstep(50.0, 260.0, length(vViewPosition));
          float edge = clamp((groundMask.a - 0.502) * 2.0, 0.0, 1.0);
          float foot = clamp((0.502 - groundMask.a) * 2.0, 0.0, 1.0);
          vec3 drift = drifts(vGround);
          // lawns: dry and lush patches, a finer mottle, stripes from the
          // mower along the Cut's axis (faded out before they'd shimmer)
          vec3 lawn = mix(uLawn, uLawnDry, smoothstep(0.35, 0.8, broad));
          lawn *= 1.0 - 0.13 * smoothstep(0.5, 0.85, gNoise(vGround * 0.23 + 11.0));
          lawn *= 0.91 + 0.16 * mix(0.5, fine, gNear);
          float mow = dot(vGround, vec2(0.956, -0.294)) / 2.4;
          float mowW = fwidth(mow);
          float stripe = smoothstep(-0.25 - mowW, 0.25 + mowW, sin(mow * 3.14159));
          lawn *= 1.0 + (stripe - 0.5) * 0.11 * (1.0 - smoothstep(0.12, 0.4, mowW)) * groundMask.g;
          lawn = mix(lawn, lawn * vec3(1.06, 1.04, 0.9), stripe * 0.4 * groundMask.g);
          // worn thin where people cut the corner off a path, shaded and
          // mulched at a tree's foot
          float wear = smoothstep(0.45, 1.0, edge) * smoothstep(0.25, 0.75, gNoise(vGround * 0.6 + 2.0));
          lawn = mix(lawn, uWorn, wear * 0.5);
          lawn = mix(lawn * (1.0 - 0.18 * foot), uSoil, smoothstep(0.75, 1.0, foot) * 0.5);
          vec3 pave = uPave * (0.93 + 0.12 * gNoise(vGround * 0.35));
          pave = mix(pave, pave * 0.82, foot * 0.6);
          vec3 woods = uWoods * (0.8 + 0.35 * broad);
          // snow: whole on the lawns (thin at the feet of trees and walls,
          // where the dormant turf shows), thinner in the woods, patchy on
          // bare ground; banked up beside the paths, grey where the plough
          // threw the slush
          float lie = smoothstep(0.25, 0.75, drift.x);
          float thin = smoothstep(0.3, 0.85, foot) * (0.6 + 0.4 * gNoise(vGround * 1.3));
          float lawnCover = uSnow * (1.0 - 0.92 * thin);
          float woodsCover = uSnow * (0.62 + 0.3 * lie);
          float paveCover = uSnow * clamp(0.3 + 0.5 * lie + 0.6 * edge, 0.0, 1.0);
          // (whiter than white: snow throws back nearly all of the low winter light)
          vec3 snowy = uSnowColour * 1.28 * (0.97 + 0.03 * fine + 0.04 * gNear * (gNoise(vGround * 3.1) - 0.5)) * mix(vec3(0.93, 0.96, 1.0), vec3(1.0), lie);
          vec3 banked = mix(uSnowColour * 1.34, uSlush, smoothstep(0.85, 1.0, edge) * (0.2 + 0.3 * fine));
          snowy = mix(snowy, banked, smoothstep(0.3, 0.9, edge));
          lawn = mix(mix(lawn, uDormant, uSnow * thin), snowy, lawnCover);
          woods = mix(woods, snowy * 0.92, woodsCover);
          pave = mix(pave, snowy, paveCover);
          vec3 ground = mix(pave, lawn, groundMask.g);
          ground = mix(ground, woods, groundMask.b * (1.0 - groundMask.g));
          float gSnowy = mix(mix(paveCover, lawnCover, groundMask.g), woodsCover, groundMask.b * (1.0 - groundMask.g));
          diffuseColor.rgb = ground;
          // the slope the shading leans with: drifts and banks under snow,
          // a gentle roll to the turf
          float b0 = smoothstep(0.15, 0.95, edge);
          vec2 bank = vec2(smoothstep(0.15, 0.95, clamp((gBeside(vGround + vec2(0.8, 0.0)) - 0.502) * 2.0, 0.0, 1.0)) - b0,
                           smoothstep(0.15, 0.95, clamp((gBeside(vGround + vec2(0.0, 0.8)) - 0.502) * 2.0, 0.0, 1.0)) - b0) / 0.8;
          vec2 gSlope = drift.yz * mix(0.35, 1.0, gSnowy) * (0.5 + 0.5 * gNear) + bank * 0.45 * gSnowy;
        #else
          vec3 lawn = mix(uLawn, uLawnDry, smoothstep(0.35, 0.8, broad)) * (0.9 + 0.18 * fine);
          vec3 pave = uPave * (0.93 + 0.12 * gNoise(vGround * 0.35));
          vec3 woods = uWoods * (0.8 + 0.35 * broad);
          // snow: whole on the lawns, thinner in the woods, a dusting on paving
          float drift = smoothstep(0.3, 0.65, gFbm(vGround * 0.12 + 7.0));
          vec3 snowy = uSnowColour * (0.93 + 0.07 * fine);
          lawn = mix(lawn, snowy, uSnow * (0.84 + 0.16 * drift));
          woods = mix(woods, snowy * 0.9, uSnow * (0.62 + 0.3 * drift));
          pave = mix(pave, snowy, uSnow * 0.18 * drift);
          vec3 ground = mix(pave, lawn, groundMask.g);
          ground = mix(ground, woods, groundMask.b * (1.0 - groundMask.g));
          diffuseColor.rgb = ground;
        #endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        #ifdef GROUND_MODERN
          normal = normalize(normal - (viewMatrix * vec4(gSlope.x, 0.0, gSlope.y, 0.0)).xyz);
        #endif`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        #ifdef GROUND_MODERN
          // snow in shade: the sky's light, cold and doubled back on itself
          reflectedLight.indirectDiffuse *= mix(vec3(1.0), uSnowShade, gSnowy);
          #if NUM_DIR_LIGHTS > 0
            // glints: here and there a facet of ice turned to throw the sun
            // into your eye; they come and go as you move
            vec2 sparkCell = floor(vGround * 3.5);
            vec2 sparkAt = fract(vGround * 3.5) - 0.5 - (vec2(gHash(sparkCell + 3.3), gHash(sparkCell + 7.1)) - 0.5) * 0.6;
            float spark = step(0.84, gHash(sparkCell)) * (1.0 - smoothstep(0.03, 0.09, length(sparkAt))) * gSnowy * gNear;
            if (spark > 0.0) {
              vec3 facet = normalize(geometryNormal + (vec3(gHash(sparkCell + 1.7), gHash(sparkCell + 5.3), gHash(sparkCell + 9.1)) - 0.5) * 0.7);
              float glint = pow(max(dot(facet, normalize(directLight.direction + geometryViewDir)), 0.0), 120.0);
              reflectedLight.directSpecular += directLight.color * glint * spark * 6.0;
            }
          #endif
        #endif`,
      );
  };
  material.customProgramCacheKey = () => `campus-ground-${modern ? (fine ? 'fine' : 'modern') : 'classic'}`;
  material.needsUpdate = true;
}

/** A wet, glossy finish where the thaw lies (patched into roughness) */
const WET_ROUGH = /* glsl */ `
  #include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.42, gWet);
`;

/** Roads, walks and bridge decks (modern): concrete scored into slabs with a
    darker kerb, wide walks edged in brick pavers; asphalt grained and worn
    along the wheel tracks, with faded paint. In winter the walks are
    shovelled to wet concrete, slush at their sides and snow banked at their
    edges; the roads wet and salted, slush in the gutters. */
export function patchPathMaterial(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = SNOW.amount;
    shader.uniforms.uSnowColour = SNOW.colour;
    for (const [k, v] of Object.entries(SURFACE)) shader.uniforms[`u_${k}`] = { value: v };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aPath;\nvarying vec4 vPath;\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPath = aPath;\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vPath;
        varying vec2 vGround;
        uniform float uSnow;
        uniform vec3 uSnowColour;
        uniform vec3 u_wetConcrete;
        uniform vec3 u_slush;
        uniform vec3 u_wetAsphalt;
        uniform vec3 u_brick;
        uniform vec3 u_kerb;
        uniform vec3 u_lineWhite;
        uniform vec3 u_lineYellow;
        ${NOISE}
        /* a line of paint or a joint, w wide, at distance d, antialiased over aa
           (the fwidth of the smooth coordinate d is measured in) */
        float gLine(float d, float w, float aa) { aa += 0.001; return 1.0 - smoothstep(w * 0.5 - aa * 0.5, w * 0.5 + aa, abs(d)); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float across = vPath.x;
        float along = vPath.y;
        float halfW = abs(vPath.z);
        float kerbFace = step(vPath.z, 0.0);
        float kind = floor(vPath.w + 0.01);
        float down = vPath.w - kind;
        float side = abs(across);
        // (derivatives taken here, outside the branches)
        float aW = fwidth(across);
        float lW = fwidth(along);
        float gNear = 1.0 - smoothstep(40.0, 200.0, length(vViewPosition));
        float grain = mix(0.5, gNoise(vGround * 7.0), gNear);
        float blot = gNoise(vGround * 0.4 + 5.0);
        vec3 c = diffuseColor.rgb;
        float gWet = 0.0;
        if (kind < 0.5 || kind > 1.5) {
          // concrete: slabs about as long as they are wide, each a shade off
          float n = max(1.0, floor(halfW * 2.0 / 1.5 + 0.5));
          float slab = halfW * 2.0 / n;
          vec2 sl = vec2((across + halfW) / slab, along / slab);
          c *= 0.94 + 0.08 * gHash(floor(sl) + kind * 17.0) + 0.06 * (grain - 0.5) - 0.05 * smoothstep(0.6, 0.9, blot);
          vec2 slW = vec2(aW, lW) / slab;
          float joint = max(gLine(fract(sl.x + 0.5) - 0.5, 0.025 / slab, slW.x), gLine(fract(sl.y + 0.5) - 0.5, 0.025 / slab, slW.y));
          joint *= 1.0 - smoothstep(0.05, 0.2, slW.y);
          c *= 1.0 - 0.28 * joint * (1.0 - kerbFace);
          // a wide walk wears a band of brick pavers along each side
          if (halfW > 2.5) {
            float band = step(halfW - 0.95, side) * step(side, halfW - 0.18);
            vec2 bk = vec2(along / 0.2, (side - halfW) / 0.1);
            bk.x += 0.5 * mod(floor(bk.y), 2.0);
            vec2 bkW = vec2(lW / 0.2, aW / 0.1);
            float fade = 1.0 - smoothstep(0.15, 0.45, bkW.x);
            vec3 brick = u_brick * (0.88 + 0.24 * gHash(floor(bk)));
            float mortar = max(gLine(fract(bk.x + 0.5) - 0.5, 0.1, bkW.x), gLine(fract(bk.y + 0.5) - 0.5, 0.16, bkW.y)) * fade;
            c = mix(c, mix(mix(u_brick, brick, fade), u_kerb, mortar * 0.6), band);
          }
          // the kerb: a granite-grey edge, darker down its face
          c = mix(c, u_kerb * 0.82, smoothstep(halfW - 0.16, halfW - 0.1, side) * (1.0 - kerbFace));
          c = mix(c, u_kerb * (0.78 - 0.3 * down), kerbFace);
          // winter: shovelled to wet concrete with a bloom of salt, slush to
          // the sides, a bank of snow along each edge
          float clear = side / halfW;
          vec3 wet = u_wetConcrete * (0.9 + 0.2 * grain) * (c / max(diffuseColor.rgb, vec3(0.01)));
          wet = mix(wet, u_slush * 0.95, smoothstep(0.62, 0.95, gNoise(vGround * 1.7 + 9.0)) * 0.6);
          float slushy = smoothstep(0.45, 0.85, clear + 0.25 * (blot - 0.5));
          float banked = smoothstep(0.78, 0.92, clear + 0.18 * (gNoise(vGround * 1.1) - 0.5)) + kerbFace * (1.0 - down * 0.5);
          vec3 winter = mix(wet, u_slush, slushy * 0.75);
          winter = mix(winter, uSnowColour * (0.94 + 0.06 * grain), clamp(banked, 0.0, 1.0));
          c = mix(c, winter, uSnow);
          gWet = uSnow * (1.0 - slushy) * (1.0 - clamp(banked, 0.0, 1.0));
        } else {
          // asphalt: an aggregate grain, patches, the wheels' tracks polished
          // lighter with a dark drip of oil between them, faded paint
          c *= 0.93 + 0.12 * (grain - 0.5) + 0.12 * (gNoise(vGround * 0.15) - 0.5) - 0.06 * smoothstep(0.62, 0.8, blot);
          float lanes = halfW >= 6.0 ? 2.0 : 1.0;
          float laneW = halfW / lanes;
          float inLane = fract(side / laneW) - 0.5;
          float sideW = aW;
          float tracks = gLine(abs(inLane) * laneW - 0.85, 0.5, sideW);
          float drip = gLine(inLane * laneW, 0.45, sideW);
          c *= 1.0 + 0.09 * tracks - 0.1 * drip * (0.5 + 0.5 * blot);
          float worn = 0.55 + 0.45 * smoothstep(0.3, 0.7, gNoise(vGround * 0.8 + 1.0));
          if (halfW >= 4.0) {
            float yellow = gLine(side - 0.11, 0.1, sideW);
            float white = gLine(side - (halfW - 0.4), 0.12, sideW);
            float dash = lanes > 1.5 ? gLine(side - laneW, 0.1, sideW) * step(fract(along / 9.0), 0.33) : 0.0;
            c = mix(c, u_lineYellow, yellow * 0.8 * worn);
            c = mix(c, u_lineWhite, max(white, dash) * 0.75 * worn);
          }
          // the gutter and the kerb
          c = mix(c, u_kerb * 0.9, smoothstep(halfW - 0.32, halfW - 0.26, side) * (1.0 - kerbFace));
          c = mix(c, u_kerb * (0.85 - 0.35 * down), kerbFace);
          // winter: wet, salted, slush heaped in the gutters
          float clear = side / halfW;
          vec3 wet = u_wetAsphalt * (0.92 + 0.16 * grain) * (1.0 + 0.25 * tracks);
          wet = mix(wet, u_slush * 0.6, (0.12 + 0.2 * smoothstep(0.4, 0.8, blot)) * (1.0 - tracks));
          float slushy = smoothstep(0.78, 0.9, clear + 0.12 * (gNoise(vGround * 0.9) - 0.5));
          vec3 winter = mix(wet, mix(u_slush, uSnowColour, 0.5 + 0.3 * grain), slushy);
          c = mix(c, mix(winter, uSnowColour, kerbFace * 0.8), uSnow);
          gWet = uSnow * (1.0 - slushy) * (1.0 - kerbFace);
        }
        diffuseColor.rgb = c;`,
      )
      .replace('#include <roughnessmap_fragment>', WET_ROUGH);
  };
  material.customProgramCacheKey = () => 'campus-paths';
  material.needsUpdate = true;
}

/** Car parks and plazas (modern): plazas in scored concrete or brick
    pavers laid along the plaza's long side; car parks in asphalt with oil
    in the bays and faded bay lines. In winter the plazas are cleared but
    for patches of packed snow, the car parks ploughed into heaps. */
export function patchLotMaterial(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = SNOW.amount;
    shader.uniforms.uSnowColour = SNOW.colour;
    for (const [k, v] of Object.entries(SURFACE)) shader.uniforms[`u_${k}`] = { value: v };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aLot;\nvarying vec4 vLot;\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLot = aLot;\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vLot;
        varying vec2 vGround;
        uniform float uSnow;
        uniform vec3 uSnowColour;
        uniform vec3 u_wetConcrete;
        uniform vec3 u_slush;
        uniform vec3 u_wetAsphalt;
        uniform vec3 u_brick;
        uniform vec3 u_kerb;
        uniform vec3 u_lineWhite;
        ${NOISE}
        float gLine(float d, float w, float aa) { aa += 0.001; return 1.0 - smoothstep(w * 0.5 - aa * 0.5, w * 0.5 + aa, abs(d)); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 dir = normalize(vLot.zw);
        vec2 uv = vec2(dot(vGround, dir), dot(vGround, vec2(-dir.y, dir.x)));
        vec2 uvW = fwidth(uv);
        float gNear = 1.0 - smoothstep(40.0, 200.0, length(vViewPosition));
        float grain = mix(0.5, gNoise(vGround * 7.0), gNear);
        float blot = gNoise(vGround * 0.4 + 5.0);
        float heap = smoothstep(0.58, 0.78, gNoise(vGround * 0.09 + 3.0) * 0.7 + gNoise(vGround * 0.31) * 0.3);
        vec3 c = diffuseColor.rgb;
        float gWet = 0.0;
        if (vLot.x > 0.5) {
          if (vLot.y > 0.5) {
            // brick pavers in running bond
            vec2 bk = uv / vec2(0.2, 0.1);
            bk.x += 0.5 * mod(floor(bk.y), 2.0);
            vec2 bkW = uvW / vec2(0.2, 0.1);
            float fade = 1.0 - smoothstep(0.15, 0.45, bkW.x);
            c = u_brick * mix(1.0, 0.86 + 0.28 * gHash(floor(bk)), fade);
            float mortar = max(gLine(fract(bk.x + 0.5) - 0.5, 0.1, bkW.x), gLine(fract(bk.y + 0.5) - 0.5, 0.16, bkW.y)) * fade;
            c = mix(c, u_kerb, mortar * 0.55);
            c *= 0.95 + 0.1 * (grain - 0.5) - 0.06 * smoothstep(0.6, 0.85, blot);
          } else {
            // concrete in 1.5 m squares
            vec2 sl = uv / 1.5;
            c *= 0.94 + 0.08 * gHash(floor(sl)) + 0.06 * (grain - 0.5) - 0.05 * smoothstep(0.6, 0.9, blot);
            vec2 slW = uvW / 1.5;
            float joint = max(gLine(fract(sl.x + 0.5) - 0.5, 0.018, slW.x), gLine(fract(sl.y + 0.5) - 0.5, 0.018, slW.y));
            c *= 1.0 - 0.26 * joint * (1.0 - smoothstep(0.05, 0.2, slW.x));
          }
          vec3 wet = mix(u_wetConcrete * (c / max(diffuseColor.rgb, vec3(0.01))), u_brick * 0.6, step(0.5, vLot.y));
          vec3 winter = mix(wet, u_slush, smoothstep(0.5, 0.8, gNoise(vGround * 0.5 + 2.0)) * 0.5);
          float packed = smoothstep(0.55, 0.72, gNoise(vGround * 0.25 + 1.0) * 0.75 + 0.25 * gNoise(vGround * 0.9) + 0.1 * grain);
          winter = mix(winter, uSnowColour * 0.95, max(packed, heap));
          c = mix(c, winter, uSnow);
          gWet = uSnow * (1.0 - max(packed, heap));
        } else {
          // asphalt with bays: two rows of 5 m bays either side of a 6.4 m aisle
          c *= 0.93 + 0.12 * (grain - 0.5) + 0.1 * (gNoise(vGround * 0.15) - 0.5);
          float row = mod(uv.y, 16.4);
          float bay = step(row, 5.0) + step(11.4, row);
          float bayW = uvW.x / 2.6;
          float line = gLine(fract(uv.x / 2.6 + 0.5) - 0.5, 0.1 / 2.6, bayW) * bay;
          line *= 0.5 + 0.5 * smoothstep(0.3, 0.7, gNoise(vGround * 0.8));
          c *= 1.0 - 0.12 * bay * smoothstep(0.45, 0.8, gNoise(vGround * 0.7 + 4.0));
          c = mix(c, u_lineWhite, line * 0.6 * (1.0 - smoothstep(0.1, 0.3, bayW)));
          vec3 winter = u_wetAsphalt * (0.92 + 0.16 * grain);
          winter = mix(winter, u_slush * 0.65, 0.15 + 0.25 * smoothstep(0.4, 0.8, blot));
          winter = mix(winter, uSnowColour * (0.92 + 0.08 * grain), heap);
          c = mix(c, winter, uSnow);
          gWet = uSnow * (1.0 - heap);
        }
        diffuseColor.rgb = c;`,
      )
      .replace('#include <roughnessmap_fragment>', WET_ROUGH);
  };
  material.customProgramCacheKey = () => 'campus-lots';
  material.needsUpdate = true;
}

/* --- The grass --------------------------------------------------------------- */

export type Grass = {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshStandardMaterial>;
  /** call each frame with the time and the point the tile centres on */
  update(time: number, centreX: number, centreZ: number): void;
  dispose(): void;
};

/** About this many blades a square metre */
const DENSITY = 70;

export function createGrass(count: number, colours: { base: THREE.Color; tip: THREE.Color }): Grass {
  const tile = Math.sqrt(count / DENSITY);

  // one blade: a tapering strip in 4 segments, 0…1 tall, centred on x
  const levels = [0, 0.3, 0.58, 0.82, 1];
  const widths = [1, 0.86, 0.64, 0.36, 0];
  const pos: number[] = [];
  levels.forEach((y, i) => {
    if (widths[i] === 0) pos.push(0, y, 0);
    else pos.push(-0.5 * widths[i], y, 0, 0.5 * widths[i], y, 0);
  });
  const index: number[] = [];
  for (let i = 0; i < 3; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  index.push(6, 7, 8);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(index);
  const seeds = new Float32Array(count * 4);
  let s = 1234567;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = rand();
    seeds[i * 4 + 1] = rand();
    seeds[i * 4 + 2] = 0.09 + rand() * rand() * 0.2; // height, mostly short
    seeds[i * 4 + 3] = rand();
  }
  geometry.setAttribute('aBlade', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = count;

  const m = groundMask();
  const t = terrainTexture();
  const uniforms = {
    uTime: { value: 0 },
    uCentre: { value: new THREE.Vector2() },
    uTile: { value: tile },
    uMask: { value: m.texture },
    uMaskOrigin: { value: m.origin },
    uMaskSize: { value: m.size },
    uHeights: { value: t.texture },
    uGridOrigin: { value: t.origin },
    uGridCell: { value: t.cell },
    uGridSize: { value: t.size },
    uBase: { value: colours.base },
    uTip: { value: colours.tip },
  };

  const material = new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aBlade;
        uniform float uTime;
        uniform vec2 uCentre;
        uniform float uTile;
        uniform sampler2D uMask;
        uniform vec2 uMaskOrigin;
        uniform vec2 uMaskSize;
        uniform sampler2D uHeights;
        uniform vec2 uGridOrigin;
        uniform float uGridCell;
        uniform vec2 uGridSize;
        varying float vTip;
        varying float vTone;
        float groundHeight(vec2 p) {
          vec2 g = (p - uGridOrigin) / uGridCell;
          vec2 c = clamp(floor(g), vec2(0.0), uGridSize - 2.0);
          vec2 f = clamp(g - c, 0.0, 1.0);
          ivec2 i = ivec2(c);
          float a = texelFetch(uHeights, i, 0).r;
          float b = texelFetch(uHeights, i + ivec2(1, 0), 0).r;
          float d = texelFetch(uHeights, i + ivec2(0, 1), 0).r;
          float e = texelFetch(uHeights, i + ivec2(1, 1), 0).r;
          // the same triangles as the terrain mesh, not bilinear
          return f.x + f.y <= 1.0 ? a + (b - a) * f.x + (d - a) * f.y : e + (d - e) * (1.0 - f.x) + (b - e) * (1.0 - f.y);
        }`,
      )
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace(
        '#include <begin_vertex>',
        `vec2 spot = uCentre + (fract(aBlade.xy - uCentre / uTile) - 0.5) * uTile;
        vec4 here = texture2D(uMask, (spot - uMaskOrigin) / uMaskSize);
        float away = length(spot - uCentre);
        float grow = smoothstep(0.45, 0.75, here.r) * smoothstep(uTile * 0.5, uTile * 0.18, away);
        float tall = aBlade.z * grow;
        float turn = aBlade.w * 6.2831853;
        vec3 blade = vec3(position.x * (0.028 + 0.02 * fract(aBlade.w * 7.13)), position.y * tall, 0.0);
        vec3 transformed = vec3(blade.x * cos(turn), blade.y, blade.x * sin(turn));
        float gust = sin(uTime * 1.6 + spot.x * 0.21 + spot.y * 0.13) * 0.6 + sin(uTime * 3.1 + spot.x * 0.83 - spot.y * 0.41) * 0.25;
        float bend = (0.32 + 0.28 * gust) * position.y * position.y * tall;
        transformed.xz += vec2(0.83, 0.45) * bend + vec2(cos(turn * 3.0), sin(turn * 3.0)) * 0.12 * tall * position.y;
        transformed.y -= bend * 0.35;
        transformed += vec3(spot.x, groundHeight(spot) + 0.015, spot.y);
        vTip = position.y;
        vTone = fract(aBlade.w * 13.7);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uBase;
        uniform vec3 uTip;
        varying float vTip;
        varying float vTone;`,
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        'vec4 diffuseColor = vec4( mix(uBase, uTip, vTip) * (0.86 + 0.24 * vTone), opacity );',
      );
  };
  material.customProgramCacheKey = () => 'campus-grass';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.userData.noAO = true;

  return {
    mesh,
    update(time, cx, cz) {
      uniforms.uTime.value = time;
      uniforms.uCentre.value.set(cx, cz);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
