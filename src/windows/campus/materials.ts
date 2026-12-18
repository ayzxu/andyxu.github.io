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

/* The trees' shapes and shading are in trees.ts; their colours are here. */

/** The season on campus, set by the scene: the leaves (and the debris of a
    crown knocked flying) take their colours from it */
export const SEASON: { now: Season } = { now: 'summer' };

/** Leaf colours for each season (winter's are the bare twigs'), and a few
    trees ahead or behind it */
const LEAVES: Record<Season, { common: string[]; rare: string[]; share: number }> = {
  spring: { common: ['#79ac46', '#6a9f3d', '#88b852', '#71a548'], rare: ['#f0c3d3', '#f3e9ee', '#e7a9c0'], share: 0.13 },
  summer: { common: ['#5a8a36', '#4b7a2f', '#668f3f', '#537a33', '#729638'], rare: ['#c58a2a', '#b35a24', '#d2a43a'], share: 0.14 },
  autumn: { common: ['#c8862c', '#b5542a', '#d6a23a', '#a8462a', '#c9703a', '#8f9a3c'], rare: ['#5f8f3a', '#6e7f34'], share: 0.18 },
  winter: { common: ['#6f6259', '#675b53', '#76695e', '#6b5f58'], rare: [], share: 0 },
};
/** The spruces and pines: dark blue-green all year, fresher in spring */
const NEEDLES: Record<Season, string[]> = {
  spring: ['#3b5e3a', '#33553a', '#41653f'],
  summer: ['#30503a', '#2b4833', '#36583c'],
  autumn: ['#2f4d37', '#2a4632', '#355439'],
  winter: ['#2c4934', '#27412f', '#325139'],
};
export const LEAF_CLASSIC = ['#6a6a6a', '#5a5a5a', '#747474', '#626262'];
const BARE_CLASSIC = ['#8a8a8a', '#808080', '#909090'];

const treeHash = (i: number) => ((i * 2654435761) >>> 0) % 1000;
/** Tree i is a conifer, green all year (about one in eleven) */
export const isConifer = (i: number) => treeHash(i) >= 910;

/** The leaf colour of tree i this season: mostly the season's colour, a few
    trees ahead or behind it (turning early in summer, still green in autumn,
    in blossom in spring); the conifers green, the rest bare in winter */
export function leafColour(i: number, modern: boolean, season: Season = SEASON.now): string {
  const h = treeHash(i);
  const conifer = isConifer(i);
  if (!modern) return season === 'winter' && !conifer ? BARE_CLASSIC[h % BARE_CLASSIC.length] : LEAF_CLASSIC[h % LEAF_CLASSIC.length];
  if (conifer) return NEEDLES[season][h % NEEDLES[season].length];
  const set = LEAVES[season];
  return h < set.share * 1000 ? set.rare[h % set.rare.length] : set.common[h % set.common.length];
}

/** Bark: mostly grey-brown, the London planes (about one in four broadleaves)
    pale and mottled, the conifers redder */
const BARK = ['#5b5047', '#544a42', '#62564b', '#4f463f'];
const PLANE = ['#9a9380', '#a19a85', '#928b78'];
export function barkColour(i: number, modern: boolean): string {
  if (!modern) return '#4b3d31';
  const h = treeHash(i);
  if (isConifer(i)) return '#5a4436';
  return h % 4 === 1 ? PLANE[h % PLANE.length] : BARK[h % BARK.length];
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

/** Teach a ground material to colour itself from the mask, with mottling
    so a lawn isn't a flat sheet of green */
export function patchGroundMaterial(material: THREE.MeshStandardMaterial, colours: GroundColours) {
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
        ${NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec4 groundMask = texture2D(uMask, (vGround - uMaskOrigin) / uMaskSize);
        float broad = gFbm(vGround * 0.045);
        float fine = gNoise(vGround * 0.9);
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
        diffuseColor.rgb = ground;`,
      );
  };
  material.customProgramCacheKey = () => 'campus-ground';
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
