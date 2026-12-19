/* carnival — Spring Carnival's Midway where it really stands. Since 2016,
   when the Morewood lot it had used for decades became the Tepper Quad,
   Booth has been built on the College of Fine Arts parking lot, the lot
   between CFA and Margaret Morrison, with the rides out on the lawn in
   front of CFA where it meets the Mall (CMU's Piper 2016; traffic notes
   2018-19; the Tartan, April 2025; springcarnival.org's Booth page, 2026;
   CMU's 2024 aerial photograph). So: two facing rows of Booth, the houses
   student groups build each spring, one theme apiece, lining the lot's long
   aisle, and a Ferris wheel at the west edge of the CFA lawn.

   The lot is OpenStreetMap's (src/data/campus.json): a strip about 80 m
   by 22 m, square to the campus grid, which runs some 15 degrees off
   east-west. Its north side runs from (−8.4, 113.2) to (68.7, 134.2), its
   south side along CFA's north wall to (65.1, 156). Pure layout (no
   Three.js): world.ts makes them solid, CarnivalScene.tsx builds and lights
   them. */

/** The lot's long axis (x east, z south: east-southeast) and the way across
    it, from the Margaret Morrison side walk toward CFA */
const U: [number, number] = (() => {
  const dx = 68.7 - -8.4;
  const dz = 134.2 - 113.2;
  const l = Math.hypot(dx, dz);
  return [dx / l, dz / l];
})();
const N: [number, number] = [-U[1], U[0]];

/** A point given as metres along the lot's axis and across it, in the world */
export function midwayPoint(along: number, across: number): [number, number] {
  return [U[0] * along + N[0] * across, U[1] * along + N[1] * across];
}

/** And back: a world point's place along and across the lot */
export function midwayCoords(x: number, z: number): [number, number] {
  return [U[0] * x + U[1] * z, N[0] * x + N[1] * z];
}

/** The lot as a box in those terms (its west end is ragged where the Cut
    and CFA meet it; this is the part with room all the way across) */
export const LOT = { a0: 21.6, a1: 101.6, c0: 111.4, c1: 133.4 };

/** Whether a world point is on the lot, give or take a margin */
export function onMidway(x: number, z: number, pad = 0): boolean {
  const [a, c] = midwayCoords(x, z);
  return a > LOT.a0 - 2.5 - pad && a < LOT.a1 + 2.5 + pad && c > LOT.c0 - pad && c < LOT.c1 + 3 + pad;
}

/** Facing south-southwest across the lot (a booth's front toward +across):
    a yaw about y that turns +z onto `N` and +x onto `U` */
export const MIDWAY_YAW = Math.atan2(N[0], N[1]);

/** The aisle down the middle, along the lot: from the west end, by the Cut,
    to the east end, by Margaret Morrison */
export const LANE = { a0: 26.5, a1: 98.5, c: (116.2 + 131.2) / 2 };

/** Where "Go to Spring Carnival" sets you down: at the Midway's west end,
    looking down the aisle between the booths */
export const MIDWAY_ARRIVE = (() => {
  const [x, z] = midwayPoint(LANE.a0 - 5, LANE.c);
  return { x, z, yaw: Math.atan2(-U[0], -U[1]), pitch: 0.06 };
})();

/** The Ferris wheel: its axle (turning about a line along the lot's axis, so
    from the Mall and from CFA you see its face), the wheel's size, and its
    two A-frames either side. It stands on the CFA lawn a few metres in from
    the walk along the lawn's west edge, where the lawn meets the Mall. */
export const WHEEL = (() => {
  const [x, z] = midwayPoint(-45.4, 160);
  return { x, z, yaw: MIDWAY_YAW, axle: 12, radius: 9.5, width: 2.2, legs: 6.6, cars: 16 };
})();

/** The wheel's boarding deck: its size along the axle and across, and how
    high it stands off the lawn (m) */
export const WHEEL_DECK = { along: 4.2, across: 3.6, height: 0.5 };

/** A point in the wheel's own frame (axle along x) out in the world */
export function wheelPoint(lx: number, lz: number): [number, number] {
  const c = Math.cos(WHEEL.yaw);
  const s = Math.sin(WHEEL.yaw);
  return [WHEEL.x + lx * c + lz * s, WHEEL.z - lx * s + lz * c];
}

export type Roof = 'gable' | 'pyramid' | 'cone' | 'dome' | 'crenel' | 'tiers' | 'falsefront' | 'cap';
export type Extra = 'turrets' | 'tower' | 'mast' | 'chimney' | 'stripes' | 'lanterns' | 'none';

export type Theme = {
  name: string;
  /** walls, trim, roof, and the sign's lettering on its ground */
  wall: string;
  trim: string;
  roof: string;
  sign: [string, string];
  shape: Roof;
  extra: Extra;
};

/** Sixteen booths, sixteen themes */
export const THEMES: Theme[] = [
  { name: 'Castle Keep', wall: '#9a958c', trim: '#6e6a63', roof: '#7d786f', sign: ['#2b2b2b', '#f2d16b'], shape: 'crenel', extra: 'turrets' },
  { name: 'Gingerbread Lane', wall: '#9c5a2e', trim: '#f7f1e6', roof: '#e78fb3', sign: ['#f7f1e6', '#b4321f'], shape: 'gable', extra: 'chimney' },
  { name: 'Haunted Manor', wall: '#3e2f4d', trim: '#7c6a8a', roof: '#1d1724', sign: ['#121014', '#8af27a'], shape: 'gable', extra: 'tower' },
  { name: 'The Saloon', wall: '#8a5a32', trim: '#d9b37a', roof: '#5a3a20', sign: ['#2a1a0e', '#f2c46b'], shape: 'falsefront', extra: 'none' },
  { name: 'Space Station', wall: '#d9dde3', trim: '#4a8fd6', roof: '#aeb6c2', sign: ['#0f1c33', '#7fd0ff'], shape: 'dome', extra: 'mast' },
  { name: 'Pagoda Garden', wall: '#b3261e', trim: '#f2c14a', roof: '#2f3b36', sign: ['#1c2420', '#f2c14a'], shape: 'tiers', extra: 'lanterns' },
  { name: "Pirate's Port", wall: '#5b3b24', trim: '#2b1d12', roof: '#3d2817', sign: ['#111111', '#f0e6c8'], shape: 'gable', extra: 'mast' },
  { name: 'Big Top', wall: '#f4f1ea', trim: '#c41230', roof: '#c41230', sign: ['#c41230', '#ffffff'], shape: 'cone', extra: 'stripes' },
  { name: 'Treehouse', wall: '#7a5a3a', trim: '#4e7a3a', roof: '#3f8f3a', sign: ['#2e4d24', '#f2f0d0'], shape: 'cap', extra: 'none' },
  { name: 'Neon Arcade', wall: '#17131f', trim: '#ff3fb4', roof: '#221c2e', sign: ['#0b0910', '#3ff2f2'], shape: 'crenel', extra: 'none' },
  { name: 'Lighthouse Point', wall: '#f2efe8', trim: '#c63a2f', roof: '#c63a2f', sign: ['#1f3f6b', '#ffffff'], shape: 'pyramid', extra: 'tower' },
  { name: 'Moonlight Diner', wall: '#5fb8b0', trim: '#e9edf0', roof: '#d94f5c', sign: ['#d94f5c', '#ffffff'], shape: 'falsefront', extra: 'none' },
  { name: 'Clocktower', wall: '#b58a5c', trim: '#5a3f26', roof: '#3a5a6b', sign: ['#2b1f14', '#f2e2b0'], shape: 'pyramid', extra: 'tower' },
  { name: 'Mushroom Cottage', wall: '#f0e3c8', trim: '#8a6a44', roof: '#d33a2c', sign: ['#8a2a20', '#fff6e0'], shape: 'cap', extra: 'chimney' },
  { name: 'Ice Palace', wall: '#cfe7f5', trim: '#ffffff', roof: '#9ccbe8', sign: ['#2a5a80', '#ffffff'], shape: 'cone', extra: 'turrets' },
  { name: 'Lantern Hall', wall: '#7a1f2a', trim: '#e3b04b', roof: '#2a1a14', sign: ['#2a1a14', '#ffcf6b'], shape: 'tiers', extra: 'lanterns' },
];

/** A booth: its middle, which side of the aisle it stands on (+1 the
    north side, facing across to CFA; −1 the CFA side, facing back), the yaw
    that turns its front (+z in its own frame) toward the aisle, its size,
    and its theme */
export type Booth = { x: number; z: number; face: 1 | -1; yaw: number; w: number; d: number; theme: Theme };

/** Booth's footprint (m): wide, deep */
export const BOOTH_W = 6.4;
export const BOOTH_D = 4.4;

/** Across the lot, where each row's middle stands: the north row's back
    wall a step in from the walk along the lot's north side (leaving the
    derby room to squeeze between it and the tennis courts' fence), the
    south row's to the kerb by CFA, an aisle near eleven metres wide
    between, where the lot's drive runs */
export const ROWS = { north: 116.2, south: 131.2 };

/** Eight a side, facing each other across the aisle */
export const BOOTHS: Booth[] = (() => {
  const out: Booth[] = [];
  const n = 8;
  const first = LANE.a0 + BOOTH_W / 2;
  const step = (LANE.a1 - LANE.a0 - BOOTH_W) / (n - 1);
  for (let i = 0; i < n; i++) {
    const a = first + step * i;
    const [nx, nz] = midwayPoint(a, ROWS.north);
    const [sx, sz] = midwayPoint(a, ROWS.south);
    out.push({ x: nx, z: nz, face: 1, yaw: MIDWAY_YAW, w: BOOTH_W, d: BOOTH_D, theme: THEMES[i * 2] });
    out.push({ x: sx, z: sz, face: -1, yaw: MIDWAY_YAW + Math.PI, w: BOOTH_W, d: BOOTH_D, theme: THEMES[i * 2 + 1] });
  }
  return out;
})();

/** A point in a booth's own frame (front toward +z) out in the world */
export function boothPoint(b: Booth, lx: number, lz: number): [number, number] {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return [b.x + lx * c + lz * s, b.z - lx * s + lz * c];
}

/** A booth's four corners in the world, going round */
export function boothCorners(b: Booth): [number, number][] {
  const hx = b.w / 2;
  const hz = b.d / 2;
  return [
    boothPoint(b, -hx, -hz),
    boothPoint(b, hx, -hz),
    boothPoint(b, hx, hz),
    boothPoint(b, -hx, hz),
  ];
}
