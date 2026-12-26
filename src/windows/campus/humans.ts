/* humans — the people's bodies: MakeHuman figures (CC0, baked by
   tools/campus/people.py) with clothes, shoes, hair, eyes and eyebrows,
   skinned on the GPU. Each outfit comes at three levels of detail, and each
   level is one instanced mesh: everyone drawn with it is an instance, posed
   by the 14 joint matrices Crowd.tsx writes into their row of a float
   texture, alongside their colours (skin, hair, top, bottom) and how heavy
   they are. Until the files arrive (or if they can't), Crowd.tsx keeps its
   simple figures. */

import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CELLS, noPrints, paintOf, prints, type Kit } from './kits';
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

/** A level's arrays, in the file's order */
const ARRAYS = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'part', 'heavy', 'index'] as const;
type Numbers = Int8Array | Uint8Array | Int16Array | Uint16Array;
/** An array in the blob: where, how many numbers and of what; and, packed
    (tools/campus/people-pack.mjs), how it's coded, in how many bytes */
type Spec = [offset: number, size: number, dtype: 'int8' | 'uint8' | 'int16' | 'uint16', codec?: 'corners' | 'triangles', bytes?: number];
type Level = Record<(typeof ARRAYS)[number], Spec> & { count: number; split: number };
type Header = {
  version: number;
  scale: { position: number; heavy: number };
  atlas: { width: number; height: number; vScale: number };
  /** each level's arrays as people.py writes them (`lods`), or packed */
  models: { name: string; sex: 'male' | 'female'; skeleton: Skeleton; lods?: Level[]; packed?: Level[] }[];
};
export type PeopleArrays = Record<(typeof ARRAYS)[number], Numbers> & { count: number; split: number };

const TYPES = { int8: Int8Array, uint8: Uint8Array, int16: Int16Array, uint16: Uint16Array };

let loading: Promise<HumanSet | null> | null = null;

/** The figures, fetched once (null if they can't be had: whoever asks next, asks again) */
export function loadHumans(): Promise<HumanSet | null> {
  loading ??= load().catch((err) => {
    console.warn('campus: people stay simple figures;', err);
    loading = null;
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

/**
 * The file's header and every level's arrays, exactly as people.py wrote
 * them, from the file once it's ungzipped. people.py's own file has them as
 * they are; the one the site loads has the corners and the triangles packed
 * with meshoptimizer's codecs (a third smaller, with nothing lost, see
 * tools/campus/people-pack.mjs), and they're decoded here. (A page from
 * before the packing reads `lods` only, and finds none: it keeps its simple
 * figures rather than drawing coded bytes as corners.)
 */
export async function readPeople(buf: ArrayBuffer): Promise<{ header: Header; levels: PeopleArrays[][] }> {
  const n = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Header;
  const blob = 4 + n;
  if (header.version >= 2) {
    if (!MeshoptDecoder.supported) throw new Error('no WebAssembly to unpack them with');
    await MeshoptDecoder.ready;
  }
  const levels = header.models.map((m) =>
    (m.packed ?? m.lods ?? []).map((L) => {
      const out = { count: L.count, split: L.split } as PeopleArrays;
      for (const k of ARRAYS) out[k] = unpacked(buf, blob, L[k], L.count);
      return out;
    }),
  );
  return { header, levels };
}

/** One array: where it is in the file, or decoded */
function unpacked(buf: ArrayBuffer, blob: number, [offset, size, dtype, codec, bytes]: Spec, count: number): Numbers {
  const Type = TYPES[dtype];
  if (!codec) return new Type(buf, blob + offset, size);
  const width = Type.BYTES_PER_ELEMENT;
  const src = new Uint8Array(buf, blob + offset, bytes);
  const out = new Uint8Array(size * width);
  if (codec === 'triangles') {
    MeshoptDecoder.decodeIndexBuffer(out, size, width, src);
    const index = new Type(out.buffer);
    // the codec starts some triangles at another corner (the same triangle,
    // the same way round): two bits each say how far to turn it back
    const turns = new Uint8Array(buf, blob + offset + bytes!, Math.ceil(size / 12));
    for (let t = 0, i = 0; i < size; t++, i += 3) {
      const turn = (turns[t >> 2] >> ((t & 3) * 2)) & 3;
      if (!turn) continue;
      const first = index[i];
      if (turn === 1) {
        index[i] = index[i + 2];
        index[i + 2] = index[i + 1];
        index[i + 1] = first;
      } else {
        index[i] = index[i + 1];
        index[i + 1] = index[i + 2];
        index[i + 2] = first;
      }
    }
    return index;
  }
  // (each corner's numbers were padded out to a multiple of four bytes for the codec)
  const per = (size * width) / count;
  const stride = (per + 3) & ~3;
  if (stride === per) {
    MeshoptDecoder.decodeVertexBuffer(out, count, stride, src);
    return new Type(out.buffer);
  }
  const padded = new Uint8Array(count * stride);
  MeshoptDecoder.decodeVertexBuffer(padded, count, stride, src);
  for (let i = 0, o = 0; i < count * stride; i += stride) for (let k = i; k < i + per; k++) out[o++] = padded[k];
  return new Type(out.buffer);
}

async function load(): Promise<HumanSet> {
  const [file, picture] = await fetchPeople();
  const pictureUrl = URL.createObjectURL(picture);
  const [buf, atlas] = await Promise.all([
    gunzip(file),
    new THREE.TextureLoader().loadAsync(pictureUrl).finally(() => URL.revokeObjectURL(pictureUrl)),
  ]);
  const { header, levels } = await readPeople(buf);

  // v counts from the top of the image; brightness is stored as linear ×½
  atlas.flipY = false;
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.repeat.set(1, header.atlas.vScale);
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;

  const models = header.models.map((m, mi) => ({
    name: m.name,
    sex: m.sex,
    skeleton: m.skeleton,
    lods: levels[mi].map((L) => {
      const g = new THREE.BufferGeometry();
      const pos = L.position;
      const p = new Float32Array(pos.length);
      for (let i = 0; i < p.length; i++) p[i] = (pos[i] / 32767) * header.scale.position;
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(L.normal, 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(L.uv, 2, true));
      g.setAttribute('boneIndex', new THREE.BufferAttribute(L.skinIndex, 4));
      // weights summing to exactly 1, or a figure far from the origin drifts
      const w8 = L.skinWeight;
      const w = new Float32Array(w8.length);
      for (let i = 0; i < w.length; i += 4) {
        const sum = w8[i] + w8[i + 1] + w8[i + 2] + w8[i + 3] || 1;
        for (let k = 0; k < 4; k++) w[i + k] = w8[i + k] / sum;
      }
      g.setAttribute('boneWeight', new THREE.BufferAttribute(w, 4));
      g.setAttribute('partId', new THREE.BufferAttribute(L.part, 1));
      const h8 = L.heavy;
      const h = new Float32Array(h8.length);
      for (let i = 0; i < h.length; i++) h[i] = (h8[i] / 127) * header.scale.heavy;
      g.setAttribute('heavy', new THREE.BufferAttribute(h, 3));
      const index = L.index;
      g.setIndex(new THREE.BufferAttribute(index, 1));
      // skin, eyes and shoes (closed, one side), then clothes and hair (both sides)
      g.addGroup(0, L.split, 0);
      g.addGroup(L.split, index.length - L.split, 1);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.2);
      return beneath(tuckIn(hangOver(g), m.skeleton.neck[1] + 0.02), m.skeleton.neck[1]);
    }),
  }));
  return { models, atlas };
}

/* --- Over the trousers ------------------------------------------------------------ */

/** How far outside the trousers a top hangs (m), and the most it's let out by */
const HANG = 0.007;
const LET_OUT = 0.04;
/** The trousers go on up under the top this far past its hem (m) */
const TURN_UP = 0.05;
/** The trousers are looked up by the way round the body they are, in this many parts */
const ROUND = 48;

/** How far out from the middle of the body, or of an arm or a leg, some cloth
    is (the corners that are `mine`), from one height to another: looking out
    along (dx, dz), at a height (-1 where there's none). (mx, mz) is that
    middle, the middle of the cloth over `mid` (the body's own is at x 0) */
function around(g: THREE.BufferGeometry, mine: (i: number) => boolean, body: boolean, from: number, mid = from, to = Infinity) {
  const index = g.index!.array;
  const pos = g.getAttribute('position').array;
  const part = g.getAttribute('partId').array;
  let xs = 0;
  let zs = 0;
  let n = 0;
  for (let i = 0; i < part.length; i++) {
    if (!mine(i) || pos[3 * i + 1] < mid || pos[3 * i + 1] > to) continue;
    xs += pos[3 * i];
    zs += pos[3 * i + 2];
    n++;
  }
  const mx = body ? 0 : xs / Math.max(1, n);
  const mz = zs / Math.max(1, n);
  const sector = (dx: number, dz: number) => Math.floor(((Math.atan2(dz, dx) / (Math.PI * 2) + 1) % 1) * ROUND) % ROUND;
  // their triangles, by the ways round they cover
  const round: number[][] = Array.from({ length: ROUND }, () => []);
  for (let t = 0; t < index.length; t += 3) {
    const v = [index[t], index[t + 1], index[t + 2]];
    if (!mine(v[0]) || Math.max(...v.map((i) => pos[3 * i + 1])) < from || Math.min(...v.map((i) => pos[3 * i + 1])) > to) continue;
    const s = v.map((i) => sector(pos[3 * i] - mx, pos[3 * i + 2] - mz));
    const first = s[0];
    // (a triangle is small: whichever way round from its first corner is nearer)
    const turn = s.map((q) => ((q - first + ROUND * 1.5) % ROUND) - ROUND / 2);
    for (let q = Math.min(...turn); q <= Math.max(...turn); q++) round[(first + q + ROUND) % ROUND].push(t);
  }
  const far = (dx: number, dz: number, y: number): number => {
    let most = -1;
    for (const t of round[sector(dx, dz)]) {
      const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
      // across (dx, dz) and up: where the line out goes through the triangle
      const across = (k: number) => (pos[k + 2] - mz) * dx - (pos[k] - mx) * dz;
      const [au, bu, cu] = [across(a), across(b), across(c)];
      const ay = pos[a + 1] - y;
      const by = pos[b + 1] - y;
      const cy = pos[c + 1] - y;
      const wa = bu * cy - cu * by;
      const wb = cu * ay - au * cy;
      const wc = au * by - bu * ay;
      const sum = wa + wb + wc;
      if (!sum || Math.min(wa / sum, wb / sum, wc / sum) < -1e-4) continue;
      const out = (k: number) => (pos[k] - mx) * dx + (pos[k + 2] - mz) * dz;
      most = Math.max(most, (wa * out(a) + wb * out(b) + wc * out(c)) / sum);
    }
    return most;
  };
  return { mx, mz, far };
}

/** How much of a corner is carried by the joints that are `which` (0 to 1) */
function carried(g: THREE.BufferGeometry, i: number, which: (bone: number) => boolean): number {
  const bones = g.getAttribute('boneIndex')?.array;
  const weights = g.getAttribute('boneWeight')?.array;
  if (!bones || !weights) return 0;
  let w = 0;
  for (let k = 0; k < 4; k++) if (which(bones[4 * i + k])) w += weights[4 * i + k];
  return w;
}

/** Whether a corner goes with an arm rather than the body */
const onArm = (g: THREE.BufferGeometry, i: number) => carried(g, i, (bone) => bone >= Joint.UpperL) > 0.2;

/**
 * A top worn outside the trousers hangs outside them. They were made apart,
 * each to fit the body, and a jumper that fits as closely as the waistband
 * under it had the waistband coming through it in a ragged stripe. So
 * wherever the trousers are further out from the middle than the top over
 * them, the top's let out to clear them; and there it goes with the hips as
 * the trousers do, so they stay clear when it moves. What of the trousers is
 * well up under the top is never seen, and it's cut away: on a lighter
 * figure, with few corners to let out, a hip still came through between two
 * of them. (In place: positions, and the joints that carry them; and what's
 * drawn.)
 */
export function hangOver(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position').array;
  const part = g.getAttribute('partId').array;
  let hem = Infinity;
  let waist = -Infinity;
  for (let i = 0; i < part.length; i++) {
    if (part[i] === 2) hem = Math.min(hem, pos[3 * i + 1]);
    else if (part[i] === 3) waist = Math.max(waist, pos[3 * i + 1]);
  }
  if (!(hem < waist)) return g;
  const { mz, far } = around(g, (i) => part[i] === 3, true, hem - 0.02, hem);
  const bones = g.getAttribute('boneIndex')?.array;
  const weights = g.getAttribute('boneWeight')?.array;
  const under: number[] = [];
  if (bones && weights) for (let i = 0; i < part.length; i++) if (part[i] === 3 && pos[3 * i + 1] > hem - 0.03) under.push(i);
  const carry: [number, number][] = [];
  for (let i = 0; i < part.length; i++) {
    const [x, y, z] = [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2] - mz];
    // (a cuff's down by the hip too, with the arms at the sides, and it's no hem)
    if (part[i] !== 2 || y > waist || onArm(g, i)) continue;
    const r = Math.hypot(x, z);
    if (r < 1e-3) continue;
    // (as far out as the trousers get within a finger's width up or down: it's cloth)
    const out = Math.max(far(x / r, z / r, y), far(x / r, z / r, y - 0.012), far(x / r, z / r, y + 0.012));
    const need = out + HANG - r;
    if (out < 0 || need <= 0 || need > LET_OUT) continue;
    pos[3 * i] += (x / r) * need;
    pos[3 * i + 2] += (z / r) * need;
    let near = -1;
    let best = Infinity;
    for (const j of under) {
      const d = (pos[3 * j] - pos[3 * i]) ** 2 + (pos[3 * j + 1] - y) ** 2 + (pos[3 * j + 2] - pos[3 * i + 2]) ** 2;
      if (d < best) [near, best] = [j, d];
    }
    if (near >= 0) carry.push([i, near]);
  }
  for (const [i, j] of carry) {
    for (let k = 0; k < 4; k++) {
      bones[4 * i + k] = bones[4 * j + k];
      weights[4 * i + k] = weights[4 * j + k];
    }
  }
  const top = around(g, (i) => part[i] === 2 && !onArm(g, i), true, hem);
  const hidden = Array.from(part, (id, i) => {
    const [x, y, z] = [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2] - top.mz];
    if (id !== 3 || y < hem + TURN_UP) return false;
    const r = Math.hypot(x, z);
    return r > 1e-3 && top.far(x / r, z / r, y) > r - 0.02;
  });
  const index = g.index!.array;
  const kept: number[] = [];
  const groups = g.groups.map(({ start, count, materialIndex }) => {
    const from = kept.length;
    for (let t = start; t < start + count; t += 3) if (!(hidden[index[t]] && hidden[index[t + 1]] && hidden[index[t + 2]])) kept.push(index[t], index[t + 1], index[t + 2]);
    return { from, count: kept.length - from, materialIndex };
  });
  if (groups.length) {
    g.setIndex(new THREE.BufferAttribute(index.slice(0, kept.length), 1));
    g.index!.array.set(kept);
    g.clearGroups();
    for (const q of groups) g.addGroup(q.from, q.count, q.materialIndex);
  }
  return g;
}

/** Only their arms and legs, for seeing them from their own eyes: a look down
    is at your hands and your knees, not at the inside of your hood. (The
    same figure, with fewer of its triangles: the caller's to dispose.) */
export function limbsOf(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const bones = g.getAttribute('boneIndex').array;
  const weights = g.getAttribute('boneWeight').array;
  const part = g.getAttribute('partId').array;
  // (a hem hangs on the thighs, but it's the top's)
  const limb = (i: number) => {
    let most = 4 * i;
    for (let k = 4 * i; k < 4 * i + 4; k++) if (weights[k] > weights[most]) most = k;
    const bone = bones[most];
    return bone >= Joint.UpperL || (bone >= Joint.ThighL && part[i] !== 2);
  };
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) out.setAttribute(name, attr);
  const index = g.index!.array;
  const kept: number[] = [];
  for (const { start, count, materialIndex } of g.groups) {
    const from = kept.length;
    for (let t = start; t < start + count; t += 3) if (limb(index[t]) && limb(index[t + 1]) && limb(index[t + 2])) kept.push(index[t], index[t + 1], index[t + 2]);
    out.addGroup(from, kept.length - from, materialIndex);
  }
  out.setIndex(kept);
  out.boundingSphere = g.boundingSphere;
  return out;
}

/* --- Under the clothes ------------------------------------------------------------ */

/** How far inside a top the skin under it is kept (m), and the most it's taken in by */
const INSIDE = 0.01;
const TAKE_IN = 0.045;
/** No sock comes higher than this (m) */
const SOCK = 0.42;

/**
 * What's under the clothes stays under them. The skin a top covers was cut
 * away, all but the edge of it, and at an armhole that came through; and a
 * sock goes up inside a trouser leg, and came through the slimmer ones at
 * the shin. So where cloth's behind either at the same height, it's taken
 * in to just inside: the body, each arm and each leg by itself. (In place,
 * and nothing over the `neck`.)
 */
export function beneath(g: THREE.BufferGeometry, neck: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position').array;
  const part = g.getAttribute('partId').array;
  const arm = Array.from(part, (_, i) => onArm(g, i));
  /** the skin (and a sock) that's `mine`, in under the cloth that's `over` it */
  const takeIn = (over: (i: number) => boolean, mine: (i: number) => boolean, body: boolean, to: number) => {
    let hem = Infinity;
    for (let i = 0; i < part.length; i++) if (over(i)) hem = Math.min(hem, pos[3 * i + 1]);
    if (!(hem < to)) return;
    const { mx, mz, far } = around(g, over, body, hem, hem, to);
    for (let i = 0; i < part.length; i++) {
      const [x, y, z] = [pos[3 * i] - mx, pos[3 * i + 1], pos[3 * i + 2] - mz];
      if (y < hem || y > to || !mine(i)) continue;
      const r = Math.hypot(x, z);
      if (r < 1e-3) continue;
      const cloth = far(x / r, z / r, y);
      const out = r - (cloth - INSIDE);
      if (cloth < 0 || out <= 0 || out > TAKE_IN) continue;
      const k = Math.max(0.2, 1 - out / r);
      pos[3 * i] = mx + x * k;
      pos[3 * i + 2] = mz + z * k;
    }
  };
  takeIn((i) => part[i] === 2 && !arm[i], (i) => part[i] === 0 && !arm[i], true, neck);
  for (const side of [-1, 1]) {
    const here = (i: number) => pos[3 * i] * side > 0;
    takeIn((i) => part[i] === 2 && arm[i] && here(i), (i) => part[i] === 0 && arm[i] && here(i), false, neck);
    takeIn((i) => part[i] === 3 && here(i), (i) => (part[i] === 0 || part[i] === 4) && here(i), false, SOCK);
  }
  return g;
}

/** How far skin goes on under a hem (m), and how far in from it: just past
    the edge, and further up */
const TUCKS: [number, number][] = [
  [0.035, 0.011],
  [0.095, 0.05],
];
/** A hole that starts under the chin's line and is over by this much above it is in the throat (m) */
const THROAT = 0.06;
/** (for a limb this far across from the middle, a thigh; less for a thinner one) */
const LIMB = 0.085;

/**
 * The skin ends where the clothes begin (what's under them was cut away),
 * edge to edge on a figure stood still. Walking, a thigh swings and the
 * shorts over it don't, quite: the edges part, and there was daylight
 * between a leg and its shorts, and a shin and its sock. So at each hem the
 * skin goes on a hand's width further in under the cloth, moving as the
 * edge of it does. (Not on the head, over `below`: a mouth's edge is meant
 * to be one; nor round anything that isn't a hem.)
 */
export function tuckIn(g: THREE.BufferGeometry, below: number): THREE.BufferGeometry {
  const index = g.index!.array;
  const pos = g.getAttribute('position').array;
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const part = g.getAttribute('partId').array;
  const count = part.length;
  const split = g.groups[0].count;
  // vertices in one place are one (they're doubled along the texture's seams)
  const at = new Map<string, number>();
  const one = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const k = `${Math.round(pos[3 * i] * 5000)},${Math.round(pos[3 * i + 1] * 5000)},${Math.round(pos[3 * i + 2] * 5000)}`;
    const was = at.get(k);
    if (was === undefined) at.set(k, i);
    one[i] = was ?? i;
  }
  // the skin's edges with a triangle on one side only: from, to, and that triangle's other corner
  const edges = new Map<string, [number, number, number] | null>();
  for (let t = 0; t < split; t += 3) {
    if (part[index[t]] !== 0) continue;
    const v = [one[index[t]], one[index[t + 1]], one[index[t + 2]]];
    for (let e = 0; e < 3; e++) {
      const a = v[e];
      const b = v[(e + 1) % 3];
      if (a === b) continue;
      const k = a < b ? `${a} ${b}` : `${b} ${a}`;
      edges.set(k, edges.has(k) ? null : [a, b, v[(e + 2) % 3]]);
    }
  }
  const next = new Map<number, [number, number][]>();
  for (const e of edges.values()) if (e) next.set(e[0], [...(next.get(e[0]) ?? []), [e[1], e[2]]]);
  // round each hem in turn, a simple loop of them
  const hems: { ring: number[]; inner: number[] }[] = [];
  const holes: number[][] = [];
  const seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const ring: number[] = [];
    const inner: number[] = [];
    let v = start;
    while (!seen.has(v)) {
      seen.add(v);
      const on = next.get(v);
      if (on?.length !== 1) break;
      ring.push(v);
      inner.push(on[0][1]);
      v = on[0][0];
    }
    const ys = ring.map((i) => pos[3 * i + 1]);
    if (v !== start || ring.length < 3 || ring.length > 64) continue;
    const top = Math.max(...ys);
    const low = Math.min(...ys);
    // (one shirt's fit cut a hole in the throat, over its collar, that you saw through)
    if (low < below && top >= below && top < below + THROAT) {
      holes.push(ring);
      continue;
    }
    if (top >= below || top - low >= 0.2) continue;
    // (round a limb: a bare middle, under a short top, goes in under nothing
    // that moves apart from it, and only came out through the front. A
    // neckline's round the middle too, but it's up by the neck, which turns)
    const middle = ring.reduce((sum, i) => sum + carried(g, i, (bone) => bone === Joint.Body), 0) / ring.length > 0.5;
    if (!middle || top > below - 0.12) hems.push({ ring, inner });
  }
  if (!hems.length && !holes.length) return g;

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const n = new THREE.Vector3();
  const more: { from: number; p: THREE.Vector3 }[] = [];
  const tris: number[] = [];
  const P = (i: number, out: THREE.Vector3) => out.set(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
  for (const { ring, inner } of hems) {
    const N = ring.length;
    // the way the skin was going as it ended: away from the triangle's far
    // corner, square to the hem, evened out with its neighbours'
    let way = ring.map((v, i) => {
      const w = ring[(i + 1) % N];
      P(v, a).add(P(w, b)).multiplyScalar(0.5).sub(P(inner[i], n));
      const along = P(w, b).sub(P(v, n)).normalize();
      return a.addScaledVector(along, -a.dot(along)).normalize().clone();
    });
    for (let k = 0; k < 3; k++) way = way.map((d, i) => d.clone().add(way[(i + N - 1) % N]).add(way[(i + 1) % N]).normalize());
    const mid = ring.reduce((m, v) => m.add(P(v, a)), new THREE.Vector3()).divideScalar(N);
    const size = ring.reduce((sum, v) => sum + P(v, a).sub(mid).length(), 0) / N;
    let was = ring;
    for (const [far, into] of TUCKS) {
      const now = ring.map((v, i) => {
        n.set(nrm.getX(v), nrm.getY(v), nrm.getZ(v));
        // (in towards the middle of the limb, but never through it)
        const k = Math.min(1, size / LIMB);
        const p = P(v, new THREE.Vector3()).addScaledVector(way[i], far * k).addScaledVector(n, -into * k);
        more.push({ from: v, p });
        return count + more.length - 1;
      });
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        // (the other way along the edge from the triangle it joins)
        tris.push(was[j], was[i], now[i], was[j], now[i], now[j]);
      }
      was = now;
    }
  }

  for (const ring of holes) {
    const mid = ring.reduce((m, v) => m.add(P(v, a)), new THREE.Vector3()).divideScalar(ring.length);
    const near = ring.reduce((m, v) => (P(v, a).distanceTo(mid) < P(m, b).distanceTo(mid) ? v : m));
    more.push({ from: near, p: mid });
    for (let i = 0; i < ring.length; i++) tris.push(ring[(i + 1) % ring.length], ring[i], count + more.length - 1);
  }

  const total = count + more.length;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const src = g.getAttribute(name) as THREE.BufferAttribute;
    const size = src.itemSize;
    const array = new (src.array.constructor as new (n: number) => THREE.TypedArray)(total * size);
    array.set(src.array);
    more.forEach(({ from, p }, i) => {
      for (let k = 0; k < size; k++) array[(count + i) * size + k] = name === 'position' ? p.getComponent(k) : src.array[from * size + k];
    });
    out.setAttribute(name, new THREE.BufferAttribute(array, size, src.normalized));
  }
  const all = new (total > 65535 ? Uint32Array : Uint16Array)(index.length + tris.length);
  all.set(index.subarray(0, split));
  all.set(tris, split);
  all.set(index.subarray(split), split + tris.length);
  out.setIndex(new THREE.BufferAttribute(all, 1));
  out.addGroup(0, split + tris.length, 0);
  out.addGroup(split + tris.length, index.length - split, 1);
  out.boundingSphere = g.boundingSphere;
  return out;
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
varying vec3 vKit;
varying vec4 vRest;
varying vec3 vSkinTone;
varying vec3 vSock;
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
// a football kit (kits.ts): what's printed on it, and the socks, boots and
// gloves, packed into the colours' spare numbers (all 0: their own clothes)
vKit = vec3(personTexel(1).a, 0.0, 0.0);
vRest = vec4(position, normal.z);
vSkinTone = skinTone.rgb;
vSock = vec3(0.0);
if (vKit.x > 0.5) {
  float feet = personTexel(2).a;
  vec3 q = vec3(floor(feet / 16384.0), floor(mod(feet, 16384.0) / 128.0), mod(feet, 128.0)) / 127.0;
  vSock = q * q;
  float more = personTexel(3).a - 1.0;
  float vest = floor(more / 16.0);
  float gloves = step(8.0, more - 16.0 * vest);
  float boots = (more - 16.0 * vest - 8.0 * gloves) / 7.0;
  vKit.y = vest;
  if (part == 4) vTint = vec3(0.2 + 1.3 * boots);
  if (part == 0 && gloves > 0.5) {
    if (boneIndex.x > 11.5) vTint = vec3(0.92);
    else if (boneIndex.x > 9.5) vTint = personTexel(2).rgb;
  }
}
vec3 shaped = position + heavy * skinTone.a;`;

/** hair and eyebrow cards are cut out by the texture's alpha */
const CUT = 'if (vPart > 0.5 && vPart < 1.5 && texel.a < 0.5) discard;';

/** a football kit's print sheet, shared by everyone (nothing on it until someone's in one) */
const printed = { value: null as THREE.Texture | null };

const KIT_PARS = /* glsl */ `
varying vec3 vKit;
varying vec4 vRest;
varying vec3 vSkinTone;
varying vec3 vSock;
uniform sampler2D printTex;`;

/** The kit, on whatever they were baked in: shorts to over the knee, the
    knee, socks under it (heights up a figure stood at rest, m); and the
    name and number across the back, or the word across the chest */
const KIT = /* glsl */ `
if (vKit.x > 0.5) {
  float soft = fwidth(vRest.y) + 0.002;
  if (vPart > 2.5 && vPart < 3.5) {
    tint = mix(tint, vSkinTone, 1.0 - smoothstep(0.575 - soft, 0.575 + soft, vRest.y));
    // (a band of the shirt's colour at the top of the sock would be lost at this size: plain)
    tint = mix(tint, vSock, 1.0 - smoothstep(0.445 - soft, 0.445 + soft, vRest.y));
  } else if (vKit.y > 0.5 && vPart > 1.5 && vPart < 2.5 && abs(vRest.x) > (vKit.y > 1.5 ? 0.15 : 0.186)) {
    // (a vest: the arm out of it, from the shoulder, and an edge to it)
    float edge = vKit.y > 1.5 ? 0.158 : 0.194;
    tint = mix(vSock, vSkinTone * 0.92, smoothstep(edge, edge + 0.004, abs(vRest.x)));
  } else if (vPart > 1.5 && vPart < 2.5 && abs(vRest.w) > 0.25) {
    float both = vKit.x - 0.5;
    float front = floor(both / ${(CELLS * CELLS).toFixed(1)});
    float cell = vRest.w < 0.0 ? floor(both - front * ${(CELLS * CELLS).toFixed(1)}) : front;
    vec2 at = vec2(0.5 - sign(-vRest.w) * vRest.x / 0.44, ((vKit.y > 1.5 ? 1.33 : 1.5) - vRest.y) / 0.46);
    if (cell > 0.5 && at.x > 0.02 && at.x < 0.98 && at.y > 0.02 && at.y < 0.98) {
      float lod = clamp(log2(soft * 556.0), 0.0, 4.0);
      vec4 ink = textureLod(printTex, (vec2(mod(cell, ${CELLS.toFixed(1)}), floor(cell / ${CELLS.toFixed(1)})) + at) / ${CELLS.toFixed(1)}, lod);
      tint = mix(tint, ink.rgb * 1.1, ink.a);
    }
  }
}`;

/** Someone real, from somewhere else (Visitors.tsx): see-through, lit from
    inside in a colour of their own (it's their top's), more round the edges,
    and less and less of them toward the ground */
const GHOST = /* glsl */ `
float edgeOn = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
float rim = edgeOn * edgeOn;
vec3 glow = vGlow;
float shade = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
outgoingLight = outgoingLight * 0.22 + glow * (0.5 + 1.2 * shade) + glow * rim * 1.7;
diffuseColor.a = mix(0.74, 1.0, rim) * mix(0.34, 1.0, smoothstep(0.0, 0.5, vRest.y));
`;
function ghostMaterial(atlas: THREE.Texture, bones: THREE.Texture, side: THREE.Side) {
  const m = bodyMaterial(atlas, bones, side);
  const body = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    body.call(m, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('varying vec3 vTint;', 'varying vec3 vTint;\nvarying vec3 vGlow;')
      .replace('vPart = partId;', 'vPart = partId;\nvGlow = personTexel(2).rgb;');
    shader.fragmentShader = shader.fragmentShader
      .replace('varying vec3 vTint;', 'varying vec3 vTint;\nvarying vec3 vGlow;')
      .replace('#include <opaque_fragment>', `${GHOST}\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'campus-human-ghost';
  m.transparent = true;
  m.depthWrite = false;
  return m;
}
/** Only how near they are, drawn first: so it's what's behind them that shows through, not their own far arm */
function veilMaterial(atlas: THREE.Texture, bones: THREE.Texture, side: THREE.Side) {
  const m = bodyMaterial(atlas, bones, side);
  m.transparent = true;
  m.colorWrite = false;
  return m;
}

function bodyMaterial(atlas: THREE.Texture, bones: THREE.Texture, side: THREE.Side) {
  const m = new THREE.MeshStandardMaterial({ map: atlas, side, roughness: 0.8, envMapIntensity: 0.5 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.boneTex = { value: bones };
    shader.uniforms.printTex = printed;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <beginnormal_vertex>', `${SKIN}\nvec3 objectNormal = mat3(skinM) * normal;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = (skinM * vec4(shaped, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vTint;\nvarying float vPart;\n${KIT_PARS}`)
      .replace(
        '#include <map_fragment>',
        `vec4 texel = texture2D(map, vMapUv);
        ${CUT}
        vec3 tint = vTint;
        // (plain cloth: whatever was printed on what the vest's painted over)
        if (vKit.y > 0.5 && vPart > 1.5 && vPart < 3.5) texel.rgb = mix(texel.rgb, vec3(0.46), 0.82);
        ${KIT}
        diffuseColor.rgb *= 2.0 * texel.rgb * tint;`,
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

  /** `ghosts`: see-through, each lit in the colour given for their top */
  constructor(set: HumanSet, max: number, ghosts = false) {
    this.models = set.models;
    this.data = new Float32Array(ROW * max * 4);
    this.bones = new THREE.DataTexture(this.data, ROW, max, THREE.RGBAFormat, THREE.FloatType);
    this.bones.magFilter = this.bones.minFilter = THREE.NearestFilter;
    this.bones.generateMipmaps = false;
    this.bones.needsUpdate = true;
    const make = ghosts ? ghostMaterial : bodyMaterial;
    const front = make(set.atlas, this.bones, THREE.FrontSide);
    const both = make(set.atlas, this.bones, THREE.DoubleSide);
    const veil = ghosts ? [THREE.FrontSide, THREE.DoubleSide].map((s) => veilMaterial(set.atlas, this.bones, s as THREE.Side)) : null;
    const depth = depthMaterial(this.bones);
    this.materials = [front, both, depth, ...(veil ?? [])];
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
        mesh.castShadow = li < 2 && !ghosts;
        mesh.receiveShadow = true;
        mesh.customDepthMaterial = depth;
        mesh.visible = false;
        if (veil) {
          const first = new THREE.Mesh(g, veil);
          first.frustumCulled = false;
          first.renderOrder = 2;
          mesh.renderOrder = 3;
          mesh.receiveShadow = false;
          mesh.userData.noAO = first.userData.noAO = true;
          mesh.add(first);
        }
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
  colours(row: number, skin: THREE.Color, hair: THREE.Color, top: THREE.Color, bottom: THREE.Color, heavy: number, kit?: Kit | null) {
    const d = this.data;
    const k = kit ? paintOf(kit) : null;
    if (k) printed.value = prints();
    else printed.value ??= noPrints();
    let o = (row * ROW + COLOURS) * 4;
    for (const c of k ? [skin, hair, k.top, k.shorts] : [skin, hair, top, bottom]) {
      d[o] = c.r;
      d[o + 1] = c.g;
      d[o + 2] = c.b;
      d[o + 3] = 0;
      o += 4;
    }
    o = (row * ROW + COLOURS) * 4;
    d[o + 3] = heavy;
    // (what's on it, and the feet and hands: SKIN has how they're read)
    d[o + 7] = k ? k.print : 0;
    d[o + 11] = k ? k.feet : 0;
    d[o + 15] = k ? k.keeper : 0;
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
