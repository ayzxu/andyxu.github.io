/* OutskirtsScene — draws the worlds beyond the campus, a chunk at a time.

   Like a block game's render distance: the chunks within reach of the camera
   are fetched (outskirts.ts), meshed a step a frame and added; the ones left
   behind are taken out, their meshes freed and their buildings and roads
   taken out of the world. The reach is the render distance, capped at
   MAX_REACH: nearer than the haze usually ends, so on a clear day chunks can
   be seen arriving at the edge of what's drawn.

   A chunk is a handful of meshes in a group placed at its corner: its
   ground (wearing a picture painted from its land cover and its colours
   from the air, cityGround.ts), its water, its roads and bridges, its
   buildings (each worked out from what it is and where it stands, city.ts;
   one mesh a material) and its trees (instanced). They're made and removed by hand, outside React: nothing
   here re-renders as you move. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { bridgeGeometry, groundAt, pathGeometry } from './world';
import { CITY_MATERIALS, cityGeometry, planChunk } from './city';
import { makeCityLook } from './cityLook';
import { landmarks } from './cityLandmarks';
import { groundTexture, mottlePatch, paintGround } from './cityGround';
import { PROPS, placeProps, propShapes } from './cityProps';
import { chunksNear, loadChunk, loadOutskirts, outskirts, setOutskirtsActive, subscribeOutskirts, unloadChunk, type Chunk } from './outskirts';
import { chunkTerrain, chunkTrees, chunkWater, coverTexture, trussGeometry, type CoverColours } from './outskirtsGeometry';
import { palettes } from './palettes';
import { barkColour, createGrass, isConifer, leafColour, patchPathMaterial, snowPatch, type GrassField } from './materials';
import { CORE } from './world';
import { COVER, chunkKeyAt } from './outskirts';
import type { Planned } from './city';
import { sim } from './sim';
import type { Lighting, Season } from './graphics';

/** Chunks are drawn out to the render distance, but no further than this (m) */
const MAX_REACH = 900;
/** A chunk stays this far past the reach before it's dropped, so walking
    along the edge of it doesn't load and unload the same ones (m) */
const KEEP = 260;
/** Chunk files asked for at once */
const FETCHES = 4;
/** The campus settles in first: the outskirts start this long after (ms) */
const START_AFTER = 1500;

/** What's drawn of a chunk, and what to free with it (its ground's picture
    and the material that wears it are its own) */
type Shown = { group: THREE.Group; geometries: THREE.BufferGeometry[]; own: { dispose(): void }[] };
/** A chunk's ground picture: on its way, in, or not to be had (null) */
type Picture = THREE.Texture | 'loading' | null;

/** Each drawn chunk's plan (what its buildings are, their drives), for the
    grass to keep off them; and a count that moves whenever the set changes */
const plans = new Map<string, Planned[]>();
const drawn = { version: 0 };

/** Blade colours, base and tip (the lawns' own greens, cityGround.ts) */
const BLADES: Record<Season, [string, string]> = {
  spring: ['#4f8434', '#9cc45a'],
  summer: ['#55803a', '#93b057'],
  autumn: ['#637536', '#a8a457'],
  winter: ['#5f6b45', '#9a9c80'],
};

/** The window the grass knows about: this many metres square round the
    camera, at a metre a pixel; the ground's height every 2 m across it */
const WINDOW = 128;
const GRID = 2;
const ahead = new THREE.Vector3();

/** Grass on the city's lawns: the campus's own blades (materials.ts), told
    where they may grow by a small picture that follows the camera. It's
    painted from the land cover, and then everything that isn't lawn is
    blacked out of it: buildings, streets and their pavements, drives,
    pitches, pools, car parks. */
function CityGrass({ count, still, season }: { count: number; still: boolean; season: Season }) {
  const made = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = WINDOW;
    const mask = new THREE.CanvasTexture(canvas);
    mask.flipY = false;
    mask.generateMipmaps = false;
    mask.minFilter = mask.magFilter = THREE.LinearFilter;
    const n = WINDOW / GRID + 1;
    const data = new Float32Array(n * n);
    const heights = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.FloatType);
    heights.magFilter = heights.minFilter = THREE.NearestFilter;
    heights.needsUpdate = true;
    const field: GrassField = { mask, maskOrigin: new THREE.Vector2(1e9, 1e9), maskSize: new THREE.Vector2(WINDOW, WINDOW), heights, gridOrigin: new THREE.Vector2(1e9, 1e9), gridCell: GRID, gridSize: new THREE.Vector2(n, n) };
    const grass = createGrass(count, { base: new THREE.Color(BLADES[season][0]), tip: new THREE.Color(BLADES[season][1]) }, field);
    return { canvas, data, field, grass, n };
  }, [count, season]);
  useEffect(
    () => () => {
      made.grass.dispose();
      made.field.mask.dispose();
      made.field.heights.dispose();
    },
    [made],
  );
  const state = useRef({ version: -1, any: false });

  const repaint = (cx: number, cz: number) => {
    const { canvas, data, field, n } = made;
    // (snapped to the land cover's own 8 m, so its cells fall on whole pixels)
    const x0 = Math.round((cx - WINDOW / 2) / 8) * 8;
    const z0 = Math.round((cz - WINDOW / 2) / 8) * 8;
    const c = canvas.getContext('2d')!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#000';
    c.fillRect(0, 0, WINDOW, WINDOW);
    const near = new Set<Chunk>();
    let any = false;
    c.fillStyle = '#fff';
    for (let j = 0; j < WINDOW / 4; j++)
      for (let i = 0; i < WINDOW / 4; i++) {
        const x = x0 + i * 4 + 2;
        const z = z0 + j * 4 + 2;
        const key = chunkKeyAt(x, z);
        const chunk = key ? outskirts.chunks.get(key) : undefined;
        if (!chunk || !plans.has(chunk.key)) continue;
        near.add(chunk);
        const step = chunk.size / chunk.n;
        const kind = chunk.cover[Math.min(chunk.n - 1, Math.floor((z - chunk.z0) / step)) * chunk.n + Math.min(chunk.n - 1, Math.floor((x - chunk.x0) / step))];
        if (kind !== COVER.grass && kind !== COVER.canopy) continue;
        c.fillRect(i * 4, j * 4, 4, 4);
        any = true;
      }
    c.setTransform(1, 0, 0, 1, -x0, -z0);
    c.lineJoin = c.lineCap = 'round';
    const trace = (ring: [number, number][]) => {
      c.beginPath();
      ring.forEach(([x, z], i) => (i ? c.lineTo(x, z) : c.moveTo(x, z)));
      c.closePath();
    };
    for (const chunk of near) {
      const plan = plans.get(chunk.key)!;
      // a garden round every house, as the ground's own picture has it
      c.strokeStyle = c.fillStyle = '#fff';
      c.lineWidth = 11;
      for (const p of plan) {
        if (p.kind !== 'home') continue;
        trace(p.b.ring);
        c.stroke();
        any = true;
      }
    }
    c.strokeStyle = c.fillStyle = '#000';
    for (const chunk of near) {
      for (const f of chunk.features) {
        if (f.kind === 'park' || f.kind === 'school') continue;
        trace(f.ring);
        c.fill();
        c.lineWidth = f.kind === 'track' ? 10.5 : 1.2;
        c.stroke();
      }
      for (const s of chunk.strips) {
        if (s.bridge) continue;
        c.lineWidth = s.road ? s.half * 2 + (s.half >= 2.6 && s.half <= 7.5 ? 4.2 : 0.8) : s.half * 2 + 0.6;
        c.beginPath();
        c.moveTo(s.ax, s.az);
        c.lineTo(s.bx, s.bz);
        c.stroke();
      }
      for (const p of plans.get(chunk.key)!) {
        if (p.drive) {
          trace(p.drive);
          c.fill();
        }
        trace(p.b.ring);
        c.fill();
        c.lineWidth = 0.9;
        c.stroke();
      }
    }
    field.mask.needsUpdate = true;
    field.maskOrigin.set(x0, z0);
    if (any) {
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data[j * n + i] = groundAt(x0 + i * GRID, z0 + j * GRID);
      field.heights.needsUpdate = true;
      field.gridOrigin.set(x0, z0);
    }
    state.current.any = any;
  };

  useFrame(({ camera }) => {
    const { field, grass } = made;
    camera.getWorldDirection(ahead);
    ahead.y = 0;
    ahead.normalize();
    const cx = camera.position.x + ahead.x * 9;
    const cz = camera.position.z + ahead.z * 9;
    // well inside the campus there's none of the city's lawn to grow
    const deep = cx > CORE.minX + 70 && cx < CORE.maxX - 70 && cz > CORE.minZ + 70 && cz < CORE.maxZ - 70;
    const s = state.current;
    if (!deep && (s.version !== drawn.version || Math.abs(cx - (field.maskOrigin.x + WINDOW / 2)) > 22 || Math.abs(cz - (field.maskOrigin.y + WINDOW / 2)) > 22)) {
      s.version = drawn.version;
      repaint(cx, cz);
    }
    grass.mesh.visible = !deep && s.any && camera.position.y - groundAt(camera.position.x, camera.position.z) < 60;
    if (grass.mesh.visible) grass.update(still ? 0 : sim.time, cx, cz);
  });
  return <primitive object={made.grass.mesh} />;
}

export function Outskirts({
  modern,
  light,
  reach,
  season,
  detail = false,
  grass = 0,
  still = false,
}: {
  modern: boolean;
  light: React.RefObject<Lighting>;
  /** the render distance (m) */
  reach: number;
  season: Season;
  detail?: boolean;
  /** blades of grass to grow on the city's lawns (0 for none) */
  grass?: number;
  /** nothing sways */
  still?: boolean;
}) {
  const { gl, camera } = useThree();
  const root = useRef<THREE.Group>(null);

  const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const materials = useMemo(() => {
    const pal = palettes(modern);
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
      paths,
      water: new THREE.MeshStandardMaterial({ color: modern ? '#3f6f8c' : '#7a7a7a', roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.9 }),
      concrete: new THREE.MeshStandardMaterial({ color: pal.concrete, roughness: 0.85 }),
      steel: new THREE.MeshStandardMaterial({ color: modern ? '#3d4651' : '#3a3a3a', roughness: 0.6, metalness: 0.5 }),
      trunk: new THREE.MeshStandardMaterial({ roughness: 1 }),
      // cars, lamps, goals and the rest (cityProps.ts): each in its own colours
      props: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 }),
      crown,
      // the buildings' own walls, windows and roofs (cityLook.ts)
      city: makeCityLook(aniso, modern, detail),
    };
  }, [modern, aniso, detail, season]);

  // one tree's shapes, shared by every chunk's instances
  const shapes = useMemo(() => {
    const trunk = new THREE.CylinderGeometry(0.16, 0.26, 3.4, 5);
    trunk.translate(0, 1.7, 0);
    const leafy = new THREE.IcosahedronGeometry(2.5, 0);
    leafy.scale(1, 1.15, 1);
    leafy.translate(0, 5.2, 0);
    const conifer = new THREE.ConeGeometry(1.9, 6.4, 6);
    conifer.translate(0, 5.4, 0);
    return { trunk, leafy, conifer, ...propShapes() };
  }, []);
  useEffect(() => () => Object.values(shapes).forEach((g) => g.dispose()), [shapes]);
  const loader = useMemo(() => new THREE.TextureLoader(), []);

  const shown = useRef(new Map<string, Shown>());
  const pictures = useRef(new Map<string, Picture>());
  const state = useRef({ ready: false, fetching: 0, clock: 0, want: [] as string[], keep: new Set<string>() });
  /** meshing still to do, a step a frame */
  const todo = useRef<(() => void)[]>([]);

  /** Take what's drawn of a chunk out (its data stays in the world) */
  const hide = (key: string) => {
    const s = shown.current.get(key);
    const p = pictures.current.get(key);
    if (plans.delete(key)) drawn.version++;
    pictures.current.delete(key);
    if (!s) {
      // (its picture had come, with nothing made to wear it yet)
      if (p && p !== 'loading') p.dispose();
      return;
    }
    root.current?.remove(s.group);
    // (an instanced mesh keeps a colour buffer of its own)
    s.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    for (const g of s.geometries) g.dispose();
    for (const o of s.own) o.dispose();
    shown.current.delete(key);
  };

  // a new look: every chunk is drawn again in it
  useEffect(() => {
    const live = shown.current;
    const waiting = pictures.current;
    return () => {
      todo.current = [];
      for (const key of new Set([...live.keys(), ...waiting.keys()])) hide(key);
      const { city, colours: _colours, pathPalette: _palette, ...rest } = materials;
      city.dispose();
      for (const m of Object.values(rest)) m.dispose();
    };
  }, [materials]);

  useEffect(() => {
    let live = true;
    // the world reaches past the campus while this scene is up
    setOutskirtsActive(true);
    // (they may be in already, or come in sooner than this asks: a link that
    // opens on one of them fetches them at once, and then there's no waiting)
    const arrived = () => {
      if (live && outskirts.worlds.length) state.current.ready = true;
    };
    arrived();
    const off = subscribeOutskirts(arrived);
    const t = window.setTimeout(() => void loadOutskirts().then(arrived), START_AFTER);
    return () => {
      live = false;
      off();
      window.clearTimeout(t);
      setOutskirtsActive(false);
      // (and everything it fetched goes with it)
      for (const key of [...outskirts.chunks.keys()]) unloadChunk(key);
    };
  }, []);

  /** A chunk's meshes, as steps to take one a frame (meshing a chunk whole
      would drop a frame or two): each adds to `into`, which is in the scene
      from the first */
  const build = (chunk: Chunk, into: Shown, seen: THREE.Texture | null): (() => void)[] => {
    const { group, geometries } = into;
    const origin: [number, number] = [chunk.x0, chunk.z0];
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
    // what each building is and which way it faces (city.ts): its walls
    // are made from this, and its drive is painted on the ground
    const west = !!chunk.world.def.west;
    const plan = planChunk(chunk.buildings, chunk.strips, west);
    plans.set(chunk.key, plan);
    drawn.version++;
    // the ground wears a picture of its own, in a material of its own:
    // painted from the land cover and the aerial colours (cityGround.ts),
    // or in the 1-bit look the land cover alone, a block a cell
    let picture: THREE.Texture;
    if (modern) {
      picture = groundTexture(paintGround(chunk, plan, (seen?.image as CanvasImageSource | undefined) ?? null, detail ? 512 : 256), aniso);
      seen?.dispose();
    } else picture = seen ?? coverTexture(chunk, materials.colours);
    const ground = new THREE.MeshStandardMaterial({ map: picture, roughness: 1 });
    if (modern) mottlePatch(ground, 'city-ground');
    snowPatch(ground, modern ? 'city-ground-snow' : 'outskirts-ground-snow');
    into.own.push(ground, picture);
    return [
      () => {
        add(chunkTerrain(chunk), ground, false);
        add(chunkWater(chunk), materials.water, false, false);
      },
      () => {
        if (!chunk.strips.length) return;
        add(pathGeometry(materials.pathPalette, chunk.strips, origin), materials.paths, false);
        if (chunk.strips.some((s) => s.bridge)) add(bridgeGeometry(chunk.strips, origin), materials.concrete, true);
        add(trussGeometry(chunk.trusses, origin), materials.steel, true);
      },
      () => {
        if (!chunk.buildings.length && !chunk.features.length) return;
        // each worked out from what it is and where it stands (city.ts);
        // the 1-bit look keeps to greys, which dither cleanly
        const mine = (x: number, z: number) => x >= chunk.x0 && x < chunk.x0 + chunk.size && z >= chunk.z0 && z < chunk.z0 + chunk.size;
        const meshes = cityGeometry(plan, origin, west, !modern, landmarks(chunk.features, mine, west));
        for (const m of CITY_MATERIALS) add(meshes[m] ?? null, materials.city.materials[m], true);
      },
      () => {
        // what stands about: cars, lamps, shrubs, goals… and the streets' own trees
        const standing = placeProps(chunk, plan, west);
        const trees = [...chunkTrees(chunk), ...standing.trees.map((t) => ({ x: t.x - chunk.x0, z: t.z - chunk.z0, y: groundAt(t.x, t.z), scale: t.scale, id: t.id }))];
        {
          const matrix = new THREE.Matrix4();
          const turn = new THREE.Quaternion();
          const up = new THREE.Vector3(0, 1, 0);
          const at = new THREE.Vector3();
          const size = new THREE.Vector3();
          const colour = new THREE.Color();
          for (const kind of PROPS) {
            const list = standing.props[kind];
            if (!list.length) continue;
            const mesh = new THREE.InstancedMesh(shapes[kind], materials.props, list.length);
            list.forEach((p, i) => {
              matrix.compose(at.set(p.x - chunk.x0, groundAt(p.x, p.z), p.z - chunk.z0), turn.setFromAxisAngle(up, p.yaw), size.setScalar(p.scale));
              mesh.setMatrixAt(i, matrix);
              mesh.setColorAt(i, colour.set(modern ? p.colour : '#ffffff'));
            });
            mesh.castShadow = kind === 'car' || kind === 'palm' || kind === 'shrub';
            mesh.receiveShadow = true;
            mesh.matrixAutoUpdate = false;
            mesh.computeBoundingSphere();
            group.add(mesh);
          }
        }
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
      s.keep = new Set(chunksNear(x, z, far + KEEP));
      // left behind: what's drawn of it, and then the chunk itself
      for (const key of [...outskirts.chunks.keys()]) {
        if (s.keep.has(key)) continue;
        hide(key);
        unloadChunk(key);
      }
    }
    // one step of meshing a frame; then, nearest first, ask for the files
    // still missing and start on a chunk that's in
    const step = todo.current.shift();
    if (step) step();
    for (const key of s.want) {
      if (shown.current.has(key)) continue;
      const chunk = outskirts.chunks.get(key);
      if (!chunk) {
        if (s.fetching < FETCHES) {
          s.fetching++;
          void loadChunk(key).finally(() => s.fetching--);
        }
        continue;
      }
      // its ground's picture first: the real colours where the world has
      // them (and this look uses them), the land cover's otherwise
      let picture = pictures.current.get(key);
      if (picture === undefined) {
        if (chunk.ground && modern) {
          pictures.current.set(key, 'loading');
          loader.load(
            chunk.ground,
            (t) => {
              // (let go while it was on its way)
              if (pictures.current.get(key) !== 'loading') return t.dispose();
              pictures.current.set(key, t);
            },
            undefined,
            () => pictures.current.get(key) === 'loading' && pictures.current.set(key, null),
          );
          continue;
        }
        picture = null;
      }
      if (picture === 'loading') continue;
      if (todo.current.length) continue;
      const made: Shown = { group: new THREE.Group(), geometries: [], own: [] };
      // placed at its own corner; everything in it is measured from there
      made.group.position.set(chunk.x0, 0, chunk.z0);
      made.group.updateMatrix();
      made.group.matrixAutoUpdate = false;
      root.current.add(made.group);
      shown.current.set(key, made);
      pictures.current.set(key, null);
      // (a chunk hidden before it's finished leaves its last steps to do nothing visible)
      todo.current.push(...build(chunk, made, picture).map((work) => () => shown.current.get(key) === made && work()));
    }
    materials.city.night(light.current?.night ?? 0);
  });

  return (
    <>
      <group ref={root} />
      {modern && grass > 0 && season !== 'winter' && <CityGrass count={grass} still={still} season={season} />}
    </>
  );
}
