/* signs — the campus's signs and its buildings' front doors, as data and
   geometry (CampusSigns.tsx letters and draws them):

   - the university's name in metal letters on a low wall, on the Forbes
     Avenue lawn by Walking to the Sky;
   - the Tepper Quad's two: "David A. Tepper Quadrangle" cut into a block
     of limestone on its lawn, and "David A. Tepper School of Business" in
     bronze beside the university's seal on a dark granite wall;
   - the bronze plaques at Walking to the Sky and at Scotty, with the words
     that are on them (The Historical Marker Database, markers 236018 and
     236044);
   - wayfinding pylons, charcoal under the red wordmark, whose arrows are
     worked out from where each one stands;
   - a doorway on each of the campus's own buildings, on the wall nearest a
     walk, under its name.

   What the walls, blocks and pylons look like is from photographs. The
   three walls and the pylon at Forbes and Morewood stand where Street View
   shows them; the other pylons are where walks meet, by eye. The plaques are beside what they describe (their
   markers' coordinates agree with the campus's own to a couple of metres).
   The doors are placed by rule, not where the real ones are. Nothing here
   needs a
   canvas: every lettered face is a rectangle with a description of what's
   on it and a place in one shared picture (the atlas), which the scene
   paints. */

import { addBlock } from "./blocks";
import {
  BUILDINGS,
  LANDMARKS,
  ROUTE_LINES,
  addPost,
  groundAt,
  type Building,
  type BuildingStyle,
} from "./world";

type V2 = [number, number];
type V3 = [number, number, number];

/* --- What's on a face ------------------------------------------------------------- */

export type Line = {
  text: string;
  /** the height of its capitals, as a share of the face's height */
  size: number;
  font: "sans" | "serif";
  /** the space between letters, in ems */
  track?: number;
  bold?: boolean;
};

export type Art =
  /** lettering on stone or metal: raised (a shadow under it) or cut in */
  | {
      kind: "letters";
      lines: Line[];
      ink: string;
      ground: string;
      cut?: boolean;
      seal?: boolean;
      grain?: boolean;
    }
  /** a wayfinding pylon's face: the wordmark, then where things are (turn:
      eighths of a turn clockwise from straight ahead) */
  | { kind: "pylon"; rows: { label: string; turn: number }[] }
  | { kind: "plaque"; lines: { text: string; size: number; rule?: boolean }[] }
  /** a pair of glazed doors under a transom */
  | { kind: "doors"; frame: string };

/** A lettered rectangle: its middle, the unit vectors to its right and up
    (as you face it), its size in metres, and how finely it's painted */
export type Face = {
  art: Art;
  at: V3;
  right: V3;
  up: V3;
  w: number;
  h: number;
  ppm: number;
};

/** A plain box: its middle, the unit vector along it on the ground, and its
    half-sizes along, up and across */
export type Box = { at: V3; along: V2; half: V3; colour: string };

export type Sign = {
  id: string;
  kind: "wall" | "pylon" | "plaque" | "door" | "stairs";
  /** where it stands, and the way its front looks */
  x: number;
  z: number;
  facing: V2;
  /** its footprint: half its length (across the way it faces) and half its depth */
  half: V2;
  boxes: Box[];
  faces: Face[];
  /** what of it can be climbed (blocks.ts): a flight of steps, a terrace */
  blocks?: Parameters<typeof addBlock>[0][];
};

/* --- Finding room ----------------------------------------------------------------- */

type Seg = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
  road: boolean;
};
const CELL = 32;
const segs = new Map<number, Seg[]>();
const cellKey = (gx: number, gz: number) => (gx + 4096) * 8192 + (gz + 4096);
for (const line of ROUTE_LINES) {
  if (line.bridge) continue;
  for (let i = 0; i + 1 < line.pts.length; i++) {
    const [ax, az] = line.pts[i];
    const [bx, bz] = line.pts[i + 1];
    const s: Seg = { ax, az, bx, bz, half: line.half, road: line.road };
    for (
      let gx = Math.floor(Math.min(ax, bx) / CELL);
      gx <= Math.floor(Math.max(ax, bx) / CELL);
      gx++
    )
      for (
        let gz = Math.floor(Math.min(az, bz) / CELL);
        gz <= Math.floor(Math.max(az, bz) / CELL);
        gz++
      ) {
        const list = segs.get(cellKey(gx, gz));
        if (list) list.push(s);
        else segs.set(cellKey(gx, gz), [s]);
      }
  }
}

export type Near = {
  d: number;
  half: number;
  road: boolean;
  px: number;
  pz: number;
  tx: number;
  tz: number;
};

/** The nearest road or walk to a point (within `reach`, at most a couple of
    cells): how far its middle is, how wide it is, the point on it and the
    way it runs */
export function nearestPath(
  x: number,
  z: number,
  reach = 40,
  want: "walk" | "any" = "any",
): Near | null {
  let best: Near | null = null;
  const seen = new Set<Seg>();
  for (
    let gx = Math.floor((x - reach) / CELL);
    gx <= Math.floor((x + reach) / CELL);
    gx++
  )
    for (
      let gz = Math.floor((z - reach) / CELL);
      gz <= Math.floor((z + reach) / CELL);
      gz++
    )
      for (const s of segs.get(cellKey(gx, gz)) ?? []) {
        if (seen.has(s) || (want === "walk" && s.road)) continue;
        seen.add(s);
        const dx = s.bx - s.ax;
        const dz = s.bz - s.az;
        const len = Math.hypot(dx, dz) || 1;
        const t = Math.max(
          0,
          Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (len * len)),
        );
        const px = s.ax + dx * t;
        const pz = s.az + dz * t;
        const d = Math.hypot(px - x, pz - z);
        // (how far from its edge is what matters: a road is wider than a walk)
        if (d <= reach && (!best || d - s.half < best.d - best.half))
          best = {
            d,
            half: s.half,
            road: s.road,
            px,
            pz,
            tx: dx / len,
            tz: dz / len,
          };
      }
  return best;
}

function inRing(x: number, z: number, ring: V2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
      inside = !inside;
  }
  return inside;
}

/** A building that stands on the ground and holds this point, if any */
export function builtOn(x: number, z: number): Building | null {
  for (const b of BUILDINGS) {
    if (
      x < b.box[0] ||
      x > b.box[2] ||
      z < b.box[1] ||
      z > b.box[3] ||
      b.bottom - b.base > 0.5
    )
      continue;
    if (inRing(x, z, b.ring) && !b.holes.some((h) => inRing(x, z, h))) return b;
  }
  return null;
}

/** The corners of a footprint, and a ring of points just outside it */
function footprint(x: number, z: number, facing: V2, half: V2, grow = 0): V2[] {
  const [fx, fz] = facing;
  const [rx, rz] = rightOf(facing);
  const out: V2[] = [];
  for (const u of [-1, -0.5, 0, 0.5, 1])
    for (const v of [-1, 1])
      out.push([
        x + rx * u * (half[0] + grow) + fx * v * (half[1] + grow),
        z + rz * u * (half[0] + grow) + fz * v * (half[1] + grow),
      ]);
  return out;
}

/** Whether a footprint is on open ground: in no building, on no road or
    walk, and on ground that's near enough level under it */
export function hasRoom(x: number, z: number, facing: V2, half: V2): boolean {
  const g = groundAt(x, z);
  for (const [px, pz] of footprint(x, z, facing, half, 0.3)) {
    if (builtOn(px, pz)) return false;
    const p = nearestPath(px, pz, 16);
    if (p && p.d < p.half + 0.15) return false;
    if (Math.abs(groundAt(px, pz) - g) > 0.9) return false;
  }
  return true;
}

/** To your right as you face something that looks the way `f` does */
const rightOf = (f: V2): V2 => [f[1], -f[0]];
const unit = (x: number, z: number): V2 => {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
};
const lift = (v: V2): V3 => [v[0], 0, v[1]];
const UP: V3 = [0, 1, 0];

/* --- The pieces ------------------------------------------------------------------- */

const PPM_WALL = 128;

/** A low wall with lettering on its front */
function wall(
  id: string,
  x: number,
  z: number,
  facing: V2,
  size: { len: number; high: number; deep: number },
  colour: string,
  art: Art,
): Sign {
  const f = unit(...facing);
  const r = rightOf(f);
  const half: V2 = [size.len / 2, size.deep / 2];
  const lows = footprint(x, z, f, half).map(([px, pz]) => groundAt(px, pz));
  const base = Math.max(...lows);
  const foot = Math.min(...lows) - 0.5;
  const top = base + size.high;
  return {
    id,
    kind: "wall",
    x,
    z,
    facing: f,
    half,
    boxes: [
      {
        at: [x, (foot + top) / 2, z],
        along: r,
        half: [size.len / 2, (top - foot) / 2, size.deep / 2],
        colour,
      },
    ],
    faces: [
      {
        art,
        at: [
          x + f[0] * (size.deep / 2 + 0.012),
          top - size.high / 2,
          z + f[1] * (size.deep / 2 + 0.012),
        ],
        right: lift(r),
        up: UP,
        w: size.len,
        h: size.high,
        ppm: PPM_WALL,
      },
    ],
  };
}

const PLAQUE = { wide: 0.56, high: 0.42 };

/** A bronze plaque on an upright slab of granite */
function plaque(
  id: string,
  x: number,
  z: number,
  facing: V2,
  lines: { text: string; size: number; rule?: boolean }[],
): Sign {
  const f = unit(...facing);
  const r = rightOf(f);
  const g = groundAt(x, z);
  const slab = { wide: 0.8, high: 0.95, deep: 0.24 };
  return {
    id,
    kind: "plaque",
    x,
    z,
    facing: f,
    half: [slab.wide / 2, slab.deep / 2],
    boxes: [
      {
        at: [x, g + slab.high / 2 - 0.25, z],
        along: r,
        half: [slab.wide / 2, slab.high / 2 + 0.25, slab.deep / 2],
        colour: "#8f8a84",
      },
    ],
    faces: [
      plaqueFace(
        x + f[0] * (slab.deep / 2 + 0.012),
        g + slab.high - 0.1 - PLAQUE.high / 2,
        z + f[1] * (slab.deep / 2 + 0.012),
        f,
        lines,
      ),
    ],
  };
}

function plaqueFace(
  x: number,
  y: number,
  z: number,
  f: V2,
  lines: { text: string; size: number; rule?: boolean }[],
): Face {
  return {
    art: { kind: "plaque", lines },
    at: [x, y, z],
    right: lift(rightOf(f)),
    up: UP,
    w: PLAQUE.wide,
    h: PLAQUE.high,
    ppm: 512,
  };
}

/** Where a pylon's arrows can point: the campus's landmarks, and its
    best-known buildings by the names on them */
const DESTINATIONS: { label: string; x: number; z: number }[] = (() => {
  const out: { label: string; x: number; z: number }[] = [];
  for (const n of ["The Fence", "Walking to the Sky", "Tepper Quad"]) {
    const l = LANDMARKS.find((l) => l.n === n);
    if (l) out.push({ label: l.n, x: l.x, z: l.z });
  }
  for (const n of [
    "Cohon University Center",
    "Warner Hall",
    "Gates Center for Computer Science",
    "Hunt Library",
    "College of Fine Arts",
    "Purnell Center for the Arts",
    "Hamerschlag Hall",
    "Doherty Hall",
    "Baker Hall",
    "Wean Hall",
    "Posner Hall",
    "Margaret Morrison Carnegie Hall",
    "Newell-Simon Hall",
    "Hamburg Hall",
  ]) {
    const b = biggest(n);
    if (b) out.push({ label: n, x: b.centre[0], z: b.centre[1] });
  }
  return out;
})();

/** The part of a named building with the largest footprint */
function biggest(name: string): Building | null {
  let best: Building | null = null;
  let bestA = 0;
  for (const b of BUILDINGS) {
    if (b.name !== name) continue;
    const a = (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]);
    if (a > bestA) {
      bestA = a;
      best = b;
    }
  }
  return best;
}

const PYLON = { wide: 0.85, high: 2.3, deep: 0.14, rows: 6 };

/** What a pylon says to someone walking the way `forward` points: the
    nearest places that aren't right here, ahead first and round clockwise */
export function directions(
  x: number,
  z: number,
  forward: V2,
): { label: string; turn: number }[] {
  const [fx, fz] = forward;
  const [rx, rz] = [-fz, fx];
  return DESTINATIONS.map((d) => ({ d, far: Math.hypot(d.x - x, d.z - z) }))
    .filter((e) => e.far > 45)
    .sort((a, b) => a.far - b.far)
    .slice(0, PYLON.rows)
    .map(({ d }) => {
      const dx = d.x - x;
      const dz = d.z - z;
      const turn =
        (Math.round(
          Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz) / (Math.PI / 4),
        ) +
          8) %
        8;
      return { label: d.label, turn };
    })
    .sort(
      (a, b) =>
        ((a.turn + 1) % 8) - ((b.turn + 1) % 8) ||
        a.label.localeCompare(b.label),
    );
}

/** A wayfinding pylon beside the walk nearest a spot, facing the walk */
function pylon(id: string, wantX: number, wantZ: number): Sign | null {
  const p = nearestPath(wantX, wantZ, 30, "walk");
  if (!p) return null;
  const half: V2 = [PYLON.wide / 2, PYLON.deep / 2];
  for (const slide of [0, 3, -3, 6, -6, 10, -10])
    for (const side of [1, -1]) {
      const off = p.half + 1.1;
      const x = p.px + p.tx * slide - p.tz * side * off;
      const z = p.pz + p.tz * slide + p.tx * side * off;
      const f: V2 = [p.tz * side, -p.tx * side];
      if (!hasRoom(x, z, f, [half[0] + 0.3, half[1] + 0.5])) continue;
      const r = rightOf(f);
      const g = groundAt(x, z);
      const face = (dir: V2): Face => ({
        art: { kind: "pylon", rows: directions(x, z, [-dir[0], -dir[1]]) },
        at: [
          x + dir[0] * (PYLON.deep / 2 + 0.01),
          g + PYLON.high / 2,
          z + dir[1] * (PYLON.deep / 2 + 0.01),
        ],
        right: lift(rightOf(dir)),
        up: UP,
        w: PYLON.wide,
        h: PYLON.high,
        ppm: 200,
      });
      return {
        id,
        kind: "pylon",
        x,
        z,
        facing: f,
        half,
        boxes: [
          {
            at: [x, g + PYLON.high / 2 - 0.2, z],
            along: r,
            half: [PYLON.wide / 2, PYLON.high / 2 + 0.2, PYLON.deep / 2],
            colour: "#2b2d30",
          },
        ],
        faces: [face(f), face([-f[0], -f[1]])],
      };
    }
  return null;
}

/* --- Front doors ------------------------------------------------------------------ */

/** The campus's own buildings: each gets a doorway under its name */
export const ENTERED = [
  "Baker Hall",
  "Porter Hall",
  "Doherty Hall",
  "Wean Hall",
  "Hamerschlag Hall",
  "Scaife Hall",
  "Roberts Engineering Hall",
  "ANSYS Hall",
  "Scott Hall",
  "Newell-Simon Hall",
  "Gates Center for Computer Science",
  "Hillman Center for Future Generation Technologies",
  "Purnell Center for the Arts",
  "Cohon University Center",
  "Warner Hall",
  "Cyert Hall",
  "Hamburg Hall",
  "Smith Hall",
  "Collaborative Innovation Center",
  "Tepper School of Business",
  "TCS Hall",
  "College of Fine Arts",
  "Hunt Library",
  "Posner Hall",
  "Hall of the Arts",
  "Margaret Morrison Carnegie Hall",
  "Highmark Center",
  "Richard King Mellon Hall of Sciences",
  "Donner House",
  "West Wing",
  "Resnik House",
  "Morewood Gardens",
  "Stever House",
  "Mudge House A Building",
];

const DOOR = {
  wide: 2.64,
  high: 3.4,
  pier: 0.56,
  out: 0.5,
  band: 0.66,
  step: 0.14,
};

/** What a style's doorway is built of: its surround, and its lettering */
function dress(style: BuildingStyle): {
  stone: string;
  ink: string;
  frame: string;
  cut: boolean;
} {
  if (style === "glass" || style === "zinc" || style === "aluminium")
    return { stone: "#3a3d41", ink: "#eceae4", frame: "#23262a", cut: false };
  if (style === "concrete")
    return { stone: "#a29c91", ink: "#3b3833", frame: "#2a2d30", cut: true };
  if (style === "stone")
    return { stone: "#cfc8b8", ink: "#4a453c", frame: "#2c322f", cut: true };
  return { stone: "#dcd2ba", ink: "#4f4739", frame: "#2e3530", cut: true };
}

/** The best wall of a building for its front door: long enough, on level
    open ground, and as near a walk as any */
/** Where a building's real front door is, where that's known: the wall
    nearest this spot gets it, not the wall nearest a walk */
const DOOR_NEAR: Record<string, V2> = {
  // on Forbes, under the canopy that carries the school's name
  "Tepper School of Business": [-243, -160],
};

export function doorwayFor(
  name: string,
): { x: number; z: number; out: V2; style: BuildingStyle } | null {
  const near = DOOR_NEAR[name];
  let best: { x: number; z: number; out: V2; style: BuildingStyle } | null =
    null;
  let bestScore = Infinity;
  for (const b of BUILDINGS) {
    if (b.name !== name || b.bottom - b.base > 0.5) continue;
    for (let i = 0; i < b.ring.length; i++) {
      const [ax, az] = b.ring[i];
      const [bx, bz] = b.ring[(i + 1) % b.ring.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 6.5) continue;
      const t: V2 = [(bx - ax) / len, (bz - az) / len];
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      let n: V2 = [t[1], -t[0]];
      if (inRing(mx + n[0] * 0.5, mz + n[1] * 0.5, b.ring)) n = [-n[0], -n[1]];
      // (the building itself behind it, not a courtyard or a sliver of a wing)
      if (builtOn(mx - n[0] * 1.5, mz - n[1] * 1.5)?.name !== name) continue;
      // open in front of it, across the whole doorway
      let open = true;
      for (const u of [-2.4, 0, 2.4])
        for (const v of [0.8, 2.2, 4])
          if (builtOn(mx + t[0] * u + n[0] * v, mz + t[1] * u + n[1] * v))
            open = false;
      if (!open) continue;
      // …and level, with the wall coming down to it
      const g = groundAt(mx + n[0] * 0.9, mz + n[1] * 0.9);
      const tilt = Math.max(
        ...[-2.2, 2.2].map((u) =>
          Math.abs(
            groundAt(mx + t[0] * u + n[0] * 0.9, mz + t[1] * u + n[1] * 0.9) -
              g,
          ),
        ),
      );
      if (
        tilt > 0.45 ||
        b.base > g + 1 ||
        b.eave < g + DOOR.high + DOOR.band + 1.2
      )
        continue;
      const walk = nearestPath(mx + n[0] * 1.5, mz + n[1] * 1.5, 40, "walk");
      const score = near
        ? Math.hypot(mx - near[0], mz - near[1])
        : (walk ? Math.max(0, walk.d - walk.half) : 60) -
        Math.min(len, 24) * 0.2 +
        tilt * 6;
      if (score < bestScore) {
        bestScore = score;
        best = { x: mx, z: mz, out: n, style: b.style };
      }
    }
  }
  return best;
}

function door(name: string): Sign | null {
  const at = doorwayFor(name);
  if (!at) return null;
  const { x, z, out: n, style } = at;
  const r = rightOf(n);
  const d = dress(style);
  // (a door at the head of a flight of steps is that much above the ground)
  const g = groundAt(x + n[0] * 0.9, z + n[1] * 0.9) + (STEPS[name]?.rise ?? 0);
  const sill = g + DOOR.step;
  const head = sill + DOOR.high;
  const top = head + DOOR.band;
  const span = DOOR.wide / 2 + DOOR.pier;
  const box = (
    u: number,
    v0: number,
    v1: number,
    y0: number,
    y1: number,
    halfU: number,
    colour: string,
  ): Box => ({
    at: [
      x + r[0] * u + n[0] * ((v0 + v1) / 2),
      (y0 + y1) / 2,
      z + r[1] * u + n[1] * ((v0 + v1) / 2),
    ],
    along: r,
    half: [halfU, (y1 - y0) / 2, (v1 - v0) / 2],
    colour,
  });
  const quad = (
    art: Art,
    v: number,
    y0: number,
    y1: number,
    w: number,
    ppm: number,
  ): Face => ({
    art,
    at: [x + n[0] * v, (y0 + y1) / 2, z + n[1] * v],
    right: lift(r),
    up: UP,
    w,
    h: y1 - y0,
    ppm,
  });
  return {
    id: `door:${name}`,
    kind: "door",
    x: x + n[0] * 0.3,
    z: z + n[1] * 0.3,
    facing: n,
    half: [span, 0.3],
    boxes: [
      // the step, the two piers, and the lintel that carries the name
      box(0, -0.05, 1.3, g - 1.4, sill, span + 0.25, "#b3ada1"),
      box(
        -(DOOR.wide + DOOR.pier) / 2,
        -0.05,
        DOOR.out,
        g - 1.4,
        head,
        DOOR.pier / 2,
        d.stone,
      ),
      box(
        (DOOR.wide + DOOR.pier) / 2,
        -0.05,
        DOOR.out,
        g - 1.4,
        head,
        DOOR.pier / 2,
        d.stone,
      ),
      box(0, -0.05, DOOR.out + 0.08, head, top, span + 0.08, d.stone),
    ],
    faces: [
      quad({ kind: "doors", frame: d.frame }, 0.2, sill, head, DOOR.wide, 80),
      quad(
        {
          kind: "letters",
          lines: [
            {
              text: name.toUpperCase(),
              size: 0.42,
              font: d.cut ? "serif" : "sans",
              track: 0.1,
            },
          ],
          ink: d.ink,
          ground: d.stone,
          cut: d.cut,
        },
        DOOR.out + 0.092,
        head + 0.04,
        top - 0.04,
        span * 2,
        96,
      ),
    ],
  };
}

/* --- Steps up to a door ----------------------------------------------------------- */

/** The buildings whose front door is at the head of a flight of steps: how
    high the steps climb, how wide they are, and how deep the terrace at
    their head is. Hamerschlag Hall's are the broad stone steps up from the
    Mall to the doors under its rotunda. */
const STEPS: Record<string, { rise: number; wide: number; terrace: number }> = {
  "Hamerschlag Hall": { rise: 3.2, wide: 13, terrace: 4.5 },
};
const TREAD = { rise: 0.16, run: 0.36 };

/** A flight of steps up to a building's door, a terrace at its head and a
    low wall down each side: boxes to draw, and blocks to climb */
function steps(name: string): Sign | null {
  const spec = STEPS[name];
  const at = doorwayFor(name);
  if (!spec || !at) return null;
  const { x, z, out: n } = at;
  const r = rightOf(n);
  const g = groundAt(x + n[0] * 0.9, z + n[1] * 0.9);
  const top = g + spec.rise;
  const rows = Math.round(spec.rise / TREAD.rise);
  const rise = spec.rise / rows;
  const reach = spec.terrace + rows * TREAD.run;
  const stone = "#d6ccb4";
  const dark = "#c4baa2";
  const foot = Math.min(g, groundAt(x + n[0] * reach, z + n[1] * reach)) - 1.5;
  const box = (u: number, v0: number, v1: number, y0: number, y1: number, halfU: number, colour: string): Box => ({
    at: [x + r[0] * u + n[0] * ((v0 + v1) / 2), (y0 + y1) / 2, z + r[1] * u + n[1] * ((v0 + v1) / 2)],
    along: r,
    half: [halfU, (y1 - y0) / 2, (v1 - v0) / 2],
    colour,
  });
  const boxes: Box[] = [box(0, -0.05, spec.terrace, foot, top, spec.wide / 2 + 1.4, stone)];
  for (let i = 0; i < rows; i++)
    boxes.push(box(0, spec.terrace + i * TREAD.run, spec.terrace + (i + 1) * TREAD.run, foot, top - (i + 1) * rise, spec.wide / 2, i % 2 ? stone : dark));
  // the walls down each side, stepping down with the flight in three
  for (const side of [-1, 1])
    for (let k = 0; k < 3; k++) {
      const v0 = spec.terrace + ((rows * TREAD.run) / 3) * k;
      const v1 = spec.terrace + ((rows * TREAD.run) / 3) * (k + 1);
      boxes.push(box(side * (spec.wide / 2 + 0.7), v0, v1, foot, top - (spec.rise / 3) * k + 0.55, 0.7, stone));
    }
  const block = (v: number, depth: number, n2: number, rise2: number, base: number) => ({
    // (its front edge is the far one: you climb toward the building)
    x: x + n[0] * v,
    z: z + n[1] * v,
    ux: r[0],
    uz: r[1],
    bx: -n[0],
    bz: -n[1],
    half: spec.wide / 2,
    depth,
    rows: n2,
    rise: rise2,
    base,
  });
  return {
    id: `steps:${name}`,
    kind: "stairs",
    x: x + n[0] * (reach / 2),
    z: z + n[1] * (reach / 2),
    facing: n,
    half: [spec.wide / 2 + 1.4, reach / 2],
    boxes,
    faces: [],
    blocks: [
      block(reach, TREAD.run, rows, rise, top - rows * rise),
      { ...block(spec.terrace, spec.terrace, 1, spec.rise, g), half: spec.wide / 2 + 1.4 },
    ],
  };
}

/* --- The campus's signs ----------------------------------------------------------- */

const STEEL = "#dfe1e2";
const BRONZE = "#b89462";

function build(): Sign[] {
  const out: (Sign | null)[] = [];
  const sky = LANDMARKS.find((l) => l.n === "Walking to the Sky");
  const scotty = LANDMARKS.find((l) => l.n === "Scotty");

  // the university's name: on the long concrete wall at the back of the
  // planting west of the steps up from Forbes and Morewood, before Warner
  // Hall (where Street View has it, November 2024)
  out.push(
    wall(
      "entrance",
      -40,
      -131.5,
      [0.02, -1],
      { len: 22, high: 1.25, deep: 0.5 },
      "#9c978d",
      {
        kind: "letters",
        lines: [
          {
            text: "CARNEGIE MELLON UNIVERSITY",
            size: 0.4,
            font: "sans",
            track: 0.12,
            bold: true,
          },
        ],
        ink: STEEL,
        ground: "#9c978d",
        grain: true,
      },
    ),
  );
  // the Tepper Quad: its grey granite block in the planting by the Forbes
  // crossing, and the dark wall at the building's corner beside it (both
  // face Forbes; placed from Street View)
  out.push(
    wall(
      "tepper-quad",
      -150,
      -173,
      [0.03, 1],
      { len: 5.2, high: 1.05, deep: 0.75 },
      "#a9a69e",
      {
        kind: "letters",
        lines: [
          { text: "DAVID A. TEPPER", size: 0.27, font: "sans", track: 0.14 },
          { text: "QUADRANGLE", size: 0.11, font: "sans", track: 0.3 },
        ],
        ink: "#45433e",
        ground: "#a9a69e",
        cut: true,
        grain: true,
      },
    ),
  );
  out.push(
    wall(
      "tepper-school",
      -172.5,
      -169.5,
      [0.03, 1],
      { len: 7.4, high: 1.5, deep: 0.5 },
      "#3b3c3f",
      {
        kind: "letters",
        lines: [
          {
            text: "DAVID A. TEPPER",
            size: 0.27,
            font: "sans",
            track: 0.06,
            bold: true,
          },
          { text: "SCHOOL OF BUSINESS", size: 0.15, font: "sans", track: 0.1 },
        ],
        ink: BRONZE,
        ground: "#3b3c3f",
        seal: true,
        grain: true,
      },
    ),
  );

  // the two plaques, as their markers have them
  if (sky)
    out.push(
      plaque(
        "sky-plaque",
        sky.x + 0.6,
        sky.z - 3.4,
        [0, -1],
        [
          { text: "WALKING TO THE SKY", size: 0.115 },
          { text: "2006", size: 0.08, rule: true },
          { text: "Artist", size: 0.055 },
          { text: "JONATHAN BOROFSKY (A 1964)", size: 0.07 },
          { text: "Donated by", size: 0.055 },
          { text: "JILL (A 1974) & PETER KRAUS", size: 0.07 },
        ],
      ),
    );
  if (scotty) {
    // (he stands on a block 1.6 m long and 1 m through: world.ts keeps you off it)
    const lines = [
      { text: "SCOTTY, 2021", size: 0.1 },
      { text: "Made possible through", size: 0.062 },
      { text: "the generosity of", size: 0.062 },
      { text: "KATHY SABEC DAX (CFA 1975)", size: 0.062 },
      { text: "and F. ROBERT DAX (ENG 1972, 1977)", size: 0.058, rule: true },
      { text: "Sculptor", size: 0.055 },
      { text: "RAYMOND KASKEY (CFA 1967)", size: 0.062 },
    ];
    const y = groundAt(scotty.x, scotty.z) + 0.6;
    out.push({
      id: "scotty-plaque",
      kind: "plaque",
      x: scotty.x,
      z: scotty.z,
      facing: [0, 1],
      half: [0.8, 0.5],
      boxes: [],
      faces: [
        plaqueFace(scotty.x, y, scotty.z + 0.512, [0, 1], lines),
        plaqueFace(scotty.x, y, scotty.z - 0.512, [0, -1], lines),
      ],
    });
  }

  // wayfinding, where the walks meet
  const corners: [string, number, number][] = [
    ["forbes", -11, -142],
    ["cut", -14, -6],
    ["fence", -48, 96],
    ["pausch", -98, 0],
    ["hunt", -52, 204],
    ["tepper", -128, -196],
    ["centre", 46, 58],
    ["mall", -262, 108],
  ];
  for (const [id, x, z] of corners) out.push(pylon(`pylon:${id}`, x, z));

  for (const name of ENTERED) out.push(door(name));
  for (const name of Object.keys(STEPS)) out.push(steps(name));
  return out.filter((s): s is Sign => !!s);
}

export const SIGNS: Sign[] = build();

/* You walk round them: a wall is a block you can hop up on, a pylon or a
   plaque's stone a post. (Scotty's plaque is on his own plinth, and a
   doorway is part of its wall.) */
for (const s of SIGNS) {
  for (const b of s.blocks ?? []) addBlock(b);
  if (s.kind === "wall") {
    const [rx, rz] = rightOf(s.facing);
    const deep = s.half[1] * 2;
    const b = s.boxes[0];
    addBlock({
      x: s.x + s.facing[0] * s.half[1],
      z: s.z + s.facing[1] * s.half[1],
      ux: rx,
      uz: rz,
      bx: -s.facing[0],
      bz: -s.facing[1],
      half: s.half[0],
      depth: deep,
      rows: 1,
      rise: b.half[1] * 2,
      base: b.at[1] - b.half[1],
    });
  } else if (s.kind === "pylon") addPost(s.x, s.z, 0.4, PYLON.high, "statue");
  else if (s.kind === "plaque" && s.boxes.length)
    addPost(s.x, s.z, 0.38, 0.95, "statue");
}

/* --- One picture for every face ---------------------------------------------------- */

export type Slot = { x: number; y: number; w: number; h: number };
export const ATLAS_WIDTH = 2048;

/** A place in the atlas for each different face (the same words at the same
    size share one), packed in rows from the tallest down */
export function packFaces(faces: Face[]): {
  slots: Map<string, Slot>;
  keys: string[];
  height: number;
} {
  const keys = faces.map(
    (f) =>
      `${Math.round(f.w * f.ppm)}x${Math.round(f.h * f.ppm)}:${JSON.stringify(f.art)}`,
  );
  const sizes = new Map<string, [number, number]>();
  faces.forEach((f, i) =>
    sizes.set(keys[i], [
      Math.min(ATLAS_WIDTH - 4, Math.round(f.w * f.ppm)),
      Math.round(f.h * f.ppm),
    ]),
  );
  const order = [...sizes].sort(
    (a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0],
  );
  const slots = new Map<string, Slot>();
  const PAD = 2;
  let x = PAD;
  let y = PAD;
  let row = 0;
  for (const [key, [w, h]] of order) {
    if (x + w + PAD > ATLAS_WIDTH) {
      x = PAD;
      y += row + PAD;
      row = 0;
    }
    slots.set(key, { x, y, w, h });
    x += w + PAD;
    row = Math.max(row, h);
  }
  return { slots, keys, height: y + row + PAD };
}

/** Everything as two meshes' worth of numbers: the plain boxes (coloured by
    vertex) and the lettered faces (each with its place in the atlas) */
export function signGeometry(signs: Sign[] = SIGNS) {
  const solid = {
    position: [] as number[],
    normal: [] as number[],
    colour: [] as string[],
  };
  const quad = (
    c: V3,
    right: V3,
    up: V3,
    hw: number,
    hh: number,
    into: { position: number[]; normal: number[] },
  ) => {
    const n: V3 = [
      right[1] * up[2] - right[2] * up[1],
      right[2] * up[0] - right[0] * up[2],
      right[0] * up[1] - right[1] * up[0],
    ];
    const corner = (a: number, b: number): V3 => [
      c[0] + right[0] * a * hw + up[0] * b * hh,
      c[1] + right[1] * a * hw + up[1] * b * hh,
      c[2] + right[2] * a * hw + up[2] * b * hh,
    ];
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      into.position.push(...corner(a, b));
      into.normal.push(...n);
    }
  };
  for (const s of signs)
    for (const b of s.boxes) {
      const [ux, uz] = b.along;
      // across it, so that along × up looks that way: the face you'd read
      const across: V2 = [-uz, ux];
      const before = solid.position.length;
      for (const [dir, hw, hd] of [
        [across, b.half[0], b.half[2]],
        [[-across[0], -across[1]] as V2, b.half[0], b.half[2]],
        [b.along, b.half[2], b.half[0]],
        [[-ux, -uz] as V2, b.half[2], b.half[0]],
      ] as [V2, number, number][])
        quad(
          [b.at[0] + dir[0] * hd, b.at[1], b.at[2] + dir[1] * hd],
          lift(rightOf(dir)),
          UP,
          hw,
          b.half[1],
          solid,
        );
      // the top
      quad(
        [b.at[0], b.at[1] + b.half[1], b.at[2]],
        lift(b.along),
        [-across[0], 0, -across[1]],
        b.half[0],
        b.half[2],
        solid,
      );
      for (let i = before; i < solid.position.length; i += 3)
        solid.colour.push(b.colour);
    }
  const faces = signs.flatMap((s) => s.faces);
  const { slots, keys, height } = packFaces(faces);
  const lettered = {
    position: [] as number[],
    normal: [] as number[],
    uv: [] as number[],
  };
  faces.forEach((f, i) => {
    quad(f.at, f.right, f.up, f.w / 2, f.h / 2, lettered);
    const s = slots.get(keys[i])!;
    const u0 = s.x / ATLAS_WIDTH;
    const u1 = (s.x + s.w) / ATLAS_WIDTH;
    const v0 = 1 - (s.y + s.h) / height;
    const v1 = 1 - s.y / height;
    lettered.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  });
  return { solid, lettered, slots, faces, keys, height };
}
