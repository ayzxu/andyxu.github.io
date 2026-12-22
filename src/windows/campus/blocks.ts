/* blocks — solid things built on the ground that you can climb: a stand's
   tiers of bleachers are a block, each tier a step up. A block is a box in
   its own frame (u along its length, w back from its front edge) whose top
   steps up `rise` every `depth` metres back. world.ts asks here for the
   floor (a tier no higher than a step above your feet) and for what's in
   the way (a tier more than a step up). No Three.js and no world imports,
   so world.ts can use it without a cycle. */

import { parkTop } from './skatepark';

export type Block = {
  /** the middle of its front edge, its unit length axis, and the unit
      axis back from the front */
  x: number;
  z: number;
  ux: number;
  uz: number;
  bx: number;
  bz: number;
  /** half its length; the depth of a tier and how many; the rise of each */
  half: number;
  depth: number;
  rows: number;
  rise: number;
  /** the ground it stands on */
  base: number;
  /** its bounding box in the world */
  box: [number, number, number, number];
};

export const BLOCKS: Block[] = [];

/* filed by 16 m square, so a lookup only tries the few nearby */
const CELL = 16;
const cells = new Map<number, Block[]>();
const key = (gx: number, gz: number) => (gx + 2048) * 4096 + (gz + 2048);

export function addBlock(b: Omit<Block, 'box'>): Block {
  const back = b.depth * b.rows;
  const xs: number[] = [];
  const zs: number[] = [];
  for (const s of [-1, 1])
    for (const w of [0, back]) {
      xs.push(b.x + b.ux * s * b.half + b.bx * w);
      zs.push(b.z + b.uz * s * b.half + b.bz * w);
    }
  const full: Block = { ...b, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
  BLOCKS.push(full);
  const [x0, z0, x1, z1] = full.box;
  for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
    for (let gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
      const k = key(gx, gz);
      const list = cells.get(k);
      if (list) list.push(full);
      else cells.set(k, [full]);
    }
  return full;
}

/** The top of the blocks at a point, or −∞ where there are none */
export function blockTop(x: number, z: number): number {
  // (the skate park's concrete is one solid thing you can climb, too)
  let best = parkTop(x, z);
  const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!list) return best;
  for (const b of list) {
    if (x < b.box[0] || x > b.box[2] || z < b.box[1] || z > b.box[3]) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    const u = dx * b.ux + dz * b.uz;
    const w = dx * b.bx + dz * b.bz;
    if (Math.abs(u) > b.half || w < 0 || w > b.depth * b.rows) continue;
    const top = b.base + b.rise * Math.min(b.rows, Math.floor(w / b.depth) + 1);
    if (top > best) best = top;
  }
  return best;
}
