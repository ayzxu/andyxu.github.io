/* bayShops — San Francisco's shops: what each kind has in its window, and the
   sign over its door with its own name on it. Which shop is where comes from
   the map (tools/world, `z` in a chunk's buildings): businesses open to the
   public, at their own addresses. Where the map knows of none, there's glass
   and no sign: nothing here is made up.

   The names are painted on a canvas a chunk, as the chunk's drawn in full,
   and thrown away with it. */

import * as THREE from 'three';
import type { Paint, Part, V3 } from './bayMesh';

/** What a shop is (in the order tools/world/fetch-overture.py numbers them) */
export const SHOP_KINDS = ['cafe', 'food', 'bar', 'market', 'bakery', 'books', 'laundry', 'flower', 'wear', 'hardware', 'gallery', 'salon', 'bank', 'drug', 'home', 'gift', 'gym', 'hotel', 'stage', 'pet', 'tech', 'sport', 'post', 'craft', 'liquor', 'shop'] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];
/** A shop: where its door is on the wall, what it is, what's written over it */
export type Shop = { x: number; z: number; kind: ShopKind; name: string };

/** Its window */
export const FRONT: Record<ShopKind, Part> = {
  cafe: 'cafe', food: 'cafe', bakery: 'cafe', bar: 'bar', stage: 'bar', market: 'market', liquor: 'goods', drug: 'goods', books: 'books', laundry: 'washers', flower: 'blooms', wear: 'plain', sport: 'plain', salon: 'chairs',
  bank: 'desk', post: 'desk', hotel: 'desk', gym: 'desk', tech: 'goods', hardware: 'goods', home: 'goods', gift: 'goods', craft: 'goods', pet: 'goods', shop: 'goods', gallery: 'blank',
};
/** Somewhere that puts tables out on the pavement */
export const EATS = new Set<ShopKind>(['cafe', 'food', 'bakery', 'bar']);

const SERIF = "bold $ Georgia, 'Times New Roman', serif";
const SANS = "bold $ 'Helvetica Neue', Arial, sans-serif";
const NARROW = "900 $ 'Arial Narrow', 'Helvetica Neue Condensed', Impact, Arial, sans-serif";
const SCRIPT = "italic bold $ Georgia, 'Times New Roman', serif";
type Face = readonly [plate: string, ink: string, font: string];
/** The board and the lettering, a few to a kind: a shop keeps the one its name gives it */
const FACES: Record<ShopKind, readonly Face[]> = {
  cafe: [['#2b2320', '#f4e8d0', SERIF], ['#f1ebdd', '#3a2a20', SERIF], ['#2f4a44', '#f4ecd8', SANS], ['#6b3f2a', '#fbeed6', SCRIPT]],
  food: [['#8f2419', '#ffe9c4', NARROW], ['#1e2a35', '#f6ecd6', SERIF], ['#f3eee2', '#a02a1c', NARROW], ['#1f4d38', '#ffe9ae', SANS], ['#d9a02a', '#2a1a12', NARROW], ['#26201e', '#e9c46a', SERIF]],
  bar: [['#17181b', '#e8c25a', NARROW], ['#1f2f28', '#f2e2b4', SERIF], ['#3a1418', '#f6d9b0', SERIF]],
  market: [['#1f6b3f', '#ffffff', SANS], ['#f4f2ea', '#b3271e', NARROW], ['#e6b325', '#1d2a1e', NARROW], ['#23508a', '#ffffff', SANS]],
  bakery: [['#f6e9d2', '#7a3b22', SCRIPT], ['#c9818c', '#fffaf0', SCRIPT], ['#5a3a2a', '#f9e7c6', SERIF]],
  books: [['#24405f', '#f4ecd8', SERIF], ['#6b1f24', '#f4e6c8', SERIF], ['#e9e2cf', '#2a2a2a', SERIF]],
  laundry: [['#eef2f4', '#1f5a9c', SANS], ['#2a6fb0', '#ffffff', SANS], ['#f3f1e8', '#b0322a', SANS]],
  flower: [['#e9efe2', '#2f5a3a', SCRIPT], ['#3d6b48', '#fdf6ea', SCRIPT]],
  wear: [['#f4f3ef', '#1d1d1f', SANS], ['#1d1d1f', '#f4f3ef', SANS], ['#d8d2c4', '#2b2723', SERIF], ['#33465a', '#f3eee2', SANS]],
  hardware: [['#c7281f', '#ffffff', NARROW], ['#e0a922', '#1d1d1f', NARROW]],
  gallery: [['#f6f4ee', '#26282a', SERIF], ['#26282a', '#f6f4ee', SANS]],
  salon: [['#2a2126', '#f0d9c8', SCRIPT], ['#f3e6e4', '#7a3048', SCRIPT], ['#ffffff', '#30343a', SANS]],
  bank: [['#1f3f6e', '#ffffff', SANS], ['#f2f3f4', '#1b3a63', SANS], ['#8c1f1c', '#ffffff', SERIF]],
  drug: [['#f3f5f5', '#c02a24', SANS], ['#1f6fae', '#ffffff', SANS]],
  home: [['#e8e2d4', '#33302b', SERIF], ['#3a4a45', '#f2ecdc', SANS], ['#8a5a34', '#fbf0dc', SERIF]],
  gift: [['#2d6a6a', '#fbf3df', SCRIPT], ['#f0dfb8', '#6b2f3a', SCRIPT]],
  gym: [['#1a1c1f', '#f2f2f0', NARROW], ['#d94a26', '#ffffff', NARROW]],
  hotel: [['#23211f', '#e6c981', SERIF], ['#6b1c22', '#f7e6bf', SERIF], ['#efe9da', '#2c2a28', SERIF]],
  stage: [['#8c1a1a', '#ffe6a6', NARROW], ['#1b1b22', '#ffd66b', NARROW]],
  pet: [['#f0a63a', '#2a2320', SANS], ['#2f7a6b', '#fffaf0', SANS]],
  tech: [['#f3f4f5', '#22262a', SANS], ['#22262a', '#f3f4f5', SANS]],
  sport: [['#1f4f7a', '#ffffff', NARROW], ['#23262a', '#f0b429', NARROW]],
  post: [['#f3f3f1', '#1f3f7a', SANS], ['#4a2f1c', '#f0b429', SANS]],
  craft: [['#6a4a7a', '#fbf3e6', SERIF], ['#f2e8d2', '#36566b', SERIF]],
  liquor: [['#7a1c1c', '#ffe2a0', NARROW], ['#1f3a2a', '#f0dfa8', SERIF]],
  shop: [['#efece4', '#2a2c2f', SANS], ['#2f3b46', '#f4efe2', SANS], ['#7a3a2a', '#fbeedb', SERIF]],
};
/** Chinatown's: lacquer and gold, whatever's sold */
const LACQUERED: readonly Face[] = [['#a8221b', '#ffd97a', SERIF], ['#8f1a16', '#ffd36a', NARROW], ['#1f5f43', '#ffe49a', SERIF], ['#f3e7c4', '#9c1f18', SERIF], ['#b8861f', '#3a0f0c', NARROW]];

const numberOf = (name: string) => {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return (h ^ (h >>> 13)) >>> 0;
};
export function faceOf(shop: Shop, china: boolean): Face {
  const list = china ? LACQUERED : FACES[shop.kind];
  return list[numberOf(shop.name) % list.length];
}
export const plateOf = (face: Face): Paint => [1, 3, 5].map((i) => parseInt(face[0].slice(i, i + 2), 16)) as Paint;

/** A board with a name on it: its four corners (bottom left, bottom right, top right, top left, as it's faced) and its size (m) */
export type Sign = { words: string; face: Face; at: [V3, V3, V3, V3]; wide: number; high: number };

/** How long a board a name wants at a height (m) */
export const boardFor = (name: string, high: number) => Math.max(high * 2.6, name.length * high * 0.56 + high * 0.7);

const GAP = 3;
/** Where each name goes in the picture they share (px): rows as high as a board is, across a width */
export function layOut(signs: Sign[], tall: number, across: number): { cells: Map<string, { x: number; y: number; w: number; h: number }>; high: number } {
  const cells = new Map<string, { x: number; y: number; w: number; h: number }>();
  let [x, y] = [GAP, GAP];
  for (const s of signs) {
    const key = keyOf(s);
    if (cells.has(key)) continue;
    const w = Math.min(across - GAP * 2, Math.max(8, Math.round((tall * s.wide) / s.high)));
    if (x + w + GAP > across) [x, y] = [GAP, y + tall + GAP];
    cells.set(key, { x, y, w, h: tall });
    x += w + GAP;
  }
  return { cells, high: y + tall + GAP };
}
const keyOf = (s: Sign) => `${s.words}|${s.face[0]}|${(s.wide / s.high).toFixed(1)}`;

/** The boards of a chunk, as one mesh and the picture it wears (null where there's no canvas to paint on) */
export function signMesh(signs: Sign[], [ox, oz]: readonly [number, number], detail: boolean, mono: boolean, aniso: number): { geometry: THREE.BufferGeometry; texture: THREE.Texture } | null {
  if (!signs.length || typeof document === 'undefined') return null;
  const tall = detail ? 52 : 28;
  const across = detail ? 1024 : 512;
  const { cells, high } = layOut(signs, tall, across);
  const canvas = document.createElement('canvas');
  canvas.width = across;
  canvas.height = high;
  const c = canvas.getContext('2d');
  if (!c) return null;
  const done = new Set<string>();
  for (const s of signs) {
    const key = keyOf(s);
    if (done.has(key)) continue;
    done.add(key);
    const { x, y, w, h } = cells.get(key)!;
    const [plate, ink, font] = mono ? (['#ffffff', '#000000', s.face[2]] as const) : s.face;
    c.fillStyle = plate;
    c.fillRect(x - GAP / 2, y - GAP / 2, w + GAP, h + GAP);
    c.fillStyle = ink;
    c.font = font.replace('$', `${Math.floor(h * 0.7)}px`);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const room = w - h * 0.4;
    const fit = Math.min(1, room / (c.measureText(s.words).width || 1));
    c.save();
    c.translate(x + w / 2, y + h * 0.53);
    c.scale(fit, Math.min(1, fit * 1.3));
    c.fillText(s.words, 0, 0);
    c.restore();
  }
  const n = signs.length;
  const [pos, nor, uv, index] = [new Float32Array(n * 12), new Float32Array(n * 12), new Float32Array(n * 8), new Uint16Array(n * 6)];
  signs.forEach((s, i) => {
    const { x, y, w, h } = cells.get(keyOf(s))!;
    const [a, b, , d] = s.at;
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const m = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(m[0], m[1], m[2]) || 1;
    s.at.forEach((p, k) => {
      pos.set([p[0] - ox, p[1], p[2] - oz], (i * 4 + k) * 3);
      nor.set([m[0] / l, m[1] / l, m[2] / l], (i * 4 + k) * 3);
      uv.set([(k === 0 || k === 3 ? x : x + w) / across, (k < 2 ? y + h : y) / high], (i * 4 + k) * 2);
    });
    index.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = aniso;
  return { geometry, texture };
}

/** Which bay of a row of shop windows belongs to which shop (−1: nobody's): each
    in the bay nearest its own door, in order along the wall, and then a bay or
    two more where there's room */
export function shareOut(at: number[], bays: number, each: number): number[] {
  const out = Array<number>(bays).fill(-1);
  const n = Math.min(at.length, bays);
  for (let i = 0, last = -1; i < n; i++) {
    last = Math.max(last + 1, Math.min(bays - (n - i), Math.floor(at[i] / each)));
    out[last] = i;
  }
  for (let more = 0; more < 2; more++)
    for (let i = 0; i < n; i++) {
      const [a, b] = [out.indexOf(i), out.lastIndexOf(i)];
      if ((b - a + 2) * each > 11) continue;
      if (b + 1 < bays && out[b + 1] < 0) out[b + 1] = i;
      else if (a > 0 && out[a - 1] < 0) out[a - 1] = i;
    }
  return out;
}
