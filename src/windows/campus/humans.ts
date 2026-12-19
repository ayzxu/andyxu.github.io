/* humans — the people's bodies: MakeHuman figures (CC0, baked by
   tools/campus/people.py) with clothes, shoes, hair, eyes and eyebrows,
   skinned on the GPU. Each outfit comes at three levels of detail, and each
   level is one instanced mesh: everyone drawn with it is an instance, posed
   by the 14 joint matrices Crowd.tsx writes into their row of a float
   texture, alongside their colours (skin, hair, top, bottom) and how heavy
   they are. Until the files arrive (or if they can't), Crowd.tsx keeps its
   simple figures. */

import * as THREE from 'three';
import { fetchPeople } from './peopleFiles';

/** The joints, in the order people.py weights them */
export const Joint = {
  Body: 0,
  Head: 1,
  ThighL: 2,
  ThighR: 3,
  ShinL: 4,
  ShinR: 5,
  FootL: 6,
  FootR: 7,
  UpperL: 8,
  UpperR: 9,
  ForeL: 10,
  ForeR: 11,
  HandL: 12,
  HandR: 13,
} as const;
const JOINTS = 14;
/** texels per person: three rows of each joint's matrix, then four colours */
const ROW = 48;
const COLOURS = JOINTS * 3;

/** Where the joints are on a figure standing with its arms and legs hanging
    straight down (metres, feet at 0, +x its left, +z ahead) */
export type Skeleton = {
  /** the left hip; the right is mirrored */
  hip: [number, number, number];
  thigh: number;
  shin: number;
  shoulder: [number, number, number];
  upper: number;
  fore: number;
  neck: [number, number, number];
  height: number;
  /** how far back the back is, at the chest (for a backpack) */
  back: number;
};

export type HumanModel = { name: string; sex: 'male' | 'female'; skeleton: Skeleton; lods: THREE.BufferGeometry[] };
export type HumanSet = { models: HumanModel[]; atlas: THREE.Texture };

type Spec = [offset: number, size: number, dtype: 'int8' | 'uint8' | 'int16' | 'uint16'];
type Header = {
  version: number;
  scale: { position: number; heavy: number };
  atlas: { width: number; height: number; vScale: number };
  models: { name: string; sex: 'male' | 'female'; skeleton: Skeleton; lods: (Record<string, Spec> & { count: number; split: number })[] }[];
};

const TYPES = { int8: Int8Array, uint8: Uint8Array, int16: Int16Array, uint16: Uint16Array };

let loading: Promise<HumanSet | null> | null = null;

/** The figures, fetched once (null if they can't be had) */
export function loadHumans(): Promise<HumanSet | null> {
  loading ??= load().catch((err) => {
    console.warn('campus: people stay simple figures;', err);
    return null;
  });
  return loading;
}

/** Undo the gzip, unless the server already did */
async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(buf, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

async function load(): Promise<HumanSet> {
  const [packed, picture] = await fetchPeople();
  const pictureUrl = URL.createObjectURL(picture);
  const [buf, atlas] = await Promise.all([
    gunzip(packed),
    new THREE.TextureLoader().loadAsync(pictureUrl).finally(() => URL.revokeObjectURL(pictureUrl)),
  ]);
  const n = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Header;
  const blob = 4 + n;
  const get = ([offset, size, dtype]: Spec) => new TYPES[dtype](buf, blob + offset, size);

  // v counts from the top of the image; brightness is stored as linear ×½
  atlas.flipY = false;
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.repeat.set(1, header.atlas.vScale);
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;

  const models = header.models.map((m) => ({
    name: m.name,
    sex: m.sex,
    skeleton: m.skeleton,
    lods: m.lods.map((L) => {
      const g = new THREE.BufferGeometry();
      const pos = get(L.position);
      const p = new Float32Array(pos.length);
      for (let i = 0; i < p.length; i++) p[i] = (pos[i] / 32767) * header.scale.position;
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(get(L.normal), 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(get(L.uv), 2, true));
      g.setAttribute('boneIndex', new THREE.BufferAttribute(get(L.skinIndex), 4));
      // weights summing to exactly 1, or a figure far from the origin drifts
      const w8 = get(L.skinWeight);
      const w = new Float32Array(w8.length);
      for (let i = 0; i < w.length; i += 4) {
        const sum = w8[i] + w8[i + 1] + w8[i + 2] + w8[i + 3] || 1;
        for (let k = 0; k < 4; k++) w[i + k] = w8[i + k] / sum;
      }
      g.setAttribute('boneWeight', new THREE.BufferAttribute(w, 4));
      g.setAttribute('partId', new THREE.BufferAttribute(get(L.part), 1));
      const h8 = get(L.heavy);
      const h = new Float32Array(h8.length);
      for (let i = 0; i < h.length; i++) h[i] = (h8[i] / 127) * header.scale.heavy;
      g.setAttribute('heavy', new THREE.BufferAttribute(h, 3));
      const index = get(L.index);
      g.setIndex(new THREE.BufferAttribute(index, 1));
      // skin, eyes and shoes (closed, one side), then clothes and hair (both sides)
      g.addGroup(0, L.split, 0);
      g.addGroup(L.split, index.length - L.split, 1);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.2);
      return g;
    }),
  }));
  return { models, atlas };
}

/* --- Someone else's hair -------------------------------------------------------- */

/** The hair and eyebrows (part 1): one run of triangles, the first of the
    two-sided ones, as [start, end) in the index */
function hairRun(g: THREE.BufferGeometry): [number, number] {
  const index = g.index!.array;
  const part = g.getAttribute('partId').array;
  const start = g.groups[0].count;
  let end = start;
  while (end < index.length && part[index[end]] === 1) end += 3;
  return [start, end];
}

/** The top of the skull: how high, how wide, and where it is front to back */
function crown(g: THREE.BufferGeometry) {
  const pos = g.getAttribute('position').array;
  const part = g.getAttribute('partId').array;
  let top = -Infinity;
  for (let i = 0; i < part.length; i++) if (part[i] === 0 && pos[3 * i + 1] > top) top = pos[3 * i + 1];
  let wide = 0;
  let back = Infinity;
  let front = -Infinity;
  for (let i = 0; i < part.length; i++) {
    if (part[i] !== 0 || pos[3 * i + 1] < top - 0.1) continue;
    wide = Math.max(wide, Math.abs(pos[3 * i]));
    back = Math.min(back, pos[3 * i + 2]);
    front = Math.max(front, pos[3 * i + 2]);
  }
  return { top, wide, mid: (back + front) / 2, deep: front - back };
}

/** `body`'s closest level of detail wearing `donor`'s hair and eyebrows,
    moved (and, between a man's head and a woman's, sized) to sit on this
    head. A new geometry: the caller's to dispose. */
export function withHair(body: HumanModel, donor: HumanModel): THREE.BufferGeometry {
  const a = body.lods[0];
  const b = donor.lods[0];
  const [a0, a1] = hairRun(a);
  const [b0, b1] = hairRun(b);
  const ai = a.index!.array;
  const bi = b.index!.array;
  // the donor's hair vertices, renumbered to follow the body's
  const count = a.getAttribute('position').count;
  const remap = new Map<number, number>();
  for (let i = b0; i < b1; i++) if (!remap.has(bi[i])) remap.set(bi[i], count + remap.size);
  const total = count + remap.size;

  const g = new THREE.BufferGeometry();
  for (const name of Object.keys(a.attributes)) {
    const src = a.getAttribute(name) as THREE.BufferAttribute;
    const from = b.getAttribute(name) as THREE.BufferAttribute;
    const size = src.itemSize;
    const array = new (src.array.constructor as new (n: number) => THREE.TypedArray)(total * size);
    array.set(src.array);
    for (const [was, now] of remap) for (let k = 0; k < size; k++) array[now * size + k] = from.array[was * size + k];
    g.setAttribute(name, new THREE.BufferAttribute(array, size, src.normalized));
  }
  // onto this head
  const ca = crown(a);
  const cb = crown(b);
  const sx = ca.wide / cb.wide;
  const sz = ca.deep / cb.deep;
  const pos = g.getAttribute('position').array;
  for (let v = count; v < total; v++) {
    pos[3 * v] *= sx;
    pos[3 * v + 1] += ca.top - cb.top;
    pos[3 * v + 2] = ca.mid + (pos[3 * v + 2] - cb.mid) * sz;
  }

  const index = new (total > 65535 ? Uint32Array : Uint16Array)(a0 + (b1 - b0) + (ai.length - a1));
  index.set(ai.subarray(0, a0));
  for (let i = b0; i < b1; i++) index[a0 + i - b0] = remap.get(bi[i])!;
  index.set(ai.subarray(a1), a0 + b1 - b0);
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.addGroup(0, a0, 0);
  g.addGroup(a0, index.length - a0, 1);
  g.boundingSphere = a.boundingSphere;
  return g;
}

/* --- Shaders --------------------------------------------------------------------- */

const VERTEX_PARS = /* glsl */ `
uniform highp sampler2D boneTex;
attribute vec4 boneIndex;
attribute vec4 boneWeight;
attribute float partId;
attribute vec3 heavy;
attribute float row;
varying vec3 vTint;
varying float vPart;
mat4 boneAt(float k) {
  ivec2 at = ivec2(int(k + 0.5) * 3, int(row + 0.5));
  vec4 a = texelFetch(boneTex, at, 0);
  vec4 b = texelFetch(boneTex, at + ivec2(1, 0), 0);
  vec4 c = texelFetch(boneTex, at + ivec2(2, 0), 0);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
mat4 skinMatrix() {
  return boneAt(boneIndex.x) * boneWeight.x + boneAt(boneIndex.y) * boneWeight.y
    + boneAt(boneIndex.z) * boneWeight.z + boneAt(boneIndex.w) * boneWeight.w;
}
vec4 personTexel(int k) {
  return texelFetch(boneTex, ivec2(${COLOURS} + k, int(row + 0.5)), 0);
}`;

/** the joints' blend, the colour of this part, and how heavy they are */
const SKIN = /* glsl */ `
mat4 skinM = skinMatrix();
int part = int(partId + 0.5);
vec4 skinTone = personTexel(0);
vTint = part == 0 ? skinTone.rgb : part == 4 ? vec3(1.0) : personTexel(part).rgb;
vPart = partId;
vec3 shaped = position + heavy * skinTone.a;`;

/** hair and eyebrow cards are cut out by the texture's alpha */
const CUT = 'if (vPart > 0.5 && vPart < 1.5 && texel.a < 0.5) discard;';

function bodyMaterial(atlas: THREE.Texture, bones: THREE.Texture, side: THREE.Side) {
  const m = new THREE.MeshStandardMaterial({ map: atlas, side, roughness: 0.8, envMapIntensity: 0.5 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.boneTex = { value: bones };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <beginnormal_vertex>', `${SKIN}\nvec3 objectNormal = mat3(skinM) * normal;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = (skinM * vec4(shaped, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTint;\nvarying float vPart;')
      .replace(
        '#include <map_fragment>',
        `vec4 texel = texture2D(map, vMapUv);
        ${CUT}
        diffuseColor.rgb *= 2.0 * texel.rgb * vTint;`,
      )
      // skin a little glossy, hair less, cloth matte
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPart < 0.5 ? 0.56 : vPart < 1.5 ? 0.62 : vPart < 3.5 ? 0.9 : 0.68;');
  };
  m.customProgramCacheKey = () => 'campus-human';
  return m;
}

function depthMaterial(bones: THREE.Texture) {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.boneTex = { value: bones };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `${SKIN}\nvec3 transformed = (skinM * vec4(shaped, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTint;\nvarying float vPart;')
      .replace('#include <map_fragment>', `#ifdef USE_MAP\nvec4 texel = texture2D(map, vMapUv);\n${CUT}\n#endif`);
  };
  m.customProgramCacheKey = () => 'campus-human-depth';
  return m;
}

/* --- The crowd's meshes ------------------------------------------------------------ */

/** Every outfit at every level of detail, ready to draw up to `max` people a frame */
export class HumanCrowd {
  readonly models: HumanModel[];
  /** [model][lod] */
  readonly meshes: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material[]>[][];
  private readonly rows: THREE.InstancedBufferAttribute[][];
  private readonly counts: number[][];
  private readonly data: Float32Array;
  private readonly bones: THREE.DataTexture;
  private readonly materials: THREE.Material[];

  constructor(set: HumanSet, max: number) {
    this.models = set.models;
    this.data = new Float32Array(ROW * max * 4);
    this.bones = new THREE.DataTexture(this.data, ROW, max, THREE.RGBAFormat, THREE.FloatType);
    this.bones.magFilter = this.bones.minFilter = THREE.NearestFilter;
    this.bones.generateMipmaps = false;
    this.bones.needsUpdate = true;
    const front = bodyMaterial(set.atlas, this.bones, THREE.FrontSide);
    const both = bodyMaterial(set.atlas, this.bones, THREE.DoubleSide);
    const depth = depthMaterial(this.bones);
    this.materials = [front, both, depth];
    this.rows = [];
    this.counts = [];
    this.meshes = set.models.map((m, mi) => {
      this.rows[mi] = [];
      this.counts[mi] = [];
      return m.lods.map((src, li) => {
        const g = new THREE.InstancedBufferGeometry();
        g.setIndex(src.index);
        for (const [name, attr] of Object.entries(src.attributes)) g.setAttribute(name, attr);
        for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
        g.boundingSphere = src.boundingSphere;
        const rows = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
        rows.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('row', rows);
        g.instanceCount = 0;
        this.rows[mi][li] = rows;
        this.counts[mi][li] = 0;
        const mesh = new THREE.Mesh(g, [front, both]);
        mesh.frustumCulled = false;
        // the furthest don't cast shadows (they'd be a few pixels)
        mesh.castShadow = li < 2;
        mesh.receiveShadow = true;
        mesh.customDepthMaterial = depth;
        mesh.visible = false;
        return mesh;
      });
    });
  }

  /** Before writing this frame's people */
  begin() {
    for (const c of this.counts) c.fill(0);
  }

  /** Draw row `row` with this model at this level of detail */
  draw(model: number, lod: number, row: number) {
    const rows = this.rows[model][lod];
    rows.array[this.counts[model][lod]++] = row;
  }

  /** A joint's matrix: `m` places the joint (its pivot at the origin), and
      `p` is where that pivot is on the figure at rest */
  joint(row: number, k: number, m: THREE.Matrix4, px: number, py: number, pz: number) {
    const e = m.elements;
    const d = this.data;
    let o = (row * ROW + k * 3) * 4;
    for (let r = 0; r < 3; r++, o += 4) {
      d[o] = e[r];
      d[o + 1] = e[4 + r];
      d[o + 2] = e[8 + r];
      d[o + 3] = e[12 + r] - (e[r] * px + e[4 + r] * py + e[8 + r] * pz);
    }
  }

  /** Their colours (linear), and how heavy they are, 0 … 1 */
  colours(row: number, skin: THREE.Color, hair: THREE.Color, top: THREE.Color, bottom: THREE.Color, heavy: number) {
    const d = this.data;
    let o = (row * ROW + COLOURS) * 4;
    for (const c of [skin, hair, top, bottom]) {
      d[o] = c.r;
      d[o + 1] = c.g;
      d[o + 2] = c.b;
      d[o + 3] = 0;
      o += 4;
    }
    d[(row * ROW + COLOURS) * 4 + 3] = heavy;
  }

  /** After writing them */
  end() {
    let any = false;
    this.meshes.forEach((byLod, mi) =>
      byLod.forEach((mesh, li) => {
        const n = this.counts[mi][li];
        mesh.visible = n > 0;
        mesh.geometry.instanceCount = n;
        if (n) {
          any = true;
          const rows = this.rows[mi][li];
          rows.clearUpdateRanges();
          rows.addUpdateRange(0, n);
          rows.needsUpdate = true;
        }
      }),
    );
    // with nobody drawn (the guide or the chess player far off, no one
    // online) the bones aren't read, so they needn't go to the GPU again
    if (any) this.bones.needsUpdate = true;
  }

  dispose() {
    for (const byLod of this.meshes) for (const mesh of byLod) mesh.geometry.dispose();
    for (const m of this.materials) m.dispose();
    this.bones.dispose();
  }
}
