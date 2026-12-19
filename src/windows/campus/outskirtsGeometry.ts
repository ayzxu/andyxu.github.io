/* outskirtsGeometry — a chunk of the world beyond the campus, as meshes: its
   ground (coloured by land cover), its water, where its trees stand, and
   the steel of its truss bridges. Its buildings and roads are meshed by
   world.ts, the same way the campus's are. */

import * as THREE from 'three';
import { CORE, groundAt, type Rect, type Strip } from './world';
import { COVER, type Chunk } from './outskirts';

export type CoverColours = { built: THREE.Color; grass: THREE.Color; wood: THREE.Color; parking: THREE.Color; bed: THREE.Color };

/** Ground drawn inside the campus's own rectangle (where a chunk overlaps
    it) is sunk this far, under the campus's ground */
const UNDER_CORE = 0.2;
const inCore = (x: number, z: number) => x > CORE.minX && x < CORE.maxX && z > CORE.minZ && z < CORE.maxZ;

/** The ground is drawn a quad to this many cover cells each way: 8 m quads
    over 4 m cells. The ground itself is a 16 m grid, so nothing of its shape
    is lost; the land cover's edges are a little softer. */
const COARSER = 2;

/** The chunk's ground, on the same diagonal as the ground itself is split
    (so feet stand on what's drawn), coloured by the land cover under each
    corner. Quads wholly inside the campus, or outside the region, are left
    out. */
export function chunkTerrain(chunk: Chunk, region: Rect, colours: CoverColours): THREE.BufferGeometry | null {
  const cells = chunk.n;
  const n = cells / COARSER;
  const step = chunk.size / n;
  const side = n + 1;
  const pos = new Float32Array(side * side * 3);
  const col = new Float32Array(side * side * 3);
  const nor = new Float32Array(side * side * 3);
  // (for a chunk with an aerial photo: the photo is the chunk seen from above, north up)
  const uv = new Float32Array(side * side * 2);
  const colourOf = [colours.built, colours.grass, colours.wood, colours.bed, colours.parking];
  const inside = new Uint8Array(side * side);
  for (let r = 0; r < side; r++) {
    for (let c = 0; c < side; c++) {
      const x = chunk.x0 + c * step;
      const z = chunk.z0 + r * step;
      const i = r * side + c;
      const core = inCore(x, z);
      inside[i] = core ? 1 : 0;
      pos[i * 3] = x;
      pos[i * 3 + 1] = groundAt(x, z) - (core ? UNDER_CORE : 0);
      pos[i * 3 + 2] = z;
      uv[i * 2] = c / n;
      uv[i * 2 + 1] = 1 - r / n;
      const k = colourOf[chunk.cover[Math.min(r * COARSER, cells - 1) * cells + Math.min(c * COARSER, cells - 1)]] ?? colours.built;
      col[i * 3] = k.r;
      col[i * 3 + 1] = k.g;
      col[i * 3 + 2] = k.b;
      // the slope, from the ground a couple of metres either side (the same
      // across a chunk's edge, so no seam shows in the light)
      const nx = groundAt(x - 2, z) - groundAt(x + 2, z);
      const nz = groundAt(x, z - 2) - groundAt(x, z + 2);
      const l = Math.hypot(nx, 4, nz);
      nor[i * 3] = nx / l;
      nor[i * 3 + 1] = 4 / l;
      nor[i * 3 + 2] = nz / l;
    }
  }
  const index: number[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const cx = chunk.x0 + (c + 0.5) * step;
      const cz = chunk.z0 + (r + 0.5) * step;
      if (cx < region.minX || cx > region.maxX || cz < region.minZ || cz > region.maxZ) continue;
      const a = r * side + c;
      const b = a + 1;
      const d = a + side;
      const e = d + 1;
      if (inside[a] && inside[b] && inside[d] && inside[e]) continue;
      index.push(a, d, b, b, d, e);
    }
  }
  if (!index.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** The chunk's water: a flat sheet at its level over every wet cell (runs
    of them along a row are one quad) */
export function chunkWater(chunk: Chunk): THREE.BufferGeometry | null {
  if (chunk.water === null) return null;
  const n = chunk.n;
  const step = chunk.size / n;
  const y = chunk.water;
  const pos: number[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (chunk.cover[r * n + c] !== COVER.water) continue;
      let end = c;
      while (end + 1 < n && chunk.cover[r * n + end + 1] === COVER.water) end++;
      const x0 = chunk.x0 + c * step;
      const x1 = chunk.x0 + (end + 1) * step;
      const z0 = chunk.z0 + r * step;
      const z1 = z0 + step;
      pos.push(x0, y, z0, x0, y, z1, x1, y, z0, x1, y, z0, x0, y, z1, x1, y, z1);
      c = end;
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const nor = new Float32Array(pos.length);
  for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

/** A whole number from a cell's place in the world, the same every time */
function hash(a: number, b: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export type TreeSpot = { x: number; y: number; z: number; scale: number; id: number };

/** One wooded cell in this many grows a tree (a 4 m cell: about one every 11 m) */
const WOOD_EVERY = 8;

/** Where the chunk's trees stand: the ones the map marks, and the woods',
    grown from the land cover (the same every visit) */
export function chunkTrees(chunk: Chunk): TreeSpot[] {
  const out: TreeSpot[] = [];
  const add = (x: number, z: number, id: number) => {
    if (inCore(x, z)) return;
    out.push({ x, z, y: groundAt(x, z), scale: 0.8 + ((id >>> 8) % 70) / 100, id });
  };
  for (let i = 0; i + 1 < chunk.trees.length; i += 2) add(chunk.trees[i], chunk.trees[i + 1], hash(Math.round(chunk.trees[i]), Math.round(chunk.trees[i + 1])));
  const n = chunk.n;
  const step = chunk.size / n;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (chunk.cover[r * n + c] !== COVER.wood) continue;
      const gx = Math.round(chunk.x0 / step) + c;
      const gz = Math.round(chunk.z0 / step) + r;
      const h = hash(gx, gz);
      if (h % WOOD_EVERY) continue;
      add((gx + 0.15 + ((h >>> 4) % 70) / 100) * step, (gz + 0.15 + ((h >>> 12) % 70) / 100) * step, h);
    }
  }
  return out;
}

/** A square beam from a to b, `t` thick, as twelve triangles */
function beam(pos: number[], a: THREE.Vector3, b: THREE.Vector3, t: number) {
  const dir = b.clone().sub(a);
  if (dir.lengthSq() < 1e-6) return;
  dir.normalize();
  const ref = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = dir.clone().cross(ref).normalize().multiplyScalar(t / 2);
  const v = dir.clone().cross(u).normalize().multiplyScalar(t / 2);
  const corner = (p: THREE.Vector3, su: number, sv: number) => p.clone().addScaledVector(u, su).addScaledVector(v, sv);
  const A = [corner(a, -1, -1), corner(a, 1, -1), corner(a, 1, 1), corner(a, -1, 1)];
  const B = [corner(b, -1, -1), corner(b, 1, -1), corner(b, 1, 1), corner(b, -1, 1)];
  const quad = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, s: THREE.Vector3) => {
    for (const w of [p, q, r, p, r, s]) pos.push(w.x, w.y, w.z);
  };
  for (let k = 0; k < 4; k++) quad(A[k], B[k], B[(k + 1) % 4], A[(k + 1) % 4]);
  quad(A[0], A[1], A[2], A[3]);
  quad(B[3], B[2], B[1], B[0]);
}

/** The steel over a truss bridge's level span: two trusses (posts, a top
    chord, diagonals leaning one way then the other) and, over a road, the
    beams that tie them together across the top */
export function trussGeometry(spans: Strip[][]): THREE.BufferGeometry | null {
  const pos: number[] = [];
  for (const strips of spans) {
    if (!strips.length) continue;
    const road = strips[0].road;
    const high = road ? 9 : 4.6;
    const out = strips[0].half + 0.25;
    const thick = road ? 0.45 : 0.22;
    // a panel point about every 10 m: the strips are 5 m long
    const every = 2;
    const points: { x: number; y: number; z: number; nx: number; nz: number }[] = [];
    const at = (s: Strip, end: boolean) => {
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
      return { x: end ? s.bx : s.ax, y: end ? s.yb : s.ya, z: end ? s.bz : s.az, nx: -(s.bz - s.az) / len, nz: (s.bx - s.ax) / len };
    };
    for (let i = 0; i < strips.length; i += every) points.push(at(strips[i], false));
    points.push(at(strips[strips.length - 1], true));
    for (const side of [1, -1]) {
      const foot = points.map((p) => new THREE.Vector3(p.x + p.nx * out * side, p.y, p.z + p.nz * out * side));
      const head = foot.map((p) => p.clone().setY(p.y + high));
      for (let i = 0; i < foot.length; i++) {
        beam(pos, foot[i], head[i], thick);
        if (i + 1 === foot.length) continue;
        beam(pos, head[i], head[i + 1], thick);
        beam(pos, foot[i], foot[i + 1], thick);
        if (i % 2) beam(pos, head[i], foot[i + 1], thick * 0.7);
        else beam(pos, foot[i], head[i + 1], thick * 0.7);
      }
    }
    if (road) {
      for (const p of points) {
        const y = p.y + high;
        beam(pos, new THREE.Vector3(p.x + p.nx * out, y, p.z + p.nz * out), new THREE.Vector3(p.x - p.nx * out, y, p.z - p.nz * out), thick * 0.8);
      }
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Give a mesh the aerial photo's view of it: each vertex's place in its
    chunk, seen from above (for roofs, which wear the photo of themselves) */
export function photoUv(g: THREE.BufferGeometry, chunk: Chunk) {
  const pos = g.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) - chunk.x0) / chunk.size;
    uv[i * 2 + 1] = 1 - (pos.getZ(i) - chunk.z0) / chunk.size;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
