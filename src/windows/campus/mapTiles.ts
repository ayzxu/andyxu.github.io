/* mapTiles — the ground of the map in the corner, in squares: each drawn once
   (mapPaint.ts), a little over its own edges so that turned about they still
   meet, and kept while it's likely to be wanted. They're drawn as you near
   them, only as many in a frame as there's time for, so that going fast
   never has to wait for one. */

import { drawGround, meets, type Rect } from './mapPaint';
import { outskirts } from './outskirts';

/** A square's side, and how far over its edges it's drawn, metres */
export const TILE = 128;
const LAP = 2;
/** How many are kept */
const KEPT = 48;
/** Milliseconds a frame there are for drawing them (there's always time for one) */
const SPARE = 3;

type Tile = { i: number; j: number; canvas: HTMLCanvasElement; drawn: string; stale: boolean; used: number };

/** The squares within `r` metres of a point, nearest first */
export function tilesAbout(x: number, z: number, r: number): [number, number][] {
  const out: [number, number, number][] = [];
  for (let i = Math.floor((x - r) / TILE); i <= Math.floor((x + r) / TILE); i++)
    for (let j = Math.floor((z - r) / TILE); j <= Math.floor((z + r) / TILE); j++) {
      const dx = Math.max(i * TILE - x, 0, x - (i + 1) * TILE);
      const dz = Math.max(j * TILE - z, 0, z - (j + 1) * TILE);
      const d = Math.hypot(dx, dz);
      if (d < r) out.push([i, j, d]);
    }
  return out.sort((a, b) => a[2] - b[2]).map(([i, j]) => [i, j]);
}

const rectOf = (i: number, j: number): Rect => ({ minX: i * TILE - LAP, minZ: j * TILE - LAP, maxX: (i + 1) * TILE + LAP, maxZ: (j + 1) * TILE + LAP });
/** What there is of the cities to draw on it: when that changes, it's drawn again */
function cityOn(r: Rect): string {
  let n = 0;
  for (const c of outskirts.chunks.values()) if (meets({ minX: c.x0, minZ: c.z0, maxX: c.x0 + c.size, maxZ: c.z0 + c.size }, r)) n++;
  return `${outskirts.worlds.length}/${n}`;
}

export class MapTiles {
  private tiles = new Map<string, Tile>();
  private k = 0;
  private dpr = 0;
  private frame = 0;
  private city = '';

  /** The scale they're drawn at: pixels a metre, and the screen's own on top */
  scale(k: number, dpr: number) {
    if (k === this.k && dpr === this.dpr) return;
    this.clear();
    this.k = k;
    this.dpr = dpr;
  }

  /** The ones within `r` metres of (x, z), onto `g` at `k` pixels a metre
      with (x, z) at its origin; and any wanted soon that aren't there, drawn */
  draw(g: CanvasRenderingContext2D, x: number, z: number, r: number, soon: number, k: number) {
    this.frame++;
    const city = `${outskirts.worlds.length}/${outskirts.chunks.size}`;
    if (city !== this.city) {
      this.city = city;
      for (const t of this.tiles.values()) if (cityOn(rectOf(t.i, t.j)) !== t.drawn) t.stale = true;
    }
    const wanted = tilesAbout(x, z, r + soon);
    const from = performance.now();
    let made = 0;
    // (the missing ones before the out of date)
    for (const old of [false, true])
      for (const [i, j] of wanted) {
        const t = this.tiles.get(`${i},${j}`);
        if (old ? !t?.stale : t) continue;
        if (made && performance.now() - from > SPARE) break;
        this.make(i, j, t);
        made++;
      }
    const side = (TILE + 2 * LAP) * k;
    for (const [i, j] of wanted) {
      const t = this.tiles.get(`${i},${j}`);
      if (!t) continue;
      t.used = this.frame;
      g.drawImage(t.canvas, (i * TILE - LAP - x) * k, (j * TILE - LAP - z) * k, side, side);
    }
    if (this.tiles.size > KEPT) this.tidy();
  }

  private make(i: number, j: number, had?: Tile) {
    const side = TILE + 2 * LAP;
    const t: Tile = had ?? { i, j, canvas: document.createElement('canvas'), drawn: '', stale: false, used: this.frame };
    const px = Math.ceil(side * this.k * this.dpr);
    if (t.canvas.width !== px) t.canvas.width = t.canvas.height = px;
    const g = t.canvas.getContext('2d');
    const r = rectOf(i, j);
    t.stale = false;
    t.drawn = cityOn(r);
    this.tiles.set(`${i},${j}`, t);
    if (g) drawGround(g, { x: (i + 0.5) * TILE, z: (j + 0.5) * TILE, k: this.k }, side * this.k, side * this.k, px / (side * this.k), () => (t.stale = true), r);
  }

  private tidy() {
    const by = [...this.tiles].sort((a, b) => a[1].used - b[1].used);
    for (const [key, t] of by.slice(0, this.tiles.size - KEPT)) {
      if (t.used === this.frame) break;
      t.canvas.width = t.canvas.height = 0;
      this.tiles.delete(key);
    }
  }

  /** All of them gone, and their pixels with them */
  clear() {
    for (const t of this.tiles.values()) t.canvas.width = t.canvas.height = 0;
    this.tiles.clear();
  }
}
