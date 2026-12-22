/* outskirtsGeometry — a chunk of a world beyond the campus, as meshes: its
   ground, its water, where its trees stand, and the steel of its truss
   bridges. Its buildings and roads are meshed by world.ts, the same way the
   campus's are.

   Everything is made relative to the chunk's own corner, and the chunk's
   group is placed there: a city reaches tens of kilometres from the campus,
   and vertices that far out in single precision would twitch. */

import * as THREE from 'three';
import { CORE, groundAt, type Strip } from './world';
import { COVER, onChunk, type Chunk } from './outskirts';

export type CoverColours = { built: THREE.Color; grass: THREE.Color; wood: THREE.Color; parking: THREE.Color; bed: THREE.Color };

/** Ground drawn inside the campus's own rectangle (where a chunk overlaps
    it) is sunk this far, under the campus's ground */
const UNDER_CORE = 0.2;
const inCore = (x: number, z: number) => x > CORE.minX && x < CORE.maxX && z > CORE.minZ && z < CORE.maxZ;

/** Metres across one of the ground's quads: its heights are 16 m apart, so
    this is the ground exactly (but for where it's eased into the campus's) */
const QUAD = 16;

/** The chunk's ground, on the same diagonal as the ground itself is split
    (so feet stand on what's drawn). Its colours come from a picture laid
    over it (`uv`: the chunk from above, north at v = 0). Quads wholly inside
    the campus, or outside the world, are left out. */
export function chunkTerrain(chunk: Chunk): THREE.BufferGeometry | null {
  const n = chunk.size / QUAD;
  const side = n + 1;
  const pos = new Float32Array(side * side * 3);
  const nor = new Float32Array(side * side * 3);
  const uv = new Float32Array(side * side * 2);
  const inside = new Uint8Array(side * side);
  const region = chunk.world.bounds;
  onChunk(chunk, () => {
    for (let r = 0; r < side; r++) {
      for (let c = 0; c < side; c++) {
        const x = chunk.x0 + c * QUAD;
        const z = chunk.z0 + r * QUAD;
        const i = r * side + c;
        const core = inCore(x, z);
        inside[i] = core ? 1 : 0;
        pos[i * 3] = c * QUAD;
        pos[i * 3 + 1] = groundAt(x, z) - (core ? UNDER_CORE : 0);
        pos[i * 3 + 2] = r * QUAD;
        uv[i * 2] = c / n;
        uv[i * 2 + 1] = r / n;
        // the slope, from the ground a few metres either side (the same
        // across a chunk's edge, so no seam shows in the light)
        const nx = groundAt(x - 4, z) - groundAt(x + 4, z);
        const nz = groundAt(x, z - 4) - groundAt(x, z + 4);
        const l = Math.hypot(nx, 8, nz);
        nor[i * 3] = nx / l;
        nor[i * 3 + 1] = 8 / l;
        nor[i * 3 + 2] = nz / l;
      }
    }
  });
  const index: number[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const cx = chunk.x0 + (c + 0.5) * QUAD;
      const cz = chunk.z0 + (r + 0.5) * QUAD;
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
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** Where a world has no picture of its ground's colours: one made from the
    land cover, a pixel a cell */
export function coverTexture(chunk: Chunk, colours: CoverColours): THREE.DataTexture {
  const of = [colours.built, colours.grass, colours.wood, colours.bed, colours.parking, colours.grass];
  const data = new Uint8Array(chunk.n * chunk.n * 4);
  const c = new THREE.Color();
  for (let i = 0; i < chunk.n * chunk.n; i++) {
    // (the palette is linear; a texture's bytes are sRGB)
    c.copy(of[chunk.cover[i]] ?? colours.built).convertLinearToSRGB();
    data[i * 4] = Math.round(c.r * 255);
    data[i * 4 + 1] = Math.round(c.g * 255);
    data[i * 4 + 2] = Math.round(c.b * 255);
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, chunk.n, chunk.n, THREE.RGBAFormat);
  groundLook(t);
  return t;
}

/** How a ground picture is shown: each cell a block of its own colour */
export function groundLook(t: THREE.Texture) {
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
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
      const x0 = c * step;
      const x1 = (end + 1) * step;
      const z0 = r * step;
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

/** A tree: where it stands from its chunk's corner, how big, and which it is */
export type TreeSpot = { x: number; y: number; z: number; scale: number; id: number };

/** One wooded cell in this many grows a tree (a 4 m cell: about one every
    11 m); and one cell of tree crown seen from the air in this many */
const WOOD_EVERY = 8;
const CROWN_EVERY = 3;

/** Where the chunk's trees stand: the ones the map marks, the woods', and
    one for every few cells the air shows a crown in (the same every visit) */
export function chunkTrees(chunk: Chunk): TreeSpot[] {
  const out: TreeSpot[] = [];
  onChunk(chunk, () => {
    // (the map's trees are crowns seen from the air: one that overhangs a street isn't rooted in it)
    const cell = 16;
    const roads = new Map<number, Strip[]>();
    for (const s of chunk.strips) {
      if (!s.road) continue;
      const reach = s.half + 3.5;
      for (let gx = Math.floor((Math.min(s.ax, s.bx) - reach) / cell); gx <= Math.floor((Math.max(s.ax, s.bx) + reach) / cell); gx++)
        for (let gz = Math.floor((Math.min(s.az, s.bz) - reach) / cell); gz <= Math.floor((Math.max(s.az, s.bz) + reach) / cell); gz++) {
          const list = roads.get(gx * 65536 + gz);
          if (list) list.push(s);
          else roads.set(gx * 65536 + gz, [s]);
        }
    }
    const inRoad = (x: number, z: number) =>
      (roads.get(Math.floor(x / cell) * 65536 + Math.floor(z / cell)) ?? []).some((s) => {
        const dx = s.bx - s.ax;
        const dz = s.bz - s.az;
        const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
        // (nor does one stand up through a bridge's deck from the ground under it)
        return Math.hypot(s.ax + dx * t - x, s.az + dz * t - z) < s.half + (s.bridge ? 3.5 : 0.5);
      });
    const add = (x: number, z: number, id: number, big = 1) => {
      if (inCore(x, z) || inRoad(x, z)) return;
      out.push({ x: x - chunk.x0, z: z - chunk.z0, y: groundAt(x, z), scale: (0.8 + ((id >>> 8) % 70) / 100) * big, id });
    };
    for (let i = 0; i + 1 < chunk.trees.length; i += 2) add(chunk.trees[i], chunk.trees[i + 1], hash(Math.round(chunk.trees[i]), Math.round(chunk.trees[i + 1])));
    const n = chunk.n;
    const step = chunk.size / n;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const kind = chunk.cover[r * n + c];
        if (kind !== COVER.wood && kind !== COVER.canopy) continue;
        const gx = Math.round(chunk.x0 / step) + c;
        const gz = Math.round(chunk.z0 / step) + r;
        const h = hash(gx, gz);
        if (h % (kind === COVER.wood ? WOOD_EVERY : CROWN_EVERY)) continue;
        add((gx + 0.15 + ((h >>> 4) % 70) / 100) * step, (gz + 0.15 + ((h >>> 12) % 70) / 100) * step, h, kind === COVER.canopy ? 0.85 : 1);
      }
    }
  });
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
export function trussGeometry(spans: Strip[][], origin: [number, number] = [0, 0]): THREE.BufferGeometry | null {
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
      return { x: (end ? s.bx : s.ax) - origin[0], y: end ? s.yb : s.ya, z: (end ? s.bz : s.az) - origin[1], nx: -(s.bz - s.az) / len, nz: (s.bx - s.ax) / len };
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
