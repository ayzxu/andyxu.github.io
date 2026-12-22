/* carWheels — the sports cars' wheels: a low tyre, a rim you can see
   through to the brake disc, and a caliper that stays put while the wheel
   turns. Each car has its own design, and the garage's other sets (slicks,
   monster, neon) are made to its sizes. Built along x with the outside
   face toward +x (the car's left); the right-hand ones are turned round. */

import * as THREE from 'three';
import { Stock, steps, type P3, type Shade, type Stuff } from './carKit';
import { CAR_SIZE, type CarBody } from './sportsCars';
import type { Wheels } from './vehicle';

type Design = {
  /** the rim's radius, as a part of the tyre's */
  rim: number;
  stuff: Stuff;
  shade: Shade;
  lip: [Stuff, Shade];
  spokes(k: Stock, o: { rr: number; face: number; dish: number }): void;
  knobbly?: boolean;
  ring?: Shade;
  /** a stripe round the tyre's wall */
  stripe?: Shade;
};

/** Spokes from the hub to the rim: `n` of them, each as wide, as far out
    (x) and as turned round the wheel, at t (0 hub … 1 rim), as it says */
function spokes(k: Stock, stuff: Stuff, shade: Shade, n: number, o: { r0: number; r1: number; wide: (t: number) => number; face: (t: number) => number; deep: number; swirl?: (t: number) => number; from?: number; m?: number }) {
  const m = o.m ?? 5;
  for (let i = 0; i < n; i++) {
    const a0 = ((i + (o.from ?? 0)) / n) * Math.PI * 2;
    const row = steps(0, 1, m).map((t) => {
      const r = o.r0 + (o.r1 - o.r0) * t;
      const a = a0 + (o.swirl?.(t) ?? 0);
      const w = o.wide(t) / 2;
      const x = o.face(t);
      const at = (side: number, dx: number): P3 => [x + dx, Math.cos(a) * r - Math.sin(a) * side * w, Math.sin(a) * r + Math.cos(a) * side * w];
      const across: P3 = [0, -Math.sin(a), Math.cos(a)];
      return { at, across };
    });
    for (let j = 0; j < m; j++) {
      const [p, q] = [row[j], row[j + 1]];
      // a flat face, its edges rolled over
      const up: P3 = [1, 0, 0];
      k.bend(stuff, [p.at(-0.72, 0), p.at(0.72, 0), q.at(0.72, 0), q.at(-0.72, 0)], [up, up, up, up], shade, 1);
      for (const s of [1, -1]) {
        const e: P3 = [0.62, p.across[1] * s * 0.78, p.across[2] * s * 0.78];
        const w: P3 = [0, p.across[1] * s, p.across[2] * s];
        k.bend(stuff, [p.at(0.72 * s, 0), p.at(s, -0.008), q.at(s, -0.008), q.at(0.72 * s, 0)], [e, e, e, e], shade, 1);
        k.bend(stuff, [p.at(s, -0.008), p.at(s, -o.deep), q.at(s, -o.deep), q.at(s, -0.008)], [w, w, w, w], shade, 1);
      }
    }
  }
}

const ease = (t: number) => t * t * (3 - 2 * t);

const OWN: Record<CarBody, Design> = {
  // five fat spokes, polished, on a deep lip
  bessemer: {
    rim: 0.74,
    stuff: 'metal',
    shade: '#3a3c41',
    lip: ['chrome', '#e4e6e9'],
    spokes(k, { rr, face, dish }) {
      spokes(k, 'metal', '#2c2e33', 5, { r0: 0.03, r1: rr, wide: (t) => 0.1 - 0.02 * Math.sin(t * Math.PI), face: (t) => face - dish * (1 - ease(t)) * 0.9, deep: 0.05 });
      spokes(k, 'chrome', '#d9dce0', 5, { r0: 0.05, r1: rr - 0.01, wide: (t) => 0.034 + 0.022 * t, face: (t) => face - dish * (1 - ease(t)) * 0.9 + 0.006, deep: 0.01 });
    },
    stripe: '#d8d4c8',
  },
  // ten thin ones, white, and very concave
  tanuki: {
    rim: 0.77,
    stuff: 'metal',
    shade: '#efeee8',
    lip: ['metal', '#f4f3ee'],
    spokes(k, { rr, face, dish }) {
      spokes(k, 'matt', '#efeee8', 10, { r0: 0.045, r1: rr, wide: (t) => 0.03 + 0.012 * (1 - t) + 0.014 * t * t, face: (t) => face - dish * 1.5 * (1 - t * t), deep: 0.035 });
    },
  },
  // five pairs, spread like feathers, dark with bright tips
  razorbill: {
    rim: 0.78,
    stuff: 'metal',
    shade: '#2a2c31',
    lip: ['metal', '#6f7278'],
    spokes(k, { rr, face, dish }) {
      for (const s of [1, -1])
        spokes(k, 'metal', '#34363c', 5, { r0: 0.04, r1: rr, wide: (t) => 0.036 - 0.01 * t, face: (t) => face - dish * (1 - ease(t)), deep: 0.04, swirl: (t) => s * (0.08 + 0.17 * t) + 0.1 * t, m: 6 });
      spokes(k, 'chrome', '#c9ccd1', 5, { r0: rr * 0.62, r1: rr - 0.004, wide: (t) => 0.012 + 0.004 * t, face: (t) => face - dish * (1 - ease(0.62 + 0.38 * t)) + 0.003, deep: 0.008, swirl: (t) => 0.08 + 0.17 * (0.62 + 0.38 * t) + 0.1 * (0.62 + 0.38 * t) });
    },
  },
  // a turbine: broad blades that all but close the wheel
  peregrine: {
    rim: 0.79,
    stuff: 'gloss',
    shade: '#24262b',
    lip: ['metal', '#a9adb3'],
    spokes(k, { rr, face, dish }) {
      spokes(k, 'metal', '#8d9298', 9, { r0: 0.05, r1: rr, wide: (t) => 0.032 + 0.095 * t, face: (t) => face - dish * 0.55 * (1 - t), deep: 0.02, swirl: (t) => 0.55 * t * t, m: 7 });
    },
    ring: undefined,
  },
};

const SET: Record<Exclude<Wheels, 'standard'>, Design> = {
  slick: {
    rim: 0.72,
    stuff: 'metal',
    shade: '#d9ad4e',
    lip: ['metal', '#e6bf68'],
    spokes(k, { rr, face, dish }) {
      for (const s of [1, -1]) spokes(k, 'metal', '#d9ad4e', 9, { r0: 0.045, r1: rr, wide: (t) => 0.02 - 0.004 * t, face: (t) => face - dish * (1 - ease(t)), deep: 0.026, swirl: (t) => s * 0.36 * t, m: 5 });
    },
    stripe: '#e6bf3c',
  },
  monster: {
    rim: 0.62,
    stuff: 'trim',
    shade: '#2b2d31',
    lip: ['metal', '#6a6d72'],
    knobbly: true,
    spokes(k, { rr, face, dish }) {
      spokes(k, 'matt', '#26282c', 6, { r0: 0.04, r1: rr, wide: (t) => 0.062 - 0.012 * t, face: (t) => face - dish * 0.6 * (1 - t), deep: 0.05 });
    },
  },
  neon: {
    rim: 0.76,
    stuff: 'gloss',
    shade: '#17181c',
    lip: ['gloss', '#17181c'],
    ring: ['#3ef2ff', 2.6],
    spokes(k, { rr, face, dish }) {
      spokes(k, 'gloss', '#1a1b20', 6, { r0: 0.04, r1: rr, wide: (t) => 0.05 + 0.02 * t, face: (t) => face - dish * (1 - t), deep: 0.035 });
    },
  },
};

/** A profile ([radius, x] points) turned round the axle, its outside on the
    left of the way it's drawn (going to +x: facing out from the axle) */
function turned(profile: [number, number][], seg: number): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(
    profile.map(([r, x]) => new THREE.Vector2(r, x)),
    seg,
  );
  // (turned about y: laid down so up is +x)
  g.rotateZ(-Math.PI / 2);
  return g;
}

/** A wheel seen from the other end of the street: a tyre, a bright disc and
    the gaps between its spokes */
export function plainWheel(k: Stock, id: CarBody, end: 0 | 1, x: number, z: number) {
  const size = CAR_SIZE[id];
  const r = size.wheelR[end];
  const h = size.tyre[end] / 2;
  const d = OWN[id];
  const rr = r * d.rim;
  const s = Math.sign(x);
  const out = (Math.PI / 2) * s;
  k.add('rubber', new THREE.CylinderGeometry(r, r, h * 2, 18, 1).rotateZ(Math.PI / 2).translate(x, r, z), { shade: '#161617' });
  k.add(d.stuff, new THREE.CircleGeometry(rr, 18).rotateY(out).translate(x + s * (h + 0.002), r, z), { shade: d.shade });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    k.add('trim', new THREE.CircleGeometry(rr * 0.25, 5).rotateY(out).translate(x + s * (h + 0.006), r + Math.cos(a) * rr * 0.6, z + Math.sin(a) * rr * 0.6), { shade: '#0d0d0e' });
  }
}

const made = new Map<string, THREE.BufferGeometry>();

/** One wheel of a car, by its set and its end (0 front, 1 back) */
export function wheelGeometry(id: CarBody, set: Wheels, end: 0 | 1): THREE.BufferGeometry {
  const key = `${id}/${set}/${end}`;
  let g = made.get(key);
  if (g) return g;
  const size = CAR_SIZE[id];
  const r = size.wheelR[end];
  const w = size.tyre[end];
  const d = set === 'standard' ? OWN[id] : SET[set];
  const k = new Stock();
  const rr = r * d.rim;
  const h = w / 2;
  const wall = r - rr;
  // the tyre: tread, shoulders, walls that bulge a little, down to the bead
  const half: [number, number][] = [
    [r, h * 0.62],
    [r - wall * 0.05, h * 0.86],
    [r - wall * 0.22, h * 0.97],
    [r - wall * 0.55, h],
    [r - wall * 0.86, h * 0.95],
    [rr, h * 0.86],
  ];
  const tread = [...half.map(([a, x]) => [a, -x] as [number, number]).reverse(), ...half];
  k.add('rubber', turned(tread, 40), { shade: '#161617' });
  if (d.knobbly) {
    const n = 22;
    for (let i = 0; i < n; i++)
      for (const s of [-1, 0, 1]) {
        const a = ((i + (s ? 0 : 0.5)) / n) * Math.PI * 2;
        const b = new THREE.BoxGeometry(h * (s ? 0.62 : 0.5), 0.03, ((r * Math.PI * 2) / n) * 0.62);
        b.translate(s * h * 0.68, r - 0.006, 0).rotateX(a);
        k.add('rubber', b, { shade: '#1b1b1c' });
      }
  } else {
    // grooves round the tread
    for (const x of [-0.3, 0, 0.3]) k.add('rubber', turned([[r + 0.0008, h * x - 0.006], [r + 0.0008, h * x + 0.006]], 40), { shade: '#070707' });
  }
  if (d.stripe) k.add('rubber', turned([[r - wall * 0.42, h * 1.004], [r - wall * 0.54, h * 1.012]].reverse() as [number, number][], 40), { shade: d.stripe });
  // the rim: a lip, and the barrel going in behind the spokes
  const face = h * 0.86;
  const [lip, lipShade] = d.lip;
  k.add(lip, turned([[rr - 0.016, face - 0.012], [rr - 0.014, face + 0.004], [rr - 0.004, face + 0.009], [rr + 0.004, face + 0.002]].reverse() as [number, number][], 40), { shade: lipShade });
  k.add(d.stuff, turned([[rr - 0.03, -h * 0.7], [rr - 0.026, 0], [rr - 0.016, face - 0.012]].reverse() as [number, number][], 40), { shade: '#1c1d20' });
  k.add('trim', new THREE.CircleGeometry(rr - 0.02, 28).rotateY(Math.PI / 2).translate(-h * 0.6, 0, 0), { shade: '#0a0a0b' });
  // the back of the wheel, from inside the arch
  k.add('trim', new THREE.CircleGeometry(rr + 0.01, 24).rotateY(-Math.PI / 2).translate(-h * 0.84, 0, 0), { shade: '#0e0e0f' });
  // brake disc, drilled in the look of it: two rings and a hub
  const dr = rr * 0.8;
  k.add('metal', new THREE.RingGeometry(dr * 0.56, dr, 36, 1).rotateY(Math.PI / 2).translate(0.004, 0, 0), { shade: '#8f9297' });
  for (const [a, q] of [[0.66, 10], [0.8, 14], [0.92, 18]] as const)
    for (let i = 0; i < q; i++) {
      const t = (i / q) * Math.PI * 2 + a * 5;
      k.add('trim', new THREE.CircleGeometry(0.006, 5).rotateY(Math.PI / 2).translate(0.0055, Math.cos(t) * dr * a, Math.sin(t) * dr * a), { shade: '#1a1a1c' });
    }
  k.add('trim', new THREE.CylinderGeometry(dr * 0.56, dr * 0.56, 0.03, 20).rotateZ(Math.PI / 2).translate(0.006, 0, 0), { shade: '#2a2b2f' });
  const dish = h * (set === 'standard' && id === 'tanuki' ? 0.42 : 0.4) * (end ? 1.15 : 0.9);
  d.spokes(k, { rr: rr - 0.014, face: face - 0.006, dish });
  // hub and its nuts
  const hub = face - 0.006 - dish * (set === 'standard' ? { bessemer: 0.9, tanuki: 1.5, razorbill: 1, peregrine: 0.55 }[id] : { slick: 1, monster: 0.6, neon: 1 }[set]);
  const [hs, hc]: [Stuff, Shade] = set === 'slick' ? ['metal', '#c39a40'] : set === 'monster' ? ['matt', '#2f3136'] : set === 'neon' ? ['gloss', '#1a1b20'] : [d.stuff, d.shade];
  k.add(hs, new THREE.CylinderGeometry(0.05, 0.062, 0.05, 20).rotateZ(-Math.PI / 2).translate(hub - 0.02, 0, 0), { shade: hc });
  if (set === 'standard' && (id === 'razorbill' || id === 'peregrine'))
    // a single big nut
    k.add('metal', new THREE.CylinderGeometry(0.024, 0.03, 0.03, 6).rotateZ(-Math.PI / 2).translate(hub + 0.014, 0, 0), { shade: id === 'razorbill' ? '#d2452f' : '#4aa8ff' });
  else {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.6;
      k.add('metal', new THREE.CylinderGeometry(0.007, 0.007, 0.012, 6).rotateZ(-Math.PI / 2).translate(hub + 0.008, Math.cos(a) * 0.036, Math.sin(a) * 0.036), { shade: '#b9bcc1' });
    }
    k.add('metal', new THREE.CylinderGeometry(0.018, 0.021, 0.014, 14).rotateZ(-Math.PI / 2).translate(hub + 0.01, 0, 0), { shade: '#55585e' });
  }
  if (d.ring) k.add('glow', turned([[rr - 0.012, face + 0.0045], [rr - 0.004, face + 0.0105]].reverse() as [number, number][], 40), { shade: d.ring });
  g = k.geometry('body')!;
  made.set(key, g);
  return g;
}

/** A brake caliper, hugging its disc on the outside, at the back edge of a
    front wheel and the front edge of a back one */
export function caliper(k: Stock, id: CarBody, end: 0 | 1, shade: Shade) {
  const rr = CAR_SIZE[id].wheelR[end] * 0.76 * 0.8;
  const n = 7;
  const a0 = end ? 0.35 : Math.PI - 0.35 - 0.95;
  const at = (a: number, r: number, x: number): P3 => [x, Math.sin(a) * r, Math.cos(a) * r];
  for (let i = 0; i < n; i++) {
    const [a, b] = [a0 + (i / n) * 0.95, a0 + ((i + 1) / n) * 0.95];
    const [r0, r1] = [rr * 0.68, rr * 1.06];
    k.face('gloss', [at(a, r0, 0.03), at(b, r0, 0.03), at(b, r1, 0.03), at(a, r1, 0.03)], [1, 0, 0], shade, 1);
    k.face('gloss', [at(a, r1, 0.03), at(b, r1, 0.03), at(b, r1, -0.04), at(a, r1, -0.04)], at((a + b) / 2, 1, 0), shade, 1);
  }
}
