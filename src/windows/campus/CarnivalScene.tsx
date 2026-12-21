/* Carnival — Spring Carnival's Midway on the College of Fine Arts lot,
   between CFA and Margaret Morrison: two rows of Booth facing each other
   across the lot's aisle, each house built to a theme with a lit sign over
   the door and windows that glow after dark, strings of bulbs swagged
   across the aisle between them; and out on the CFA lawn, where it meets
   the Mall, the Ferris wheel turning slowly (its cars hanging level, its
   bulbs chasing round the rim at night), open cars you can ride in.
   Layout in carnival.ts; solid in world.ts; the wheel's motion, and your
   ride, in ferris.ts. */

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOOTHS, THEMES, WHEEL, WHEEL_DECK, boothCorners, boothPoint, wheelPoint, type Booth, type Theme } from './carnival';
import { groundAt } from './world';
import { BENCH_BACK, CAR_FLOOR, wheel } from './ferris';
import type { Lighting } from './graphics';

/* --- Little geometry helpers ----------------------------------------------------- */

/** Paint every vertex of a geometry one colour (for merging by material) */
function tint(g: THREE.BufferGeometry, colour: string): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(colour);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return geo;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** A roof's triangular prism: `w` along x, `d` deep, `h` tall, its eaves at y */
function prism(w: number, d: number, h: number, y: number): THREE.BufferGeometry {
  const a = [-w / 2, w / 2];
  const v: number[] = [];
  const tri = (p: number[][]) => p.forEach((q) => v.push(...q));
  for (const x of a) {
    const s = x < 0 ? -1 : 1;
    // the gable ends
    const pts = [
      [x, y, -d / 2],
      [x, y, d / 2],
      [x, y + h, 0],
    ];
    tri(s > 0 ? pts : [pts[0], pts[2], pts[1]]);
  }
  // the two slopes
  tri([
    [-w / 2, y, d / 2],
    [w / 2, y, d / 2],
    [w / 2, y + h, 0],
  ]);
  tri([
    [-w / 2, y, d / 2],
    [w / 2, y + h, 0],
    [-w / 2, y + h, 0],
  ]);
  tri([
    [w / 2, y, -d / 2],
    [-w / 2, y, -d / 2],
    [-w / 2, y + h, 0],
  ]);
  tri([
    [w / 2, y, -d / 2],
    [-w / 2, y + h, 0],
    [w / 2, y + h, 0],
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

/** A rod from a to b */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 6): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, sides, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  const m = a.clone().add(b).multiplyScalar(0.5);
  return g.translate(m.x, m.y, m.z);
}

/* --- A booth ------------------------------------------------------------------------- */

const GROUND = 4;
const UPPER = 2.6;

/** One booth's parts in its own frame (front toward +z, its floor at 0, a
    skirt `skirt` metres down into the slope): painted parts, glowing
    windows, and its sign (to be mapped) */
function boothParts(b: Booth, skirt: number): { paint: THREE.BufferGeometry[]; glow: THREE.BufferGeometry[]; sign: THREE.BufferGeometry } {
  const t: Theme = b.theme;
  const { w, d } = b;
  const paint: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, c: string) => paint.push(tint(g, c));
  // a skirt down into the slope, the ground floor, a trim band, the upper storey
  add(box(w, GROUND + skirt, d, 0, (GROUND - skirt) / 2, 0), t.wall);
  add(box(w + 0.16, 0.25, d + 0.16, 0, GROUND, 0), t.trim);
  const uw = w - 1.2;
  const ud = d - 1.2;
  add(box(uw, UPPER, ud, 0, GROUND + UPPER / 2, -0.2), t.wall);
  const top = GROUND + UPPER;
  // the door, its frame, a step down to the aisle (which slopes), and the windows
  add(box(1.7, skirt, 0.4, 0, 0.03 - skirt / 2, d / 2 + 0.12), t.trim);
  add(box(1.4, 2.4, 0.12, 0, 1.2, d / 2 + 0.04), t.trim);
  add(box(1.1, 2.2, 0.14, 0, 1.1, d / 2 + 0.05), '#24160e');
  for (const s of [-1, 1]) {
    glow.push(tint(box(0.9, 0.9, 0.1, s * 2.1, 1.7, d / 2 + 0.04), '#ffffff'));
    add(box(1.1, 0.12, 0.16, s * 2.1, 1.2, d / 2 + 0.05), t.trim);
    glow.push(tint(box(0.8, 0.8, 0.1, s * 1.3, GROUND + 1.4, ud / 2 - 0.2 + 0.04), '#ffffff'));
  }
  // the roof
  switch (t.shape) {
    case 'gable':
      add(prism(uw + 0.6, ud + 0.8, 2.2, top), t.roof);
      break;
    case 'pyramid': {
      const g = new THREE.ConeGeometry(Math.max(uw, ud) * 0.78, 2.6, 4, 1).rotateY(Math.PI / 4);
      add(g.translate(0, top + 1.3, -0.2), t.roof);
      break;
    }
    case 'cone':
      add(new THREE.ConeGeometry(Math.max(uw, ud) * 0.72, 3.4, 20).translate(0, top + 1.7, -0.2), t.roof);
      add(new THREE.SphereGeometry(0.2, 10, 8).translate(0, top + 3.5, -0.2), t.trim);
      break;
    case 'dome':
      add(new THREE.SphereGeometry(Math.min(uw, ud) * 0.55, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, top, -0.2), t.roof);
      break;
    case 'crenel':
      add(box(uw + 0.3, 0.3, ud + 0.3, 0, top + 0.15, -0.2), t.trim);
      for (let i = 0; i < 5; i++) {
        const x = -uw / 2 + (uw * (i + 0.5)) / 5;
        add(box(0.55, 0.6, 0.35, x, top + 0.6, ud / 2 - 0.2), t.roof);
        add(box(0.55, 0.6, 0.35, x, top + 0.6, -ud / 2 - 0.2), t.roof);
      }
      break;
    case 'tiers':
      for (let k = 0; k < 2; k++) {
        const r = Math.max(uw, ud) * (0.86 - k * 0.22);
        add(new THREE.ConeGeometry(r, 1.1, 4, 1).rotateY(Math.PI / 4).translate(0, top + 0.55 + k * 1.5, -0.2), t.roof);
        if (k === 0) add(box(uw * 0.55, 1, ud * 0.55, 0, top + 1.4, -0.2), t.wall);
      }
      break;
    case 'falsefront':
      // a tall stepped front above a low roof
      add(box(uw, 0.2, ud, 0, top + 0.1, -0.2), t.roof);
      add(box(w, 2.4, 0.25, 0, top + 1.0, d / 2 - 0.6), t.wall);
      add(box(w * 0.55, 0.7, 0.27, 0, top + 2.55, d / 2 - 0.6), t.wall);
      add(box(w + 0.2, 0.18, 0.4, 0, top + 2.2, d / 2 - 0.55), t.trim);
      break;
    case 'cap': {
      const cap = new THREE.SphereGeometry(Math.max(uw, ud) * 0.72, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      cap.scale(1, 0.75, 1);
      add(cap.translate(0, top - 0.2, -0.2), t.roof);
      break;
    }
  }
  // and what makes it this booth
  switch (t.extra) {
    case 'turrets':
      for (const s of [-1, 1]) {
        add(new THREE.CylinderGeometry(0.6, 0.65, top + 1.6 + skirt, 14).translate(s * (w / 2 - 0.2), (top + 1.6 - skirt) / 2, d / 2 - 0.3), t.wall);
        add(new THREE.ConeGeometry(0.85, 1.8, 14).translate(s * (w / 2 - 0.2), top + 1.6 + 0.9, d / 2 - 0.3), t.roof);
      }
      break;
    case 'tower':
      add(box(1.6, 4, 1.6, w / 2 - 1.1, top + 1.6, -d / 2 + 1.2), t.wall);
      add(new THREE.ConeGeometry(1.35, 2.2, 4).rotateY(Math.PI / 4).translate(w / 2 - 1.1, top + 4.7, -d / 2 + 1.2), t.roof);
      glow.push(tint(new THREE.CircleGeometry(0.5, 20).translate(w / 2 - 1.1, top + 2.6, -d / 2 + 2.01), '#ffffff'));
      break;
    case 'mast':
      add(new THREE.CylinderGeometry(0.09, 0.12, 6, 8).translate(-w / 4, top + 3, -0.4), '#3a2a1a');
      add(new THREE.PlaneGeometry(2.4, 2.6).translate(-w / 4 + 1.25, top + 3.6, -0.4), '#f4ecd8');
      break;
    case 'chimney':
      add(box(0.6, 2, 0.6, w / 2 - 1.4, top + 1.6, -0.6), t.trim);
      break;
    case 'stripes':
      for (let i = 0; i < 8; i += 2) add(box(w / 8 + 0.01, GROUND - 0.2, 0.04, -w / 2 + (w * (i + 0.5)) / 8, GROUND / 2, d / 2 + 0.02), t.trim);
      break;
    case 'lanterns':
      for (let i = 0; i < 4; i++) glow.push(tint(new THREE.SphereGeometry(0.22, 10, 8).scale(1, 1.3, 1).translate(-w / 2 + 0.9 + i * ((w - 1.8) / 3), GROUND - 0.5, d / 2 + 0.45), '#ffffff'));
      break;
  }
  const sign = new THREE.PlaneGeometry(4.2, 1.15).translate(0, 3.1, d / 2 + 0.1);
  return { paint, glow, sign };
}

/** The signs, one canvas: four across, four down */
function signAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const g = canvas.getContext('2d')!;
  THEMES.forEach((t, i) => {
    const x = (i % 4) * 256;
    const y = Math.floor(i / 4) * 128;
    g.fillStyle = t.sign[0];
    g.fillRect(x, y, 256, 128);
    g.strokeStyle = t.sign[1];
    g.lineWidth = 6;
    g.strokeRect(x + 7, y + 7, 242, 114);
    g.fillStyle = t.sign[1];
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let size = 40;
    g.font = `bold ${size}px Georgia, "Times New Roman", serif`;
    while (g.measureText(t.name).width > 220 && size > 18) g.font = `bold ${--size}px Georgia, "Times New Roman", serif`;
    g.fillText(t.name, x + 128, y + 66);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* --- The component ---------------------------------------------------------------- */

const BULB = 0.09;

export function Carnival({ light }: { light: React.RefObject<Lighting> }) {
  const built = useMemo(() => {
    const paint: THREE.BufferGeometry[] = [];
    const glow: THREE.BufferGeometry[] = [];
    const signs: THREE.BufferGeometry[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    // each booth, built at home and set down where it stands: its door
    // level with the aisle, its walls carried down past the lowest ground
    // under it (the elevation tiles slope off the lot's north edge)
    for (const b of BOOTHS) {
      const [fl, fr] = [boothPoint(b, -b.w / 2, b.d / 2), boothPoint(b, b.w / 2, b.d / 2)];
      const y = Math.max(groundAt(...fl), groundAt(...fr));
      const low = Math.min(...boothCorners(b).map(([x, z]) => groundAt(x, z)), groundAt(b.x, b.z));
      const parts = boothParts(b, Math.max(1, y - low + 0.4));
      m.compose(new THREE.Vector3(b.x, y, b.z), q.setFromAxisAngle(up, b.yaw), new THREE.Vector3(1, 1, 1));
      for (const g of parts.paint) paint.push(g.applyMatrix4(m));
      for (const g of parts.glow) glow.push(g.applyMatrix4(m));
      // the sign's corner of the atlas
      const i = THEMES.indexOf(b.theme);
      const uv = parts.sign.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, ((i % 4) + uv.getX(k)) / 4, 1 - (Math.floor(i / 4) + 1 - uv.getY(k)) / 4);
      signs.push(parts.sign.applyMatrix4(m));
    }

    // strings of bulbs across the aisle, booth to booth, sagging a metre
    const bulbs: [THREE.Vector3, THREE.Color][] = [];
    const palette = ['#ffd27a', '#ff6b6b', '#7fd0ff', '#9cff7a', '#ffb3f0'].map((c) => new THREE.Color(c));
    const north = BOOTHS.filter((b) => b.face > 0);
    const south = BOOTHS.filter((b) => b.face < 0);
    north.forEach((nb, i) => {
      const sb = south[i];
      const [ax, az] = boothPoint(nb, 0, nb.d / 2);
      const [bx, bz] = boothPoint(sb, 0, sb.d / 2);
      const a = new THREE.Vector3(ax, groundAt(nb.x, nb.z) + GROUND + 0.4, az);
      const b = new THREE.Vector3(bx, groundAt(sb.x, sb.z) + GROUND + 0.4, bz);
      const n = Math.round(a.distanceTo(b) / 0.7);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        const p = a.clone().lerp(b, t);
        p.y -= Math.sin(Math.PI * t) * 1.1;
        bulbs.push([p, palette[(k + i) % palette.length]]);
      }
    });

    /* the Ferris wheel: a frame that turns, cars that hang level, legs */
    const W = WHEEL;
    const gy = groundAt(W.x, W.z);
    const frame: THREE.BufferGeometry[] = [];
    const wheelBulbs: [THREE.Vector3, number][] = [];
    const hw = W.width / 2;
    for (const sx of [-hw, hw]) {
      frame.push(tint(new THREE.TorusGeometry(W.radius, 0.12, 6, 64).rotateY(Math.PI / 2).translate(sx, 0, 0), '#f1f1ef'));
      frame.push(tint(new THREE.TorusGeometry(W.radius * 0.62, 0.07, 6, 48).rotateY(Math.PI / 2).translate(sx, 0, 0), '#f1f1ef'));
      for (let k = 0; k < W.cars; k++) {
        const a = (k / W.cars) * Math.PI * 2;
        const rim = new THREE.Vector3(sx, Math.sin(a) * W.radius, Math.cos(a) * W.radius);
        frame.push(tint(rod(new THREE.Vector3(sx, 0, 0), rim, 0.06), '#e8e8e4'));
        for (let j = 1; j <= 5; j++) wheelBulbs.push([new THREE.Vector3(sx, Math.sin(a) * W.radius * (j / 5), Math.cos(a) * W.radius * (j / 5)), k]);
      }
    }
    for (let k = 0; k < W.cars; k++) {
      const a = (k / W.cars) * Math.PI * 2;
      const p = new THREE.Vector3(0, Math.sin(a) * W.radius, Math.cos(a) * W.radius);
      frame.push(tint(rod(p.clone().setX(-hw), p.clone().setX(hw), 0.07), '#d9d9d4'));
    }
    frame.push(tint(new THREE.CylinderGeometry(0.7, 0.7, W.width + 0.6, 20).rotateZ(Math.PI / 2), '#c41230'));
    const frameGeo = mergeGeometries(frame);
    for (const g of frame) g.dispose();

    // the A-frames, axle and deck, built in the wheel's own frame (axle
    // along x) and turned to stand where it stands
    const at = (lx: number, y: number, lz: number) => {
      const [x, z] = wheelPoint(lx, lz);
      return new THREE.Vector3(x, y, z);
    };
    const legs: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      const top = at(sx * (hw + 0.5), gy + W.axle, 0);
      for (const sz of [-1, 1]) {
        const foot = at(sx * W.width, 0, sz * W.legs);
        foot.y = groundAt(foot.x, foot.z);
        legs.push(tint(rod(foot, top, 0.22, 8), '#e9e9e5'));
      }
      // a brace across each A
      legs.push(tint(rod(at(sx * (W.width - 0.2), gy + 4, -W.legs * 0.66), at(sx * (W.width - 0.2), gy + 4, W.legs * 0.66), 0.12, 6), '#e9e9e5'));
    }
    // the axle, through both A-frames
    legs.push(tint(rod(at(-W.width - 0.4, gy + W.axle, 0), at(W.width + 0.4, gy + W.axle, 0), 0.18, 10), '#8a8a86'));
    // the boarding deck
    legs.push(tint(box(WHEEL_DECK.along, WHEEL_DECK.height, WHEEL_DECK.across, 0, 0, 0).rotateY(W.yaw).translate(W.x, gy + WHEEL_DECK.height / 2, W.z), '#7a6a5a'));
    paint.push(...legs);

    // a car: an open tub with a bench round its back, posts up to a little
    // roof and the hanger to its pin (at 0); painted per car, but for the
    // floor and the bench, and open enough to see out of from inside
    const tub = new THREE.CylinderGeometry(0.86, 0.76, 0.66, 16, 1, true).translate(0, -CAR_FLOOR + 0.33, 0);
    const rail = new THREE.TorusGeometry(0.86, 0.045, 5, 20).rotateX(Math.PI / 2).translate(0, -CAR_FLOOR + 0.66, 0);
    const floor = new THREE.CircleGeometry(0.76, 16).rotateX(-Math.PI / 2).translate(0, -CAR_FLOOR + 0.02, 0);
    // two benches facing each other across the car, along the axle
    const benches = [-1, 1].flatMap((side) => [
      // (short enough that their corners stay inside the tub's sides, and
      // not so deep that the shins of whoever's opposite are in their edge)
      box(0.32, 0.12, 1.02, side * (BENCH_BACK + 0.06), -CAR_FLOOR + 0.4, 0),
      box(0.08, 0.3, 0.9, side * (BENCH_BACK + 0.22), -CAR_FLOOR + 0.6, 0),
    ]);
    const posts = [1, 3, 5, 7].map((i) =>
      new THREE.CylinderGeometry(0.035, 0.035, 0.84, 5).translate(Math.cos((i * Math.PI) / 4) * 0.8, -0.86, Math.sin((i * Math.PI) / 4) * 0.8),
    );
    const car = mergeGeometries([
      tint(tub, '#ffffff'),
      tint(rail, '#ffffff'),
      tint(new THREE.CircleGeometry(0.76, 16).rotateX(Math.PI / 2).translate(0, -CAR_FLOOR, 0), '#ffffff'),
      tint(floor, '#4a4440'),
      ...benches.map((g) => tint(g, '#5a4a3c')),
      ...posts.map((g) => tint(g, '#e8e8e8')),
      tint(new THREE.ConeGeometry(0.98, 0.42, 16, 1, true).translate(0, -0.23, 0), '#ffffff'),
      tint(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 5).translate(0, -0.03, 0), '#ffffff'),
    ]);

    const paintGeo = mergeGeometries(paint);
    const glowGeo = mergeGeometries(glow);
    const signGeo = mergeGeometries(signs.map((g) => (g.index ? g.toNonIndexed() : g)));
    for (const g of [...paint, ...glow, ...signs]) g.dispose();

    const mats = {
      paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }),
      frame: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.5 }),
      glow: new THREE.MeshStandardMaterial({ color: '#ffe2a8', emissive: '#ffb04a', emissiveIntensity: 0.2, roughness: 0.4 }),
      sign: new THREE.MeshStandardMaterial({ map: signAtlas(), roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.15 }),
      car: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide }),
      bulb: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
    };
    mats.sign.emissiveMap = mats.sign.map;

    const sphere = new THREE.SphereGeometry(BULB, 8, 6);
    const lane = new THREE.InstancedMesh(sphere, mats.bulb, bulbs.length);
    bulbs.forEach(([p, c], i) => {
      lane.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
      lane.setColorAt(i, c);
    });
    const rimBulbs = new THREE.InstancedMesh(sphere, mats.bulb, wheelBulbs.length);
    wheelBulbs.forEach(([p], i) => rimBulbs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)));
    const cars = new THREE.InstancedMesh(car, mats.car, W.cars);
    const carColours = ['#c41230', '#f2b705', '#1f4fa3', '#2a8c4a', '#ef6c1a', '#7b3fa0'].map((c) => new THREE.Color(c));
    for (let k = 0; k < W.cars; k++) cars.setColorAt(k, carColours[k % carColours.length]);

    const turning = new THREE.Group();
    turning.position.set(W.x, gy + W.axle, W.z);
    // turned to face the way the wheel does, then rolled about its axle
    turning.rotation.order = 'YXZ';
    turning.rotation.y = W.yaw;
    const frameMesh = new THREE.Mesh(frameGeo, mats.frame);
    frameMesh.castShadow = true;
    turning.add(frameMesh, rimBulbs);
    for (const o of [cars, lane]) {
      o.castShadow = o === cars;
      o.frustumCulled = false;
    }
    rimBulbs.frustumCulled = false;

    return {
      paintGeo,
      glowGeo,
      signGeo,
      mats,
      turning,
      cars,
      lane,
      rimBulbs,
      wheelBulbs,
      axle: new THREE.Vector3(W.x, gy + W.axle, W.z),
      yawSin: Math.sin(W.yaw),
      yawCos: Math.cos(W.yaw),
      dispose() {
        for (const g of [paintGeo, glowGeo, signGeo, frameGeo, car, sphere, tub, rail, floor, ...benches, ...posts]) g?.dispose();
        mats.sign.map?.dispose();
        for (const m of Object.values(mats)) m.dispose();
        for (const i of [lane, rimBulbs, cars]) i.dispose();
      },
    };
  }, []);
  useEffect(() => () => built.dispose(), [built]);

  const tmp = useMemo(
    () => ({ m: new THREE.Matrix4(), c: new THREE.Color(), hue: new THREE.Color(), q: new THREE.Quaternion(), yaw: new THREE.Quaternion(), p: new THREE.Vector3(), one: new THREE.Vector3(1, 1, 1), x: new THREE.Vector3(1, 0, 0) }),
    [],
  );
  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const night = light.current?.night ?? 0;
    // the wheel turns (ferris.ts: a lap a minute, or bringing a car down for
    // you); its cars hang from their pins, rocking as it starts and stops
    const angle = wheel.angle;
    built.turning.rotation.x = angle;
    const { axle } = built;
    tmp.yaw.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, WHEEL.yaw);
    for (let k = 0; k < WHEEL.cars; k++) {
      // (turning about x by `angle` carries a point at a to a − angle)
      const a = (k / WHEEL.cars) * Math.PI * 2 - angle;
      const out = Math.cos(a) * WHEEL.radius;
      tmp.p.set(axle.x + out * built.yawSin, axle.y + Math.sin(a) * WHEEL.radius, axle.z + out * built.yawCos);
      // swung toward +z in the wheel's frame: a turn about its x of −swing
      tmp.q.setFromAxisAngle(tmp.x, -wheel.swing[k]).premultiply(tmp.yaw);
      tmp.m.compose(tmp.p, tmp.q, tmp.one);
      built.cars.setMatrixAt(k, tmp.m);
    }
    built.cars.instanceMatrix.needsUpdate = true;
    // lit after dark: windows, signs, the strings, and the wheel's bulbs
    // chasing round it in colours
    built.mats.glow.emissiveIntensity = 0.2 + night * 1.3;
    built.mats.sign.emissiveIntensity = 0.12 + night * 0.9;
    built.mats.bulb.color.setScalar(0.55 + night * 1.15);
    if (delta > 0) {
      built.wheelBulbs.forEach(([, spoke], i) => {
        const wave = 0.5 + 0.5 * Math.sin(spoke * 0.8 - t * 4 + (i % 5) * 0.6);
        tmp.hue.setHSL(((spoke / WHEEL.cars + t * 0.05) % 1 + 1) % 1, 0.85, 0.6);
        built.rimBulbs.setColorAt(i, tmp.c.copy(tmp.hue).multiplyScalar(0.35 + 0.65 * wave));
      });
      if (built.rimBulbs.instanceColor) built.rimBulbs.instanceColor.needsUpdate = true;
    }
  });

  return (
    <>
      <mesh geometry={built.paintGeo ?? undefined} material={built.mats.paint} castShadow receiveShadow />
      <mesh geometry={built.glowGeo ?? undefined} material={built.mats.glow} />
      <mesh geometry={built.signGeo ?? undefined} material={built.mats.sign} receiveShadow />
      <primitive object={built.turning} />
      <primitive object={built.cars} />
      <primitive object={built.lane} />
    </>
  );
}
