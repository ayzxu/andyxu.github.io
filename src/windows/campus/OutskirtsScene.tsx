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
import { FarLand } from './FarLand';
import { LAND, landPatch } from './landPatch';
import { concretePatch, groundTexture, mottlePatch, paintGround, photoPatch, roadPhotoPatch, roofPhotoPatch, waterPatch } from './cityGround';
import { PROPS, placeProps, propShapes } from './cityProps';
import { groundDrawn, chunksNear, loadChunk, onChunk, loadOutskirts, outskirts, setOutskirtsActive, subscribeOutskirts, unloadChunk, type Chunk, type World } from './outskirts';
import { chunkTerrain, chunkTrees, chunkWater, coverTexture, trussGeometry, type CoverColours, type TreeSpot } from './outskirtsGeometry';
import { CROWN_SHAPES, TREE_DETAIL, barkPatch, coniferCrown, foliagePatch, leafyCrown, trunkGeometry } from './trees';
import { palettes } from './palettes';
import { BAY_FULL, bayLeaf, bayTree, buildBay, makeBay, type BayKit, type BayShown } from './bayScene';
import { drawn as bayStrips } from './bayStreets';
import { makeBayFar, standing, type BayFar } from './bayFar';
import { hazeTurned } from './bayAir';
import { BEACH_EAST, beachSand, makeSea, riverMaterial, type BaySea } from './baySea';
import { makeBayLife, type BayLife } from './bayLife';
import { barkColour, createGrass, isConifer, leafColour, patchPathMaterial, SNOW, snowPatch, type GrassField } from './materials';
import { CORE } from './world';
import { COVER, chunkKeyAt } from './outskirts';
import type { Planned } from './city';
import { sim } from './sim';
import type { Lighting, Season, WaterSetting } from './graphics';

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
type Shown = {
  group: THREE.Group;
  geometries: THREE.BufferGeometry[];
  own: { dispose(): void }[];
  /** its trees: where they stand, whether they're drawn in full, and their meshes */
  trees?: { spots: TreeSpot[]; full: boolean; meshes: THREE.InstancedMesh[]; bay: boolean };
  /** San Francisco's buildings and streets (bayScene.ts): what's up, the way it's going over to, and how to make either */
  bay?: { shown: BayShown | null; making: boolean; make: (near: boolean) => (() => void)[] };
};
/** Trees are drawn in full (the campus's own crowns and trunks, trees.ts)
    in chunks whose middle is this near, and as a ball on a stick beyond (m);
    the second number is where a chunk drawn in full goes back */
const TREES_FULL = [300, 380];
/** A chunk's ground picture: on its way, in, or not to be had (null) */
type Picture = THREE.Texture | 'loading' | null;
/** An aerial tile (the ground from the air, shared by the chunks that lie
    in it): its picture, the material roofs wear it in, and how many chunks
    are drawn with it */
type Tile = { state: 'loading' | 'in' | 'failed'; texture: THREE.Texture | null; roofs: THREE.MeshStandardMaterial | null; roads: THREE.MeshStandardMaterial | null; refs: number; idle: number };
/** Past the chunks, the ground alone is drawn from the air this far out
    (m): the same aerial tiles, laid over the coarse ground, with nothing
    standing on them. Beyond that it's the one picture of the whole world. */
const MID_REACH = 2300;
type Mid = { mesh: THREE.Mesh; url: string };

/** Roofs taller than this keep their own colour: a tall building leans in
    an aerial photograph, and its roof lies beside its outline (m) */
const ROOF_UNDER = 14;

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
    pitches, pools, car parks, and the campus. */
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
    // nor on the campus, which grows its own where its own paths leave room
    c.fillRect(CORE.minX, CORE.minZ, CORE.maxX - CORE.minX, CORE.maxZ - CORE.minZ);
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
  water = 'waves',
  people = 12,
  fog = false,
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
  /** what the bay's water does (baySea.ts) */
  water?: WaterSetting;
  /** how many of San Francisco's players, anglers and sailors are drawn at once (bayLife.ts) */
  people?: number;
  /** San Francisco's fog is in (bayAir.ts), and its horns with it */
  fog?: boolean;
}) {
  const { gl, camera, size } = useThree();
  const root = useRef<THREE.Group>(null);

  const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
  /** the clock the water's ripples run on */
  const waterTime = useMemo(() => ({ value: 0 }), []);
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
    const concrete = new THREE.MeshStandardMaterial({ color: pal.concrete, roughness: 0.85 });
    if (modern) concretePatch(concrete, 'city-concrete');
    return {
      colours,
      pathPalette: pal.paths,
      paths,
      water: (() => {
        const m = new THREE.MeshStandardMaterial({ color: modern ? '#2c4f63' : '#7a7a7a', roughness: modern ? 0.06 : 0.12, metalness: modern ? 0.1 : 0.25, transparent: true, opacity: modern ? 0.94 : 0.9, envMapIntensity: 1.6 });
        if (modern) waterPatch(m, waterTime);
        return m;
      })(),
      concrete,
      steel: new THREE.MeshStandardMaterial({ color: modern ? '#3d4651' : '#3a3a3a', roughness: 0.6, metalness: 0.5 }),
      trunk: new THREE.MeshStandardMaterial({ roughness: 1 }),
      // cars, lamps, goals and the rest (cityProps.ts): each in its own colours
      props: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 }),
      crown,
      // the buildings' own walls, windows and roofs (cityLook.ts)
      city: makeCityLook(aniso, modern, detail),
    };
  }, [modern, aniso, detail, season, waterTime]);
  /** what the rivers and lakes are drawn with (none: the plain sheet's) */
  const river = useRef<{ setting: WaterSetting | null; look: THREE.Material | null }>({ setting: null, look: null });
  useEffect(
    () => () => {
      river.current.look?.dispose();
      river.current = { setting: null, look: null };
    },
    [],
  );
  // San Francisco's own walls, windows and street furniture: made when it's first come to
  const bay = useRef<BayKit | null>(null);
  // …and what's drawn of it past its chunks, with its sea and its fog, while you're there
  const beyond = useRef<{ far: BayFar; sea: BaySea | null; setting: WaterSetting; life: BayLife; people: number; clock: number } | null>(null);
  const leaveBay = () => {
    const b = beyond.current;
    if (!b) return;
    beyond.current = null;
    LAND.uSea.value = -1e4;
    root.current?.remove(b.far.group);
    if (b.sea) root.current?.remove(b.sea.mesh);
    root.current?.remove(b.life.group);
    b.far.dispose();
    b.sea?.dispose();
    b.life.dispose();
  };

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
  // the campus's own trees, for the chunks near enough to see them as trees
  const full = useMemo(() => {
    const d = TREE_DETAIL[detail ? 'high' : 'balanced'];
    const crowns = CROWN_SHAPES.map((sh) => leafyCrown(sh, Math.min(d.lobes, 12)));
    const conifer = coniferCrown();
    const trunk = trunkGeometry();
    const foliage = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.45 });
    foliagePatch(foliage, d);
    snowPatch(foliage, `city-foliage-${detail ? 1 : 0}`);
    const bark = new THREE.MeshStandardMaterial({ roughness: 1 });
    barkPatch(bark);
    return { crowns, conifer, trunk, foliage, bark };
  }, [detail]);
  useEffect(
    () => () => {
      [...full.crowns, full.conifer, full.trunk].forEach((g) => g.dispose());
      full.foliage.dispose();
      full.bark.dispose();
    },
    [full],
  );
  useEffect(() => () => Object.values(shapes).forEach((g) => g.dispose()), [shapes]);
  const loader = useMemo(() => new THREE.TextureLoader(), []);
  // the aerial tiles: decoded off the main thread, kept while any chunk wears them
  const bitmaps = useMemo(() => new THREE.ImageBitmapLoader(), []);
  const tiles = useRef(new Map<string, Tile>());
  const tileFor = (url: string): Tile => {
    let t = tiles.current.get(url);
    if (t) return t;
    t = { state: 'loading', texture: null, roofs: null, roads: null, refs: 0, idle: 0 };
    tiles.current.set(url, t);
    const tile = t;
    const wear = (texture: THREE.Texture) => {
      // (let go while it was on its way)
      if (tiles.current.get(url) !== tile) {
        (texture.image as ImageBitmap | undefined)?.close?.();
        return texture.dispose();
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      // (its first row is the north edge, as the ground's uvs have it)
      texture.flipY = false;
      texture.anisotropy = aniso;
      texture.needsUpdate = true;
      tile.texture = texture;
      tile.state = 'in';
    };
    bitmaps.load(
      url,
      (bitmap) => wear(new THREE.Texture(bitmap)),
      undefined,
      // (a browser that won't decode it off the main thread: the ordinary way, then)
      () => loader.load(url, wear, undefined, () => (tile.state = 'failed')),
    );
    return t;
  };
  const release = (url: string) => {
    const t = tiles.current.get(url);
    if (!t || --t.refs > 0) return;
    (t.texture?.image as ImageBitmap | undefined)?.close?.();
    t.texture?.dispose();
    t.roofs?.dispose();
    t.roads?.dispose();
    tiles.current.delete(url);
  };

  const shown = useRef(new Map<string, Shown>());
  // the middle distance: aerial tiles past the chunks, by "<world>/<I>_<J>"
  const mid = useRef(new Map<string, Mid>());
  const dropMid = (key: string) => {
    const m = mid.current.get(key);
    if (!m) return;
    root.current?.remove(m.mesh);
    m.mesh.geometry.dispose();
    (m.mesh.material as THREE.Material).dispose();
    release(m.url);
    mid.current.delete(key);
  };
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
    outskirts.drawn.delete(key);
    root.current?.remove(s.group);
    // (an instanced mesh keeps a colour buffer of its own)
    s.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    for (const g of s.geometries) g.dispose();
    for (const o of s.own) o.dispose();
    s.bay?.shown?.dispose();
    if (s.bay && standing.chunks.delete(key.slice(key.indexOf('/') + 1))) standing.version++;
    if (s.bay) beyond.current?.life.leave(key);
    shown.current.delete(key);
  };

  // a new look: every chunk is drawn again in it
  useEffect(() => {
    const live = shown.current;
    const waiting = pictures.current;
    const middle = mid.current;
    const scene = root.current;
    return () => {
      todo.current = [];
      for (const key of new Set([...live.keys(), ...waiting.keys()])) hide(key);
      for (const [key, m] of [...middle]) {
        scene?.remove(m.mesh);
        m.mesh.geometry.dispose();
        (m.mesh.material as THREE.Material).dispose();
        release(m.url);
        middle.delete(key);
      }
      const { city, colours: _colours, pathPalette: _palette, ...rest } = materials;
      city.dispose();
      leaveBay();
      bay.current?.dispose();
      bay.current = null;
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

  /** A chunk's trees, as instanced meshes in its group: in full (the
      campus's crowns, by shape, on its trunks) or, far off, a ball on a stick */
  const plant = (group: THREE.Group, trees: TreeSpot[], inFull: boolean, inBay = false): THREE.InstancedMesh[] => {
    const out: THREE.InstancedMesh[] = [];
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const at = new THREE.Vector3();
    const size = new THREE.Vector3();
    const colour = new THREE.Color();
    const place = (list: TreeSpot[], shape: THREE.BufferGeometry, material: THREE.Material, tint: (kind: number, t: TreeSpot) => string, lift = 0, grow = 1) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(shape, material, list.length);
      list.forEach((t, i) => {
        matrix.compose(at.set(t.x, t.y - 0.2 + lift * t.scale, t.z), turn.setFromAxisAngle(up, (t.id % 628) / 100), size.set(t.scale * grow * (t.wide ?? 1), t.scale * grow, t.scale * grow * (t.wide ?? 1)));
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, colour.set(tint(t.id % 1000, t)));
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      // (so the whole stand is culled when it's out of view)
      mesh.computeBoundingSphere();
      group.add(mesh);
      out.push(mesh);
    };
    // (San Francisco's: evergreens, and palms where they are)
    const [gx, gz] = [group.position.x + 32768, group.position.z];
    const sorts = inBay ? new Map(trees.map((t) => [t, bayTree(t, gx + t.x, gz + t.z)])) : null;
    if (sorts) {
      const palms = trees.filter((t) => sorts.get(t) === 'palm').map((t) => ({ ...t, scale: Math.max(0.55, Math.min(1.5, (t.scale * 8) / 11)), wide: 1 }));
      place(palms, shapes.palm, materials.props, () => '#ffffff');
      trees = trees.filter((t) => sorts.get(t) !== 'palm');
    }
    const conifer = (t: TreeSpot) => (sorts ? sorts.get(t) === 'conifer' : isConifer(t.id % 1000));
    const leaf = (k: number, t: TreeSpot) => (sorts && modern ? bayLeaf(t, sorts.get(t)!, season === 'spring') : leafColour(k, modern, season));
    // (bare in winter: the ball's own shader thins it to twigs, so far and near are drawn the same)
    if (inFull && modern && (inBay || season !== 'winter')) {
      place(trees, full.trunk, full.bark, (k) => barkColour(k, modern));
      // a crown is a unit across, 3.1 × the tree's size, its middle 5.4 × its size up (trees.ts)
      full.crowns.forEach((crown, k) => place(trees.filter((t) => !conifer(t) && t.id % full.crowns.length === k), crown, full.foliage, leaf, 5.4, 3.1));
      place(trees.filter(conifer), full.conifer, full.foliage, leaf, 5.4, 3.1);
    } else {
      place(trees, shapes.trunk, materials.trunk, (k) => barkColour(k, modern));
      place(trees.filter((t) => !conifer(t)), shapes.leafy, materials.crown, leaf);
      place(trees.filter(conifer), shapes.conifer, materials.crown, leaf);
    }
    return out;
  };

  /** A chunk's meshes, as steps to take one a frame (meshing a chunk whole
      would drop a frame or two): each adds to `into`, which is in the scene
      from the first */
  const build = (chunk: Chunk, into: Shown, seen: THREE.Texture | null, tile: Tile | null = null): (() => void)[] => {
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
    const isBay = !!chunk.world.def.bay;
    const plan = planChunk(chunk.buildings, chunk.strips, west);
    plans.set(chunk.key, plan);
    drawn.version++;
    // the ground wears a picture of its own, in a material of its own:
    // painted from the land cover and the aerial colours (cityGround.ts),
    // or in the 1-bit look the land cover alone, a block a cell
    let picture: THREE.Texture;
    const air = tile?.texture && chunk.aerial ? chunk.aerial : null;
    let painted: THREE.Texture | null = null;
    if (air) {
      // the ground from the air: the tile's own picture, shared with the
      // other chunks in it and let go with the last of them; and its painted
      // ground, which shows through underfoot (cityGround.ts)
      picture = tile!.texture!;
      tile!.refs++;
      into.own.push({ dispose: () => release(air.url) });
      painted = seen
        ? groundTexture(paintGround(chunk, plan, seen.image as CanvasImageSource, detail ? 512 : 256), aniso)
        : groundTexture(paintGround(chunk, plan, tile!.texture!.image as CanvasImageSource, detail ? 512 : 256, air), aniso);
      seen?.dispose();
      into.own.push(painted);
    } else if (modern) {
      picture = groundTexture(paintGround(chunk, plan, (seen?.image as CanvasImageSource | undefined) ?? null, detail ? 512 : 256), aniso);
      seen?.dispose();
    } else picture = seen ?? coverTexture(chunk, materials.colours);
    const ground = new THREE.MeshStandardMaterial({ map: picture, roughness: 1 });
    const beach = isBay && chunk.x0 - chunk.world.def.dx < BEACH_EAST ? beachSand(chunk.world.def.dx, chunk.world.sea ?? 0) : '';
    if (air && painted) photoPatch(ground, 'city-ground-photo', { texture: painted, x0: chunk.x0, z0: chunk.z0, size: chunk.size }, beach);
    else if (modern) mottlePatch(ground, 'city-ground');
    snowPatch(ground, air ? (beach ? 'city-ground-beach-snow' : 'city-ground-photo-snow') : modern ? 'city-ground-snow' : 'outskirts-ground-snow');
    into.own.push(ground);
    if (!air) into.own.push(picture);
    return [
      () => {
        const land = chunkTerrain(chunk);
        if (air && land) {
          // (its uvs run 0…1 across the chunk: here, across its part of the tile)
          const uv = land.getAttribute('uv');
          const k = chunk.size / air.size;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, (chunk.x0 - air.x0) / air.size + uv.getX(i) * k, (chunk.z0 - air.z0) / air.size + uv.getY(i) * k);
        }
        add(land, ground, false);
        // (the bay's own sheet of water lies over its chunks: baySea.ts)
        const { sea } = chunk.world;
        if (!(modern && isBay && sea !== null && chunk.water !== null && Math.abs(chunk.water - sea) < 0.5)) {
          const sheet = chunkWater(chunk);
          add(sheet, river.current.look ?? materials.water, false, false);
          if (sheet) for (const o of group.children) if ((o as THREE.Mesh).geometry === sheet) o.userData.river = true;
        }
      },
      () => {
        if (!chunk.strips.length) return;
        let streets = materials.paths;
        if (air && tile) {
          // its streets give way to the photograph with distance, as its ground does
          if (!tile.roads) {
            tile.roads = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
            patchPathMaterial(tile.roads);
            roadPhotoPatch(tile.roads, 'city-roads-photo', { texture: tile.texture!, x0: air.x0, z0: air.z0, size: air.size }, SNOW.amount);
          }
          streets = tile.roads;
        }
        if (isBay) onChunk(chunk, () => add(pathGeometry(materials.pathPalette, bayStrips(chunk.strips), origin), streets, false));
        else add(pathGeometry(materials.pathPalette, chunk.strips, origin), streets, false);
        if (chunk.strips.some((s) => s.bridge)) add(bridgeGeometry(chunk.strips, origin), materials.concrete, true);
        add(trussGeometry(chunk.trusses, origin), materials.steel, true);
      },
      () => {
        if (isBay) return startBay(chunk, plan, into, tile, !!air);
        if (!chunk.buildings.length && !chunk.features.length) return;
        // each worked out from what it is and where it stands (city.ts);
        // the 1-bit look keeps to greys, which dither cleanly
        const mine = (x: number, z: number) => x >= chunk.x0 && x < chunk.x0 + chunk.size && z >= chunk.z0 && z < chunk.z0 + chunk.size;
        const meshes = cityGeometry(plan, origin, west, !modern, landmarks(chunk.features, mine, west), air ? { ...air, under: ROOF_UNDER } : undefined);
        for (const m of CITY_MATERIALS) add(meshes[m] ?? null, materials.city.materials[m], true);
        if (meshes.roof && tile) {
          // low roofs wear the same picture as the ground, where they lie in it
          if (!tile.roofs) {
            tile.roofs = new THREE.MeshStandardMaterial({ map: tile.texture, roughness: 0.9, side: THREE.DoubleSide });
            roofPhotoPatch(tile.roofs, 'city-roof-photo');
            snowPatch(tile.roofs, 'city-roof-photo-snow');
          }
          add(meshes.roof, tile.roofs, true);
        }
      },
      () => {
        // what stands about: cars, lamps, shrubs, goals… and the streets' own trees
        const standing = placeProps(chunk, plan, west, isBay);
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
        const { x, z } = camera.position;
        const near = detail && Math.hypot(chunk.x0 + chunk.size / 2 - x, chunk.z0 + chunk.size / 2 - z) < TREES_FULL[0];
        into.trees = { spots: trees, full: near, meshes: plant(group, trees, near, isBay), bay: isBay };
      },
    ];
  };

  /** How far a chunk's middle is from the camera (m) */
  const awayFrom = (chunk: Chunk) => Math.hypot(chunk.x0 + chunk.size / 2 - camera.position.x, chunk.z0 + chunk.size / 2 - camera.position.z);

  const bayKit = () => {
    if (!bay.current) {
      bay.current = makeBay(aniso, modern, detail);
      todo.current.push(...bay.current.look.steps);
    }
    return bay.current;
  };

  /** Its people, boats and cable cars, told of the chunks already up */
  const startLife = (w: World) => {
    const life = makeBayLife(w, { detail, people });
    root.current!.add(life.group);
    for (const [key, s] of shown.current) {
      const chunk = s.bay && outskirts.chunks.get(key);
      if (chunk) life.arrive(chunk);
    }
    return life;
  };

  /** What's seen of San Francisco past its chunks: made when you come to it, let go when you've left */
  const seeBay = (clock: number) => {
    const { x, z } = camera.position;
    const w = outskirts.worlds.find((o) => o.def.bay);
    const b = w?.bounds;
    const here = !!w && !!b && x > b.minX - 2500 && x < b.maxX + 2500 && z > b.minZ - 2500 && z < b.maxZ + 2500;
    if (!here || !w || !root.current) return leaveBay();
    if (!beyond.current) {
      const far = makeBayFar(w, bayKit().look, detail, !modern);
      root.current.add(far.group);
      beyond.current = { far, sea: null, setting: water, life: startLife(w), people, clock };
    }
    const now = beyond.current;
    if (now.people !== people) {
      root.current.remove(now.life.group);
      now.life.dispose();
      now.life = startLife(w);
      now.people = people;
    }
    // (made between the chunks' own steps, a few a frame)
    const began = performance.now();
    while (now.far.steps.length && performance.now() - began < 3) now.far.steps.shift()!();
    now.far.update(camera, light.current?.night ?? 0, size.height * gl.getPixelRatio(), reach * 5.2);
    now.life.update({ camera, time: clock, dt: Math.max(0, Math.min(0.1, clock - now.clock)), night: light.current?.night ?? 0, fog, swell: modern && !still && water !== 'simple' });
    now.clock = clock;
    if (!modern) return;
    if (!now.sea || now.setting !== water) {
      if (now.sea) {
        root.current.remove(now.sea.mesh);
        now.sea.dispose();
      }
      now.sea = makeSea(w, water);
      now.setting = water;
      root.current.add(now.sea.mesh);
    }
    now.sea.update(camera, clock, light.current?.envIntensity ?? 0.2);
    LAND.uSea.value = w.sea ?? -1e4;
  };

  /** San Francisco's buildings and streets: far or near, whichever it's to
      be, made a slice a frame behind whatever's up already */
  const startBay = (chunk: Chunk, plan: Planned[], into: Shown, tile: Tile | null, air: boolean) => {
    bayKit();
    const roofs = () => {
      if (!air || !tile?.texture) return null;
      if (!tile.roofs) {
        tile.roofs = new THREE.MeshStandardMaterial({ map: tile.texture, roughness: 0.9, side: THREE.DoubleSide });
        roofPhotoPatch(tile.roofs, 'city-roof-photo');
        snowPatch(tile.roofs, 'city-roof-photo-snow');
      }
      return tile.roofs;
    };
    const mine: NonNullable<Shown['bay']> = {
      shown: null,
      making: false,
      make: (near) => {
        const kit = bay.current;
        if (!kit) return [];
        mine.making = true;
        return buildBay(kit, chunk, plan, near, !modern, roofs, (made) => {
          mine.making = false;
          if (mine.shown) {
            into.group.remove(mine.shown.group);
            mine.shown.dispose();
          }
          mine.shown = made;
          into.group.add(made.group);
          // (the far view's own stand-ins for its buildings come down)
          const grid = chunk.key.slice(chunk.key.indexOf('/') + 1);
          if (!standing.chunks.has(grid)) {
            standing.chunks.add(grid);
            standing.version++;
          }
        }).map((work) => () => shown.current.get(chunk.key) === into && work());
      },
    };
    into.bay = mine;
    beyond.current?.life.arrive(chunk);
    todo.current.push(...mine.make(awayFrom(chunk) < BAY_FULL[detail ? 'detail' : 'plain'][0]));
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
      // the middle distance: the aerial tiles in the ring past the chunks,
      // a few asked for at a time; the ones left behind (or come up to) let go
      // (on the high tier: sixty-odd pictures more than a phone's memory should be asked for)
      if (modern && detail) {
        const inner = far - 420;
        for (const [key, m] of mid.current) {
          const d = Math.hypot(m.mesh.position.x + (m.mesh.userData.size as number) / 2 - x, m.mesh.position.z + (m.mesh.userData.size as number) / 2 - z);
          if (d > MID_REACH + 500 || d < inner - 300) dropMid(key);
        }
        let asked = 0;
        for (const w of outskirts.worlds) {
          if (!w.aerial || asked >= 3) continue;
          const side = w.aerial;
          const per = Math.round(side / w.chunk);
          const [lx, lz] = [x - w.def.dx, z - w.def.dz];
          for (let I = Math.floor((lx - MID_REACH) / side); I <= Math.floor((lx + MID_REACH) / side) && asked < 3; I++)
            for (let J = Math.floor((lz - MID_REACH) / side); J <= Math.floor((lz + MID_REACH) / side) && asked < 3; J++) {
              const key = `${w.def.id}/${I}_${J}`;
              if (mid.current.has(key)) continue;
              const d = Math.hypot((I + 0.5) * side - lx, (J + 0.5) * side - lz);
              if (d > MID_REACH || d < inner) continue;
              // (a tile exists where any of its chunks does)
              let any = false;
              for (let a = 0; a < per && !any; a++) for (let b = 0; b < per && !any; b++) any = w.has(I * per + a, J * per + b);
              if (!any) continue;
              const url = `${import.meta.env.BASE_URL}world-data/${w.def.id}/aerial/${I}_${J}.jpg`;
              const tile = tileFor(url);
              if (tile.state === 'loading') {
                asked++;
                continue;
              }
              if (tile.state !== 'in' || !tile.texture) continue;
              // laid over the coarse ground, a height every 64 m
              const n = 9;
              const [x0, z0] = [I * side + w.def.dx, J * side + w.def.dz];
              const pos = new Float32Array(n * n * 3);
              const uv = new Float32Array(n * n * 2);
              for (let r = 0; r < n; r++)
                for (let c = 0; c < n; c++) {
                  const k = r * n + c;
                  pos.set([(c / (n - 1)) * side, w.coarse(x0 + (c / (n - 1)) * side, z0 + (r / (n - 1)) * side), (r / (n - 1)) * side], k * 3);
                  uv.set([c / (n - 1), r / (n - 1)], k * 2);
                }
              const index: number[] = [];
              for (let r = 0; r + 1 < n; r++)
                for (let c = 0; c + 1 < n; c++) {
                  const a = r * n + c;
                  index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
                }
              const g = new THREE.BufferGeometry();
              g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
              g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
              g.setIndex(index);
              g.computeVertexNormals();
              const material = new THREE.MeshStandardMaterial({ map: tile.texture, roughness: 1 });
              landPatch(material, w.def.bay ? 'city-mid-land-bay' : 'city-mid-land', w.def.bay ? 4 : 9);
              const mesh = new THREE.Mesh(g, material);
              mesh.position.set(x0, 0, z0);
              mesh.userData.size = side;
              mesh.updateMatrix();
              mesh.matrixAutoUpdate = false;
              tile.refs++;
              root.current.add(mesh);
              mid.current.set(key, { mesh, url });
            }
        }
      }
      // a tile nothing wears (its chunk was left behind before it was built) is let go in a few seconds
      for (const [url, t] of tiles.current) {
        if (t.refs > 0 || t.state !== 'in') t.idle = 0;
        else if (++t.idle > 24) {
          t.refs = 1;
          release(url);
        }
      }
      // trees come into full as you near their chunk, and go back as you leave (one chunk a turn)
      for (const [key, made] of shown.current) {
        const t = made.trees;
        const chunk = outskirts.chunks.get(key);
        if (!t || !chunk) continue;
        const d = Math.hypot(chunk.x0 + chunk.size / 2 - x, chunk.z0 + chunk.size / 2 - z);
        const want = detail && (t.full ? d < TREES_FULL[1] : d < TREES_FULL[0]);
        if (want === t.full) continue;
        for (const mesh of t.meshes) {
          made.group.remove(mesh);
          mesh.dispose();
        }
        made.trees = { spots: t.spots, full: want, meshes: plant(made.group, t.spots, want, t.bay), bay: t.bay };
        break;
      }
      // …and San Francisco's fronts gain and lose their trim, the nearest that needs to first
      if (!todo.current.length) {
        const [come, go] = BAY_FULL[detail ? 'detail' : 'plain'];
        let next: { b: NonNullable<Shown['bay']>; near: boolean; d: number } | null = null;
        for (const [key, made] of shown.current) {
          const b = made.bay;
          const chunk = outskirts.chunks.get(key);
          if (!b?.shown || b.making || !chunk) continue;
          const d = awayFrom(chunk);
          const want = b.shown.near ? d < go : d < come;
          if (want !== b.shown.near && (!next || d < next.d)) next = { b, near: want, d };
        }
        if (next) todo.current.push(...next.b.make(next.near));
      }
    }
    // one step of meshing a frame; then, nearest first, ask for the files
    // still missing and start on a chunk that's in
    // (San Francisco's come in many small ones: as many as fit in a few milliseconds)
    const began = performance.now();
    // (and flat out while there's no ground under you: just arrived, with nothing to look at, or
    // gone faster than it comes in)
    const rush = (x < CORE.minX || x > CORE.maxX || z < CORE.minZ || z > CORE.maxZ) && !groundDrawn(x, z);
    do todo.current.shift()?.();
    while ((rush || bay.current) && todo.current.length && performance.now() - began < (rush ? 60 : 4));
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
      // its ground's picture first: from the air, where the world has that
      // (and this look uses it); else its real colours; else the land cover's
      let tile: Tile | null = null;
      if (modern && chunk.aerial) {
        tile = tileFor(chunk.aerial.url);
        if (tile.state === 'loading') continue;
        if (tile.state === 'failed') tile = null;
      }
      // (its own small picture too, even under a tile: the painted ground underfoot takes its
      // colours from that, a cell at a time, and not from the photograph's crowns and shadows)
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
      todo.current.push(...[...build(chunk, made, picture ?? null, tile), () => outskirts.drawn.add(key)].map((work) => () => shown.current.get(key) === made && void work()));
    }
    seeBay(still ? 0 : sim.time);
    outskirts.left = todo.current.length + (beyond.current?.far.steps.length ?? 0) + s.want.filter((key) => !shown.current.has(key)).length;
    materials.city.night(light.current?.night ?? 0);
    if (bay.current) {
      const { look, glow, pool } = bay.current;
      look.night(light.current?.night ?? 0);
      glow.visible = pool.visible = (light.current?.night ?? 0) > 0.3;
    }
    LAND.uDusk.value = hazeTurned.on ? 0 : Math.min(1, (light.current?.night ?? 0) / 0.18);
    if (!still) waterTime.value = sim.time;
    // (the rivers and lakes have the same water as the bay, whatever the setting is now)
    if (modern && river.current.setting !== water) {
      const was = river.current.look;
      river.current = { setting: water, look: water === 'simple' ? null : riverMaterial(water) };
      root.current?.traverse((o) => {
        if (o.userData.river) (o as THREE.Mesh).material = river.current.look ?? materials.water;
      });
      was?.dispose();
    }
  });

  return (
    <>
      <group ref={root} />
      {/* the land beyond the chunks, cut away where they are */}
      {modern && <FarLand hole={Math.min(reach, MAX_REACH) - 60} under={detail ? MID_REACH + 600 : 0} />}
      {modern && grass > 0 && season !== 'winter' && <CityGrass count={grass} still={still} season={season} />}
    </>
  );
}
