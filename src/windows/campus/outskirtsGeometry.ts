/* outskirtsGeometry — a chunk of a world beyond the campus, as meshes: its
   ground, its water, where its trees stand, and the steel of its truss
   bridges. Its buildings and roads are meshed by world.ts, the same way the
   campus's are.

   Everything is made relative to the chunk's own corner, and the chunk's
   group is placed there: a city reaches tens of kilometres from the campus,
   and vertices that far out in single precision would twitch. */

import { wallsOf } from './bayProps';
import * as THREE from 'three';
import { CORE, groundAt, type Strip } from './world';
import { COVER, FINE, easing, onChunk, type Chunk } from './outskirts';

export type CoverColours = { built: THREE.Color; grass: THREE.Color; wood: THREE.Color; parking: THREE.Color; bed: THREE.Color };

/** The chunk's ground stops at the campus's edge: but this far in under it,
    and this much below it, so that no crack shows between the two */
const LAP = 0.6;
const UNDER = 0.03;

const inCore = (x: number, z: number) => x > CORE.minX && x < CORE.maxX && z > CORE.minZ && z < CORE.maxZ;

type Corner = [x: number, z: number, y: number];

/** What's left of a face with the campus's own rectangle cut out of it, as
    faces: for each of its sides in turn, the part beyond that side */
function offCampus(face: Corner[]): Corner[][] {
  const out: Corner[][] = [];
  const beyond = [
    (p: Corner) => CORE.minX + LAP - p[0],
    (p: Corner) => p[0] - CORE.maxX + LAP,
    (p: Corner) => CORE.minZ + LAP - p[1],
    (p: Corner) => p[1] - CORE.maxZ + LAP,
  ];
  if (beyond.some((d) => face.every((p) => d(p) >= 0))) return [face];
  for (const far of beyond) {
    if (face.length < 3) break;
    const over: Corner[] = [];
    const left: Corner[] = [];
    face.forEach((a, i) => {
      const b = face[(i + 1) % face.length];
      const [da, db] = [far(a), far(b)];
      if (da >= 0) over.push(a);
      if (da <= 0) left.push(a);
      if (da * db < 0) {
        const k = da / (da - db);
        const x = a[0] + (b[0] - a[0]) * k;
        const z = a[1] + (b[1] - a[1]) * k;
        const cut: Corner = [x, z, groundAt(x, z) - UNDER];
        over.push(cut);
        left.push(cut);
      }
    });
    if (over.length > 2) out.push(over);
    face = left;
  }
  return out;
}

/** The chunk's ground, a quad between each four of its heights (but where
    it's eased into the campus's, where they're FINE metres across), so this
    is the ground exactly: on the same diagonal as the ground itself is split
    (so feet stand on what's drawn). Its colours come from a picture laid
    over it (`uv`: the chunk from above, north at v = 0). What's inside the
    campus, or outside the world, is left out. */
export function chunkTerrain(chunk: Chunk): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const region = chunk.world.bounds;
  const { sea, cell: QUAD } = chunk.world;
  // (out in a river its bed drops away, as the sea's does)
  const { water: level, n } = chunk;
  // (only where there's nothing but water for a whole quad every way, or the bank beside it would be drawn sinking into it)
  const wetAll = (x: number, z: number) => {
    const step = chunk.size / n;
    for (let j = -QUAD; j < QUAD; j += step)
      for (let i = -QUAD; i < QUAD; i += step) {
        const c = Math.min(n - 1, Math.max(0, Math.floor((x + i + step / 2 - chunk.x0) / step)));
        const r = Math.min(n - 1, Math.max(0, Math.floor((z + j + step / 2 - chunk.z0) / step)));
        if (chunk.cover[r * n + c] !== COVER.water) return false;
      }
    return true;
  };
  const under = (x: number, z: number, y: number) => (level !== null && y < level - 0.4 && wetAll(x, z) ? bedAt(y, level) : y);
  const made = new Map<string, number>();
  const vertex = (x: number, z: number, y?: number) => {
    const key = `${x.toFixed(3)},${z.toFixed(3)}`;
    let i = made.get(key);
    if (i !== undefined) return i;
    made.set(key, (i = pos.length / 3));
    pos.push(x - chunk.x0, y ?? (sea === null ? under(x, z, groundAt(x, z)) : bedAt(shoreAt(x, z, QUAD, sea), sea)), z - chunk.z0);
    uv.push((x - chunk.x0) / chunk.size, (z - chunk.z0) / chunk.size);
    // the slope, from the ground a few metres either side (the same
    // across a chunk's edge, so no seam shows in the light)
    const nx = groundAt(x - 4, z) - groundAt(x + 4, z);
    const nz = groundAt(x, z - 4) - groundAt(x, z + 4);
    const l = Math.hypot(nx, 8, nz);
    nor.push(nx / l, 8 / l, nz / l);
    return i;
  };
  const quad = (x: number, z: number, size: number) => {
    const [a, b, d, e] = [vertex(x, z), vertex(x + size, z), vertex(x, z + size), vertex(x + size, z + size)];
    // (well under the sea there's only its water to see)
    if (sea !== null && Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[d * 3 + 1], pos[e * 3 + 1]) < sea - 2.2) return;
    index.push(a, d, b, b, d, e);
  };
  onChunk(chunk, () => {
    for (let z = chunk.z0; z < chunk.z0 + chunk.size; z += QUAD) {
      for (let x = chunk.x0; x < chunk.x0 + chunk.size; x += QUAD) {
        const [cx, cz] = [x + QUAD / 2, z + QUAD / 2];
        if (cx < region.minX || cx > region.maxX || cz < region.minZ || cz > region.maxZ) continue;
        if (!easing(x, z, x + QUAD, z + QUAD)) {
          quad(x, z, QUAD);
          continue;
        }
        for (let v = z; v < z + QUAD; v += FINE) {
          for (let u = x; u < x + QUAD; u += FINE) {
            const at = (dx: number, dz: number): Corner => [u + dx, v + dz, groundAt(u + dx, v + dz)];
            const [u1, v1] = [u + FINE, v + FINE];
            if (u > CORE.maxX || u1 < CORE.minX || v > CORE.maxZ || v1 < CORE.minZ) quad(u, v, FINE);
            else if (u < CORE.minX + LAP || u1 > CORE.maxX - LAP || v < CORE.minZ + LAP || v1 > CORE.maxZ - LAP)
              for (const face of [
                [at(0, 0), at(0, FINE), at(FINE, 0)],
                [at(FINE, 0), at(0, FINE), at(FINE, FINE)],
              ])
                for (const f of offCampus(face)) for (let j = 1; j + 1 < f.length; j++) index.push(...[f[0], f[j], f[j + 1]].map(([px, pz, py]) => vertex(px, pz, py)));
          }
        }
      }
    }
  });
  if (!index.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** The sea's bed as it's drawn: the map has it a metre down wherever there's
    water, which a trough between two waves would lay bare, so it falls away faster */
const bedAt = (y: number, sea: number) => (y < sea - 0.4 ? y - 5 * Math.min(1, (sea - 0.4 - y) / 0.5) : y);

/** The ground by the sea. The map has each cell of it wet or dry, so its edge
    goes in steps; within a few cells of the water the heights are averaged
    with their neighbours', and it runs smooth */
function shoreAt(x: number, z: number, cell: number, sea: number): number {
  const here = groundAt(x, z);
  if (here > sea + 9) return here;
  let [wet, dry, sum, weight] = [false, false, 0, 0];
  for (let j = -2; j <= 2; j++)
    for (let i = -2; i <= 2; i++) {
      const y = groundAt(x + i * cell, z + j * cell);
      if (y < sea) wet = true;
      else dry = true;
      const w = (3 - Math.abs(i)) * (3 - Math.abs(j));
      sum += y * w;
      weight += w;
    }
  return wet && dry ? sum / weight : here;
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
export type TreeSpot = { x: number; y: number; z: number; scale: number; id: number; /** its crown's width against its height, where it was measured (1: as the shapes are) */ wide?: number; /** it stands on a street's pavement */ street?: boolean };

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
      const reach = s.half + 6;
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
    if (chunk.treeSizes) {
      const walled = wallsOf(chunk.buildings);
      // measured, every one: as tall and as wide as it stands (a tree's shapes are 8 m high at a scale of 1, its crown 6 across)
      for (let i = 0; i + 1 < chunk.trees.length; i += 2) {
        const [x, z, h, r] = [chunk.trees[i], chunk.trees[i + 1], chunk.treeSizes[i], chunk.treeSizes[i + 1]];
        const scale = h / 8;
        // (what was measured is its crown, which leans out over the street: its trunk's behind the kerb.
        // Right over the middle of one, it's two trees' crowns met: neither stands there)
        let [px, pz] = [x, z];
        let street = false;
        let lost = false;
        for (const s of roads.get(Math.floor(x / cell) * 65536 + Math.floor(z / cell)) ?? []) {
          const dx = s.bx - s.ax;
          const dz = s.bz - s.az;
          const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / (dx * dx + dz * dz || 1)));
          const [ox, oz] = [px - s.ax - dx * t, pz - s.az - dz * t];
          const d = Math.hypot(ox, oz);
          const kerb = s.half + (s.bridge ? 3.5 : 0.9);
          if (d < kerb + 5) street = true;
          if (d >= kerb) continue;
          if (d < s.half * 0.45 || s.bridge) lost = true;
          else [px, pz] = [px + (ox / d) * (kerb - d), pz + (oz / d) * (kerb - d)];
        }
        // (nor does one grow up through a building)
        if (lost || walled(px, pz)) continue;
        out.push({ x: px - chunk.x0, z: pz - chunk.z0, y: groundAt(px, pz), street, scale, id: hash(Math.round(x * 10), Math.round(z * 10)), wide: Math.min(1.9, Math.max(0.55, r / (3 * scale))) });
      }
    } else for (let i = 0; i + 1 < chunk.trees.length; i += 2) add(chunk.trees[i], chunk.trees[i + 1], hash(Math.round(chunk.trees[i]), Math.round(chunk.trees[i + 1])));
    if (chunk.world.everyTree) return;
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
    for (const w of [p, r, q, p, s, r]) pos.push(w.x, w.y, w.z);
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
