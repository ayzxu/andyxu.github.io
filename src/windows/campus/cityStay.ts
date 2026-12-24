/* cityStay — a city's people who aren't going anywhere: sat outside the
   cafés at the tables there (bayProps.ts), stood talking outside the shops,
   in the line for somewhere that has one, waiting for a bus, and about on
   the grass in the parks. Where they are comes from what's in the chunk, so
   it's the same table that's taken when you come back; who they are doesn't.

   They come and go with their chunk, as many as there's room for, and are
   people of the crowd like any other (crowdSim.ts): they look up, wave, and
   mind being hit with a snowball. */

import { EATS, SHOP_KINDS } from './bayShops';
import { chance, inRoadway, streetsOf } from './bayStreets';
import { laid, wallsOf, type Stand } from './bayProps';
import { cityWalks, walkedChunks, type CityRoute } from './cityWalks';
import { blank, people, type Person } from './crowdSim';
import { COVER, type Chunk } from './outskirts';
import { pointOn } from './routes';
import { floorAt, groundAt } from './world';

/** At most this many in all, and in any one chunk */
export const STAY_ROOM = 110;
const A_CHUNK = 34;
/** How near a chunk's middle has to be for its people to be there, and how far for them to have gone (m) */
const IN = 235;
const OUT = 330;
/** How high a café's chair is, and a shelter's bench (m) */
const CHAIR = 0.465;
const BENCH = 0.505;

type Spot = { kind: 'sit' | 'stand'; x: number; z: number; /** facing (sin, cos) */ yaw: number; seat?: number; y?: number; /** who they're with: a number to a group */ party: number };
type Place = Omit<Spot, 'party'>;

/** Something at (u, v) in a stand's own frame, out in the world */
const from = (s: Stand, u: number, v: number): [number, number] => [s.x + Math.cos(s.yaw) * u + Math.sin(s.yaw) * v, s.z - Math.sin(s.yaw) * u + Math.cos(s.yaw) * v];
const facing = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

const inRing = (x: number, z: number, ring: [number, number][]) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[a, b], [c, d]] = [ring[i], ring[j]];
    if (b > z !== d > z && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
};

/** As many of them as there's room for, nobody left talking to themselves */
export function roomForAll(spots: Spot[], room: number): Spot[] {
  let n = Math.min(spots.length, Math.max(0, room));
  while (n > 0 && n < spots.length && spots[n].party === spots[n - 1].party) n--;
  return spots.slice(0, n);
}

/** Where a chunk's people are: `things`, what's stood along its streets */
export function staysOf(chunk: Chunk, routes: CityRoute[], things: { table: Stand[]; shelter: Stand[]; all: { x: number; z: number }[] }, dark = false): Spot[] {
  const out: Spot[] = [];
  const walled = wallsOf(chunk.buildings);
  const streets = streetsOf(chunk);
  const mine = (x: number, z: number) => x >= chunk.x0 && x < chunk.x0 + chunk.size && z >= chunk.z0 && z < chunk.z0 + chunk.size;
  /** room for somebody: not in a wall, or a lamp post, or somebody else */
  const free = (x: number, z: number, room = 0.55) =>
    mine(x, z) && ![[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]].some(([a, b]) => walled(x + a, z + b)) && !things.all.some((t) => Math.hypot(t.x - x, t.z - z) < room + 0.35) && !out.some((p) => Math.hypot(p.x - x, p.z - z) < room);
  let parties = 0;
  const together = (list: Place[]) => {
    parties++;
    for (const p of list) out.push({ ...p, party: parties });
  };

  // at the tables: one, or two across from each other
  for (const t of things.table) {
    const c = chance(t.x, t.z, 91);
    if (c > (dark ? 0.3 : 0.66)) continue;
    together((c < (dark ? 0.2 : 0.46) ? [1, -1] : [c < 0.56 ? 1 : -1]).map((side): Place => {
      const [x, z] = from(t, side * 0.57, 0);
      return { kind: 'sit', x, z, yaw: facing(x, z, t.x, t.z), seat: CHAIR, y: t.y };
    }));
  }
  // waiting for a bus: sat on the bench, or stood out by the kerb looking up the street
  for (const s of things.shelter) {
    const c = chance(s.x, s.z, 92);
    for (const [k, v] of [[0.2, -0.75], [0.55, 0.1], [0.8, 0.8]]) if (c < k) {
      const [x, z] = from(s, -0.14, v);
      const [tx, tz] = from(s, 3, v);
      together([{ kind: 'sit', x, z, yaw: facing(x, z, tx, tz), seat: BENCH, y: s.y }]);
    }
    if (c > 0.35) {
      const [x, z] = from(s, 0.75, 1.5);
      const [tx, tz] = from(s, 2.2, 6);
      if (free(x, z, 0.4)) together([{ kind: 'stand', x, z, yaw: facing(x, z, tx, tz) }]);
    }
  }
  // outside the shops, a couple of them at a time, back from where people walk
  const p = { x: 0, z: 0, ux: 1, uz: 0, seg: 0 };
  let groups = 0;
  for (const r of routes) {
    if (r.cross || r.park || r.busy < 0.3 || groups > (dark ? 3 : 7)) continue;
    for (let d = 5; d < r.len - 3 && groups <= 7; d += 13) {
      pointOn(r, d, p);
      if (chance(p.x, p.z, 93) > 0.3 * r.busy + 0.04) continue;
      // (toward the building side: the other's the road)
      const side = inRoadway(streets, p.x - p.uz * 2.4, p.z + p.ux * 2.4, 0) ? -1 : 1;
      const [gx, gz] = [p.x - p.uz * side * 0.95, p.z + p.ux * side * 0.95];
      const n = chance(gx, gz, 94) < 0.6 ? 2 : 3;
      const list: Place[] = [];
      const turn = chance(gx, gz, 95) * 6.28;
      for (let k = 0; k < n; k++) {
        const a = turn + (k / n) * Math.PI * 2;
        const [x, z] = [gx + Math.cos(a) * 0.46, gz + Math.sin(a) * 0.46];
        if (free(x, z, 0.5)) list.push({ kind: 'stand', x, z, yaw: facing(x, z, gx, gz) + (chance(x, z, 96) - 0.5) * 0.4 });
      }
      if (list.length < 2) continue;
      groups++;
      together(list);
    }
  }
  // a line out of the door: back along the wall from it, one behind another
  let lines = 0;
  for (const b of chunk.buildings)
    for (const s of b.shops ?? []) {
      if (lines > 1 || !EATS.has(SHOP_KINDS[s.kind]) || chance(s.x, s.z, 97) > 0.07) continue;
      let best: { ux: number; uz: number; nx: number; nz: number } | null = null;
      let near = 5;
      b.ring.forEach(([ax, az], i) => {
        const [bx, bz] = b.ring[(i + 1) % b.ring.length];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
        const t = Math.max(0, Math.min(len, (s.x - ax) * ux + (s.z - az) * uz));
        const far = Math.hypot(ax + ux * t - s.x, az + uz * t - s.z);
        if (far < near) [best, near] = [{ ux, uz, nx: uz, nz: -ux }, far];
      });
      if (!best) continue;
      const w: { ux: number; uz: number; nx: number; nz: number } = best;
      const n = 3 + Math.floor(chance(s.x, s.z, 98) * 4);
      const list: Place[] = [];
      for (let k = 0; k < n; k++) {
        const [x, z] = [s.x + w.nx * 0.75 + w.ux * (0.6 + k * 0.85), s.z + w.nz * 0.75 + w.uz * (0.6 + k * 0.85)];
        if (!free(x, z, 0.5)) break;
        list.push({ kind: 'stand', x, z, yaw: Math.atan2(-w.ux, -w.uz) + (chance(x, z, 99) - 0.5) * 0.7 });
      }
      if (list.length < 3) continue;
      lines++;
      together(list);
    }
  // on the grass: sat about, or stood, a few to a group
  if (!dark) {
    const step = chunk.size / chunk.n;
    const grass = (x: number, z: number) => mine(x, z) && chunk.cover[Math.floor((z - chunk.z0) / step) * chunk.n + Math.floor((x - chunk.x0) / step)] === COVER.grass;
    let picnics = 0;
    for (const f of chunk.features) {
      if (f.kind !== 'park') continue;
      const [x0, x1] = [Math.max(chunk.x0, Math.min(...f.ring.map((q) => q[0]))), Math.min(chunk.x0 + chunk.size, Math.max(...f.ring.map((q) => q[0])))];
      const [z0, z1] = [Math.max(chunk.z0, Math.min(...f.ring.map((q) => q[1]))), Math.min(chunk.z0 + chunk.size, Math.max(...f.ring.map((q) => q[1])))];
      const cell = 27;
      for (let i = Math.ceil(x0 / cell); i * cell < x1 && picnics < 9; i++)
        for (let j = Math.ceil(z0 / cell); j * cell < z1 && picnics < 9; j++) {
          if (chance(i * cell, j * cell, 101) > 0.42) continue;
          const [gx, gz] = [i * cell + (chance(i, j, 102) - 0.5) * 16, j * cell + (chance(i, j, 103) - 0.5) * 16];
          if (![[0, 0], [2.4, 0], [-2.4, 0], [0, 2.4], [0, -2.4]].every(([a, b]) => grass(gx + a, gz + b) && inRing(gx + a, gz + b, f.ring))) continue;
          const g = groundAt(gx, gz);
          if (Math.abs(groundAt(gx + 2, gz) - g) > 0.55 || Math.abs(groundAt(gx, gz + 2) - g) > 0.55 || floorAt(gx, gz).y > g + 0.03) continue;
          const sat = chance(gx, gz, 104) < 0.72;
          const n = 2 + Math.floor(chance(gx, gz, 105) * 2.6);
          const ring = (sat ? 0.85 : 0.6) + n * 0.08;
          const list: Place[] = [];
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2 + chance(gx, gz, 106 + k) * 0.5;
            const [x, z] = [gx + Math.cos(a) * ring, gz + Math.sin(a) * ring];
            if (free(x, z, 0.7) && floorAt(x, z).y <= groundAt(x, z) + 0.03) list.push({ kind: sat ? 'sit' : 'stand', x, z, yaw: facing(x, z, gx, gz) });
          }
          if (list.length < 2) continue;
          picnics++;
          together(list);
        }
    }
  }
  // (some of each, where there's not room for all of them: whole groups, in no order)
  const turn = new Map<number, number>();
  for (const p of out) if (!turn.has(p.party)) turn.set(p.party, chance(p.x, p.z, 111));
  return out.sort((a, b) => turn.get(a.party)! - turn.get(b.party)! || a.party - b.party);
}

const here = new Map<string, { chunk: Chunk; who: Person[] }>();
const state = { clock: 0, dark: false };

function leave(key: string) {
  const h = here.get(key);
  if (!h) return;
  here.delete(key);
  const gone = new Set(h.who);
  // (in place: other parts of the campus hold on to this list)
  let n = 0;
  for (const w of people) if (!gone.has(w)) people[n++] = w;
  people.length = n;
}

export function clearStays() {
  for (const key of [...here.keys()]) leave(key);
}

/** Keep those near (x, z) about: a chunk's worth a call, a few times a second */
export function keepStays(dt: number, x: number, z: number, dark: boolean) {
  state.clock -= dt;
  if (state.clock > 0) return;
  state.clock = 0.2;
  if (dark !== state.dark) {
    state.dark = dark;
    clearStays();
  }
  const away = (c: Chunk) => Math.hypot(c.x0 + c.size / 2 - x, c.z0 + c.size / 2 - z);
  const walked = walkedChunks();
  for (const [key, h] of here) if (away(h.chunk) > OUT || !walked.includes(h.chunk)) leave(key);
  let count = 0;
  for (const h of here.values()) count += h.who.length;
  const next = walked.filter((c) => !here.has(c.key) && away(c) < IN && (!c.world.def.bay || laid.has(c.key))).sort((a, b) => away(a) - away(b))[0];
  if (!next || count >= STAY_ROOM) return;
  const things = laid.get(next.key) ?? { table: [], shelter: [], signal: [], all: [] };
  const inside = (r: CityRoute | undefined): r is CityRoute => !!r && r.pts[0][0] >= next.x0 - 1 && r.pts[0][0] <= next.x0 + next.size + 1 && r.pts[0][1] >= next.z0 - 1 && r.pts[0][1] <= next.z0 + next.size + 1;
  const spots = roomForAll(staysOf(next, Object.values(cityWalks.routes).filter(inside), things, dark), Math.min(A_CHUNK, STAY_ROOM - count));
  const who = spots.map((p) => {
    const w = blank(p.kind);
    w.home = [p.x, p.z, p.yaw];
    w.x = w.rx = p.x;
    w.z = w.rz = p.z;
    w.y = p.y ?? floorAt(p.x, p.z, groundAt(p.x, p.z) + 0.5).y;
    w.yaw = p.yaw;
    if (p.seat !== undefined) {
      w.seat = p.seat;
      // (a bag's on the floor by them, not through the back of the chair)
      w.look.pack = -1;
    }
    return w;
  });
  people.push(...who);
  here.set(next.key, { chunk: next, who });
}
