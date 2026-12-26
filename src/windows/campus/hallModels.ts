/* hallModels — what's in the dunk contest's hall (DunkHall.tsx), built: the
   floor and its lines, the basket on its stand with a net that gives, the
   judges' table and their cards, the scoreboard over it, and whatever's
   wheeled out to be jumped over.

   Everything's in the hall's frame (contestDunk.ts): x across, y up from the
   floor, z out from under the rim. A prop's in its own: z the way the
   dunker comes from, its middle at the origin. */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropId } from './contestJudge';
import { JUDGES } from './contestJudge';
import { TABLE } from './contestShow';
import { buildVehicle } from './vehicle';

const RIM = 3.05;
const FONT = '"Arial Narrow", Impact, "Helvetica Neue", sans-serif';
const HEAVY = 'Impact, "Arial Black", "Arial Narrow", sans-serif';

type Kept = { geometries: THREE.BufferGeometry[]; materials: THREE.Material[]; textures: THREE.Texture[] };
/** Something built, and how to be rid of it */
export type Built<T = object> = T & { root: THREE.Group; dispose: () => void };
function keeper() {
  const kept: Kept = { geometries: [], materials: [], textures: [] };
  const geo = <G extends THREE.BufferGeometry>(g: G) => (kept.geometries.push(g), g);
  const mat = <M extends THREE.Material>(m: M) => (kept.materials.push(m), m);
  const tex = <T extends THREE.Texture>(t: T) => (kept.textures.push(t), t);
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo(g), m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    return o;
  };
  const dispose = () => {
    for (const k of [...kept.geometries, ...kept.materials, ...kept.textures]) k.dispose();
  };
  return { geo, mat, tex, mesh, dispose };
}
function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 8) => {
  const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  const m = a.clone().add(b).multiplyScalar(0.5);
  return g.translate(m.x, m.y, m.z);
};
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/* --- The floor -------------------------------------------------------------------------------------- */

/** Half a court: how wide, and from the end line to halfway (m); the rim's this far in from the end line */
const WIDE = 15.24;
const LONG = 14.33;
const IN = 1.575;
const PX = 128;

/** Half of it, painted: the lines, the key, the middle of the circle */
function courtTexture(): THREE.CanvasTexture {
  const w = Math.round(WIDE * PX);
  const h = Math.round(LONG * PX);
  let seed = 9;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return canvas(w, h, (g) => {
    // boards of maple, the length of the floor, each its own colour
    const plank = 0.058 * PX;
    for (let x = 0; x < w; x += plank) {
      let y = -rand() * 260;
      while (y < h) {
        const l = 130 + rand() * 260;
        const k = rand();
        g.fillStyle = `hsl(${31 + k * 5} ${54 + k * 10}% ${59 + (rand() - 0.5) * 9}%)`;
        g.fillRect(x, y, plank + 1, l + 1);
        g.fillStyle = 'rgba(60,30,10,0.16)';
        g.fillRect(x, y, plank, 1);
        for (let i = 0; i < 3; i++) {
          g.fillStyle = `rgba(90,50,20,${0.03 + rand() * 0.05})`;
          g.fillRect(x + rand() * plank, y, 1, l);
        }
        y += l;
      }
      g.fillStyle = 'rgba(60,30,10,0.2)';
      g.fillRect(x, 0, 1, h);
    }
    // (the end line's at the bottom of the picture: y up the floor from it)
    const X = (s: number) => (s / WIDE + 0.5) * w;
    const Y = (d: number) => h - ((d + IN) / LONG) * h;
    const line = (n = 0.05) => {
      g.strokeStyle = '#fdfdfb';
      g.lineWidth = n * PX;
    };
    // the key, painted, and a band of it round the arc
    const red = '#a5122c';
    g.fillStyle = red;
    g.globalAlpha = 0.95;
    g.fillRect(X(-2.44), Y(4.19), 4.88 * PX, (4.19 + IN) * PX);
    g.globalAlpha = 1;
    line();
    g.strokeRect(X(-2.44), Y(4.19), 4.88 * PX, (4.19 + IN) * PX);
    g.beginPath();
    g.arc(X(0), Y(4.19), 1.83 * PX, Math.PI, 0);
    g.stroke();
    g.setLineDash([0.36 * PX, 0.3 * PX]);
    g.beginPath();
    g.arc(X(0), Y(4.19), 1.83 * PX, 0, Math.PI);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.arc(X(0), Y(0), 1.22 * PX, Math.PI, 0);
    g.stroke();
    // the three-point line: up from the end line, and round
    const r = 7.24;
    const s = 6.7;
    const a = Math.acos(s / r);
    g.beginPath();
    g.moveTo(X(-s), Y(-IN));
    g.lineTo(X(-s), Y(r * Math.sin(a)));
    g.arc(X(0), Y(0), r * PX, Math.PI + a, -a);
    g.lineTo(X(s), Y(-IN));
    g.stroke();
    // round the outside
    line(0.1);
    g.strokeRect(0.05 * PX, -20, w - 0.1 * PX, h + 20 - 0.05 * PX);
    // halfway, and half the circle in the middle: a tartan roundel
    g.save();
    g.beginPath();
    g.arc(X(0), 0, 1.83 * PX, 0, Math.PI);
    g.closePath();
    g.clip();
    g.fillStyle = red;
    g.fillRect(X(-2), 0, 4 * PX, 2 * PX);
    for (let i = -6; i <= 6; i++) {
      g.fillStyle = 'rgba(10,8,12,0.5)';
      g.fillRect(X(i * 0.42 - 0.08), 0, 0.16 * PX, 2 * PX);
      g.fillRect(X(-2), i * 0.42 * PX, 4 * PX, 0.16 * PX);
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillRect(X(i * 0.42 + 0.17), 0, 0.022 * PX, 2 * PX);
      g.fillRect(X(-2), (i * 0.42 + 0.25) * PX, 4 * PX, 0.022 * PX);
    }
    g.restore();
    line();
    g.beginPath();
    g.arc(X(0), 0, 1.83 * PX, 0, Math.PI);
    g.stroke();
    g.fillStyle = '#fdfdfb';
    g.fillRect(0, 0, w, 0.025 * PX);
    // what it says on the floor, either side, to be read from the seats behind the basket's far end
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const side of [-1, 1]) {
      g.save();
      g.translate(X(side * 4.75), Y(9.9));
      g.rotate(Math.PI);
      g.fillStyle = red;
      g.font = `900 ${0.62 * PX}px ${HEAVY}`;
      g.fillText('SLAM DUNK', 0, -0.36 * PX, 4.6 * PX);
      g.fillStyle = '#17181d';
      g.font = `900 ${0.62 * PX}px ${HEAVY}`;
      g.fillText('CONTEST', 0, 0.36 * PX, 4.6 * PX);
      g.restore();
    }
  });
}
/** round the outside of it: dark, with who it is along the end */
function apronTexture(): THREE.CanvasTexture {
  return canvas(2048, 256, (g) => {
    g.fillStyle = '#15161c';
    g.fillRect(0, 0, 2048, 256);
    g.fillStyle = '#f4f4f2';
    g.font = `900 150px ${HEAVY}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('CARNEGIE MELLON', 1024, 136, 1500);
  });
}

/** The floor: the court, both halves, and the dark round it. `shine`: a material's shader, given what's mirrored in it */
export function buildFloor(half: number, behind: number, far: number, shine: (m: THREE.MeshStandardMaterial) => void): Built<{ surfaces: THREE.Mesh[] }> {
  const k = keeper();
  const root = new THREE.Group();
  const court = k.tex(courtTexture());
  const wood = k.mat(new THREE.MeshStandardMaterial({ map: court, roughness: 0.34, metalness: 0 }));
  const dark = k.mat(new THREE.MeshStandardMaterial({ color: '#15161c', roughness: 0.4 }));
  const named = k.mat(new THREE.MeshStandardMaterial({ map: k.tex(apronTexture()), roughness: 0.4 }));
  for (const m of [wood, dark, named]) shine(m);
  const surfaces: THREE.Mesh[] = [];
  const lay = (w: number, l: number, m: THREE.Material, x: number, y: number, z: number, turn = 0) => {
    const o = k.mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).rotateY(turn), m, x, y, z);
    o.castShadow = false;
    surfaces.push(o);
    root.add(o);
  };
  // (its picture's bottom is the end line, which is this end: turned to face out)
  lay(WIDE, LONG, wood, 0, 0.012, LONG / 2 - IN, Math.PI);
  lay(WIDE, LONG, wood, 0, 0.012, LONG * 1.5 - IN, 0);
  lay(half * 2 + 2, behind + far + 2, dark, 0, 0, (far - behind) / 2);
  lay(9.6, 1.2, named, 0, 0.014, -IN - 0.95);
  return { root, surfaces, dispose: k.dispose };
}

/* --- The basket ----------------------------------------------------------------------------------------- */

/** The net's depth, and its width at the top and the bottom (m) */
const NET = { deep: 0.42, top: 0.226, foot: 0.125 };
const NET_VERT = /* glsl */ `
uniform float uThrough;
uniform float uThrough2;
uniform float uSwing;
float bulge(float deep, float since) {
  if (since < 0.0 || since > 0.6) return 0.0;
  // the ball on its way down it, pushing it out
  float at = 4.4 * since + 4.9 * since * since - 0.02;
  float d = deep - at;
  float r = sqrt(max(0.0, 0.0169 - d * d));
  return r;
}
float flick(float since) { return since < 0.07 ? 0.0 : exp(-(since - 0.07) * 4.6) * sin((since - 0.07) * 17.0); }`;
const NET_MOVE = /* glsl */ `
float deep = -transformed.y;
float wide = length(transformed.xz);
float push = max(bulge(deep, uThrough), bulge(deep, uThrough2));
if (push > wide) transformed.xz *= push / max(wide, 1e-4);
// then the foot of it whipped up after, and back
float whip = uThrough >= 0.0 && uThrough < 2.2 ? flick(uThrough) : 0.0;
if (uThrough2 >= 0.0 && uThrough2 < 2.2) whip += flick(uThrough2);
float low = deep / ${NET.deep.toFixed(2)};
transformed.y += 0.2 * whip * low * low;
transformed.xz *= 1.0 + 0.35 * abs(whip) * low;
transformed.x += uSwing * low * low * 0.09;`;

export type Basket = Built<{ /** the rim and the net, on their hinge at the board */ hinge: THREE.Group; board: THREE.Group; edge: THREE.MeshBasicMaterial; net: { uThrough: { value: number }; uThrough2: { value: number }; uSwing: { value: number } } }>;
export function buildBasket(): Basket {
  const k = keeper();
  const root = new THREE.Group();
  const pad = k.mat(new THREE.MeshStandardMaterial({ color: '#a5122c', roughness: 0.55 }));
  const steel = k.mat(new THREE.MeshStandardMaterial({ color: '#565b66', roughness: 0.38, metalness: 0.55 }));
  const white = k.mat(new THREE.MeshStandardMaterial({ color: '#f5f5f3', roughness: 0.4 }));
  const orange = k.mat(new THREE.MeshStandardMaterial({ color: '#ff5414', roughness: 0.32, metalness: 0.35, emissive: '#5a1600', emissiveIntensity: 0.6 }));
  const glass = k.mat(new THREE.MeshPhysicalMaterial({ color: '#dfe9f2', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));

  // the stand: its base on the floor behind, padded, and the arm out over
  const said = k.tex(
    canvas(256, 512, (g) => {
      g.fillStyle = '#a5122c';
      g.fillRect(0, 0, 256, 512);
      g.fillStyle = '#ffffff';
      g.font = `900 118px ${HEAVY}`;
      g.textAlign = 'center';
      g.fillText('CMU', 128, 250);
      g.font = `700 30px ${FONT}`;
      g.fillText('TARTANS', 128, 296);
    }),
  );
  const front = k.mat(new THREE.MeshStandardMaterial({ map: said, roughness: 0.55 }));
  const base = k.mesh(new THREE.BoxGeometry(1.15, 2.05, 0.5), pad, 0, 1.03, -2.75);
  base.material = [pad, pad, pad, pad, front, pad] as unknown as THREE.Material;
  root.add(base, k.mesh(new THREE.BoxGeometry(1.7, 0.5, 2.1), steel, 0, 0.26, -4.0));
  for (const x of [-0.24, 0.24]) root.add(k.mesh(rod(v3(x, 1.5, -3.2), v3(x * 0.8, 3.36, -0.62), 0.075), steel), k.mesh(rod(v3(x, 0.6, -4.6), v3(x * 0.7, 3.5, -0.7), 0.05), steel));

  // the board, in its frame, with the box on it, lit round the edge
  const board = new THREE.Group();
  board.position.set(0, 3.43, -0.39);
  const pane = k.mesh(new THREE.BoxGeometry(1.8, 1.05, 0.03), glass);
  pane.castShadow = false;
  pane.renderOrder = 2;
  board.add(pane);
  const strip = (w: number, h: number, x: number, y: number, m: THREE.Material, z = 0, d = 0.045) => {
    const o = k.mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z);
    board.add(o);
    return o;
  };
  for (const y of [-0.525, 0.525]) strip(1.86, 0.045, 0, y, white);
  for (const x of [-0.905, 0.905]) strip(0.045, 1.05, x, 0, white);
  strip(1.86, 0.075, 0, -0.56, pad, 0, 0.09);
  for (const y of [-0.31, 0.14]) strip(0.61, 0.05, 0, y, white, 0.017, 0.004);
  for (const x of [-0.28, 0.28]) strip(0.05, 0.5, x, -0.085, white, 0.017, 0.004);
  const edge = k.mat(new THREE.MeshBasicMaterial({ color: '#3a0a10', toneMapped: false }));
  for (const y of [-0.495, 0.495]) strip(1.76, 0.014, 0, y, edge, 0.02, 0.012);
  for (const x of [-0.874, 0.874]) strip(0.014, 0.99, x, 0, edge, 0.02, 0.012);
  root.add(board);

  // the rim, hinged where it's bolted to the board: it gives, and springs back
  const hinge = new THREE.Group();
  hinge.position.set(0, RIM - 0.03, -0.37);
  const ring = k.mesh(new THREE.TorusGeometry(0.2375, 0.0098, 12, 48).rotateX(Math.PI / 2), orange, 0, 0.03, 0.37);
  hinge.add(ring, k.mesh(new THREE.BoxGeometry(0.2, 0.11, 0.05), orange, 0, -0.02, 0.02), k.mesh(new THREE.BoxGeometry(0.13, 0.014, 0.16), orange, 0, 0.026, 0.09));
  for (const x of [-0.055, 0.055]) hinge.add(k.mesh(rod(v3(x, -0.06, 0.03), v3(x * 1.9, 0.02, 0.17), 0.008), orange));
  // the net: cords crossing over, narrower as it goes down
  const cords: THREE.BufferGeometry[] = [];
  const LOOPS = 12;
  const ROWS = 6;
  const knot = (i: number, j: number) => {
    const u = j / ROWS;
    const a = ((i + (j % 2) / 2) / LOOPS) * Math.PI * 2;
    const r = NET.top + (NET.foot - NET.top) * Math.pow(u, 0.72);
    return v3(Math.cos(a) * r, -NET.deep * u, Math.sin(a) * r);
  };
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < LOOPS; i++) {
      const to = j % 2 ? [i, i + 1] : [i, i - 1];
      for (const n of to) {
        const [a, b] = [knot(i, j), knot(n, j + 1)];
        // (in a few pieces, to bend)
        const g = rod(a, b, 0.0042, 4);
        cords.push(g);
      }
    }
  const cord = k.mat(new THREE.MeshStandardMaterial({ color: '#f7f7f4', roughness: 0.85, emissive: '#3a3a3a' }));
  const net = { uThrough: { value: -1 }, uThrough2: { value: -1 }, uSwing: { value: 0 } };
  cord.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, net);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${NET_VERT}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${NET_MOVE}`);
  };
  const hung = k.mesh(mergeGeometries(cords), cord, 0, 0.02, 0.37);
  for (const c of cords) c.dispose();
  hung.frustumCulled = false;
  hinge.add(hung);
  root.add(hinge);
  return { root, hinge, board, edge, net, dispose: k.dispose };
}

/* --- The judges' table ------------------------------------------------------------------------------------ */

/** A card for each score there is */
function cardTexture(n: number): THREE.CanvasTexture {
  return canvas(256, 320, (g) => {
    const gold = n === 50;
    g.fillStyle = gold ? '#f2c14a' : '#fbfbf9';
    g.fillRect(0, 0, 256, 320);
    g.strokeStyle = gold ? '#7a5205' : '#a5122c';
    g.lineWidth = 14;
    g.strokeRect(14, 14, 228, 292);
    g.fillStyle = gold ? '#201400' : '#15161c';
    g.font = `900 208px ${HEAVY}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(n), 128, 176, 206);
  });
}
export type Table = Built<{ /** put the i'th card up, `up` of the way (0 … 1), with a score on it */ card: (i: number, up: number, score: number) => void }>;
export function buildTable(): Table {
  const k = keeper();
  const root = new THREE.Group();
  const long = TABLE.gap * 5 + 0.35;
  const mid = TABLE.from + TABLE.gap * 2;
  const top = k.mat(new THREE.MeshStandardMaterial({ color: '#16171c', roughness: 0.3 }));
  const front = k.mat(
    new THREE.MeshBasicMaterial({
      toneMapped: false,
      map: k.tex(
        canvas(2048, 256, (g) => {
          const w = g.createLinearGradient(0, 0, 2048, 0);
          w.addColorStop(0, '#6d0a1d');
          w.addColorStop(0.5, '#c41230');
          w.addColorStop(1, '#6d0a1d');
          g.fillStyle = w;
          g.fillRect(0, 0, 2048, 256);
          g.textAlign = 'center';
          JUDGES.forEach((j, i) => {
            // (the first of them's nearest the basket: on the left, looking at them from the floor)
            const x = ((i + 0.5) / 5) * 2048;
            g.fillStyle = 'rgba(0,0,0,0.34)';
            g.fillRect(x - 190, 60, 380, 136);
            g.fillStyle = '#ffffff';
            g.font = `900 78px ${HEAVY}`;
            g.fillText(j.name, x, 138, 350);
            g.fillStyle = '#ffd9a0';
            g.font = `600 34px ${FONT}`;
            g.fillText(j.says.toUpperCase(), x, 180, 350);
          });
        }),
      ),
    }),
  );
  front.color.setScalar(0.85);
  root.add(k.mesh(new THREE.BoxGeometry(0.72, 0.05, long + 0.1), top, TABLE.s, 0.79, mid), k.mesh(new THREE.BoxGeometry(0.06, 0.78, long), top, TABLE.s - 0.29, 0.39, mid));
  const panel = k.mesh(new THREE.PlaneGeometry(long - 0.06, 0.62).rotateY(-Math.PI / 2), front, TABLE.s - 0.325, 0.41, mid);
  panel.castShadow = false;
  root.add(panel);
  // a microphone and something to drink, each
  const chrome = k.mat(new THREE.MeshStandardMaterial({ color: '#0f1013', roughness: 0.4, metalness: 0.5 }));
  const water = k.mat(new THREE.MeshStandardMaterial({ color: '#cfe6f5', roughness: 0.15, transparent: true, opacity: 0.6 }));
  const cards: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  const faces = new Map<number, THREE.CanvasTexture>();
  const back = k.mat(new THREE.MeshStandardMaterial({ color: '#a5122c', roughness: 0.6 }));
  for (let i = 0; i < 5; i++) {
    const z = TABLE.from + TABLE.gap * i;
    root.add(k.mesh(rod(v3(TABLE.s + 0.08, 0.81, z - 0.3), v3(TABLE.s - 0.04, 1.0, z - 0.24), 0.007), chrome), k.mesh(new THREE.SphereGeometry(0.024, 10, 8), chrome, TABLE.s - 0.045, 1.01, z - 0.238), k.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.19, 12), water, TABLE.s + 0.1, 0.91, z + 0.32));
    const m = k.mat(new THREE.MeshStandardMaterial({ roughness: 0.55, emissive: '#ffffff', emissiveIntensity: 0.18 }));
    const card = k.mesh(new THREE.PlaneGeometry(0.4, 0.5).rotateY(-Math.PI / 2), m, TABLE.s + 0.2, 1.3, z) as (typeof cards)[number];
    const rear = k.mesh(new THREE.PlaneGeometry(0.4, 0.5).rotateY(Math.PI / 2), back, 0.004, 0, 0);
    card.add(rear);
    card.visible = false;
    cards.push(card);
    root.add(card);
  }
  return {
    root,
    card: (i, up, score) => {
      const c = cards[i];
      c.visible = up > 0.01;
      if (!c.visible) return;
      let t = faces.get(score);
      if (!t) faces.set(score, (t = k.tex(cardTexture(score))));
      if (c.material.map !== t) {
        c.material.map = c.material.emissiveMap = t;
        c.material.needsUpdate = true;
      }
      // (up from behind the table, tipped back a little, and a shake as it gets there)
      c.position.y = 0.72 + 0.8 * up;
      c.rotation.z = -0.5 * (1 - up) - 0.06;
    },
    dispose: k.dispose,
  };
}

/* --- What's jumped over -------------------------------------------------------------------------------------- */

/** A car you can stand next to: nose along +x, `high` to its roof, with a hole in that if it's a `sunroof` */
function wagon(k: ReturnType<typeof keeper>, colour: string, high: number, long: number, sunroof = false): THREE.Group {
  const root = new THREE.Group();
  const paint = k.mat(new THREE.MeshPhysicalMaterial({ color: colour, roughness: 0.3, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06 }));
  const glass = k.mat(new THREE.MeshPhysicalMaterial({ color: '#0b0f14', roughness: 0.08, metalness: 0.1, clearcoat: 1 }));
  const dark = k.mat(new THREE.MeshStandardMaterial({ color: '#15161a', roughness: 0.65 }));
  const alloy = k.mat(new THREE.MeshStandardMaterial({ color: '#c9ccd2', roughness: 0.25, metalness: 0.9 }));
  const white = k.mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.4, 2.2), toneMapped: false }));
  const red = k.mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 0.06, 0.05), toneMapped: false }));
  const h = long / 2;
  const belt = high * 0.6;
  const axle = [h - 0.9, -h + 0.95];
  const R = 0.37;
  /** cut out of a sheet, as deep as it's wide, its edges rounded over */
  const slab = (s: THREE.Shape, wide: number, round: number) => new THREE.ExtrudeGeometry(s, { depth: wide - round * 2, bevelEnabled: true, bevelSize: round, bevelThickness: round, bevelSegments: 5, curveSegments: 20 }).translate(0, 0, -(wide - round * 2) / 2);
  // the body, up to the windows: over the wheels in arches
  const b = new THREE.Shape();
  b.moveTo(-h + 0.12, 0.42);
  for (const x of [axle[1], axle[0]]) {
    b.lineTo(x - R - 0.08, 0.36);
    b.absarc(x, 0.38, R + 0.08, Math.PI, 0, true);
  }
  b.lineTo(h - 0.14, 0.4);
  b.quadraticCurveTo(h - 0.02, 0.5, h - 0.04, belt - 0.24);
  b.quadraticCurveTo(h - 0.08, belt - 0.1, h - 0.42, belt - 0.05);
  b.lineTo(h - 1.32, belt + 0.03);
  b.lineTo(-h + 0.14, belt + 0.03);
  b.quadraticCurveTo(-h + 0.03, belt - 0.05, -h + 0.05, 0.62);
  b.closePath();
  root.add(k.mesh(slab(b, 1.9, 0.09), paint));
  // the cabin: all of it glass, narrower, with a painted roof and posts laid on it
  const front = h - 1.32;
  const c = new THREE.Shape();
  c.moveTo(-h + 0.2, belt - 0.04);
  c.lineTo(front, belt - 0.04);
  c.quadraticCurveTo(front - 0.42, high - 0.22, front - 0.72, high - 0.09);
  c.lineTo(-h + 0.52, high - 0.09);
  c.quadraticCurveTo(-h + 0.3, high - 0.14, -h + 0.2, belt - 0.04);
  root.add(k.mesh(slab(c, 1.66, 0.1), glass));
  const r = new THREE.Shape();
  r.moveTo(-h + 0.42, high - 0.09);
  r.lineTo(front - 0.62, high - 0.09);
  r.quadraticCurveTo(front - 0.86, high - 0.02, front - 1.1, high - 0.015);
  r.lineTo(-h + 0.8, high - 0.015);
  r.quadraticCurveTo(-h + 0.5, high - 0.02, -h + 0.42, high - 0.09);
  root.add(k.mesh(slab(r, 1.62, 0.05), paint));
  for (const z of [-0.825, 0.825]) {
    for (const [x0, x1] of [[0.1, 0.13], [-h + 1.15, -h + 1.08]]) root.add(k.mesh(rod(v3(x0, belt, z), v3(x1, high - 0.09, z * 0.93), 0.035, 6), paint));
    // the mirrors, the handles, a rail along the roof
    root.add(k.mesh(new THREE.BoxGeometry(0.16, 0.13, 0.2), paint, front - 0.2, belt + 0.12, z * 1.24), k.mesh(new THREE.BoxGeometry(0.18, 0.025, 0.02), alloy, 0.02, belt - 0.14, z * 1.153), k.mesh(new THREE.BoxGeometry(0.18, 0.025, 0.02), alloy, -1.0, belt - 0.14, z * 1.153));
    if (!sunroof) root.add(k.mesh(rod(v3(-h + 0.7, high + 0.035, z * 0.82), v3(front - 1.0, high + 0.035, z * 0.82), 0.016), alloy));
    root.add(k.mesh(new THREE.BoxGeometry(long - 1.9, 0.09, 0.05), dark, 0, 0.34, z * 1.13));
  }
  if (sunroof) root.add(k.mesh(new THREE.BoxGeometry(0.86, 0.012, 0.84), dark, -0.12, high + 0.038, 0), k.mesh(new THREE.BoxGeometry(0.5, 0.02, 0.84), glass, -0.82, high + 0.052, 0));
  // the grille and the lamps, front and back
  root.add(k.mesh(new THREE.BoxGeometry(0.05, 0.22, 1.05), dark, h - 0.0, 0.68, 0), k.mesh(new THREE.BoxGeometry(0.06, 0.1, 1.6), dark, h - 0.03, 0.46, 0));
  for (const z of [-0.7, 0.7]) root.add(k.mesh(new THREE.BoxGeometry(0.05, 0.07, 0.36), white, h - 0.005, belt - 0.21, z), k.mesh(new THREE.BoxGeometry(0.05, 0.16, 0.24), red, -h - 0.0, belt - 0.16, z));
  root.add(k.mesh(new THREE.BoxGeometry(0.05, 0.02, 1.2), red, -h - 0.002, belt - 0.1, 0));
  // the wheels
  const tyre = k.geo(new THREE.CylinderGeometry(R, R, 0.24, 32).rotateX(Math.PI / 2));
  const rimG = k.geo(mergeGeometries([new THREE.TorusGeometry(R * 0.68, 0.022, 8, 32), new THREE.CylinderGeometry(0.06, 0.06, 0.05, 16).rotateX(Math.PI / 2), ...Array.from({ length: 5 }, (_, i) => new THREE.BoxGeometry(R * 0.66, 0.06, 0.035).translate(R * 0.34, 0, 0).rotateZ((i / 5) * Math.PI * 2))]));
  for (const x of axle)
    for (const z of [-1, 1]) {
      const t = new THREE.Mesh(tyre, dark);
      t.position.set(x, R, z * 0.82);
      const w = new THREE.Mesh(rimG, alloy);
      w.position.set(x, R, z * 0.945);
      t.castShadow = w.castShadow = true;
      root.add(t, w);
    }
  return root;
}

/** Carnegie Mellon's Fence, or enough of it to jump */
function fence(k: ReturnType<typeof keeper>): THREE.Group {
  const root = new THREE.Group();
  const said = k.tex(
    canvas(1024, 256, (g) => {
      g.fillStyle = '#f6f2e7';
      g.fillRect(0, 0, 1024, 256);
      const drip = ['#c41230', '#1b3a78', '#f2c14a', '#0f7f6b'];
      for (let i = 0; i < 90; i++) {
        g.fillStyle = drip[i % 4];
        g.globalAlpha = 0.16;
        g.fillRect((i * 137) % 1024, 0, 5 + (i % 7), 30 + ((i * 53) % 200));
      }
      g.globalAlpha = 1;
      g.fillStyle = '#c41230';
      g.font = `900 170px ${HEAVY}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('JUMP THE FENCE', 512, 138, 980);
    }),
  );
  const paint = k.mat(new THREE.MeshStandardMaterial({ map: said, roughness: 0.75 }));
  const wood = k.mat(new THREE.MeshStandardMaterial({ color: '#f1ecdf', roughness: 0.8 }));
  for (const [y, h] of [[1.0, 0.24], [0.68, 0.24], [0.36, 0.24]]) {
    const g = new THREE.BoxGeometry(3.4, h, 0.07);
    // (the letters go down over all three)
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, (y - 0.24 + (uv.getY(i) - 0.5) * h) / 0.88);
    root.add(k.mesh(g, paint, 0, y, 0));
  }
  for (const x of [-1.62, -0.55, 0.55, 1.62]) root.add(k.mesh(new THREE.BoxGeometry(0.13, 1.14, 0.16), wood, x, 0.57, -0.02));
  return root;
}

/** A concert grand, lid down */
function piano(k: ReturnType<typeof keeper>): THREE.Group {
  const root = new THREE.Group();
  const black = k.mat(new THREE.MeshPhysicalMaterial({ color: '#08080a', roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.04 }));
  const ivory = k.mat(new THREE.MeshStandardMaterial({ color: '#f6f3ea', roughness: 0.35 }));
  const brass = k.mat(new THREE.MeshStandardMaterial({ color: '#c9a04a', roughness: 0.3, metalness: 0.9 }));
  // its outline from above: straight down the bass side, curved in along the treble, the keys at one end
  const s = new THREE.Shape();
  s.moveTo(-1.15, -0.74);
  s.lineTo(-1.15, 0.74);
  s.lineTo(-0.15, 0.74);
  s.bezierCurveTo(0.35, 0.74, 0.35, 0.18, 0.8, 0.1);
  s.bezierCurveTo(1.15, 0.04, 1.28, -0.2, 1.28, -0.42);
  s.bezierCurveTo(1.28, -0.66, 1.16, -0.74, 0.95, -0.74);
  s.closePath();
  const body = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 18 }).rotateX(-Math.PI / 2);
  root.add(k.mesh(body, black, 0, 0.64, 0));
  const lid = new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 18 }).rotateX(-Math.PI / 2);
  root.add(k.mesh(lid, black, 0.02, 0.965, 0));
  root.add(k.mesh(new THREE.BoxGeometry(0.34, 0.07, 1.46), black, -1.3, 0.67, 0), k.mesh(new THREE.BoxGeometry(0.17, 0.03, 1.26), ivory, -1.33, 0.725, 0));
  const keys: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 52; i++) if (![2, 6].includes(i % 7)) keys.push(new THREE.BoxGeometry(0.1, 0.02, 0.013).translate(-1.29, 0.747, -0.62 + ((i + 1) / 52) * 1.26));
  root.add(k.mesh(mergeGeometries(keys), black));
  for (const [x, z] of [[-1.02, -0.6], [-1.02, 0.6], [1.0, -0.42]]) root.add(k.mesh(new THREE.CylinderGeometry(0.075, 0.05, 0.6, 12), black, x, 0.36, z), k.mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 12).rotateX(Math.PI / 2), brass, x, 0.045, z));
  root.add(k.mesh(new THREE.BoxGeometry(0.05, 0.5, 0.2), black, -0.85, 0.4, 0), k.mesh(new THREE.BoxGeometry(0.18, 0.02, 0.16), brass, -0.92, 0.12, 0));
  return root;
}

/** Two uprights and a bar across at two metres */
function bar(k: ReturnType<typeof keeper>): THREE.Group {
  const root = new THREE.Group();
  const steel = k.mat(new THREE.MeshStandardMaterial({ color: '#d7dade', roughness: 0.35, metalness: 0.7 }));
  const base = k.mat(new THREE.MeshStandardMaterial({ color: '#1b3a78', roughness: 0.6 }));
  const striped = k.mat(
    new THREE.MeshStandardMaterial({
      roughness: 0.5,
      map: k.tex(
        canvas(256, 8, (g) => {
          for (let i = 0; i < 8; i++) {
            g.fillStyle = i % 2 ? '#ffffff' : '#e3322b';
            g.fillRect(i * 32, 0, 32, 8);
          }
        }),
      ),
    }),
  );
  for (const x of [-1.6, 1.6]) root.add(k.mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.35, 10), steel, x, 1.17, 0), k.mesh(new THREE.BoxGeometry(0.5, 0.05, 0.6), base, x, 0.025, 0), k.mesh(new THREE.BoxGeometry(0.1, 0.03, 0.06), base, x * 0.985, 1.965, 0));
  const g = new THREE.CylinderGeometry(0.015, 0.015, 3.2, 10).rotateZ(Math.PI / 2);
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 3.2 + 0.5, 0.5);
  const cross = k.mesh(g, striped, 0, 1.995, 0);
  cross.name = 'bar';
  root.add(cross);
  return root;
}

/** Each of them, ready to be shown: side on to the way they're come over */
export function buildProps(): Built<{ show: (id: PropId) => void; bar: THREE.Object3D }> {
  const k = keeper();
  const root = new THREE.Group();
  const made: Partial<Record<PropId, THREE.Object3D>> = {};
  const rides: { dispose: () => void }[] = [];
  const add = (id: PropId, o: THREE.Object3D) => {
    o.visible = false;
    made[id] = o;
    root.add(o);
  };
  add('fence', fence(k));
  add('piano', piano(k));
  const high = bar(k);
  add('bar', high);
  // (vehicles face +z: broadside to the run)
  const parked = (body: 'sport' | 'razorbill') => {
    const rig = buildVehicle({ body, wheels: 'standard', paint: body === 'sport' ? 'tartan' : 'cmu' });
    rides.push(rig);
    const g = new THREE.Group();
    rig.root.rotation.y = Math.PI / 2;
    g.add(rig.root);
    return g;
  };
  add('bike', parked('sport'));
  add('car', parked('razorbill'));
  add('suv', wagon(k, '#dfe3e8', 1.72, 4.7));
  add('sunroof', wagon(k, '#f2a81a', 1.48, 4.4, true));
  let shown: PropId = 'none';
  return {
    root,
    bar: high.getObjectByName('bar')!,
    show: (id) => {
      if (id === shown) return;
      if (made[shown]) made[shown]!.visible = false;
      if (made[id]) made[id]!.visible = true;
      shown = id;
    },
    dispose: () => {
      k.dispose();
      for (const r of rides) r.dispose();
    },
  };
}

/** A drone, with a claw for a ball */
export function buildDrone(): Built<{ blades: THREE.Object3D[]; claw: THREE.Object3D[] }> {
  const k = keeper();
  const root = new THREE.Group();
  const dark = k.mat(new THREE.MeshStandardMaterial({ color: '#1a1c22', roughness: 0.4, metalness: 0.4 }));
  const red = k.mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.2), toneMapped: false }));
  const green = k.mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 3, 0.5), toneMapped: false }));
  const blur = k.mat(new THREE.MeshBasicMaterial({ color: '#9aa2ae', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
  root.add(k.mesh(new THREE.BoxGeometry(0.26, 0.08, 0.34), dark, 0, 0.1, 0));
  const blades: THREE.Object3D[] = [];
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    root.add(k.mesh(rod(v3(x * 0.1, 0.1, z * 0.12), v3(x * 0.34, 0.13, z * 0.34), 0.014), dark), k.mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.06, 10), dark, x * 0.34, 0.14, z * 0.34));
    const b = k.mesh(new THREE.CircleGeometry(0.2, 24).rotateX(-Math.PI / 2), blur, x * 0.34, 0.18, z * 0.34);
    b.castShadow = false;
    blades.push(b);
    root.add(b, k.mesh(new THREE.SphereGeometry(0.014, 8, 6), z > 0 ? green : red, x * 0.34, 0.1, z * 0.34));
  }
  const claw = [0, 1, 2].map((i) => {
    const g = new THREE.Group();
    g.position.y = 0.07;
    g.rotation.y = (i / 3) * Math.PI * 2;
    g.add(k.mesh(rod(v3(0, 0, 0.05), v3(0, -0.12, 0.13), 0.008), dark), k.mesh(rod(v3(0, -0.12, 0.13), v3(0, -0.26, 0.115), 0.008), dark));
    root.add(g);
    return g;
  });
  return { root, blades, claw, dispose: k.dispose };
}

/* --- Overhead ---------------------------------------------------------------------------------------------------- */

/** The scoreboard over the middle: its faces are one picture, drawn again as it changes */
export function buildBoard(): Built<{ paint: (draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) => void }> {
  const k = keeper();
  const root = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 576;
  const g = c.getContext('2d')!;
  const t = k.tex(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const lit = k.mat(new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
  const dark = k.mat(new THREE.MeshStandardMaterial({ color: '#0c0d11', roughness: 0.5 }));
  const w = 6.4;
  const h = 3.6;
  // (it's hung well above the lights)
  const box = k.mesh(new THREE.BoxGeometry(w + 0.2, h + 0.3, w + 0.2), dark);
  box.castShadow = false;
  root.add(box);
  for (let i = 0; i < 4; i++) {
    const f = k.mesh(new THREE.PlaneGeometry(w, h).translate(0, 0, w / 2 + 0.11).rotateY((i * Math.PI) / 2), lit);
    f.castShadow = f.receiveShadow = false;
    root.add(f);
  }
  return {
    root,
    paint: (draw) => {
      draw(g, c.width, c.height);
      t.needsUpdate = true;
    },
    dispose: k.dispose,
  };
}
