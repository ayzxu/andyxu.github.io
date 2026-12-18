/* Seeded Math.random for the game simulations: the games roll their dice with Math.random, so a
   test that plays them sets it to a small fixed-seed generator (mulberry32) and puts the real one
   back afterwards. Every run then plays the same frames, and a failure can be played again. */

/** mulberry32: a tiny, fast, well-spread generator, floats in [0, 1) */
export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const realRandom = Math.random;

/** Math.random from here on: the generator for `seed` */
export function seedRandom(seed: number) {
  Math.random = mulberry(seed);
}

/** Math.random as it was */
export function restoreRandom() {
  Math.random = realRandom;
}

/** The seeds a test plays: `fixed` normally; with `env` set to a number n, a sweep of n seeds
    from `env`_BASE (or `fixed[0]`), for a long hunt for rare trouble */
export function seedsFor(env: string, fixed: number[]): number[] {
  const n = Number(process.env[env] ?? 0);
  if (!(n > 0)) return fixed;
  const base = Number(process.env[`${env}_BASE`] ?? fixed[0]);
  return Array.from({ length: n }, (_, i) => base + i);
}
