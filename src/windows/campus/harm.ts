/* harm — what running into things does to a car. Every knock costs it
   something, by how hard it was: a scrape hardly shows, a wall flat out is
   most of the way to the scrapyard. Each knock crumples the end or the side
   it came from (crumple.ts bends it). First the bonnet smokes, white, then
   black; with nothing left, the engine's alight, and there's a few seconds
   to be out of it and well away before it goes up (blasts.ts).

   Pure numbers: whoever has the car keeps one of these with it. */

export type Harm = {
  /** what's it the harm of (a different car's a new one) */
  of: string;
  /** what's left in it: 1 as new … 0, and it's alight */
  hp: number;
  /** how far each end and side is in, 0 … 1: front, back, left, right */
  crush: [number, number, number, number];
  /** seconds till it goes up, once it's alight (−1: it isn't) */
  fuse: number;
  /** gone up: a wreck, and how long since (s) */
  dead: boolean;
  burnt: number;
  /** counts up each time it's crumpled further, for whoever draws it */
  version: number;
  /** seconds till a scrape counts again */
  sore: number;
};

export const newHarm = (of: string): Harm => ({ of, hp: 1, crush: [0, 0, 0, 0], fuse: -1, dead: false, burnt: 0, version: 0, sore: 0 });

/** Seconds from catching fire to going up */
export const FUSE = 5;
/** Below this it smokes, and below this it smokes black */
export const SMOKES = 0.62;
export const BLACK = 0.32;

/** How much of a car a knock is, `dv` the change in its speed (m/s) */
export const costOf = (dv: number, tough = 1) => (dv <= 2 ? 0 : (0.0045 * Math.pow(dv - 2, 1.35)) / tough);

/** What there's been to see of it, for the sparks and the glass (CarDamage.tsx takes them) */
export type Crash = { x: number; y: number; z: number; vx: number; vz: number; hard: number };
export const crashes: Crash[] = [];
export function showCrash(x: number, y: number, z: number, vx: number, vz: number, hard: number) {
  if (hard < 2.5) return;
  if (crashes.length > 10) crashes.shift();
  crashes.push({ x, y, z, vx, vz, hard });
}

/**
 * A knock of `dv` m/s, from `ahead` and `left` of the middle of it (which
 * way it came from, in the car's own terms, any length). Returns what it cost.
 */
export function knock(h: Harm, dv: number, ahead: number, left: number, tough = 1): number {
  if (h.dead) return 0;
  const cost = costOf(dv, tough);
  if (cost <= 0) return 0;
  h.hp = Math.max(0, h.hp - cost);
  const l = Math.hypot(ahead, left) || 1;
  const into = Math.min(0.5, cost * 1.7 + 0.03);
  // (most of it goes in where it was hit; a corner shares it)
  const share = [Math.max(0, ahead), Math.max(0, -ahead), Math.max(0, left), Math.max(0, -left)];
  for (let i = 0; i < 4; i++) {
    const k = (share[i] / l) ** 2;
    h.crush[i] += (1 - h.crush[i]) * into * k;
  }
  h.version++;
  if (h.hp <= 0 && h.fuse < 0) h.fuse = FUSE;
  return cost;
}

/** On by dt. True the once, when it goes up */
export function stepHarm(h: Harm, dt: number): boolean {
  h.sore = Math.max(0, h.sore - dt);
  if (h.dead) h.burnt += dt;
  if (h.fuse < 0 || h.dead) return false;
  h.fuse -= dt;
  if (h.fuse > 0) return false;
  h.fuse = -1;
  h.dead = true;
  return true;
}
