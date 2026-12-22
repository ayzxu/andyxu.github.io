/* skateparkMesh — the Tartan Skatepark's concrete and steel, built off the
   same numbers it's ridden by (skatepark.ts), and the paint on it.

   Three kinds of face: the concrete you ride (`top`), which wears one big
   picture of the whole park seen from above (its joints, its paint, its
   scuffs: paintTop); the upright faces (`side`), which wear a tile of
   plain cast concrete; and the two painted walls (`mural`), the backs of
   the quarter pipes and the plaza's side. The steel's all one colour.

   Everything's built in the park's own space, and the scene turns the lot
   to where the park is. */

import * as THREE from 'three';
import { BOWL, BOXES, DECK_STEPS, EAST, FUNBOX, GUARDS, GUARD_HIGH, HUBBA, PARK, PARK_SIGN, PLAZA, PLAZA_END, QUARTERS, RAILS, SLAB, WEST, bowlRim, fromLip, type Quarter } from './skatepark';

type P = readonly [number, number, number];

/** How far the slab goes down into the ground at its edges, metres */
const SUNK = 0.5;
/** Pixels a metre in the picture of the whole park */
const TOP_PPM = 42;

/* --- A small builder ------------------------------------------------------------------- */

class Mesh {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];

  /** A triangle; `n` its corners' normals (one for all three, if flat) */
  tri(a: P, b: P, c: P, na: P, nb: P, nc: P, ta: [number, number], tb: [number, number], tc: [number, number]) {
    this.pos.push(...a, ...b, ...c);
    this.nor.push(...na, ...nb, ...nc);
    this.uv.push(...ta, ...tb, ...tc);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

const cross = (a: P, b: P, c: P): P => {
  const [x1, y1, z1] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [x2, y2, z2] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: P = [y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2];
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
};
/** Where a point is in the picture from above */
const above = (p: P): [number, number] => [(p[0] + PARK.hu) / (2 * PARK.hu), 1 - (p[2] + PARK.hv) / (2 * PARK.hv)];

/** A flat four-sided face (its corners in turn, whichever way: `toward` is
    a point it's seen from), in the picture from above */
function faceTop(m: Mesh, a: P, b: P, c: P, d: P) {
  let n = cross(a, b, c);
  const flip = n[1] < 0;
  if (flip) n = [-n[0], -n[1], -n[2]];
  const [q, r] = flip ? [d, b] : [b, d];
  m.tri(a, q, c, n, n, n, above(a), above(q), above(c));
  m.tri(a, c, r, n, n, n, above(a), above(c), above(r));
}

/** An upright face seen from the way `n` points: a fan round its first
    corner, `t` its picture's scale, metres to the tile (or its own corners) */
function faceSide(m: Mesh, pts: P[], n: P, t: number | [number, number][]) {
  const uv = (i: number): [number, number] => (typeof t === 'number' ? [(pts[i][0] * Math.abs(n[2]) + pts[i][2] * Math.abs(n[0])) / t, pts[i][1] / t] : t[i]);
  for (let i = 1; i + 1 < pts.length; i++) {
    const out = cross(pts[0], pts[i], pts[i + 1]);
    const same = out[0] * n[0] + out[1] * n[1] + out[2] * n[2] > 0;
    const [j, k] = same ? [i, i + 1] : [i + 1, i];
    m.tri(pts[0], pts[j], pts[k], n, n, n, uv(0), uv(j), uv(k));
  }
}

/* --- The ramps ----------------------------------------------------------------------------- */

const ARC = 16;

/** A transition's height and lean, `d` in from its lip */
function arcAt(q: { R: number; X: number }, d: number) {
  const t = q.X - d;
  const c = Math.sqrt(q.R * q.R - t * t);
  return { h: q.R - c, up: c / q.R, in: t / q.R };
}
/** Points down an arc, from lip to foot, as evenly spaced along it as may be */
function arcSteps(q: { R: number; X: number }, from = 0, n = ARC): number[] {
  const at = (d: number) => Math.asin((q.X - d) / q.R);
  const a0 = at(from);
  return Array.from({ length: n + 1 }, (_, i) => q.X - q.R * Math.sin(a0 * (1 - i / n)));
}

function quarter(top: Mesh, side: Mesh, q: Quarter) {
  const ds = arcSteps(q);
  const u = (d: number) => q.lip - q.out * d;
  const long = Math.ceil((q.v1 - q.v0) / 2);
  for (let j = 0; j < long; j++) {
    const va = q.v0 + ((q.v1 - q.v0) * j) / long;
    const vb = q.v0 + ((q.v1 - q.v0) * (j + 1)) / long;
    for (let i = 0; i < ARC; i++) {
      const a = arcAt(q, ds[i]);
      const b = arcAt(q, ds[i + 1]);
      const p1: P = [u(ds[i]), a.h, va];
      const p2: P = [u(ds[i + 1]), b.h, va];
      const p3: P = [u(ds[i + 1]), b.h, vb];
      const p4: P = [u(ds[i]), a.h, vb];
      const na: P = [-q.out * a.in, a.up, 0];
      const nb: P = [-q.out * b.in, b.up, 0];
      const right = cross(p1, p2, p3)[1] > 0;
      if (right) {
        top.tri(p1, p2, p3, na, nb, nb, above(p1), above(p2), above(p3));
        top.tri(p1, p3, p4, na, nb, na, above(p1), above(p3), above(p4));
      } else {
        top.tri(p1, p3, p2, na, nb, nb, above(p1), above(p3), above(p2));
        top.tri(p1, p4, p3, na, na, nb, above(p1), above(p4), above(p3));
      }
    }
  }
  const back = q.lip + q.out * q.deck;
  faceTop(top, [q.lip, q.H, q.v0], [back, q.H, q.v0], [back, q.H, q.v1], [q.lip, q.H, q.v1]);
  // the ends: the arc's profile, down to the slab
  for (const [v, n] of [
    [q.v0, -1],
    [q.v1, 1],
  ] as const) {
    const pts: P[] = [[q.lip, 0, v]];
    for (const d of ds) pts.push([u(d), arcAt(q, d).h, v]);
    faceSide(side, pts, [0, 0, n], 3);
    if (!q.spine)
      faceSide(
        side,
        [
          [q.lip, 0, v],
          [q.lip, q.H, v],
          [back, q.H, v],
          [back, 0, v],
        ],
        [0, 0, n],
        3,
      );
  }
}

/* --- The bowl ------------------------------------------------------------------------------- */

function bowl(top: Mesh) {
  const { u0, u1, v0, v1, D, R, X, bank, corner } = BOWL;
  const q = { R, X };
  const s = { ou: 0, ov: 0 };
  /** the rim, thick with points; each with the way in from it, and how far
      down the wall goes there before it meets the bank */
  const rim = bowlRim(0.22);
  const pts: [number, number][] = [];
  rim.forEach((p, i) => {
    if (i) {
      const [au, av] = rim[i - 1];
      const n = Math.max(1, Math.ceil(Math.hypot(p[0] - au, p[1] - av) / 0.5));
      for (let k = 1; k < n; k++) pts.push([au + ((p[0] - au) * k) / n, av + ((p[1] - av) * k) / n]);
    }
    pts.push(p);
  });
  const col = pts.map(([u, v]) => {
    const straight = u > u0 + corner;
    if (straight) {
      s.ou = 0;
      s.ov = v < (v0 + v1) / 2 ? -1 : 1;
    } else fromLip(BOWL.id, u, v, s);
    const hb = Math.max(-D, ((u - u1) * D) / bank);
    // (the wall's as deep as the bank under it)
    const t = Math.sqrt(Math.max(0, R * R - (R - (hb + D)) ** 2));
    const to = Math.max(0, X - t);
    return { u, v, iu: -s.ou, iv: -s.ov, to };
  });
  const wall = (c: (typeof col)[number], k: number) => {
    // (evenly along the arc, as far as it goes)
    const a0 = Math.asin(X / R);
    const a1 = Math.asin((X - c.to) / R);
    const a = a0 + (a1 - a0) * k;
    const d = X - R * Math.sin(a);
    const at = arcAt(q, d);
    const p: P = [c.u + c.iu * d, at.h - D, c.v + c.iv * d];
    const n: P = [c.iu * at.in, at.up, c.iv * at.in];
    return { p, n };
  };
  for (let i = 0; i + 1 < col.length; i++)
    for (let k = 0; k < ARC; k++) {
      const a = wall(col[i], k / ARC);
      const b = wall(col[i], (k + 1) / ARC);
      const c = wall(col[i + 1], (k + 1) / ARC);
      const d = wall(col[i + 1], k / ARC);
      for (const [x, y, z] of [
        [a, b, c],
        [a, c, d],
      ]) {
        if (Math.hypot(x.p[0] - y.p[0], x.p[2] - y.p[2]) + Math.hypot(z.p[0] - y.p[0], z.p[2] - y.p[2]) < 1e-5) continue;
        if (cross(x.p, y.p, z.p)[1] > 0) top.tri(x.p, y.p, z.p, x.n, y.n, z.n, above(x.p), above(y.p), above(z.p));
        else top.tri(x.p, z.p, y.p, x.n, z.n, y.n, above(x.p), above(z.p), above(y.p));
      }
    }
  // the floor and the bank: across from one wall's foot to the other's
  const feet = col.map((c) => wall(c, 1).p);
  const half = col.length >> 1;
  for (let i = 0; i < half; i++) {
    const a = feet[i];
    const b = feet[i + 1];
    const c = feet[col.length - 2 - i];
    const d = feet[col.length - 1 - i];
    if (!c || i + 1 > col.length - 2 - i) break;
    faceTop(top, a, b, c, d);
  }
}

/* --- Everything else ---------------------------------------------------------------------------- */

function box(top: Mesh, side: Mesh, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number) {
  faceTop(top, [u0, y1, v0], [u1, y1, v0], [u1, y1, v1], [u0, y1, v1]);
  const wall = (a: [number, number], b: [number, number], n: P) =>
    faceSide(
      side,
      [
        [a[0], y0, a[1]],
        [a[0], y1, a[1]],
        [b[0], y1, b[1]],
        [b[0], y0, b[1]],
      ],
      n,
      3,
    );
  wall([u0, v0], [u1, v0], [0, 0, -1]);
  wall([u0, v1], [u1, v1], [0, 0, 1]);
  wall([u0, v0], [u0, v1], [-1, 0, 0]);
  wall([u1, v0], [u1, v1], [1, 0, 0]);
}

function funbox(top: Mesh) {
  const { u, v, hu, hv, H, bank } = FUNBOX;
  const c = (su: number, sv: number, inset: number, h: number): P => [u + su * (hu - inset), h, v + sv * (hv - inset)];
  faceTop(top, c(-1, -1, bank, H), c(1, -1, bank, H), c(1, 1, bank, H), c(-1, 1, bank, H));
  const round: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  round.forEach(([au, av], i) => {
    const [bu, bv] = round[(i + 1) % 4];
    faceTop(top, c(au, av, 0, 0), c(bu, bv, 0, 0), c(bu, bv, bank, H), c(au, av, bank, H));
  });
}

function plaza(top: Mesh, side: Mesh, mural: Mesh) {
  const { v0, v1, H, foot, top: brow, edge, steps, tread } = PLAZA;
  const in0 = HUBBA.v1;
  faceTop(top, [foot, 0, v0], [brow, H, v0], [brow, H, v1], [foot, 0, v1]);
  faceTop(top, [brow, H, v0], [HUBBA.top[0][0], H, v0], [HUBBA.top[0][0], H, v1], [brow, H, v1]);
  faceTop(top, [HUBBA.top[0][0], H, in0], [edge, H, in0], [edge, H, v1], [HUBBA.top[0][0], H, v1]);
  const rise = H / steps;
  for (let i = 0; i < steps; i++) {
    const u = edge + i * tread;
    const y = H - (i + 1) * rise;
    faceSide(
      side,
      [
        [u, y, in0],
        [u, y + rise, in0],
        [u, y + rise, v1],
        [u, y, v1],
      ],
      [1, 0, 0],
      3,
    );
    if (i + 1 < steps) faceTop(top, [u, y, in0], [u + tread, y, in0], [u + tread, y, v1], [u, y, v1]);
  }
  // its sides, the south one painted: the bank's slope, the top, and down the steps
  const outline: [number, number][] = [
    [foot, 0],
    [brow, H],
    [edge, H],
  ];
  for (let i = 0; i < steps; i++) {
    const u = edge + i * tread;
    outline.push([u, H - (i + 1) * rise]);
    if (i + 1 < steps) outline.push([u + tread, H - (i + 1) * rise]);
  }
  for (let i = 1; i < outline.length; i++) {
    const [ua, ya] = outline[i - 1];
    const [ub, yb] = outline[i];
    if (ub - ua < 1e-6) continue;
    const pts = (v: number): P[] => [
      [ua, 0, v],
      [ua, ya, v],
      [ub, yb, v],
      [ub, 0, v],
    ];
    const long = PLAZA_END - foot;
    const at = (u: number, y: number): [number, number] => [(u - foot) / long, (2 + y / H) / 3];
    faceSide(mural, pts(v1), [0, 0, 1], [at(ua, 0), at(ua, ya), at(ub, yb), at(ub, 0)]);
    faceSide(side, pts(v0), [0, 0, -1], 3);
  }
  // the hubba
  const p = HUBBA.top;
  for (let i = 1; i < p.length; i++) {
    const [ua, ya] = p[i - 1];
    const [ub, yb] = p[i];
    faceTop(top, [ua, ya, HUBBA.v0], [ub, yb, HUBBA.v0], [ub, yb, HUBBA.v1], [ua, ya, HUBBA.v1]);
    for (const [v, n] of [
      [HUBBA.v0, -1],
      [HUBBA.v1, 1],
    ] as const)
      faceSide(
        side,
        [
          [ua, 0, v],
          [ua, ya, v],
          [ub, yb, v],
          [ub, 0, v],
        ],
        [0, 0, n],
        3,
      );
  }
  for (const [[u, y], n] of [
    [p[0], -1],
    [p[p.length - 1], 1],
  ] as const)
    faceSide(
      side,
      [
        [u, 0, HUBBA.v0],
        [u, y, HUBBA.v0],
        [u, y, HUBBA.v1],
        [u, 0, HUBBA.v1],
      ],
      [n, 0, 0],
      3,
    );
}

/** The slab itself, with the bowl cut out of it, and its edges */
function slab(top: Mesh, side: Mesh) {
  const { hu, hv } = PARK;
  const shape = new THREE.Shape([new THREE.Vector2(-hu, -hv), new THREE.Vector2(hu, -hv), new THREE.Vector2(hu, hv), new THREE.Vector2(-hu, hv)]);
  shape.holes.push(new THREE.Path(bowlRim(0.22).map(([u, v]) => new THREE.Vector2(u, v))));
  const g = new THREE.ShapeGeometry(shape);
  const at = g.getAttribute('position');
  const idx = g.index!;
  const n: P = [0, 1, 0];
  for (let i = 0; i < idx.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k): P => [at.getX(idx.getX(i + k)), 0, at.getY(idx.getX(i + k))]);
    if (cross(a, b, c)[1] > 0) top.tri(a, b, c, n, n, n, above(a), above(b), above(c));
    else top.tri(a, c, b, n, n, n, above(a), above(c), above(b));
  }
  g.dispose();
  const edge = (a: [number, number], b: [number, number], out: P) =>
    faceSide(
      side,
      [
        [a[0], -SUNK, a[1]],
        [a[0], 0, a[1]],
        [b[0], 0, b[1]],
        [b[0], -SUNK, b[1]],
      ],
      out,
      3,
    );
  edge([-hu, -hv], [hu, -hv], [0, 0, -1]);
  edge([-hu, hv], [hu, hv], [0, 0, 1]);
  edge([-hu, -hv], [-hu, hv], [-1, 0, 0]);
  edge([hu, -hv], [hu, hv], [1, 0, 0]);
}

/** Concrete, by the kind of face */
export function parkConcrete() {
  const top = new Mesh();
  const side = new Mesh();
  const mural = new Mesh();
  slab(top, side);
  for (const q of QUARTERS) quarter(top, side, q);
  // the tops of the walls at the back, painted from end to end
  for (const q of [WEST, EAST]) {
    const u = q.lip + q.out * q.deck;
    // (each its own band of the picture, the right way round from behind)
    const [a, y] = q.out < 0 ? [0, 0] : [1, 1 / 3];
    const uv: [number, number][] = [
      [a, y],
      [a, y + 1 / 3],
      [1 - a, y + 1 / 3],
      [1 - a, y],
    ];
    faceSide(
      mural,
      [
        [u, -SLAB, q.v0],
        [u, q.H, q.v0],
        [u, q.H, q.v1],
        [u, -SLAB, q.v1],
      ],
      [q.out, 0, 0],
      uv,
    );
  }
  for (const s of DECK_STEPS) {
    const run = (s.v1 - s.v0) / s.n;
    for (let i = 0; i < s.n; i++) {
      const y = (s.H * (i + 1)) / s.n;
      const v = s.v0 + i * run;
      faceTop(top, [s.u0, y, v], [s.u1, y, v], [s.u1, y, v + run], [s.u0, y, v + run]);
      faceSide(
        side,
        [
          [s.u0, y - s.H / s.n, v],
          [s.u0, y, v],
          [s.u1, y, v],
          [s.u1, y - s.H / s.n, v],
        ],
        [0, 0, -1],
        3,
      );
      for (const [u, n] of [
        [s.u0, -1],
        [s.u1, 1],
      ] as const)
        faceSide(
          side,
          [
            [u, 0, v],
            [u, y, v],
            [u, y, v + run],
            [u, 0, v + run],
          ],
          [n, 0, 0],
          3,
        );
    }
  }
  bowl(top);
  funbox(top);
  plaza(top, side, mural);
  for (const b of BOXES) box(top, side, b.u0, b.u1, b.v0, b.v1, b.base, b.base + b.h);
  return { top: top.geometry(), side: side.geometry(), mural: mural.geometry() };
}

/* --- The steel ------------------------------------------------------------------------------------- */

function rod(a: P, b: P, r: number, sides = 8): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r, r, from.distanceTo(to), sides, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

/** Coping, rails, the angle along the ledges, and the railings; worn
    bright where it's ridden, painted dark where it isn't */
export function parkSteel(): { bright: THREE.BufferGeometry[]; dark: THREE.BufferGeometry[] } {
  const bright: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  for (const q of QUARTERS) {
    // (a hair proud of both the wall and the deck, as coping is)
    bright.push(rod([q.lip + q.out * 0.018, q.H - 0.022, q.v0], [q.lip + q.out * 0.018, q.H - 0.022, q.v1], 0.034, 10));
  }
  const s = { ou: 0, ov: 0 };
  const rim = bowlRim(0.3).map(([u, v], i, all) => {
    if (i && i < all.length - 1) fromLip(BOWL.id, u, v, s);
    else s.ou = 0;
    return new THREE.Vector3(u + s.ou * 0.018, -0.022, v + s.ov * 0.018);
  });
  bright.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, false, 'centripetal'), 220, 0.034, 8));
  for (const r of RAILS) {
    bright.push(rod(r.a, r.b, 0.03, 12));
    for (const p of [r.a, r.b]) bright.push(new THREE.SphereGeometry(0.03, 10, 8).translate(...p));
    for (let i = 0; i < r.feet; i++) {
      const k = (i + 0.35) / (r.feet - 0.3);
      const u = r.a[0] + (r.b[0] - r.a[0]) * k;
      const h = r.a[1] + (r.b[1] - r.a[1]) * k;
      // (down to whatever's under it: the plaza, a step, or the slab)
      const under = r.name === 'handrail' ? (u < PLAZA.edge ? PLAZA.H : u < PLAZA_END ? PLAZA.H * (1 - (Math.floor((u - PLAZA.edge) / PLAZA.tread) + 1) / PLAZA.steps) : 0) : 0;
      dark.push(rod([u, under, r.a[2]], [u, h - 0.02, r.a[2]], 0.024));
      dark.push(new THREE.BoxGeometry(0.16, 0.012, 0.12).translate(u, under + 0.006, r.a[2]));
    }
  }
  // steel angle along the ledges' edges
  const angle = (a: P, b: P) => bright.push(rod(a, b, 0.012, 6));
  for (const b of BOXES) {
    const y = b.base + b.h - 0.008;
    for (const v of [b.v0, b.v1]) angle([b.u0, y, v], [b.u1, y, v]);
  }
  for (let i = 1; i < HUBBA.top.length; i++) for (const v of [HUBBA.v0, HUBBA.v1]) angle([HUBBA.top[i - 1][0], HUBBA.top[i - 1][1] - 0.008, v], [HUBBA.top[i][0], HUBBA.top[i][1] - 0.008, v]);
  for (const g of GUARDS) {
    const L = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]);
    const n = Math.max(1, Math.round(L / 1.6));
    const at = (k: number, y: number): P => [g.a[0] + (g.b[0] - g.a[0]) * k, g.h + y, g.a[1] + (g.b[1] - g.a[1]) * k];
    for (let i = 0; i <= n; i++) dark.push(rod(at(i / n, 0), at(i / n, GUARD_HIGH), 0.022));
    dark.push(rod(at(0, GUARD_HIGH), at(1, GUARD_HIGH), 0.028));
    for (const y of [0.35, 0.68]) dark.push(rod(at(0, y), at(1, y), 0.014, 6));
  }
  for (const k of [-1, 1]) dark.push(new THREE.BoxGeometry(0.1, 2.7, 0.1).translate(PARK_SIGN.u + k * (PARK_SIGN.half - 0.25), 1.35 - SLAB, PARK_SIGN.v));
  return { bright, dark };
}

/* --- The paint ----------------------------------------------------------------------------------------- */

const RED = '#b3122c';
const CREAM = '#efe8d8';
const INK = '#23262c';
const GOLD = '#e9a92f';
const TEAL = '#0f7f84';
const SKY = '#9cc7d3';

type Ctx = CanvasRenderingContext2D;

/** Random, but the same every time */
function dice(seed: number) {
  let n = seed >>> 0;
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** Cast concrete: mottled, freckled, and never one flat grey */
function mottle(c: Ctx, w: number, h: number, seed: number, px: number) {
  const r = dice(seed);
  for (let i = 0; i < (w * h) / (px * px * 2.2); i++) {
    const s = px * (0.6 + r() * 3.2);
    const x = r() * w;
    const y = r() * h;
    const g = c.createRadialGradient(x, y, 0, x, y, s);
    const dark = r() < 0.5;
    g.addColorStop(0, dark ? 'rgba(70,66,60,0.06)' : 'rgba(255,252,244,0.07)');
    g.addColorStop(1, 'rgba(128,128,128,0)');
    c.fillStyle = g;
    c.fillRect(x - s, y - s, s * 2, s * 2);
  }
  for (let i = 0; i < (w * h) / 260; i++) {
    c.fillStyle = r() < 0.6 ? 'rgba(52,48,44,0.13)' : 'rgba(255,255,255,0.1)';
    c.fillRect(r() * w, r() * h, 1 + r() * 1.4, 1 + r() * 1.4);
  }
}

/** A square of tartan: the university's, near enough */
function plaid(c: Ctx, x: number, y: number, w: number, h: number, size: number) {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.fillStyle = '#8f1226';
  c.fillRect(x, y, w, h);
  const bands: [number, number, string][] = [
    [0.08, 0.26, 'rgba(18,45,68,0.62)'],
    [0.42, 0.14, 'rgba(16,72,58,0.62)'],
    [0.2, 0.025, 'rgba(238,196,84,0.9)'],
    [0.485, 0.02, 'rgba(240,232,216,0.9)'],
    [0.74, 0.05, 'rgba(24,26,30,0.6)'],
    [0.86, 0.05, 'rgba(24,26,30,0.6)'],
  ];
  for (let i = -1; i < Math.max(w, h) / size + 1; i++)
    for (const [at, wide, ink] of bands) {
      c.fillStyle = ink;
      c.fillRect(x + (i + at) * size, y, wide * size, h);
      c.fillRect(x, y + (i + at) * size, w, wide * size);
    }
  c.restore();
}

function canvasOf(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d')!];
}
function textureOf(canvas: HTMLCanvasElement, tile = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (tile) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** The whole park from above: the concrete, its joints, the paint and the wear */
export function paintTop(): THREE.CanvasTexture {
  const { hu, hv } = PARK;
  const k = TOP_PPM;
  const [canvas, c] = canvasOf(Math.round(2 * hu * k), Math.round(2 * hv * k));
  const { width: W, height: H } = canvas;
  c.fillStyle = '#b4b0a8';
  c.fillRect(0, 0, W, H);
  // from here on, in metres, in the park's own space
  c.save();
  c.scale(k, k);
  c.translate(hu, hv);
  const r = dice(7);
  // poured a bay at a time: each its own shade
  const bay = 4;
  for (let u = -hu; u < hu; u += bay)
    for (let v = -hv; v < hv; v += bay) {
      const g = r();
      c.fillStyle = g < 0.5 ? `rgba(60,56,50,${0.09 * (0.5 - g)})` : `rgba(255,250,240,${0.22 * (g - 0.5)})`;
      c.fillRect(u, v, bay, bay);
    }

  // the paint: three broad stripes that come down the west quarter, sweep
  // round the funbox and run up the east one
  c.lineCap = 'butt';
  c.lineJoin = 'round';
  const sweep = (off: number, wide: number, ink: string) => {
    c.strokeStyle = ink;
    c.lineWidth = wide;
    c.beginPath();
    c.moveTo(-hu, -5.2 + off);
    c.bezierCurveTo(-15, -5.2 + off, -14, 3.6 + off, -7.5, 3.9 + off * 0.9);
    c.bezierCurveTo(1, 4.3 + off * 0.8, 6.4, 4.4 + off * 0.8, 9.6, 1.6 + off);
    c.bezierCurveTo(13, -1.6 + off, 14, -5.4 + off, hu, -5.4 + off);
    c.stroke();
  };
  sweep(0, 1.15, RED);
  sweep(0.98, 0.62, CREAM);
  sweep(1.52, 0.36, INK);
  sweep(-0.8, 0.3, GOLD);
  // a disc under the flat rail, and a chequer at the foot of the steps
  c.fillStyle = TEAL;
  c.beginPath();
  c.arc(15.6, -10.8, 2.7, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = CREAM;
  c.lineWidth = 0.22;
  c.beginPath();
  c.arc(15.6, -10.8, 2.2, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = CREAM;
  c.font = '900 1.9px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.save();
  c.translate(15.6, -10.7);
  c.scale(0.92, 1);
  c.fillText('CMU', 0, 0);
  c.restore();
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 10; j++) {
      if ((i + j) % 2) continue;
      c.fillStyle = INK;
      c.fillRect(PLAZA_END + 1.4 + i * 0.6, PLAZA.v0 + j * 0.6, 0.6, 0.6);
    }

  // the funbox: tartan on its top, and a red line round its foot
  const fu = FUNBOX.hu - FUNBOX.bank;
  const fv = FUNBOX.hv - FUNBOX.bank;
  c.fillStyle = '#b4b0a8';
  c.fillRect(FUNBOX.u - FUNBOX.hu, FUNBOX.v - FUNBOX.hv, 2 * FUNBOX.hu, 2 * FUNBOX.hv);
  plaid(c, FUNBOX.u - fu, FUNBOX.v - fv, 2 * fu, 2 * fv, 1.5);
  c.strokeStyle = RED;
  c.lineWidth = 0.16;
  c.strokeRect(FUNBOX.u - FUNBOX.hu + 0.12, FUNBOX.v - FUNBOX.hv + 0.12, 2 * FUNBOX.hu - 0.24, 2 * FUNBOX.hv - 0.24);
  // (its hips, struck in)
  c.strokeStyle = 'rgba(60,56,50,0.5)';
  c.lineWidth = 0.03;
  for (const [su, sv] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    c.beginPath();
    c.moveTo(FUNBOX.u + su * FUNBOX.hu, FUNBOX.v + sv * FUNBOX.hv);
    c.lineTo(FUNBOX.u + su * fu, FUNBOX.v + sv * fv);
    c.stroke();
  }

  // the ledges and the pad, waxed dark along their edges
  for (const b of BOXES) {
    c.fillStyle = b.name === 'pad' ? '#c9c4ba' : b.base ? '#33363c' : RED;
    c.fillRect(b.u0, b.v0, b.u1 - b.u0, b.v1 - b.v0);
    c.fillStyle = 'rgba(28,26,24,0.45)';
    for (const v of [b.v0, b.v1 - 0.09]) c.fillRect(b.u0, v, b.u1 - b.u0, 0.09);
  }
  c.fillStyle = '#33363c';
  c.fillRect(HUBBA.top[0][0], HUBBA.v0, HUBBA.top[3][0] - HUBBA.top[0][0], HUBBA.v1 - HUBBA.v0);

  // the bowl: painted pale blue like a pool, tiled under its coping, a red
  // line round its floor
  c.save();
  const rim = new Path2D();
  bowlRim(0.2).forEach(([u, v], i) => (i ? rim.lineTo(u, v) : rim.moveTo(u, v)));
  rim.closePath();
  c.clip(rim);
  c.fillStyle = SKY;
  c.fillRect(BOWL.u0, BOWL.v0, BOWL.u1 - BOWL.u0, BOWL.v1 - BOWL.v0);
  c.fillStyle = 'rgba(240,250,250,0.25)';
  c.fillRect(BOWL.u0 + BOWL.X, BOWL.v0 + BOWL.X, 12, BOWL.v1 - BOWL.v0 - 2 * BOWL.X);
  c.restore();
  const floor = (inset: number) => {
    c.beginPath();
    const s = { ou: 0, ov: 0 };
    bowlRim(0.2).forEach(([u, v], i) => {
      if (u > BOWL.u0 + BOWL.corner) {
        s.ou = 0;
        s.ov = v < (BOWL.v0 + BOWL.v1) / 2 ? -1 : 1;
      } else fromLip(BOWL.id, u, v, s);
      const x = u - s.ou * inset;
      const y = v - s.ov * inset;
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
  };
  // (steep as it is up there, two centimetres seen from above is eight down the wall)
  floor(0.028);
  c.strokeStyle = TEAL;
  c.lineWidth = 0.056;
  c.stroke();
  floor(0.062);
  c.strokeStyle = CREAM;
  c.lineWidth = 0.012;
  c.stroke();
  floor(BOWL.X + 0.35);
  c.strokeStyle = RED;
  c.lineWidth = 0.14;
  c.stroke();
  // Scotty, on the bottom of it, for whoever's looking down from the air
  c.save();
  c.translate(-14, (BOWL.v0 + BOWL.v1) / 2);
  c.rotate(Math.PI / 2);
  c.scale(1.5, 1.5);
  scotty(c, INK);
  c.restore();

  // joints, sawn every four metres (and none through the bowl or the box)
  c.strokeStyle = 'rgba(52,48,44,0.55)';
  c.lineWidth = 0.022;
  for (let u = -hu + bay; u < hu; u += bay) {
    c.beginPath();
    c.moveTo(u, -hv);
    c.lineTo(u, u > BOWL.u0 && u < BOWL.u1 ? BOWL.v0 : hv);
    c.stroke();
  }
  for (let v = -hv + bay; v < hv; v += bay) {
    const cut = v > BOWL.v0 && v < BOWL.v1;
    c.beginPath();
    c.moveTo(cut ? BOWL.u1 : -hu, v);
    c.lineTo(hu, v);
    if (cut) {
      c.moveTo(-hu, v);
      c.lineTo(BOWL.u0, v);
    }
    c.stroke();
  }
  // dark in the corners where the ground meets something standing on it
  const nook = (u0: number, v0: number, u1: number, v1: number) => {
    for (let i = 0; i < 5; i++) {
      c.strokeStyle = `rgba(30,27,24,${0.09 - i * 0.012})`;
      c.lineWidth = 0.1 + i * 0.16;
      c.beginPath();
      c.moveTo(u0, v0);
      c.lineTo(u1, v1);
      c.stroke();
    }
  };
  for (const b of [...BOXES.filter((x) => !x.base), { u0: PLAZA.foot + 0.6, u1: PLAZA_END, v0: PLAZA.v0, v1: PLAZA.v1 }]) {
    nook(b.u0, b.v0, b.u1, b.v0);
    nook(b.u0, b.v1, b.u1, b.v1);
  }

  // where the wheels go: long curved scuffs along the lines people ride,
  // short black ones on the walls under the coping
  c.lineCap = 'round';
  for (let i = 0; i < 170; i++) {
    const across = r() < 0.75;
    const u = -hu + r() * 2 * hu;
    const v = -hv + r() * 2 * hv;
    const long = 1.5 + r() * 5;
    const bend = (r() - 0.5) * 1.6;
    c.strokeStyle = `rgba(40,37,34,${0.05 + r() * 0.1})`;
    c.lineWidth = 0.02 + r() * 0.035;
    c.beginPath();
    c.moveTo(u, v);
    if (across) c.quadraticCurveTo(u + long / 2, v + bend, u + long, v + bend * 0.6);
    else c.quadraticCurveTo(u + bend, v + long / 2, u + bend * 0.6, v + long);
    c.stroke();
  }
  for (const q of QUARTERS)
    for (let i = 0; i < 34; i++) {
      const v = q.v0 + r() * (q.v1 - q.v0);
      const d = 0.04 + r() * r() * 0.9;
      c.strokeStyle = `rgba(28,26,24,${0.08 + r() * 0.16})`;
      c.lineWidth = 0.012 + r() * 0.02;
      c.beginPath();
      c.moveTo(q.lip - q.out * d, v);
      c.lineTo(q.lip - q.out * (d + 0.1 + r() * 0.5), v + (r() - 0.5) * 0.8);
      c.stroke();
    }
  c.restore();
  mottle(c, W, H, 11, 26);
  return textureOf(canvas);
}

/** The terrier, side on: a couple of metres long, middle at 0, 0 */
function scotty(c: Ctx, ink: string) {
  c.fillStyle = ink;
  c.beginPath();
  // from the tip of the tail, along the back to the ears, the beard, the
  // chest, the legs and home
  const p: [number, number][] = [
    [-0.98, -0.62], [-0.86, -0.66], [-0.76, -0.26], [-0.2, -0.24], [0.3, -0.3], [0.42, -0.52], [0.46, -0.86], [0.58, -0.62], [0.66, -0.84], [0.72, -0.58], [1.04, -0.46],
    [1.08, -0.3], [1.0, -0.12], [0.84, 0.02], [0.72, -0.1], [0.62, 0.1], [0.6, 0.42], [0.66, 0.62], [0.36, 0.62], [0.32, 0.36], [-0.34, 0.38], [-0.4, 0.62], [-0.72, 0.62], [-0.7, 0.3], [-0.84, 0.04], [-0.9, -0.24],
  ];
  p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
  c.fillStyle = GOLD;
  c.fillRect(0.3, -0.24, 0.2, 0.1);
}

/** A tile of plain cast concrete, 3 m a side: the lines its boards left,
    and the holes of its ties */
export function paintSide(): THREE.CanvasTexture {
  const [canvas, c] = canvasOf(512, 512);
  c.fillStyle = '#a9a59d';
  c.fillRect(0, 0, 512, 512);
  mottle(c, 512, 512, 5, 34);
  c.fillStyle = 'rgba(50,46,42,0.2)';
  for (const y of [102, 307]) c.fillRect(0, y, 512, 2);
  c.fillRect(255, 0, 2, 512);
  const r = dice(3);
  for (let i = 0; i < 26; i++) {
    const x = r() * 512;
    const g = c.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, 'rgba(60,54,46,0.12)');
    g.addColorStop(1, 'rgba(60,54,46,0)');
    c.fillStyle = g;
    c.fillRect(x, 0, 3 + r() * 14, 512);
  }
  return textureOf(canvas, true);
}

/** The painted walls, a band each: the backs of the west quarter (at the
    bottom of the picture) and the east, and the plaza's side */
export function paintMural(): THREE.CanvasTexture {
  const [canvas, c] = canvasOf(2048, 768);
  const r = dice(21);
  /** `long` by `high` metres; the words are `mid` of the way along, in `room` of it */
  const wall = (y: number, words: string, seed: number, long: number, high: number, mid = 0.5, room = 0.92) => {
    const h = 256;
    // (a metre's not the same up it as along it: how much narrower to draw)
    const thin = 2048 / long / (h / high);
    c.save();
    c.beginPath();
    c.rect(0, y, 2048, h);
    c.clip();
    c.fillStyle = seed ? INK : TEAL;
    c.fillRect(0, y, 2048, h);
    // big flat shapes, overlapping
    const inks = seed ? [RED, GOLD, TEAL, SKY] : [INK, RED, GOLD, SKY];
    for (let i = 0; i < 15; i++) {
      const x = (i / 15) * 2150 - 40 + (r() - 0.5) * 80;
      c.fillStyle = inks[Math.floor(r() * inks.length)];
      c.beginPath();
      const s = h * (0.35 + r() * 0.5);
      const kind = r();
      if (kind < 0.4) c.arc(x, y + h * r(), s, 0, Math.PI * 2);
      else if (kind < 0.75) {
        c.moveTo(x - s, y + h);
        c.lineTo(x + s * 0.4, y);
        c.lineTo(x + s * 1.3, y);
        c.lineTo(x - s * 0.1, y + h);
      } else {
        for (let q = 0; q < 5; q++) c.rect(x - s + q * s * 0.42, y, s * 0.2, h);
      }
      c.fill();
    }
    plaid(c, 0, y + h * 0.82, 2048, h * 0.18, h * 0.3);
    // the letters: fat, leaning, outlined twice, with a drop shadow
    c.font = `900 ${h * 0.74}px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    const letters = [...words];
    const widths = letters.map((l) => c.measureText(l).width * 0.94);
    const all = widths.reduce((a, b) => a + b, 0);
    const squash = Math.min(thin * 1.08, (2048 * room) / all);
    let x = -all / 2;
    c.save();
    c.translate(2048 * mid, 0);
    c.scale(squash, 1);
    letters.forEach((l, i) => {
      c.save();
      c.translate(x + widths[i] / 2, y + h * 0.42 + Math.sin(i * 1.7) * h * 0.035);
      c.rotate(Math.sin(i * 2.3 + 0.6) * 0.07);
      c.transform(1, 0, -0.12, 1, 0, 0);
      c.fillStyle = c.strokeStyle = 'rgba(16,16,20,0.95)';
      c.lineWidth = h * 0.15;
      c.strokeText(l, h * 0.035, h * 0.04);
      c.strokeStyle = CREAM;
      c.lineWidth = h * 0.085;
      c.strokeText(l, 0, 0);
      const g = c.createLinearGradient(0, -h * 0.34, 0, h * 0.34);
      g.addColorStop(0, i % 2 ? GOLD : '#e2374c');
      g.addColorStop(1, i % 2 ? '#d8621f' : '#8a0d22');
      c.fillStyle = g;
      c.fillText(l, 0, 0);
      c.fillStyle = 'rgba(255,255,255,0.35)';
      c.save();
      c.beginPath();
      c.rect(-h, -h * 0.3, h * 2, h * 0.12);
      c.clip();
      c.fillText(l, 0, 0);
      c.restore();
      c.restore();
      x += widths[i];
    });
    c.restore();
    // paint that ran
    for (let i = 0; i < 26; i++) {
      c.fillStyle = [CREAM, GOLD, RED, TEAL][Math.floor(r() * 4)];
      c.globalAlpha = 0.75;
      const px = r() * 2048;
      const len = h * (0.1 + r() * 0.3);
      c.fillRect(px, y + h * (0.3 + r() * 0.35), 3, len);
      c.globalAlpha = 1;
    }
    c.restore();
  };
  // (from the top of the canvas down: v = 1 to 0)
  const long = PLAZA_END - PLAZA.foot;
  wall(0, 'TARTAN', 0, long, PLAZA.H, ((PLAZA.top + PLAZA.edge) / 2 - PLAZA.foot) / long, (PLAZA.edge - PLAZA.top) / long);
  wall(256, 'MY HEART IS IN THE WORK', 1, EAST.v1 - EAST.v0, EAST.H);
  wall(512, 'TARTAN SKATEPARK', 0, WEST.v1 - WEST.v0, WEST.H);
  // aged a little
  c.fillStyle = 'rgba(120,112,100,0.1)';
  c.fillRect(0, 0, 2048, 768);
  mottle(c, 2048, 768, 9, 30);
  return textureOf(canvas);
}

/** The board of the sign, both sides the same */
export function paintSign(): THREE.CanvasTexture {
  const [canvas, c] = canvasOf(1024, 256);
  c.fillStyle = INK;
  c.fillRect(0, 0, 1024, 256);
  plaid(c, 0, 0, 1024, 34, 60);
  plaid(c, 0, 222, 1024, 34, 60);
  c.save();
  c.translate(118, 132);
  c.scale(72, 72);
  scotty(c, CREAM);
  // (the board he's on)
  c.fillStyle = RED;
  c.fillRect(-0.95, 0.66, 1.9, 0.09);
  c.fillStyle = CREAM;
  for (const x of [-0.6, 0.6]) {
    c.beginPath();
    c.arc(x, 0.84, 0.09, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
  c.fillStyle = CREAM;
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.font = '900 98px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif';
  const w = c.measureText('TARTAN').width;
  c.save();
  c.translate(228, 104);
  c.scale(Math.min(1, 480 / w), 1);
  c.fillText('TARTAN', 0, 0);
  c.restore();
  c.fillStyle = GOLD;
  c.font = '700 56px "Helvetica Neue", Arial, sans-serif';
  c.fillText('SKATEPARK', 232, 178);
  c.fillStyle = CREAM;
  c.font = '500 24px "Helvetica Neue", Arial, sans-serif';
  c.textAlign = 'right';
  c.fillText('OPEN ALL HOURS', 990, 92);
  c.fillText('WALKERS GIVE WAY', 990, 124);
  c.fillText('LAND IT OR LEARN', 990, 156);
  return textureOf(canvas);
}
