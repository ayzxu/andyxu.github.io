/* kits — football kits for the figures (humans.ts), and basketball ones: a shirt with a name and
   a number on the back, shorts and socks painted onto the trousers they
   were baked in, boots, and a keeper's sleeves and gloves. A penalty
   shootout (penalty.ts) puts its players in them, and you.

   Which kit someone's in is a plain number here (`Kit`), so the game stays
   free of drawing; the prints for the shirts are drawn onto one canvas the
   first time anyone wants one. */

import * as THREE from 'three';
import { RIVALS } from './contestJudge';

export type Kit = {
  /** the shirt, the shorts, the socks, the boots (#rrggbb) */
  top: string;
  shorts: string;
  socks: string;
  boots: string;
  /** what's printed on it: which cell of the sheet on the back, and on the front (0: nothing) */
  back: number;
  front: number;
  /** a keeper: long sleeves, and gloves */
  keeper?: boolean;
  /** a basketball vest: no sleeves, edged in the socks' colour; cut for whichever build */
  vest?: 'm' | 'f';
};

/** The shirts' print sheet: this many cells each way */
export const CELLS = 5;
const CELL = 256;

/** What each cell of the sheet says (0 is nothing) */
type Print = { name?: string; number?: number; word?: string; ink: string };
const PRINTS: Print[] = [
  { ink: '#ffffff' },
  // you, your side, their takers, their keeper, you in goal
  { name: 'ANDY', number: 10, ink: '#ffffff' },
  { name: 'SCOTTY', number: 7, ink: '#ffffff' },
  { name: 'MELLON', number: 9, ink: '#ffffff' },
  { name: 'WARHOL', number: 11, ink: '#ffffff' },
  { name: 'HAMER', number: 8, ink: '#ffffff' },
  { name: 'INES', number: 9, ink: '#ffc72c' },
  { name: 'BRAM', number: 10, ink: '#ffc72c' },
  { name: 'YUKI', number: 7, ink: '#ffc72c' },
  { name: 'TOMAS', number: 11, ink: '#ffc72c' },
  { name: 'FREYA', number: 8, ink: '#ffc72c' },
  { name: 'OTTO', number: 1, ink: '#14241a' },
  { name: 'ANDY', number: 1, ink: '#ffffff' },
  // the fronts
  { word: 'TARTANS', ink: '#ffffff' },
  { word: 'PITT', ink: '#ffc72c' },
  // whoever you're playing, off campus
  { name: 'RIVAL', number: 10, ink: '#ffc72c' },
  // the dunk contest: you, and whoever's in it (contestJudge.ts), and across the front
  { name: 'ANDY', number: 1, ink: '#ffffff' },
  ...RIVALS.map((r): Print => ({ name: r.name.split(' ')[1], number: r.number, ink: r.look.trim })),
  { word: 'DUNK', ink: '#ffffff' },
];
/** (where the dunkers' start) */
const DUNKERS = 16;
const FRONT_US = 13;
const FRONT_THEM = 14;

export const YOU_KIT: Kit = { top: '#c41230', shorts: '#f4f4f2', socks: '#c41230', boots: '#f2f2f2', back: 1, front: FRONT_US };
export const YOU_KEEPING: Kit = { top: '#0fb5a4', shorts: '#0b7f74', socks: '#0fb5a4', boots: '#1b1b1f', back: 12, front: FRONT_US, keeper: true };
export const MATES: Kit[] = [2, 3, 4, 5].map((back) => ({ ...YOU_KIT, boots: '#1b1b1f', back }));
export const THEIRS: Kit[] = [6, 7, 8, 9, 10].map((back) => ({ top: '#1d4fa8', shorts: '#1d4fa8', socks: '#ffc72c', boots: '#1b1b1f', back, front: FRONT_THEM }));
export const THEIR_KEEPER: Kit = { top: '#c6f432', shorts: '#1c2320', socks: '#c6f432', boots: '#1b1b1f', back: 11, front: FRONT_THEM, keeper: true };

/** A friend, taking theirs and in goal for yours */
export const FRIEND_KIT: Kit = { ...THEIRS[0], back: 15 };
export const FRIEND_KEEPING: Kit = { ...THEIR_KEEPER, shorts: '#1c2320', back: 15 };

/** In the dunk contest: yours, and one of theirs (contestJudge.ts, by which of RIVALS they are) */
const yours = (vest: 'm' | 'f'): Kit => ({ top: '#c41230', shorts: '#c41230', socks: '#ffffff', boots: '#f2f2f2', back: DUNKERS, front: FRONT_US, vest });
export const YOU_HOOPS = { m: yours('m'), f: yours('f') };
export const theirHoops: Kit[] = RIVALS.map((r, i) => ({ top: r.look.top, shorts: r.look.shorts, socks: r.look.trim, boots: '#f2f2f2', back: DUNKERS + 1 + i, front: DUNKERS + 1 + RIVALS.length, vest: r.look.build }));

/** The name on the back of one, and the number, as the scoreboard has them */
export const nameOn = (k: Kit) => {
  const p = PRINTS[k.back];
  return { name: p?.name ?? '', number: p?.number ?? 0 };
};

let sheet: THREE.Texture | null = null;
/** The print sheet (drawn once, in the page's boldest face) */
export function prints(): THREE.Texture {
  if (sheet) return sheet;
  const c = document.createElement('canvas');
  c.width = c.height = CELL * CELLS;
  const g = c.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  PRINTS.forEach((p, i) => {
    const x = (i % CELLS) * CELL + CELL / 2;
    const y = Math.floor(i / CELLS) * CELL;
    g.fillStyle = p.ink;
    if (p.name) {
      g.font = '700 38px "Arial Narrow", Impact, sans-serif';
      g.fillText(p.name, x, y + 52, 190);
    }
    if (p.number !== undefined) {
      g.font = '900 168px Impact, "Arial Narrow", sans-serif';
      g.fillText(String(p.number), x, y + 204, 180);
    }
    if (p.word) {
      g.font = '900 50px Impact, "Arial Narrow", sans-serif';
      g.fillText(p.word, x, y + 116, 196);
      // (and a badge over the heart: the wearer's left, the right of it as you look)
      g.beginPath();
      g.moveTo(x + 44, y + 30);
      g.lineTo(x + 76, y + 30);
      g.lineTo(x + 76, y + 50);
      g.lineTo(x + 60, y + 66);
      g.lineTo(x + 44, y + 50);
      g.fill();
    }
  });
  sheet = new THREE.CanvasTexture(c);
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.anisotropy = 8;
  sheet.flipY = false;
  return sheet;
}
/** Nothing printed: what the figures have till a kit's wanted */
let blank: THREE.DataTexture | null = null;
export function noPrints(): THREE.Texture {
  if (!blank) {
    blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    blank.needsUpdate = true;
  }
  return blank;
}

/** A kit as the figures' shader takes it (linear colours, and the rest
    packed into the spare number of each of three texels) */
export type KitPaint = { top: THREE.Color; shorts: THREE.Color; print: number; feet: number; keeper: number };
const paints = new Map<Kit, KitPaint>();
/** A colour in one number: seven bits each of the square roots of its (linear) red, green and blue */
export const packColour = (c: THREE.Color) => {
  const q = (x: number) => Math.round(Math.sqrt(Math.min(1, Math.max(0, x))) * 127);
  return q(c.r) * 16384 + q(c.g) * 128 + q(c.b);
};
export function paintOf(k: Kit): KitPaint {
  let p = paints.get(k);
  if (!p) {
    const boots = new THREE.Color(k.boots);
    // (the boots as dark or light: they've their own picture to colour)
    const light = Math.round(Math.min(1, (boots.r + boots.g + boots.b) / 3) * 7);
    p = {
      top: new THREE.Color(k.top),
      shorts: new THREE.Color(k.shorts),
      print: 1 + k.back + CELLS * CELLS * k.front,
      feet: packColour(new THREE.Color(k.socks)),
      keeper: 1 + light + (k.keeper ? 8 : 0) + (k.vest === 'm' ? 16 : k.vest === 'f' ? 32 : 0),
    };
    paints.set(k, p);
  }
  return p;
}
