/* OutskirtsScene — draws the world beyond the campus, a chunk at a time.

   Like a block game's render distance: the chunks within reach of the camera
   are fetched (outskirts.ts), meshed a step a frame and added; the ones left
   behind are taken out and their meshes freed. The reach is the render
   distance, capped at MAX_REACH: nearer than the haze usually ends, so on a
   clear day chunks can be seen arriving at the edge of what's drawn.

   A chunk is a handful of meshes: its ground, its water, its roads and
   bridges, its buildings (one mesh a style, in the campus's own facades) and
   its trees (instanced). They're made and removed by hand, outside React:
   nothing here re-renders as you move. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { STYLES, bridgeGeometry, buildingGeometry, pathGeometry } from './world';
import { chunksNear, loadChunk, loadOutskirts, outskirts, setOutskirtsActive, type Chunk } from './outskirts';
import { chunkTerrain, chunkTrees, chunkWater, trussGeometry, type CoverColours } from './outskirtsGeometry';
import { disposeBuildingMaterials, makeBuildingMaterials } from './buildingMaterials';
import { palettes } from './palettes';
import { barkColour, isConifer, leafColour, patchPathMaterial, snowPatch } from './materials';
import type { Lighting, Season } from './graphics';

/** Chunks are drawn out to the render distance, but no further than this (m) */
const MAX_REACH = 900;
/** A chunk stays this far past the reach before it's dropped, so walking
    along the edge of it doesn't load and unload the same ones (m) */
const KEEP = 260;
/** Chunk files asked for at once */
const FETCHES = 3;
/** The campus settles in first: the outskirts start this long after (ms) */
const START_AFTER = 1500;

type Shown = { group: THREE.Group; geometries: THREE.BufferGeometry[] };

export function Outskirts({
  modern,
  light,
  reach,
  season,
  detail = false,
}: {
  modern: boolean;
  light: React.RefObject<Lighting>;
  /** the render distance (m) */
  reach: number;
  season: Season;
  detail?: boolean;
}) {
  const { gl, camera } = useThree();
  const root = useRef<THREE.Group>(null);

  const materials = useMemo(() => {
    const pal = palettes(modern);
    const ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    snowPatch(ground, 'outskirts-ground-snow');
    const paths = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    if (modern) patchPathMaterial(paths);
    // (in winter the broadleaves' crowns thin to twigs, as the campus's do)
    const crown = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true, side: THREE.DoubleSide });
    snowPatch(crown, `outskirts-crown-snow-${season}`, { value: season === 'winter' ? 1 : 0 });
    const colours: CoverColours = {
      built: pal.ground.pavement,
      grass: pal.ground.lawn,
      wood: pal.ground.woods,
      parking: pal.lots.parking,
      bed: new THREE.Color(modern ? '#33413f' : '#3c3c3c'),
    };
    return {
      colours,
      pathPalette: pal.paths,
      ground,
      paths,
      water: new THREE.MeshStandardMaterial({ color: modern ? '#3f6f8c' : '#7a7a7a', roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.9 }),
      concrete: new THREE.MeshStandardMaterial({ color: pal.concrete, roughness: 0.85 }),
      steel: new THREE.MeshStandardMaterial({ color: modern ? '#3d4651' : '#3a3a3a', roughness: 0.6, metalness: 0.5 }),
      trunk: new THREE.MeshStandardMaterial({ roughness: 1 }),
      crown,
      buildings: makeBuildingMaterials(Math.min(8, gl.capabilities.getMaxAnisotropy()), modern, detail),
    };
  }, [modern, gl, detail, season]);

  // one tree's shapes, shared by every chunk's instances
  const shapes = useMemo(() => {
    const trunk = new THREE.CylinderGeometry(0.16, 0.26, 3.4, 5);
    trunk.translate(0, 1.7, 0);
    const leafy = new THREE.IcosahedronGeometry(2.5, 0);
    leafy.scale(1, 1.15, 1);
    leafy.translate(0, 5.2, 0);
    const conifer = new THREE.ConeGeometry(1.9, 6.4, 6);
    conifer.translate(0, 5.4, 0);
    return { trunk, leafy, conifer };
  }, []);
  useEffect(() => () => Object.values(shapes).forEach((g) => g.dispose()), [shapes]);

  const shown = useRef(new Map<string, Shown>());
  const state = useRef({ ready: false, fetching: 0, clock: 0, want: [] as string[] });
  /** meshing still to do, a step a frame */
  const todo = useRef<(() => void)[]>([]);

  const drop = (key: string) => {
    const s = shown.current.get(key);
    if (!s) return;
    root.current?.remove(s.group);
    // (an instanced mesh keeps a colour buffer of its own)
    s.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    for (const g of s.geometries) g.dispose();
    shown.current.delete(key);
  };

  // a new look: every chunk is made again in it
  useEffect(() => {
    const live = shown.current;
    return () => {
      todo.current = [];
      for (const key of [...live.keys()]) drop(key);
      const { buildings, colours: _colours, pathPalette: _palette, ...rest } = materials;
      disposeBuildingMaterials(buildings);
      for (const m of Object.values(rest)) m.dispose();
    };
  }, [materials]);

  useEffect(() => {
    let live = true;
    // the world reaches past the campus while this scene is up
    setOutskirtsActive(true);
    const t = window.setTimeout(() => {
      void loadOutskirts().then((m) => {
        if (live && m) state.current.ready = true;
      });
    }, START_AFTER);
    return () => {
      live = false;
      window.clearTimeout(t);
      setOutskirtsActive(false);
    };
  }, []);

  /** A chunk's meshes, as steps to take one a frame (meshing a chunk whole
      would drop a frame or two): each adds to `shown`, which is in the scene
      from the first */
  const build = (chunk: Chunk, into: Shown): (() => void)[] => {
    const m = outskirts.manifest!;
    const { group, geometries } = into;
    const add = (g: THREE.BufferGeometry | null, material: THREE.Material, cast: boolean, receive = true) => {
      if (!g) return;
      if (!g.getAttribute('position')?.count) return g.dispose();
      geometries.push(g);
      const mesh = new THREE.Mesh(g, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      // (nothing out here moves: no matrices to work out again every frame)
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    };
    return [
      () => {
        add(chunkTerrain(chunk, m.bounds, materials.colours), materials.ground, false);
        add(chunkWater(chunk), materials.water, false, false);
      },
      () => {
        if (!chunk.strips.length) return;
        add(pathGeometry(materials.pathPalette, chunk.strips), materials.paths, false);
        if (chunk.strips.some((s) => s.bridge)) add(bridgeGeometry(chunk.strips), materials.concrete, true);
        add(trussGeometry(chunk.trusses), materials.steel, true);
      },
      () => {
        if (!chunk.buildings.length) return;
        const meshes = buildingGeometry(chunk.buildings);
        for (const s of STYLES) {
          add(meshes[s].walls, materials.buildings[s].walls, true);
          add(meshes[s].roofs, materials.buildings[s].roofs, true);
          add(meshes[s].tiles, materials.buildings[s].tiles, true);
        }
      },
      () => {
        const trees = chunkTrees(chunk);
        if (!trees.length) return;
        const matrix = new THREE.Matrix4();
        const size = new THREE.Vector3();
        const colour = new THREE.Color();
        const place = (list: typeof trees, shape: THREE.BufferGeometry, material: THREE.Material, tint: (kind: number) => string) => {
          if (!list.length) return;
          const mesh = new THREE.InstancedMesh(shape, material, list.length);
          list.forEach((t, i) => {
            matrix.makeRotationY((t.id % 628) / 100).scale(size.setScalar(t.scale)).setPosition(t.x, t.y - 0.2, t.z);
            mesh.setMatrixAt(i, matrix);
            mesh.setColorAt(i, colour.set(tint(t.id % 1000)));
          });
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.matrixAutoUpdate = false;
          // (so the whole stand is culled when it's out of view)
          mesh.computeBoundingSphere();
          group.add(mesh);
        };
        const conifer = (t: (typeof trees)[number]) => isConifer(t.id % 1000);
        place(trees, shapes.trunk, materials.trunk, (k) => barkColour(k, modern));
        place(trees.filter((t) => !conifer(t)), shapes.leafy, materials.crown, (k) => leafColour(k, modern, season));
        place(trees.filter(conifer), shapes.conifer, materials.crown, (k) => leafColour(k, modern, season));
      },
    ];
  };

  useFrame((_, delta) => {
    const s = state.current;
    if (!s.ready || !root.current) return;
    const far = Math.min(reach, MAX_REACH);
    const { x, z } = camera.position;
    s.clock -= delta;
    if (s.clock <= 0) {
      s.clock = 0.25;
      s.want = chunksNear(x, z, far);
      const keep = new Set(chunksNear(x, z, far + KEEP));
      for (const key of [...shown.current.keys()]) if (!keep.has(key)) drop(key);
    }
    // one step of meshing a frame; then, nearest first, ask for the files
    // still missing and start on a chunk that's in
    const step = todo.current.shift();
    if (step) step();
    for (const key of s.want) {
      if (shown.current.has(key)) continue;
      const chunk = outskirts.chunks.get(key);
      if (chunk) {
        if (todo.current.length) continue;
        const made: Shown = { group: new THREE.Group(), geometries: [] };
        made.group.matrixAutoUpdate = false;
        root.current.add(made.group);
        shown.current.set(key, made);
        // (a chunk dropped before it's finished leaves its last steps to do nothing visible)
        todo.current.push(...build(chunk, made).map((work) => () => shown.current.get(key) === made && work()));
      } else if (s.fetching < FETCHES) {
        s.fetching++;
        void loadChunk(key).finally(() => s.fetching--);
      }
    }
    if (modern) {
      const night = light.current?.night ?? 0;
      for (const m of Object.values(materials.buildings)) m.walls.emissiveIntensity = night * 2.2;
    }
  });

  return <group ref={root} />;
}
