/* cityCrowd — how many people are about in a city, and where: a street of
   shops is busy, a street of houses has the odd person on it, a park has
   its joggers, and there are fewer of all of them at night. The people are
   the campus's own (crowdSim.ts), brought to wherever you are. */

import { CAR_LINES, carAt, type CarAt } from './bayCars';
import { cityWalks, keepWalks, resetWalks, wantOf, type CityRoute } from './cityWalks';
import type { Spot } from './routes';
import { sim } from './sim';
import { regionAt } from './world';
import { WORLDS, worldAt } from './outskirts';
import { CORE } from './world';

/** People keep within this of you (m) */
export const ABOUT = 220;
/** People to a spot (a dozen metres of one pavement) of a street that's shops all along it, near you: further
    off there are fewer, where it's harder to tell, so that the street you're on is as busy as it should be */
const TO_A_SPOT = 2.7;
const nearer = (d: number) => (d < 70 ? 1 : 1 - 0.86 * Math.min(1, (d - 70) / 110));
/** …and how many of them are out after dark */
const AFTER_DARK = 0.5;
/** Too fast, or too high, to be worth bringing anybody along (m/s, m) */
const FAST = 45;
const HIGH = 140;

/** Whether you're out in a city, and not on campus */
export const outInTown = (x: number, z: number) => (x < CORE.minX - 30 || x > CORE.maxX + 30 || z < CORE.minZ - 30 || z > CORE.maxZ + 30) && worldAt(x, z) !== null;

const state = { clock: 0, x: NaN, z: NaN, arriving: 0, want: 0, night: false, version: -1 };
/** For the crowd: how many should be about, and whether you've only just got here (when there's nobody yet to have seen arrive) */
export const town = { want: 0, arriving: false, here: false, high: 0 };
/** Somebody this far from you is too small to be noticed turning up (m) */
const SMALL = 90;
/** Whether somebody can turn up at (x, z), `out` of them being about: out of sight, or where they'd be a speck if the place is all but empty */
export const canAppear = (at: { x: number; z: number }, x: number, z: number, out: number, unseen: (x: number, z: number) => boolean) =>
  town.arriving || unseen(at.x, at.z) || (out < town.want * 0.7 && Math.hypot(at.x - x, at.z - z, town.high) > SMALL);

/** After dark there are fewer people about */
export const setDark = (dark: boolean) => {
  state.night = dark;
};

const near = (x: number, z: number, far: number, each: (s: Spot, r: CityRoute, d: number) => void) => {
  for (let gx = Math.floor((x - far) / 60); gx <= Math.floor((x + far) / 60); gx++)
    for (let gz = Math.floor((z - far) / 60); gz <= Math.floor((z + far) / 60); gz++)
      for (const s of cityWalks.spots.get(`${gx},${gz}`) ?? []) {
        const r = cityWalks.routes[s.route];
        const d = Math.hypot(s.x - x, s.z - z);
        if (r && d <= far) each(s, r, d);
      }
};

/** Once a frame: keep the walks round you in, and work out how many people belong on them */
export function stepTown(dt: number, x: number, z: number, speed: number, high: number) {
  const moved = Math.hypot(x - state.x, z - state.z);
  // (gone somewhere else altogether: a place picked off the map)
  if (!(moved < 150)) state.arriving = 7;
  state.x = x;
  state.z = z;
  // (and you haven't arrived till there's somewhere for them to walk)
  if (!town.here || cityWalks.spots.size || high > HIGH) state.arriving = Math.max(0, state.arriving - dt);
  town.arriving = state.arriving > 0;
  town.high = Math.max(0, high);
  if (town.here && speed <= FAST && high <= HIGH) keepWalks(x, z, town.arriving ? 60 : 6, town.arriving ? 12 : 2.5);
  state.clock -= dt;
  if (state.clock > 0) return;
  state.clock = town.arriving ? 0.05 : 0.25;
  town.here = outInTown(x, z);
  if (!town.here) {
    if (cityWalks.spots.size) resetWalks();
    town.want = 0;
    return;
  }
  if (speed > FAST || high > HIGH) return;
  let sum = 0;
  near(x, z, ABOUT, (_s, r, d) => (sum += wantOf(r) * nearer(d)));
  town.want = Math.round(sum * TO_A_SPOT * (state.night ? AFTER_DARK : 1));
}

/** Somewhere for one more person, between `from` and `to` metres off: likelier the busier it is */
export function townSpot(x: number, z: number, from: number, to: number, ok: (s: Spot) => boolean): Spot | null {
  const found: Spot[] = [];
  const upTo: number[] = [];
  let sum = 0;
  near(x, z, to, (s, r, d) => {
    if (d < from) return;
    sum += wantOf(r) * nearer(d);
    found.push(s);
    upTo.push(sum);
  });
  for (let tries = 0; tries < 14 && found.length; tries++) {
    const at = Math.random() * sum;
    let [lo, hi] = [0, upTo.length - 1];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (upTo[mid] < at) lo = mid + 1;
      else hi = mid;
    }
    if (ok(found[lo])) return found[lo];
  }
  return null;
}

const car: CarAt = { x: 0, z: 0, yaw: 0, speed: 0, off: false };
const trams: { time: number; at: number[] } = { time: -1, at: [] };
const BAY = WORLDS.find((w) => w.bay);
/** Whether a cable car or a streetcar is coming by (within `r` m): nobody steps out in front of one */
export function tramNear(x: number, z: number, r: number): boolean {
  if (!BAY || regionAt(x, z)?.climate !== 'bay') return false;
  if (trams.time !== sim.time) {
    trams.time = sim.time;
    trams.at.length = 0;
    for (const l of CAR_LINES)
      for (let i = 0; i < l.cars.length; i++) {
        carAt(l, i, sim.time, car);
        trams.at.push(car.x + BAY.dx, car.z + BAY.dz);
      }
  }
  for (let i = 0; i < trams.at.length; i += 2) if (Math.abs(trams.at[i] - x) < r && Math.abs(trams.at[i + 1] - z) < r) return true;
  return false;
}
