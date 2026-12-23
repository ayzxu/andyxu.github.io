/* bayFar — San Francisco from a long way off. The chunks stop a kilometre
   from the camera; the city, seen from one of its hills, doesn't. So past
   them stand:

   - the landmarks (bayBridges.ts, bayIcons.ts), at full detail wherever you
     are: each is one mesh or two, and there are a few dozen of them;
   - the skyline: every building over a few floors, as the blocks it's made of;
   - the town: every other building, a box each, a hundred and sixty
     thousand of them, drawn as instances of one box;
   - the horizon: the hills round the bay.

   The skyline and the town go by the chunk: a chunk's own are left out while
   its real buildings are up (`standing`). */

import * as THREE from 'three';
import { LAND } from './landPatch';
import { GRAND_BRIDGES, inBridge, type Works } from './bayBridges';
import { GRAND_BUILDINGS } from './bayIcons';
import { inSight, SIGHTS } from './baySights';
import { block, type Wear } from './bayForms';
import { Sheet, paint, paints, type Layer, type Paint, type V2 } from './bayMesh';
import type { BayLook } from './bayLook';
import type { World } from './outskirts';

/** Which chunks of the grid (j × cols + i) have their real buildings up; `version` moves when that changes */
export const standing = { chunks: new Set<string>(), version: 0 };

/** Four chunks a side go in and out of view together */
const LOT = 4;
/** A thin thing is never drawn thinner than a pixel or so (its own radius is in its tint's last byte: bayForms.ts, rope) */
const FAT = `
  float bAway = length((modelViewMatrix * vec4(position, 1.0)).xyz);
  transformed += objectNormal * max(0.0, min(bAway, 9000.0) * uPixel - 2.0 * tint.a);`;

export type BayFar = {
  group: THREE.Group;
  /** what's left to make, a step at a time */
  steps: (() => void)[];
  update(camera: THREE.Camera, night: number, height: number, reach: number): void;
  dispose(): void;
};

const TOWN_WALLS = paints('#e9e4d8', '#dcd6c8', '#efe9dc', '#d8cdb9', '#c9d0cf', '#e2d3bd', '#cfc4b2', '#ddd9d2', '#e8dcc4', '#bfc8c4', '#d6c0ae', '#f1eee6', '#c8bba8', '#dfe2de', '#cbb79e', '#b8a898');

/** The town's boxes: one box, drawn as many times as there are houses */
function townMaterial(uNight: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uNight;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 aAt; attribute vec2 aTall; attribute vec4 aBox; attribute vec3 aRoof;
        varying vec3 vRoof; varying vec3 vWall; varying vec3 vFace; varying float vTop;
        const vec3 WALLS[16] = vec3[16](${TOWN_WALLS.map((c) => `vec3(${c.map((v) => ((v / 255) ** 2.2).toFixed(4)).join(', ')})`).join(', ')});`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float bTurn = aBox.z * ${(Math.PI / 256).toFixed(8)};
        vec2 bU = vec2(cos(bTurn), sin(bTurn));
        vec3 objectNormal = vec3(bU.x * normal.x - bU.y * normal.z, normal.y, bU.y * normal.x + bU.x * normal.z);`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec2 bHalf = aBox.xy * 0.25;
        vec2 bIn = position.xz * bHalf;
        // (its walls go on down: the ground out here is only roughly where it is)
        float bUp = position.y > 0.5 ? aTall.y * 0.1 : -14.0;
        vec3 transformed = vec3(aAt.x * 0.25 + bU.x * bIn.x - bU.y * bIn.y, aTall.x * 0.1 + bUp, aAt.y * 0.25 + bU.y * bIn.x + bU.x * bIn.y);
        vRoof = pow(aRoof, vec3(2.2));
        vWall = WALLS[int(aBox.w) & 15] * (0.98 + 0.28 * fract(aBox.w * 0.0613));
        vTop = normal.y;
        vFace = vec3(abs(normal.x) > 0.5 ? bIn.y : bIn.x, bUp, aBox.w);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoof; varying vec3 vWall; varying vec3 vFace; varying float vTop; uniform float uNight; float bGlow = 0.0;')
      .replace(
        '#include <map_fragment>',
        `vec3 bWall = vWall;
        {
          // its windows, as far off as they'd still be made out
          vec2 bAt = vec2(vFace.x / 2.3 + vFace.z * 0.37, vFace.y / 3.1);
          vec2 bEdge = abs(fract(bAt) - 0.5);
          float bSoft = max(fwidth(bAt.x), fwidth(bAt.y));
          float bPane = (1.0 - smoothstep(0.24 - bSoft, 0.24 + bSoft, bEdge.x)) * (1.0 - smoothstep(0.3 - bSoft, 0.3 + bSoft, bEdge.y));
          // (and which of them are lit, by night)
          float bPick = fract(sin(dot(floor(bAt), vec2(12.99, 78.23)) + vFace.z) * 43758.5);
          float bClose = smoothstep(0.35, 0.9, bSoft);
          bGlow = mix(bPane * step(0.66, bPick), 0.085 + 0.1 * fract(vFace.z * 0.137), bClose) * step(1.0, vFace.y) * (1.0 - step(0.5, vTop));
          bWall *= 1.0 - 0.62 * mix(bPane, 0.27, smoothstep(0.35, 0.9, bSoft));
        }
        diffuseColor.rgb = vTop > 0.5 ? vRoof * 1.12 : bWall;`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix(vec3(1.0, 0.6, 0.3), vec3(1.0, 0.85, 0.62), fract(vFace.z * 0.219)) * bGlow * uNight * 1.1;');
  };
  m.customProgramCacheKey = () => 'bay-town';
  return m;
}

/** The woods' trees: a crown each, in the greens there are here */
const WOODS = paints('#5d6f42', '#4b6140', '#6b7a48', '#435a3c', '#56693f', '#74804f', '#3d5238', '#4f6b45');
function woodsMaterial(mono: boolean) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 aAt; attribute vec4 aTree;
        varying vec3 vLeaf;
        const vec3 LEAVES[8] = vec3[8](${WOODS.map((c) => `vec3(${c.map((v) => ((v / 255) ** 2.2).toFixed(4)).join(', ')})`).join(', ')});`,
      )
      .replace(
        '#include <begin_vertex>',
        `float tHigh = aTree.y * 0.25;
        float tWide = aTree.z * 0.125;
        // (no two quite the same way round, and the odd one leaning)
        float tTurn = aTree.w * 0.0982;
        vec2 tAt = vec2(cos(tTurn) * position.x - sin(tTurn) * position.z, sin(tTurn) * position.x + cos(tTurn) * position.z);
        float tLow = min(tHigh * 0.28, 5.0);
        vec3 transformed = vec3(aAt.x + tAt.x * tWide, aTree.x * 0.1 + mix(tLow, tHigh, position.y * 0.5 + 0.5), aAt.y + tAt.y * tWide);
        // (dark down inside, light on top)
        vLeaf = LEAVES[int(aTree.w) & 7] * (0.62 + 0.5 * (position.y * 0.5 + 0.5)) * (0.86 + 0.3 * fract(aTree.w * 0.137));
        ${mono ? 'vLeaf = vec3(dot(vLeaf, vec3(0.33)) * 1.4);' : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeaf;')
      .replace('#include <map_fragment>', 'diffuseColor.rgb = vLeaf;');
  };
  m.customProgramCacheKey = () => `bay-woods-${mono}`;
  return m;
}

/** A crown from far off: a squat bud, widest below its middle */
function crownGeometry() {
  // (a few pixels across, and a hundred thousand of them: a dozen faces)
  const rings: [number, number][] = [[-1, 0.5], [0.05, 1]];
  const pos: number[] = [];
  const index: number[] = [];
  const n = 4;
  for (const [y, r] of rings) for (let i = 0; i < n; i++) pos.push(Math.cos((i / n) * Math.PI * 2 + y) * r, y, Math.sin((i / n) * Math.PI * 2 + y) * r);
  pos.push(0, 1, 0);
  const top = rings.length - 1;
  for (let k = 0; k < top; k++)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, b, c, d] = [k * n + i, k * n + j, (k + 1) * n + i, (k + 1) * n + j];
      index.push(a, c, b, b, c, d);
    }
  for (let i = 0; i < n; i++) index.push(top * n + i, rings.length * n, top * n + ((i + 1) % n));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function boxGeometry() {
  const g = new THREE.BoxGeometry(2, 1, 2);
  g.translate(0, 0.5, 0);
  // (nobody sees the underneath)
  const index = g.getIndex()!;
  const nor = g.getAttribute('normal');
  const keep: number[] = [];
  for (let i = 0; i < index.count; i++) if (nor.getY(index.getX(i - (i % 3))) > -0.5) keep.push(index.getX(i));
  g.setIndex(keep);
  return g;
}

/** What a tall building's block is faced with, from how tall it is */
const faced = (high: number, seed: number): Wear => {
  const pick = (list: [Layer, Paint][]) => list[seed % list.length];
  const [layer, c] =
    high > 105
      ? pick([['sky', paint('#8fa3b3')], ['ribbon', paint('#cfcabd')], ['glass', paint('#9fb4c1')], ['grid', paint('#d9d3c4')], ['fins', paint('#b9ada0')], ['pairs', paint('#c9bda6')]])
      : high > 45
        ? pick([['ribbon', paint('#d6d0c3')], ['beaux', paint('#d9cfb9')], ['grid', paint('#c4bcae')], ['condo', paint('#d8d8d2')], ['pairs', paint('#b98d74')], ['glass', paint('#a9bac3')], ['beaux', paint('#c7a58a')]])
        : pick([['flats', paint('#e3dac8')], ['beaux', paint('#d8cbb3')], ['flats', paint('#d2a88f')], ['condo', paint('#dcdad3')], ['flats', paint('#efe8da')], ['loft', paint('#b88b72')], ['ribbon', paint('#d3cec3')]]);
  return { layer, c, seed };
};

function thinMaterial(uPixel: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPixel = uPixel;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 tint;\nuniform float uPixel;\nvarying vec3 vTint;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvTint = tint.rgb;${FAT}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint;').replace('#include <map_fragment>', 'diffuseColor.rgb = pow(vTint, vec3(2.2));');
  };
  m.customProgramCacheKey = () => 'bay-thin';
  return m;
}

/** Lamps, far or near: a glow that's never smaller than a pixel or two, lit by night */
function lampMaterial(uNight: { value: number }, uHeight: { value: number }) {
  return new THREE.ShaderMaterial({
    uniforms: { uNight, uHeight },
    vertexShader: `
      attribute vec3 color; uniform float uHeight; varying vec3 vC; varying float vFade;
      void main() {
        vec4 at = modelViewMatrix * vec4(position, 1.0);
        float away = length(at.xyz);
        gl_Position = projectionMatrix * at;
        float px = 1.5 * uHeight / max(1.0, away);
        gl_PointSize = clamp(px, 2.2, 90.0);
        vFade = min(1.0, px / 2.2 + 0.4) * (1.0 - smoothstep(7000.0, 13000.0, away));
        vC = color;
      }`,
    fragmentShader: `
      uniform float uNight; varying vec3 vC; varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = pow(max(0.0, 1.0 - d), 1.8) * vFade * uNight;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vC * a * 1.6, a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

type SkyBlocks = Record<string, number[][]>;

/* The hills far round the bay are drawn on a wide net of heights: what grows
   on them is painted in the shader, so they aren't one flat colour. Summer
   gold on the open slopes, oak and bay laurel in the folds and up north
   faces, and the light catching every ridge between. */
const HILL_NOISE = `
  float hHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float hNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hHash(i), hHash(i + vec2(1.0, 0.0)), f.x), mix(hHash(i + vec2(0.0, 1.0)), hHash(i + vec2(1.0, 1.0)), f.x), f.y); }`;
const HILL_PAINT = `
  if (vUp < 1.0) discard;
  float hSize = fwidth(vHill.x) + fwidth(vHill.y) + 1.0;
  float hBig = hNoise(vHill / 720.0) * 0.6 + hNoise(vHill / 250.0) * 0.4;
  float hSmall = mix(hNoise(vHill / 74.0), 0.5, smoothstep(30.0, 90.0, hSize));
  // folds in the slope the net's too wide for
  float hFold = hNoise(vec2(vHill.x + vHill.y * 0.4, vUp * 1.6) / vec2(210.0, 520.0));
  float hWood = smoothstep(0.42, 0.62, hBig * 0.7 + hSmall * 0.22 + (0.5 - hFold) * 0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.86 + 0.3 * hFold), vec3(0.058, 0.098, 0.05) * (0.75 + 0.6 * hSmall), hWood * smoothstep(3.0, 30.0, vUp) * 0.82);`;

export function makeBayFar(world: World, look: BayLook, detail: boolean, mono: boolean): BayFar {
  const { dx, dz } = world.def;
  const { grid, skyline, town, woods, icons, horizon } = world.beyond;
  const group = new THREE.Group();
  group.position.set(dx, 0, dz);
  const gone: { dispose(): void }[] = [];
  let live = true;
  const steps: (() => void)[] = [];
  const uPixel = { value: 0.0006 };
  const uNight = { value: 0 };
  const uHeight = { value: 900 };
  const lines = thinMaterial(uPixel);
  const lamps = lampMaterial(uNight, uHeight);
  gone.push(lines, lamps);

  const add = (g: THREE.BufferGeometry | null, material: THREE.Material, at: V2, cast = false) => {
    if (!g) return null;
    const mesh = new THREE.Mesh(g, material);
    mesh.position.set(at[0], 0, at[1]);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    g.computeBoundingSphere();
    group.add(mesh);
    gone.push(g);
    return mesh;
  };

  // the landmarks, one a step
  const spots: [V2, (g: Works) => void][] = [...GRAND_BRIDGES, ...SIGHTS].map((b) => [b.at, b.build]);
  for (const [name, icon] of Object.entries(icons)) {
    const build = GRAND_BUILDINGS[name];
    if (!build) continue;
    let [x, z] = [0, 0];
    for (const p of icon.ring) [x, z] = [x + p[0] / icon.ring.length, z + p[1] / icon.ring.length];
    spots.push([[Math.round(x), Math.round(z)], (g) => build(g, icon.ring, icon.y, icon.h)]);
  }
  for (const [at, build] of spots)
    steps.push(() => {
      const g: Works = { walls: new Sheet(at, mono), iron: new Sheet(at, mono), lines: new Sheet(at, mono), lights: [] };
      build(g);
      add(g.walls.geometry(), look.walls, at, true);
      add(g.iron.geometry(), look.iron, at);
      add(g.lines.geometry(), lines, at);
      if (g.lights.length) {
        const n = g.lights.length / 6;
        const pos = new Float32Array(n * 3);
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          pos.set([g.lights[i * 6] - at[0], g.lights[i * 6 + 1], g.lights[i * 6 + 2] - at[1]], i * 3);
          col.set(g.lights.slice(i * 6 + 3, i * 6 + 6), i * 3);
        }
        const p = new THREE.BufferGeometry();
        p.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        p.setAttribute('color', new THREE.BufferAttribute(col, 3));
        p.computeBoundingSphere();
        const points = new THREE.Points(p, lamps);
        points.position.set(at[0], 0, at[1]);
        points.updateMatrix();
        points.matrixAutoUpdate = false;
        points.renderOrder = 4;
        group.add(points);
        gone.push(p);
      }
    });

  // what goes chunk by chunk: a lot is LOT × LOT of them, and is made again
  // without a chunk's own when that one's real buildings go up
  type Lot = { keys: string[]; seen: string; refresh(up: Set<string>): void };
  const lots: Lot[] = [];
  const cols = Math.ceil(grid.cols / LOT);
  const rows = Math.ceil(grid.rows / LOT);
  const keysOf = (I: number, J: number) => {
    const keys: string[] = [];
    for (let j = 0; j < LOT; j++) for (let i = 0; i < LOT; i++) if (I * LOT + i < grid.cols && J * LOT + j < grid.rows) keys.push(`${grid.i0 + I * LOT + i}_${grid.j0 + J * LOT + j}`);
    return keys;
  };

  if (skyline)
    void fetch(skyline)
      .then((r) => (r.ok ? (r.json() as Promise<SkyBlocks>) : Promise.reject(new Error(`skyline: ${r.status}`))))
      .then((blocks) => {
        if (!live) return;
        // (those the landmarks are made instead of)
        const taken = Object.entries(icons).filter(([n]) => GRAND_BUILDINGS[n]);
        const isTaken = (x: number, z: number) =>
          inBridge(x, z) ||
          inSight(x, z) ||
          taken.some(([, i]) => {
            const xs = i.ring.map((p) => p[0]);
            const zs = i.ring.map((p) => p[1]);
            return x > Math.min(...xs) - 1 && x < Math.max(...xs) + 1 && z > Math.min(...zs) - 1 && z < Math.max(...zs) + 1;
          });
        for (let J = 0; J < rows; J++)
          for (let I = 0; I < cols; I++) {
            const keys = keysOf(I, J).filter((k) => blocks[k]?.length);
            if (!keys.length) continue;
            steps.push(() => {
              const at: V2 = [(grid.i0 + I * LOT) * world.chunk, (grid.j0 + J * LOT) * world.chunk];
              const S = new Sheet(at, mono);
              const from: number[] = [0];
              for (const key of keys) {
                for (const [y0, y1, , ...flat] of blocks[key]) {
                  const ring: V2[] = [];
                  for (let i = 0; i + 1 < flat.length; i += 2) ring.push([flat[i], flat[i + 1]]);
                  const [mx, mz] = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
                  if (isTaken(mx, mz)) continue;
                  let area = 0;
                  ring.forEach(([x, z], i) => {
                    const [a, b] = ring[(i + 1) % ring.length];
                    area += x * b - a * z;
                  });
                  if (area < 0) ring.reverse();
                  const seed = Math.abs(Math.round(mx * 7 + mz * 13)) & 255;
                  const high = (y1 - y0) / 10;
                  const wear = faced(high, seed);
                  const floors = Math.max(1, Math.round(high / 3.9));
                  block(S, ring, y0 / 10 - (high > 12 ? 5 : 0), y1 / 10, { ...wear, floors: floors + (high > 12 ? 1 : 0) }, { layer: 'roof', c: paint('#a9a59c') });
                }
                from.push(S.triangles * 3);
              }
              const g = S.geometry();
              const mesh = add(g, look.walls, at);
              if (!g || !mesh) return;
              const whole = g.getIndex()!.array.slice() as Uint16Array | Uint32Array;
              lots.push({
                keys,
                seen: '',
                refresh(up) {
                  const index = g.getIndex()!;
                  let n = 0;
                  keys.forEach((k, i) => {
                    if (up.has(k)) return;
                    const part = whole.subarray(from[i], from[i + 1]);
                    (index.array as Uint16Array).set(part as Uint16Array, n);
                    n += part.length;
                  });
                  index.needsUpdate = true;
                  g.setDrawRange(0, n);
                  mesh.visible = n > 0;
                },
              });
            });
          }
      })
      .catch(() => {});

  const box = boxGeometry();
  const houses = townMaterial(uNight);
  const crown = crownGeometry();
  const trees = woodsMaterial(mono);
  gone.push(box, houses, crown, trees);
  const squares: { mesh: THREE.Mesh; x: number; z: number; r: number; far: number }[] = [];

  /** One shape many times over, from a file of so many bytes each, a chunk's
      after another's: a mesh to each lot */
  const strewn = (
    file: { url: string; count: number[] },
    bytes: number,
    shape: THREE.BufferGeometry,
    material: THREE.Material,
    far: number,
    /** the attributes for so many of them, a way to put one in, and where its foot and its top are (dm) */
    wear: (total: number, grid: [number, number]) => { own: Record<string, THREE.InstancedBufferAttribute>; put(n: number, view: DataView, o: number, i: number, j: number): void; up(n: number): [number, number] },
  ) =>
    void fetch(file.url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${file.url}: ${r.status}`))))
      .then((buffer) => {
        if (!live) return;
        const view = new DataView(buffer);
        const start: number[] = [];
        let sum = 0;
        for (const n of file.count) {
          start.push(sum);
          sum += n;
        }
        if (sum * bytes !== buffer.byteLength) return;
        const [gx, gz] = [grid.i0 * world.chunk, grid.j0 * world.chunk];
        for (let J = 0; J < rows; J++)
          for (let I = 0; I < cols; I++) {
            const parts: [string, number, number, number, number][] = [];
            let total = 0;
            for (let j = J * LOT; j < Math.min(grid.rows, (J + 1) * LOT); j++)
              for (let i = I * LOT; i < Math.min(grid.cols, (I + 1) * LOT); i++) {
                const n = file.count[j * grid.cols + i];
                if (!n) continue;
                parts.push([`${grid.i0 + i}_${grid.j0 + j}`, start[j * grid.cols + i], n, i, j]);
                total += n;
              }
            if (!total) continue;
            steps.push(() => {
              const { own, put, up: tall } = wear(total, [gx, gz]);
              const fill = (up: Set<string>) => {
                let n = 0;
                for (const [key, from, count, i, j] of parts) {
                  if (up.has(key)) continue;
                  for (let k = from; k < from + count; k++, n++) put(n, view, k * bytes, i, j);
                }
                return n;
              };
              const g = new THREE.InstancedBufferGeometry();
              g.setIndex(shape.getIndex());
              g.setAttribute('position', shape.getAttribute('position'));
              g.setAttribute('normal', shape.getAttribute('normal'));
              for (const [name, a] of Object.entries(own)) g.setAttribute(name, a);
              g.instanceCount = fill(standing.chunks);
              let [lo, hi] = [Infinity, -Infinity];
              for (let n = 0; n < g.instanceCount; n++) {
                const [foot, top] = tall(n);
                lo = Math.min(lo, foot / 10 - 7);
                hi = Math.max(hi, top / 10);
              }
              const side = LOT * world.chunk;
              const [x, z] = [(I + 0.5) * side, (J + 0.5) * side];
              g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, Number.isFinite(lo) ? (lo + hi) / 2 : 60, z), Math.hypot(side * 0.72, Number.isFinite(lo) ? (hi - lo) / 2 : 90));
              const mesh = new THREE.Mesh(g, material);
              mesh.position.set(gx, 0, gz);
              // (too far off for the occlusion pass, which would draw them all again)
              mesh.userData.noAO = true;
              mesh.updateMatrix();
              mesh.matrixAutoUpdate = false;
              group.add(mesh);
              gone.push(g);
              squares.push({ mesh, x: gx + x + dx, z: gz + z + dz, r: side * 0.71, far });
              lots.push({
                keys: parts.map((p) => p[0]),
                seen: '',
                refresh(up) {
                  g.instanceCount = fill(up);
                  for (const a of Object.values(own)) a.needsUpdate = true;
                },
              });
            });
          }
      })
      .catch(() => {});

  if (town)
    strewn(town, 14, box, houses, detail ? 1 : 0.35, (total) => {
      const at = new Uint16Array(total * 2);
      const tall = new Int16Array(total * 2);
      const size = new Uint8Array(total * 4);
      const roof = new Uint8Array(total * 3);
      return {
        own: {
          aAt: new THREE.InstancedBufferAttribute(at, 2),
          aTall: new THREE.InstancedBufferAttribute(tall, 2),
          aBox: new THREE.InstancedBufferAttribute(size, 4),
          aRoof: new THREE.InstancedBufferAttribute(roof, 3, true),
        },
        put(n, view, o) {
          at[n * 2] = view.getUint16(o, true);
          at[n * 2 + 1] = view.getUint16(o + 2, true);
          tall[n * 2] = view.getInt16(o + 4, true);
          tall[n * 2 + 1] = view.getUint16(o + 6, true);
          size[n * 4] = view.getUint8(o + 8);
          size[n * 4 + 1] = view.getUint8(o + 9);
          size[n * 4 + 2] = view.getUint8(o + 10);
          size[n * 4 + 3] = (Math.imul(o / 14, 2654435761) >>> 11) & 255;
          for (let k = 0; k < 3; k++) roof[n * 3 + k] = view.getUint8(o + 11 + k);
        },
        up: (n) => [tall[n * 2], tall[n * 2] + tall[n * 2 + 1]],
      };
    });
  if (woods)
    strewn(woods, 7, crown, trees, detail ? 0.55 : 0.2, (total) => {
      const at = new Uint16Array(total * 2);
      const size = new Int16Array(total * 4);
      return {
        own: { aAt: new THREE.InstancedBufferAttribute(at, 2), aTree: new THREE.InstancedBufferAttribute(size, 4) },
        put(n, view, o, i, j) {
          at[n * 2] = i * world.chunk + view.getUint8(o);
          at[n * 2 + 1] = j * world.chunk + view.getUint8(o + 1);
          size[n * 4] = view.getInt16(o + 2, true);
          size[n * 4 + 1] = view.getUint8(o + 4);
          size[n * 4 + 2] = view.getUint8(o + 5);
          size[n * 4 + 3] = view.getUint8(o + 6);
        },
        up: (n) => [size[n * 4], size[n * 4] + size[n * 4 + 1] * 2.5],
      };
    });

  // the hills round the bay
  if (horizon)
    steps.push(() => {
      const { cols: C, rows: R, cell, heights, x0, z0 } = horizon;
      const b = world.bounds;
      const pos = new Float32Array(C * R * 3);
      const col = new Float32Array(C * R * 3);
      const [grass, wood, tan] = [new THREE.Color('#9d9660'), new THREE.Color('#4d6144'), new THREE.Color('#a59b86')];
      const c = new THREE.Color();
      for (let r = 0; r < R; r++)
        for (let k = 0; k < C; k++) {
          const i = r * C + k;
          const h = heights[i];
          pos.set([x0 + k * cell, h < 3 ? -12 : h, z0 + r * cell], i * 3);
          // towns on the flat, grass on the hills, and woods up on the ridges
          const n = (((k * 73856093) ^ (r * 19349663)) >>> 0) % 100 / 100;
          c.copy(tan).lerp(grass, Math.min(1, Math.max(0, (h - 25) / 90))).lerp(wood, Math.min(1, Math.max(0, (h - 170) / 220)) * (0.4 + 0.6 * n));
          c.toArray(col, i * 3);
        }
      const index: number[] = [];
      const inside = (k: number, r: number) => {
        const [x, z] = [x0 + k * cell + dx, z0 + r * cell + dz];
        return x > b.minX - 100 && x < b.maxX - 60 && z > b.minZ - 60 && z < b.maxZ + 100;
      };
      for (let r = 0; r + 1 < R; r++)
        for (let k = 0; k + 1 < C; k++) {
          const a = r * C + k;
          if (Math.max(heights[a], heights[a + 1], heights[a + C], heights[a + C + 1]) < 3) continue;
          if (inside(k, r) && inside(k + 1, r) && inside(k, r + 1) && inside(k + 1, r + 1)) continue;
          index.push(a, a + C, a + 1, a + 1, a + C, a + C + 1);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setIndex(index);
      g.computeVertexNormals();
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
      // (never quite gone into the haze: a hill fifteen kilometres off is still a shape against the sky)
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uDusk = LAND.uDusk;
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp; varying vec2 vHill;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = position.y; vHill = position.xz;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
varying float vUp; varying vec2 vHill;
uniform float uDusk;
${HILL_NOISE}`)
          .replace('#include <map_fragment>', `#include <map_fragment>
${HILL_PAINT}`)
          .replace('#include <fog_fragment>', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * (1.0 - vec3(0.66, 0.62, 0.5) * uDusk), min(smoothstep(fogNear, fogFar, vFogDepth), 0.82));');
      };
      m.customProgramCacheKey = () => 'bay-horizon';
      gone.push(m);
      const mesh = add(g, m, [0, 0]);
      if (mesh) mesh.receiveShadow = false;
    });

  let seen = -1;
  return {
    group,
    steps,
    update(camera, night, height, reach) {
      const cam = camera as THREE.PerspectiveCamera;
      uNight.value = night;
      uHeight.value = height / (2 * Math.tan(((cam.fov ?? 50) * Math.PI) / 360));
      uPixel.value = 0.5 / uHeight.value;
      if (seen !== standing.version) {
        seen = standing.version;
        for (const lot of lots) {
          const now = lot.keys.filter((k) => standing.chunks.has(k)).join();
          if (now === lot.seen) continue;
          lot.seen = now;
          lot.refresh(standing.chunks);
        }
      }
      for (const s of squares) s.mesh.visible = Math.hypot(s.x - camera.position.x, s.z - camera.position.z) - s.r < reach * s.far;
    },
    dispose() {
      live = false;
      steps.length = 0;
      for (const g of gone) g.dispose();
      group.clear();
    },
  };
}
