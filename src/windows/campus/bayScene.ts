/* bayScene — draws San Francisco's chunks for OutskirtsScene: its buildings
   (bayCity.ts), its streets (bayStreets.ts) and what stands along them
   (bayProps.ts), in one of two ways: near, with everything on it, and far,
   the same city with its trim left off and its cars as blocks.

   Both are made a slice at a time, a slice a frame, and a chunk that's
   changing over keeps the old one up until the new one's whole. */

import * as THREE from 'three';
import { makeBayLook, type BayLook } from './bayLook';
import { newSheets, raise, type BayCtx } from './bayCity';
import { crosswalks, pavements, streetsOf, tracks, turntables } from './bayStreets';
import { BAY_PROPS, bayShapes, laid, palmHere, standing, type BayProp, type Stand } from './bayProps';
import { bayIcons } from './bayIcons';
import { signMesh } from './bayShops';
import { lampMaterial, poolMaterial, streetLights } from './bayLamps';
import { onChunk, type Chunk } from './outskirts';
import type { Planned } from './city';
import type { V2 } from './bayMesh';
import { chunkTrees, type TreeSpot } from './outskirtsGeometry';

/** Chunks whose middle is nearer than the first are drawn in full; one that
    is goes back past the second (m) */
export const BAY_FULL = { detail: [330, 420], plain: [210, 290] } as const;
/** Buildings to a slice of work */
const SLICE = { near: 26, far: 90 };

export type BayKit = {
  /** the high tier: names are lettered finer */
  detail: boolean;
  look: BayLook;
  shapes: Record<BayProp, THREE.BufferGeometry>;
  props: THREE.MeshStandardMaterial;
  wires: THREE.LineBasicMaterial;
  /** its lamps' light: the glow, and what falls on the road */
  glow: THREE.Material;
  pool: THREE.Material;
  dispose(): void;
};

export function makeBay(aniso: number, modern: boolean, detail: boolean): BayKit {
  const look = makeBayLook(aniso, modern, detail);
  const shapes = bayShapes();
  const props = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.12, envMapIntensity: 1.6 });
  // (one's own colour goes on what's white in its shape, its paint, and leaves its glass, lamps and tyres be)
  props.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', PAINTED);
  };
  const wires = new THREE.LineBasicMaterial({ color: '#23262a', transparent: true, opacity: 0.55, depthWrite: false });
  const [glow, pool] = [lampMaterial(), poolMaterial()];
  return {
    detail,
    look,
    shapes,
    props,
    wires,
    glow,
    pool,
    dispose() {
      look.dispose();
      for (const g of Object.values(shapes)) g.dispose();
      props.dispose();
      wires.dispose();
      glow.dispose();
      pool.dispose();
    },
  };
}

const PAINTED = /* glsl */ `
  vColor = vec4(1.0);
  vColor.rgb *= color.rgb;
  #ifdef USE_INSTANCING_COLOR
    vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, step(0.99, min(color.r, min(color.g, color.b))));
  #endif
`;

/** What's up of a chunk's city, one way or the other */
export type BayShown = { near: boolean; group: THREE.Group; dispose(): void };

const CARS = new Set<BayProp>(['sedan', 'hatch', 'suv', 'van']);
/** What's still worth drawing a few streets off */
const FAR = new Set<BayProp>(['sedan', 'hatch', 'suv', 'van', 'lamp', 'gold', 'dragon', 'pole']);
const CAST = new Set<BayProp>(['sedan', 'hatch', 'suv', 'van', 'block', 'shelter', 'table', 'planter', 'gold', 'dragon']);

/** The work of making a chunk's city, a slice at a time; the last slice
    hands over what was made */
export function buildBay(kit: BayKit, chunk: Chunk, plan: Planned[], near: boolean, mono: boolean, roofs: () => THREE.Material | null, done: (made: BayShown) => void): (() => void)[] {
  const S = newSheets([chunk.x0, chunk.z0], mono);
  const cuts: V2[] = [];
  const ctx: BayCtx = { S, near, tile: roofs() ? chunk.aerial : null, cuts };
  const own = bayIcons();
  const steps: (() => void)[] = [];
  const size = near ? SLICE.near : SLICE.far;
  for (let k = 0; k < plan.length; k += size) steps.push(() => plan.slice(k, k + size).forEach((p) => raise(ctx, p, own)));
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  const geometries: THREE.BufferGeometry[] = [];
  const lit: { dispose(): void }[] = [];
  const add = (g: THREE.BufferGeometry | null, material: THREE.Material, cast: boolean) => {
    if (!g) return;
    geometries.push(g);
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  };
  steps.push(() => {
    const streets = streetsOf(chunk);
    pavements(S, chunk, streets, near);
    crosswalks(S, chunk, streets);
    tracks(S, chunk);
    turntables(S, chunk);
    own.about(ctx, chunk);
    const trunks = near ? chunkTrees(chunk).map((t) => ({ x: t.x + chunk.x0, z: t.z + chunk.z0 })) : [];
    const { stands, wires } = standing(chunk, plan, streets, cuts, chunk.world.def.dx, chunk.world.def.dz, trunks);
    if (near) laid.set(chunk.key, { table: stands.table, shelter: stands.shelter, signal: stands.signal, all: [...Object.values(stands).flat(), ...trunks] });
    const { look, shapes, props } = kit;
    if (!near) {
      // (all the cars there are, as one lot of blocks)
      const cars: Stand[] = [];
      for (const k of CARS) {
        cars.push(...stands[k]);
        stands[k] = [];
      }
      stands.block = cars;
    }
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const at = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const colour = new THREE.Color();
    for (const kind of BAY_PROPS) {
      const list = stands[kind];
      if (!list.length || (!near && kind !== 'block' && !FAR.has(kind))) continue;
      const mesh = new THREE.InstancedMesh(shapes[kind], props, list.length);
      list.forEach((p, i) => {
        matrix.compose(at.set(p.x - chunk.x0, p.y, p.z - chunk.z0), turn.setFromEuler(euler.set(0, p.yaw, p.tip ?? 0, 'YXZ')), scale.setScalar(p.scale));
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, colour.set(mono ? '#ffffff' : p.colour));
      });
      mesh.castShadow = near && CAST.has(kind);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    const lights = mono ? null : streetLights(stands, [chunk.x0, chunk.z0], kit.glow, kit.pool);
    if (lights) {
      group.add(...lights.things);
      lit.push(...lights.own);
    }
    if (near && wires.length) {
      const g = new THREE.BufferGeometry();
      const pos = new Float32Array(wires.length);
      for (let i = 0; i < wires.length; i += 3) {
        pos[i] = wires[i] - chunk.x0;
        pos[i + 1] = wires[i + 1];
        pos[i + 2] = wires[i + 2] - chunk.z0;
      }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geometries.push(g);
      const lines = new THREE.LineSegments(g, kit.wires);
      lines.matrixAutoUpdate = false;
      group.add(lines);
    }
    add(S.walls.geometry(), look.walls, true);
    add(S.kit.geometry(), look.kit, false);
  });
  steps.push(() => {
    const { look, detail } = kit;
    add(S.iron.geometry(), look.iron, near);
    add(S.marks.geometry(), look.marks, false);
    const boards = near ? signMesh(S.signs, [chunk.x0, chunk.z0], detail, mono, look.aniso) : null;
    if (boards) {
      const material = look.signs(boards.texture);
      add(boards.geometry, material, false);
      lit.push(boards.texture, material);
    }
    const roof = roofs();
    if (roof) add(S.roof.geometry(), roof, true);
    done({
      near,
      group,
      dispose() {
        if (near) laid.delete(chunk.key);
        group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
        for (const g of [...geometries, ...lit]) g.dispose();
      },
    });
  });
  // (its own ground answers for its edges, whatever's in next door)
  return steps.map((work) => () => onChunk(chunk, work));
}

/* --- Its trees ---------------------------------------------------------------------------------- */

/** This city's trees are green the year round, and mostly dark: ficus and
    myoporum down the streets, cypress, pine and blue gum in the parks; a
    plum here and there that flowers in February and is purple all summer,
    and a red-flowering gum */
export type BayTree = 'leafy' | 'conifer' | 'palm';
const STREET = ['#3f5f34', '#4a6b38', '#456238', '#55753f', '#3a5a36', '#5d7b45'];
const GUM = ['#5c7358', '#667a5c', '#54694f', '#6d8063'];
const NEEDLE = ['#2f4a33', '#35523a', '#2c4430', '#3b573a'];
const PLUM = ['#5a3040', '#6a3a48'];
const BLOSSOM = ['#eac3cf', '#f1d3da'];

const kinds = (id: number, k: number) => (Math.imul(id ^ (k * 7919), 2654435761) >>> 0) / 4294967296;

export function bayTree(t: TreeSpot, x: number, z: number): BayTree {
  if (palmHere(x, z)) return 'palm';
  const tall = t.scale * 8;
  // (tall and narrow, or tall in a stand: cypress and pine)
  return !t.street && tall > 10 && kinds(t.id, 1) < 0.5 ? 'conifer' : 'leafy';
}

export function bayLeaf(t: TreeSpot, kind: BayTree, spring: boolean): string {
  const pick = (list: string[]) => list[Math.floor(kinds(t.id, 3) * list.length)];
  if (kind === 'conifer') return pick(NEEDLE);
  const tall = t.scale * 8;
  if (tall > 13 && !t.street) return pick(GUM);
  const r = kinds(t.id, 2);
  if (tall < 8 && r < 0.07) return pick(spring ? BLOSSOM : PLUM);
  if (tall < 9 && r > 0.975) return '#b0432f';
  return pick(STREET);
}
