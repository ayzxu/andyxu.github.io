/* cityLook — what the city's buildings are made of (city.ts says where
   each piece goes): plain walls that tile by the metre (stucco, brick, lap
   siding, ribbed metal), modules a bay wide and a floor high (a punched
   window, a ribbon of them, curtain wall, a shop front, a car park's open
   deck), the kit of house parts (windows, doors, garage doors), and roofs
   (shingles, a flat roof's membrane).

   Everything is painted near white on a canvas, once, and takes its colour
   from the building it's on, so one stucco does for every house on a
   street. After dark the windows light: a house's own (city.ts chose
   which), and in the modules a share of the bays, floor by floor. */

import * as THREE from 'three';
import { CITY_MATERIALS, KIT, KIT_SIZE, type CityMaterial, type KitPart } from './city';
import { snowPatch } from './materials';

type Ctx = CanvasRenderingContext2D;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

const grey = (v: number) => {
  const k = Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgb(${k},${k},${k})`;
};

function canvasOf(size: number, fill: string): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.fillStyle = fill;
  c.fillRect(0, 0, size, size);
  return [canvas, c];
}

/** Fine speckle over a whole canvas, so nothing is a flat fill */
function speckle(c: Ctx, size: number, seed: number, amount: number, grain = 2) {
  const r = rng(seed);
  for (let i = 0; i < (size * size) / 14; i++) {
    c.fillStyle = r() < 0.5 ? `rgba(0,0,0,${amount * r()})` : `rgba(255,255,255,${amount * r()})`;
    c.fillRect(r() * size, r() * size, 1 + r() * grain, 1 + r() * grain);
  }
}

/* --- Plain walls -------------------------------------------------------------------- */

function plaster(size: number) {
  const [canvas, c] = canvasOf(size, '#f1eee8');
  speckle(c, size, 11, 0.035, 3);
  // the trowel's sweep, faintly
  const r = rng(12);
  for (let i = 0; i < 26; i++) {
    c.fillStyle = `rgba(0,0,0,${0.012 + 0.02 * r()})`;
    c.fillRect(0, r() * size, size, 2 + r() * 10);
  }
  return canvas;
}

/** 32 courses to the tile (2.4 m), in stretcher bond: pale units that take
    the building's colour, each a little its own */
function brick(size: number) {
  const [canvas, c] = canvasOf(size, '#f3efe8');
  const r = rng(21);
  const course = size / 32;
  const unit = size / 11;
  for (let row = 0; row < 32; row++)
    for (let k = -1; k < 12; k++) {
      const x = k * unit + (row % 2 ? unit / 2 : 0);
      c.fillStyle = grey(0.8 + 0.16 * r() - (r() < 0.07 ? 0.1 : 0));
      c.fillRect(x + 1, row * course + 1, unit - 2, course - 1.6);
    }
  speckle(c, size, 22, 0.05);
  return canvas;
}

/** Lap siding: twelve boards to the tile, each shadowed by the one above */
function siding(size: number) {
  const [canvas, c] = canvasOf(size, '#f2f0ea');
  const board = size / 12;
  for (let i = 0; i < 12; i++) {
    const y = i * board;
    const g = c.createLinearGradient(0, y, 0, y + board);
    g.addColorStop(0, 'rgba(0,0,0,0.26)');
    g.addColorStop(0.16, 'rgba(0,0,0,0.05)');
    g.addColorStop(0.9, 'rgba(255,255,255,0.05)');
    g.addColorStop(1, 'rgba(0,0,0,0.12)');
    c.fillStyle = g;
    c.fillRect(0, y, size, board);
  }
  speckle(c, size, 31, 0.04);
  return canvas;
}

/** Ribbed metal sheet: ten ribs to the tile, a lap joint across it */
function metal(size: number) {
  const [canvas, c] = canvasOf(size, '#eceded');
  const rib = size / 10;
  for (let i = 0; i < 10; i++) {
    const g = c.createLinearGradient(i * rib, 0, (i + 1) * rib, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.2)');
    g.addColorStop(0.2, 'rgba(255,255,255,0.1)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.02)');
    g.addColorStop(1, 'rgba(0,0,0,0.14)');
    c.fillStyle = g;
    c.fillRect(i * rib, 0, rib, size);
  }
  c.fillStyle = 'rgba(0,0,0,0.16)';
  c.fillRect(0, size * 0.5, size, 2);
  speckle(c, size, 41, 0.03);
  return canvas;
}

/* --- Roofs -------------------------------------------------------------------------- */

/** Asphalt shingles: twelve courses to the tile, the tabs staggered */
function shingle(size: number) {
  const [canvas, c] = canvasOf(size, '#d9d6d1');
  const r = rng(51);
  const course = size / 12;
  const tab = size / 10;
  for (let row = 0; row < 12; row++) {
    for (let k = -1; k < 11; k++) {
      c.fillStyle = grey(0.82 + 0.12 * r());
      c.fillRect(k * tab + (row % 2 ? tab / 2 : 0) + 0.5, row * course, tab - 1, course);
    }
    // each course's butt edge casts a line on the one below
    c.fillStyle = 'rgba(0,0,0,0.2)';
    c.fillRect(0, (row + 1) * course - 2, size, 2);
  }
  speckle(c, size, 52, 0.05);
  return canvas;
}

/** A flat roof: pale membrane in welded sheets, stained where water stands */
function flat(size: number) {
  const [canvas, c] = canvasOf(size, '#e9e7e2');
  const r = rng(61);
  speckle(c, size, 62, 0.06, 3);
  for (let i = 0; i < 9; i++) {
    const x = r() * size;
    const y = r() * size;
    const rad = size * (0.05 + 0.1 * r());
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(60,55,45,0.14)');
    g.addColorStop(1, 'rgba(60,55,45,0)');
    c.fillStyle = g;
    c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  c.fillStyle = 'rgba(0,0,0,0.07)';
  for (let i = 1; i < 8; i++) c.fillRect((i * size) / 8, 0, 1.5, size);
  return canvas;
}

/* --- Glass, and windows --------------------------------------------------------------- */

/** A pane: the sky at its head, the room's dark below. On the glow canvas
    (`lit`) the same pane lit from inside. */
function pane(c: Ctx, x: number, y: number, w: number, h: number, lit: boolean, warm = 1) {
  if (lit) {
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, `rgba(255,${Math.round(214 + 20 * (1 - warm))},${Math.round(150 + 70 * (1 - warm))},1)`);
    g.addColorStop(1, `rgba(${Math.round(230 * 0.8)},${Math.round(160 + 30 * (1 - warm))},${Math.round(90 + 70 * (1 - warm))},1)`);
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    return;
  }
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#9db0bf');
  g.addColorStop(0.3, '#5d6f7d');
  g.addColorStop(1, '#2c353c');
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
  // a streak of the sky across it
  c.fillStyle = 'rgba(255,255,255,0.1)';
  c.beginPath();
  c.moveTo(x + w * 0.1, y + h);
  c.lineTo(x + w * 0.45, y);
  c.lineTo(x + w * 0.62, y);
  c.lineTo(x + w * 0.27, y + h);
  c.fill();
}

/** A framed window filling a rectangle: its frame, its panes across and up */
function windowIn(c: Ctx, x: number, y: number, w: number, h: number, across: number, up: number, lit: boolean, frame = '#f4f2ec', bar = 0.045) {
  const f = Math.max(2, Math.min(w, h) * bar * 2);
  if (!lit) {
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.fillRect(x - 1, y - 1, w + 2, h + 3);
    c.fillStyle = frame;
    c.fillRect(x, y, w, h);
  }
  const pw = (w - f * (across + 1)) / across;
  const ph = (h - f * (up + 1)) / up;
  for (let i = 0; i < across; i++) for (let j = 0; j < up; j++) pane(c, x + f + i * (pw + f), y + f + j * (ph + f), pw, ph, lit);
}

/* --- Modules: one bay wide, one floor high --------------------------------------------- */

type Painter = (c: Ctx, s: number, lit: boolean) => void;

const MODULES: Record<'punched' | 'ribbon' | 'curtain' | 'storefront' | 'slots', Painter> = {
  // a window in a wall, on a sill
  punched(c, s, lit) {
    windowIn(c, s * 0.27, s * 0.2, s * 0.46, s * 0.5, 2, 1, lit, '#e9e6de', 0.035);
    if (lit) return;
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillRect(s * 0.24, s * 0.7, s * 0.52, s * 0.035);
    c.fillStyle = 'rgba(0,0,0,0.22)';
    c.fillRect(s * 0.24, s * 0.735, s * 0.52, s * 0.02);
    // the floor line
    c.fillStyle = 'rgba(0,0,0,0.07)';
    c.fillRect(0, s - 2, s, 2);
  },
  // glass from pier to pier, a spandrel above and below
  ribbon(c, s, lit) {
    if (!lit) {
      c.fillStyle = '#2f3438';
      c.fillRect(0, s * 0.22, s, s * 0.42);
    }
    for (let i = 0; i < 3; i++) pane(c, (i * s) / 3 + s * 0.012, s * 0.235, s / 3 - s * 0.024, s * 0.39, lit, 0.5);
    if (lit) return;
    c.fillStyle = 'rgba(0,0,0,0.1)';
    c.fillRect(0, s * 0.64, s, s * 0.02);
    c.fillRect(0, s - 2, s, 2);
    c.fillStyle = 'rgba(255,255,255,0.35)';
    c.fillRect(0, s * 0.2, s, s * 0.02);
  },
  // all glass: two lights to the bay, an opaque panel at the floor
  curtain(c, s, lit) {
    for (let i = 0; i < 2; i++) {
      if (lit) pane(c, (i * s) / 2 + 2, s * 0.03, s / 2 - 4, s * 0.8, true, 0.35);
      else {
        const g = c.createLinearGradient(0, 0, 0, s);
        g.addColorStop(0, '#dfe7ee');
        g.addColorStop(0.3, '#b7c3cc');
        g.addColorStop(0.86, '#98a5af');
        g.addColorStop(0.865, '#6f7a83');
        g.addColorStop(1, '#69747d');
        c.fillStyle = g;
        c.fillRect((i * s) / 2, 0, s / 2, s);
        c.fillStyle = 'rgba(255,255,255,0.16)';
        c.beginPath();
        c.moveTo((i * s) / 2 + s * 0.05, s * 0.86);
        c.lineTo((i * s) / 2 + s * 0.3, 0);
        c.lineTo((i * s) / 2 + s * 0.4, 0);
        c.lineTo((i * s) / 2 + s * 0.15, s * 0.86);
        c.fill();
      }
    }
    if (lit) return;
    c.fillStyle = '#eef1f3';
    for (let i = 0; i < 2; i++) c.fillRect((i * s) / 2 - 1, 0, 2, s);
    c.fillRect(s - 1, 0, 1, s);
    c.fillRect(0, 0, s, 2);
    c.fillRect(0, s * 0.86, s, 1.5);
  },
  // a shop: a band for its sign, glass to the pavement, a door in the middle
  storefront(c, s, lit) {
    if (!lit) {
      c.fillStyle = 'rgba(0,0,0,0.1)';
      c.fillRect(s * 0.06, s * 0.05, s * 0.88, s * 0.14);
      c.fillStyle = 'rgba(255,255,255,0.25)';
      c.fillRect(s * 0.06, s * 0.05, s * 0.88, 2);
      // an awning's shadow under the band
      c.fillStyle = '#33383c';
      c.fillRect(s * 0.03, s * 0.26, s * 0.94, s * 0.74);
    }
    for (let i = 0; i < 3; i++) {
      const x = s * 0.045 + i * s * 0.305;
      pane(c, x, s * 0.28, s * 0.29, i === 1 ? s * 0.66 : s * 0.56, lit, 0.3);
    }
    if (lit) return;
    // the door's stile and pull, the stall riser under the windows
    c.fillStyle = '#33383c';
    c.fillRect(s * 0.4925, s * 0.28, s * 0.015, s * 0.66);
    c.fillStyle = '#c9cdd0';
    c.fillRect(s * 0.47, s * 0.6, s * 0.012, s * 0.1);
    c.fillRect(s * 0.518, s * 0.6, s * 0.012, s * 0.1);
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.fillRect(0, s * 0.235, s, s * 0.03);
  },
  // a car park's deck: a rail of concrete, and the dark of the deck behind
  slots(c, s, lit) {
    if (lit) {
      c.fillStyle = 'rgba(210,225,235,0.55)';
      c.fillRect(s * 0.05, s * 0.2, s * 0.9, s * 0.12);
      return;
    }
    const g = c.createLinearGradient(0, s * 0.18, 0, s * 0.66);
    g.addColorStop(0, '#15181a');
    g.addColorStop(1, '#3a3f43');
    c.fillStyle = g;
    c.fillRect(s * 0.04, s * 0.18, s * 0.92, s * 0.48);
    c.fillStyle = 'rgba(0,0,0,0.1)';
    c.fillRect(0, s * 0.66, s, s * 0.02);
    c.fillRect(0, s - 2, s, 2);
  },
};

/* --- The kit --------------------------------------------------------------------------- */

const PARTS: Record<KitPart, (c: Ctx, x: number, y: number, w: number, h: number, lit: boolean) => void> = {
  garage2: (c, x, y, w, h, lit) => garage(c, x, y, w, h, lit, 8),
  garage1: (c, x, y, w, h, lit) => garage(c, x, y, w, h, lit, 4),
  // a roll-up door in a steel frame
  dock(c, x, y, w, h, lit) {
    if (lit) return;
    c.fillStyle = '#4a4f53';
    c.fillRect(x, y, w, h);
    for (let i = 0; i < 14; i++) {
      c.fillStyle = i % 2 ? '#c4c8ca' : '#b3b8bb';
      c.fillRect(x + w * 0.05, y + h * 0.05 + (i * h * 0.95) / 14, w * 0.9, (h * 0.95) / 14 - 1);
    }
    c.fillStyle = '#d9b23a';
    c.fillRect(x + w * 0.05, y + h - 6, w * 0.9, 4);
  },
  door: (c, x, y, w, h, lit) => frontDoor(c, x, y, w, h, lit, false),
  door2: (c, x, y, w, h, lit) => frontDoor(c, x, y, w, h, lit, true),
  // a sliding glass door
  patio(c, x, y, w, h, lit) {
    windowIn(c, x, y, w, h, 2, 1, lit, '#e9e6de', 0.03);
  },
  picture(c, x, y, w, h, lit) {
    // a fixed light between two that open
    if (!lit) {
      c.fillStyle = 'rgba(0,0,0,0.3)';
      c.fillRect(x - 1, y, w + 2, h + 2);
      c.fillStyle = '#f4f2ec';
      c.fillRect(x, y, w, h);
    }
    const f = h * 0.055;
    const side = w * 0.22;
    pane(c, x + f, y + f, side - f, h - f * 2 - h * 0.05, lit);
    pane(c, x + side + f, y + f, w - side * 2 - f * 2, h - f * 2 - h * 0.05, lit);
    pane(c, x + w - side, y + f, side - f, h - f * 2 - h * 0.05, lit);
  },
  slider: (c, x, y, w, h, lit) => windowIn(c, x, y, w, h * 0.94, 2, 1, lit),
  // double-hung, six over six near enough, on a stone sill
  sash(c, x, y, w, h, lit) {
    windowIn(c, x + w * 0.04, y + h * 0.03, w * 0.92, h * 0.88, 2, 2, lit, '#f1ede3', 0.05);
    if (lit) return;
    c.fillStyle = '#d9d3c5';
    c.fillRect(x, y + h * 0.91, w, h * 0.07);
    c.fillStyle = 'rgba(0,0,0,0.3)';
    c.fillRect(x, y + h * 0.98, w, h * 0.02);
  },
  small: (c, x, y, w, h, lit) => windowIn(c, x, y, w, h * 0.94, 1, 1, lit, '#f4f2ec', 0.06),
  square: (c, x, y, w, h, lit) => windowIn(c, x, y, w, h * 0.95, 2, 2, lit, '#f4f2ec', 0.035),
  attic(c, x, y, w, h, lit) {
    if (lit) return;
    // a louvred vent
    c.fillStyle = '#f1ede3';
    c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(0,0,0,0.3)';
    for (let i = 0; i < 6; i++) c.fillRect(x + w * 0.12, y + h * 0.14 + (i * h * 0.74) / 6, w * 0.76, (h * 0.74) / 6 - 2.5);
  },
};

/** A panelled garage door: near white, to take its own colour */
function garage(c: Ctx, x: number, y: number, w: number, h: number, lit: boolean, across: number) {
  if (lit) return;
  c.fillStyle = '#8f8c86';
  c.fillRect(x, y, w, h);
  c.fillStyle = '#f6f5f2';
  c.fillRect(x + 3, y + 3, w - 6, h - 3);
  for (let row = 0; row < 4; row++)
    for (let k = 0; k < across; k++) {
      const pw = (w - 6) / across;
      const ph = (h - 3) / 4;
      c.strokeStyle = 'rgba(0,0,0,0.2)';
      c.lineWidth = 1.5;
      c.strokeRect(x + 3 + k * pw + pw * 0.1, y + 3 + row * ph + ph * 0.16, pw * 0.8, ph * 0.68);
      c.fillStyle = 'rgba(255,255,255,0.5)';
      c.fillRect(x + 3 + k * pw + pw * 0.1, y + 3 + row * ph + ph * 0.84, pw * 0.8, 1.5);
    }
  for (let row = 1; row < 4; row++) {
    c.fillStyle = 'rgba(0,0,0,0.22)';
    c.fillRect(x + 3, y + 3 + (row * (h - 3)) / 4 - 1, w - 6, 2);
  }
}

/** A front door in its frame: panelled, or with a light in its head */
function frontDoor(c: Ctx, x: number, y: number, w: number, h: number, lit: boolean, glazed: boolean) {
  const f = w * 0.09;
  if (lit) {
    if (glazed) pane(c, x + f + w * 0.14, y + f + h * 0.07, w - f * 2 - w * 0.28, h * 0.24, true);
    return;
  }
  c.fillStyle = '#f4f2ec';
  c.fillRect(x, y, w, h);
  c.fillStyle = '#e4e2dc';
  c.fillRect(x + f, y + f, w - f * 2, h - f);
  c.strokeStyle = 'rgba(0,0,0,0.28)';
  c.lineWidth = 1.5;
  const iw = w - f * 2;
  if (glazed) pane(c, x + f + w * 0.14, y + f + h * 0.07, iw - w * 0.28, h * 0.24, false);
  else for (let k = 0; k < 2; k++) c.strokeRect(x + f + iw * (0.12 + k * 0.44), y + f + h * 0.07, iw * 0.32, h * 0.24);
  for (let k = 0; k < 2; k++) c.strokeRect(x + f + iw * (0.12 + k * 0.44), y + f + h * 0.4, iw * 0.32, h * 0.44);
  c.fillStyle = '#b9a25c';
  c.beginPath();
  c.arc(x + w - f - iw * 0.1, y + h * 0.56, w * 0.035, 0, Math.PI * 2);
  c.fill();
}

function kit(lit: boolean) {
  const [canvas, c] = canvasOf(KIT_SIZE, lit ? '#000000' : '#808080');
  for (const [name, k] of Object.entries(KIT) as [KitPart, (typeof KIT)[KitPart]][]) PARTS[name](c, k.x, k.y, k.w, k.h, lit);
  return canvas;
}

/* --- The materials ----------------------------------------------------------------------- */

export type CityLook = { materials: Record<CityMaterial, THREE.MeshStandardMaterial>; night(amount: number): void; dispose(): void };

/** Light a material's windows after dark: the vertex's own share of it
    (city.ts), and with `cells` a share of the bays, floor by floor */
function glowPatch(material: THREE.MeshStandardMaterial, cells: boolean, key: string) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;\nfloat cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        ${
          cells
            ? `vec2 cCell = floor(vMapUv);
        float cA = cHash(cCell);
        float cLit = step(cHash(cCell + 5.7), 0.42) * (0.55 + 0.45 * cA);
        // no two bays' glass quite the same, by day
        diffuseColor.rgb *= 0.94 + 0.1 * cA;`
            : 'float cLit = 1.0;'
        }`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlow * cLit;');
  };
  material.customProgramCacheKey = () => key;
}

export function makeCityLook(aniso: number, modern: boolean, detail: boolean): CityLook {
  const size = detail ? 512 : 256;
  const textures: THREE.Texture[] = [];
  const tex = (canvas: HTMLCanvasElement, repeat = true) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    textures.push(t);
    return t;
  };
  const plain = (canvas: HTMLCanvasElement, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ map: tex(canvas), vertexColors: true, roughness, metalness });
  const lit = (map: THREE.Texture, glow: () => THREE.Texture, cells: boolean, key: string, roughness: number) => {
    const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness, metalness: 0.05 });
    if (modern) {
      m.emissiveMap = glow();
      m.emissive.set('#ffffff');
      m.emissiveIntensity = 0;
      glowPatch(m, cells, key);
    }
    return m;
  };
  const module = (name: keyof typeof MODULES) => {
    const draw = (isLit: boolean) => {
      const [canvas, c] = canvasOf(size, isLit ? '#000000' : '#f1eee8');
      if (!isLit && name !== 'curtain') speckle(c, size, 70 + name.length, 0.05);
      MODULES[name](c, size, isLit);
      return canvas;
    };
    return lit(tex(draw(false)), () => tex(draw(true)), true, `city-${name}`, name === 'curtain' ? 0.35 : 0.8);
  };
  const materials: Record<CityMaterial, THREE.MeshStandardMaterial> = {
    plaster: plain(plaster(size), 0.92),
    brick: plain(brick(size), 0.9),
    siding: plain(siding(size), 0.8),
    metal: plain(metal(size), 0.55, 0.35),
    punched: module('punched'),
    ribbon: module('ribbon'),
    curtain: module('curtain'),
    storefront: module('storefront'),
    slots: module('slots'),
    kit: lit(tex(kit(false), false), () => tex(kit(true), false), false, 'city-kit', 0.7),
    shingle: plain(shingle(size), 0.88),
    flat: plain(flat(size), 0.95),
  };
  // (seen from under the eaves too)
  materials.shingle.side = THREE.DoubleSide;
  // the kit lies a hair off its wall: never fought over with it
  materials.kit.polygonOffset = true;
  materials.kit.polygonOffsetFactor = -1;
  materials.kit.polygonOffsetUnits = -1;
  snowPatch(materials.shingle, 'city-shingle-snow');
  snowPatch(materials.flat, 'city-flat-snow');
  return {
    materials,
    night(amount) {
      if (!modern) return;
      for (const m of CITY_MATERIALS) if (materials[m].emissiveMap) materials[m].emissiveIntensity = amount * (m === 'kit' ? 1.5 : 1.9);
    },
    dispose() {
      for (const m of Object.values(materials)) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
