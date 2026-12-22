/* skatepark — the Tartan Skatepark, on the big lawn between Hunt and the
   College of Fine Arts: where it is, and the shape of its concrete. Pure
   layout, with no Three.js and no world imports: world.ts levels the ground
   under it and asks here for its floor, parkBoard.ts rides it, and
   skateparkMesh.ts pours it, all off the same numbers, so what you see is
   what you ride.

   Everything is in the park's own space: `u` along its length (roughly
   east), `v` across it (roughly south), metres from its middle, and heights
   over its slab. Seen from above:

     ┌──────────────────────────────────────────────────────────────┐
     │▒▒ stairs                                          stairs   ▒▒│
     │▒▒\      ╱▔▔▔▔▔▔▔▔▔▔\ stairs, rail    ┌────────┐             /▒▒│
     │▒▒ \    ╱   plaza    \ and hubba      │ manual │            / ▒▒│
     │▒▒  )               ───── flat rail ─────                  (  ▒▒│
     │▒▒  )          ╱▔▔▔▔▔▔▔▔▔▔▔▔\                              (  ▒▒│
     │▒▒  )         │   funbox     │                             (  ▒▒│
     │▒▒ quarter     \▁▁▁▁▁▁▁▁▁▁▁▁╱                       quarter (  ▒▒│
     │  ╭───────────────────╮                    ▒               (  ▒▒│
     │  │        bowl     ← bank                (▒)  spine       (  ▒▒│
     │  ╰───────────────────╯     ledge          ▒               (  ▒▒│
     └──────────────────────────────────────────────────────────────┘

   A transition is an arc of a circle, a little short of vertical at the
   lip, with a steel coping along it. Its height is a function of where you
   are over the ground, so one lookup (`surf`) answers for a wheel, a foot
   or a tyre. The straight-sided things (the ledges, the pad, the plaza's
   side) are steps in that height. */

/** Where the park is: its middle, its long axis, and half its size. It's laid
    in Donner Ditch, the lawn beside the basketball court, square to the court
    and level with it. `y` is the height of its slab, which world.ts sets once
    it's levelled the lawn. */
export const PARK = { x: 156, z: 96, ux: Math.cos(0.27), uz: Math.sin(0.27), hu: 24, hv: 16, y: 0 };

/** How far the slab stands proud of the grass, metres */
export const SLAB = 0.06;

export const PARK_NAME = 'Tartan Skatepark';

/** The slab's top is `y` over the sea (world.ts, once) */
export function layPark(ground: number) {
  PARK.y = ground + SLAB;
}

/** A point in the park's space, and back */
export const parkU = (x: number, z: number) => (x - PARK.x) * PARK.ux + (z - PARK.z) * PARK.uz;
export const parkV = (x: number, z: number) => -(x - PARK.x) * PARK.uz + (z - PARK.z) * PARK.ux;
export const parkX = (u: number, v: number) => PARK.x + u * PARK.ux - v * PARK.uz;
export const parkZ = (u: number, v: number) => PARK.z + u * PARK.uz + v * PARK.ux;

/** The box round it in the world, so that everywhere else on campus is ruled
    out with four comparisons */
const REACH_X = PARK.hu * PARK.ux + PARK.hv * PARK.uz;
const REACH_Z = PARK.hu * PARK.uz + PARK.hv * PARK.ux;

/** Whether a point is on the slab (or within `margin` of it) */
export function inPark(x: number, z: number, margin = 0): boolean {
  if (Math.abs(x - PARK.x) > REACH_X + margin * 1.5 || Math.abs(z - PARK.z) > REACH_Z + margin * 1.5) return false;
  return Math.abs(parkU(x, z)) <= PARK.hu + margin && Math.abs(parkV(x, z)) <= PARK.hv + margin;
}

/** Where the walk from the courts comes onto the slab: on its south side,
    between the low ledge and the spine */
export const PARK_WAY_IN = { u: 7.5, v: PARK.hv };

/** A way on the map (its points, in decimetres) as it is with the park here.
    The lawn had a footpath round it, which the park's laid over: what's left
    is the stem of it, from the courts, and that leads onto the slab. */
export function parkWalk(p: number[]): number[] {
  for (let i = 0; i + 1 < p.length; i += 2) {
    if (!inPark(p[i] / 10, p[i + 1] / 10, 2.5)) continue;
    return [...p.slice(0, i), Math.round(parkX(PARK_WAY_IN.u, PARK_WAY_IN.v) * 10), Math.round(parkZ(PARK_WAY_IN.u, PARK_WAY_IN.v) * 10)];
  }
  return p;
}

/* --- What it's made of ------------------------------------------------------------ */

/** A quarter pipe, rising along `out` (±1, along u) to a lip at `lip`, from
    v0 to v1: how high, the circle it's an arc of, how far out from the lip
    its foot is, and how deep the deck behind is. (A spine is two, back to
    back, with hardly any deck.) */
export type Quarter = { id: number; lip: number; out: 1 | -1; v0: number; v1: number; H: number; R: number; X: number; deck: number; spine: boolean };
const quarter = (id: number, lip: number, out: 1 | -1, v0: number, v1: number, H: number, R: number, deck: number, spine = false): Quarter => ({ id, lip, out, v0, v1, H, R, X: Math.sqrt(R * R - (R - H) ** 2), deck, spine });

export const WEST = quarter(1, -21.6, -1, -13, 4, 1.8, 2.5, 1.9);
export const EAST = quarter(2, 21.6, 1, -13, 14, 1.5, 2.1, 1.9);
/** half the width of the ledge along the top of the spine */
const SPINE_TOP = 0.09;
const SPINE_AT = 11.4;
export const SPINE_W = quarter(3, SPINE_AT - SPINE_TOP, 1, 6, 14, 1.3, 1.9, SPINE_TOP, true);
export const SPINE_E = quarter(4, SPINE_AT + SPINE_TOP, -1, 6, 14, 1.3, 1.9, SPINE_TOP, true);
export const QUARTERS = [WEST, EAST, SPINE_W, SPINE_E];

/** The bowl: sunk into the slab, its rim level with it. Three sides are
    transitions, round at the west corners; the east end is a bank, so
    whatever rolls or walks in can get out again. */
export const BOWL = { id: 5, u0: -21, u1: -5, v0: 5.4, v1: 14.8, corner: 3.2, D: 1.6, R: 2.2, X: Math.sqrt(2.2 * 2.2 - 0.6 * 0.6), bank: 4.2 };
const BOWL_V = (BOWL.v0 + BOWL.v1) / 2;
const BOWL_HALF = (BOWL.v1 - BOWL.v0) / 2;

/** The funbox: a bank on every side up to a flat top, a ledge along one edge of it */
export const FUNBOX = { u: 0, v: -1, hu: 6.2, hv: 4, H: 0.8, bank: 2.5 };

/** The plaza: up a bank at the west end, along the top, and down six steps
    at the east, with a wall along each side */
export const PLAZA = { v0: -13.6, v1: -7.6, H: 0.9, foot: -13, top: -10.2, edge: -4.2, steps: 6, tread: 0.42 };
export const PLAZA_END = PLAZA.edge + PLAZA.tread * (PLAZA.steps - 1);

/** A box you hop up on: a ledge, or the manual pad */
export type Box = { name: string; u0: number; u1: number; v0: number; v1: number; base: number; h: number };
export const MANUAL_PAD: Box = { name: 'pad', u0: 4.6, u1: 10.6, v0: -12.4, v1: -9.2, base: 0, h: 0.22 };
export const LOW_LEDGE: Box = { name: 'ledge', u0: -0.6, u1: 5.4, v0: 12.6, v1: 13.2, base: 0, h: 0.42 };
export const TOP_LEDGE: Box = { name: 'ledge', u0: -3, u1: 3, v0: -2.5, v1: -1.9, base: FUNBOX.H, h: 0.36 };
export const BOXES = [MANUAL_PAD, LOW_LEDGE, TOP_LEDGE];

/** The hubba: the ledge that runs down beside the plaza's steps. Its top,
    as [u, height over the slab], from the plaza to the ground */
export const HUBBA = {
  v0: PLAZA.v0,
  v1: PLAZA.v0 + 0.55,
  top: [
    [PLAZA.edge - 1.5, PLAZA.H + 0.4],
    [PLAZA.edge, PLAZA.H + 0.4],
    [PLAZA_END + 0.1, 0.4],
    [PLAZA_END + 1.1, 0.4],
  ] as [number, number][],
};

/** A round steel rail between two points [u, height, v] */
export type Rail = { name: string; a: [number, number, number]; b: [number, number, number]; feet: number };
export const HANDRAIL: Rail = { name: 'handrail', a: [PLAZA.edge - 0.5, PLAZA.H + 0.5, -10.2], b: [PLAZA_END + 0.55, 0.42, -10.2], feet: 3 };
export const FLAT_RAIL: Rail = { name: 'rail', a: [3.6, 0.38, -6.6], b: [10.4, 0.38, -6.6], feet: 4 };
export const RAILS = [HANDRAIL, FLAT_RAIL];

/** The railing round the back of each quarter's deck, where there's a drop
    behind it: from, to ([u, v]), and the deck it stands on. Waist high. */
export type Guard = { a: [number, number]; b: [number, number]; h: number };
export const GUARD_HIGH = 1;
const guards = (q: Quarter): Guard[] => {
  const back = q.lip + q.out * (q.deck - 0.1);
  return [
    { a: [back, q.v0 + 0.1], b: [back, q.v1 - 0.1], h: q.H },
    { a: [back, q.v1 - 0.1], b: [q.lip + q.out * 0.3, q.v1 - 0.1], h: q.H },
  ];
};
export const GUARDS = [...guards(WEST), ...guards(EAST)];

/** The steps up onto each quarter's deck, at its north end, for anyone on foot */
export type Steps = { u0: number; u1: number; v0: number; v1: number; n: number; H: number };
const STEP_TREAD = 0.36;
const deckSteps = (q: Quarter, n: number): Steps => ({ u0: Math.min(q.lip, q.lip + q.out * q.deck), u1: Math.max(q.lip, q.lip + q.out * q.deck), v0: q.v0 - n * STEP_TREAD, v1: q.v0, n, H: q.H });
export const DECK_STEPS = [deckSteps(WEST, 7), deckSteps(EAST, 6)];

/* --- Its surface ------------------------------------------------------------------- */

/** What's under a point: the height, how it climbs along u and v, and, on a
    transition, which (`wall`), how far in from its lip (`d`) and which way
    the lip is (`ou`, `ov`) */
export type Surf = { h: number; hu: number; hv: number; wall: number; d: number; ou: number; ov: number };
export const newSurf = (): Surf => ({ h: 0, hu: 0, hv: 0, wall: 0, d: 0, ou: 0, ov: 0 });

/** How far in from a transition's lip a point is (less than nothing: past
    it), and into `s`, which way the lip is */
export function fromLip(wall: number, u: number, v: number, s: { ou: number; ov: number }): number {
  if (wall === BOWL.id) {
    const across = Math.abs(v - BOWL_V);
    const side = v < BOWL_V ? -1 : 1;
    const qu = BOWL.u0 + BOWL.corner - u;
    const qv = across - (BOWL_HALF - BOWL.corner);
    if (qu > 0 && qv > 0) {
      const l = Math.hypot(qu, qv) || 1;
      s.ou = -qu / l;
      s.ov = (side * qv) / l;
      return BOWL.corner - l;
    }
    const west = u - BOWL.u0;
    const near = BOWL_HALF - across;
    if (west < near) {
      s.ou = -1;
      s.ov = 0;
      return west;
    }
    s.ou = 0;
    s.ov = side;
    return near;
  }
  const q = QUARTERS[wall - 1];
  s.ou = q.out;
  s.ov = 0;
  return (q.lip - u) * q.out;
}

/** The surface at (u, v) on the slab, into `s` */
export function surf(u: number, v: number, s: Surf): Surf {
  s.h = s.hu = s.hv = s.wall = s.d = s.ou = s.ov = 0;
  // the quarters, their decks, and the spine
  for (const q of QUARTERS) {
    if (v < q.v0 || v > q.v1) continue;
    const d = (q.lip - u) * q.out;
    if (d > q.X || d < -q.deck) continue;
    if (d <= 0) {
      s.h = q.H;
      return s;
    }
    const t = q.X - d;
    const c = Math.sqrt(q.R * q.R - t * t);
    s.h = q.R - c;
    s.hu = (q.out * t) / c;
    s.wall = q.id;
    s.d = d;
    s.ou = q.out;
    return s;
  }
  for (const q of DECK_STEPS) {
    if (u < q.u0 || u > q.u1 || v < q.v0 || v >= q.v1) continue;
    s.h = (q.H * (Math.floor(((v - q.v0) / (q.v1 - q.v0)) * q.n) + 1)) / q.n;
    return s;
  }
  // the bowl
  if (v > BOWL.v0 && v < BOWL.v1 && u > BOWL.u0 && u < BOWL.u1) {
    const d = fromLip(BOWL.id, u, v, s);
    if (d <= 0) {
      s.ou = s.ov = 0;
      return s;
    }
    const bank = ((u - BOWL.u1) * BOWL.D) / BOWL.bank;
    if (d < BOWL.X) {
      const t = BOWL.X - d;
      const c = Math.sqrt(BOWL.R * BOWL.R - t * t);
      const h = BOWL.R - c - BOWL.D;
      if (h >= bank) {
        s.h = h;
        s.hu = (s.ou * t) / c;
        s.hv = (s.ov * t) / c;
        s.wall = BOWL.id;
        s.d = d;
        return s;
      }
    }
    s.ou = s.ov = 0;
    if (bank > -BOWL.D) {
      s.h = bank;
      s.hu = BOWL.D / BOWL.bank;
    } else s.h = -BOWL.D;
    return s;
  }
  // the funbox
  const fu = FUNBOX.hu - Math.abs(u - FUNBOX.u);
  const fv = FUNBOX.hv - Math.abs(v - FUNBOX.v);
  if (fu > 0 && fv > 0) {
    const slope = FUNBOX.H / FUNBOX.bank;
    const e = Math.min(fu, fv);
    if (e >= FUNBOX.bank) s.h = FUNBOX.H;
    else {
      s.h = e * slope;
      if (fu < fv) s.hu = u < FUNBOX.u ? slope : -slope;
      else s.hv = v < FUNBOX.v ? slope : -slope;
    }
  } else if (v >= PLAZA.v0 && v <= PLAZA.v1 && u > PLAZA.foot && u < HUBBA.top[3][0]) {
    // the plaza, its steps, and the hubba beside them
    if (v < HUBBA.v1 && u > HUBBA.top[0][0]) {
      const p = HUBBA.top;
      const k = u < p[1][0] ? 0 : u < p[2][0] ? 1 : 2;
      s.hu = (p[k + 1][1] - p[k][1]) / (p[k + 1][0] - p[k][0]);
      s.h = p[k][1] + (u - p[k][0]) * s.hu;
      return s;
    }
    if (u < PLAZA.top) {
      s.hu = PLAZA.H / (PLAZA.top - PLAZA.foot);
      s.h = (u - PLAZA.foot) * s.hu;
    } else if (u < PLAZA.edge) s.h = PLAZA.H;
    else if (u < PLAZA_END) s.h = PLAZA.H * (1 - (Math.floor((u - PLAZA.edge) / PLAZA.tread) + 1) / PLAZA.steps);
  }
  for (const b of BOXES) {
    if (u < b.u0 || u > b.u1 || v < b.v0 || v > b.v1) continue;
    s.h = b.base + b.h;
    s.hu = s.hv = 0;
  }
  return s;
}

const scratch = newSurf();

/** The height of the concrete at a point in the world, or −∞ off the slab
    (blocks.ts asks, for everything that walks, drives or falls on it) */
export function parkTop(x: number, z: number): number {
  if (Math.abs(x - PARK.x) > REACH_X || Math.abs(z - PARK.z) > REACH_Z) return -Infinity;
  const u = parkU(x, z);
  const v = parkV(x, z);
  if (Math.abs(u) > PARK.hu || Math.abs(v) > PARK.hv) return -Infinity;
  return PARK.y + surf(u, v, scratch).h;
}

/** How far the ground is dug out at a point: the bowl, and the slab over it
    (world.ts's groundAt takes it off the lie of the land) */
export function parkDug(x: number, z: number): number {
  if (Math.abs(x - PARK.x) > REACH_X || Math.abs(z - PARK.z) > REACH_Z) return 0;
  const u = parkU(x, z);
  const v = parkV(x, z);
  if (v <= BOWL.v0 || v >= BOWL.v1 || u <= BOWL.u0 || u >= BOWL.u1) return 0;
  return Math.max(0, -SLAB - surf(u, v, scratch).h);
}

/* --- What can be ground along -------------------------------------------------------- */

/** A stretch of an edge, from a to b ([u, height, v]). `in` points from a
    coping into its transition; `next` and `prev` are the stretches that
    carry on from either end. */
export type Edge = {
  kind: 'coping' | 'ledge' | 'rail';
  a: [number, number, number];
  b: [number, number, number];
  /** its length, and the unit vector along it */
  L: number;
  d: [number, number, number];
  wall: number;
  iu: number;
  iv: number;
  next: number;
  prev: number;
};

export const EDGES: Edge[] = [];

function addEdge(kind: Edge['kind'], a: [number, number, number], b: [number, number, number], wall = 0, iu = 0, iv = 0): number {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  EDGES.push({ kind, a, b, L, d: [(b[0] - a[0]) / L, (b[1] - a[1]) / L, (b[2] - a[2]) / L], wall, iu, iv, next: -1, prev: -1 });
  return EDGES.length - 1;
}

function addChain(kind: Edge['kind'], pts: [number, number, number][], wall = 0, inward?: (u: number, v: number) => [number, number]) {
  let last = -1;
  for (let i = 1; i < pts.length; i++) {
    const [iu, iv] = inward ? inward((pts[i - 1][0] + pts[i][0]) / 2, (pts[i - 1][2] + pts[i][2]) / 2) : [0, 0];
    const e = addEdge(kind, pts[i - 1], pts[i], wall, iu, iv);
    if (last >= 0) {
      EDGES[last].next = e;
      EDGES[e].prev = last;
    }
    last = e;
  }
}

/** The bowl's rim, as points round it from the end of its north side */
export function bowlRim(step = 0.4): [number, number][] {
  const { u0, u1, v0, v1, corner } = BOWL;
  const out: [number, number][] = [[u1, v0]];
  const arc = (cu: number, cv: number, from: number) => {
    const n = Math.ceil((corner * Math.PI) / 2 / step);
    for (let i = 0; i <= n; i++) {
      const a = from + ((Math.PI / 2) * i) / n;
      out.push([cu + Math.cos(a) * corner, cv - Math.sin(a) * corner]);
    }
  };
  arc(u0 + corner, v0 + corner, Math.PI / 2);
  arc(u0 + corner, v1 - corner, Math.PI);
  out.push([u1, v1]);
  return out;
}

for (const q of [WEST, EAST]) addEdge('coping', [q.lip, q.H, q.v0], [q.lip, q.H, q.v1], q.id, -q.out, 0);
// (the spine's two lips are a hand apart: one edge, and you come off it whichever side you lean)
addEdge('coping', [SPINE_AT, SPINE_W.H, SPINE_W.v0], [SPINE_AT, SPINE_W.H, SPINE_W.v1], SPINE_W.id, -1, 0);
{
  const at = { ou: 0, ov: 0 };
  addChain(
    'coping',
    bowlRim().map(([u, v]) => [u, 0, v]),
    BOWL.id,
    (u, v) => {
      fromLip(BOWL.id, u, v, at);
      return [-at.ou, -at.ov];
    },
  );
}
for (const b of BOXES) {
  const y = b.base + b.h;
  addEdge('ledge', [b.u0, y, b.v0], [b.u1, y, b.v0]);
  addEdge('ledge', [b.u0, y, b.v1], [b.u1, y, b.v1]);
}
addChain(
  'ledge',
  HUBBA.top.map(([u, h]) => [u, h, HUBBA.v1]),
);
for (const r of RAILS) addEdge('rail', r.a, r.b);

/** The lights at its corners and halfway along, on tall poles off the
    concrete you ride: [u, v] */
export const PARK_LIGHTS: [number, number][] = [
  [-23.7, -15.4],
  [23.7, -15.5],
  [23.7, 15.5],
  [-23.5, 15.5],
];

/** Where the sign stands, just off the slab, beside the way in;
    and the benches round the edge, looking in: [u, v, the way they face] */
export const PARK_SIGN = { u: 1.4, v: PARK.hv + 1.1, half: 2.6 };
export const PARK_BENCHES: [number, number, 1 | -1][] = [
  [-4, PARK.hv + 0.9, -1],
  [14, PARK.hv + 0.9, -1],
  [0, -PARK.hv - 0.9, 1],
  [9, -PARK.hv - 0.9, 1],
];

/** Rolling in from the south side, looking up the length of it */
export const PARK_ARRIVE = { u: 3.4, v: 9.6 };
