/* surf — the waves that break at Ocean Beach: lines of swell that come in off
   the Pacific, steepen as it shoals, and break. Each breaks first at its
   peaks, furthest out, and the break runs along it from there toward the
   shoulders, so there's an open face to ride just ahead of the white water.

   How high the water is with them, and how broken they are, is a formula of
   the place and the time, the same here (for what rides on them, water.ts)
   as in the shader that draws them (`SURF_GLSL`, baySea.ts): sums of slow
   sines, that come out alike in both. In the city's own metres, x east. */

/** The waterline: its x where z is `Z0`, and how far east it goes for each metre south */
const LINE = { x: -8236, Z0: 600, slope: 0.1026 } as const;
/** the beach it's off, from north to south (m), and how gently the surf starts and ends */
const FROM = -350;
const TO = 4650;
const EASE = 260;
/** metres from one wave to the next, and how fast they come in (m/s) */
export const WAVE = { length: 66, speed: 6.2 } as const;
/** how far off the beach they rear up from (m) */
const REACH = 330;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How far off the beach a place is (m; less than none is up the sand) */
export const offBeach = (x: number, z: number) => (LINE.x + (z - LINE.Z0) * LINE.slope - x) * 0.9948;
/** Where the water starts, along the beach */
export const beachLine = (z: number) => LINE.x + (z - LINE.Z0) * LINE.slope;
/** How much surf there is along the beach: 1 all along it, none past its ends */
const along = (z: number) => smooth(FROM - EASE, FROM, z) * (1 - smooth(TO, TO + EASE, z));

export type Surf = {
  /** how high it stands over the sea (m) */
  y: number;
  /** how broken it is: 0 a clean face … 1 white water */
  broken: number;
  /** metres shoreward of the crest of the wave it's part of, and that wave's height here (m) */
  ahead: number;
  height: number;
};
export const FLAT: Surf = { y: 0, broken: 0, ahead: 0, height: 0 };

/** The surf at a place and a time */
export function surfAt(x: number, z: number, t: number): Surf {
  const u = offBeach(x, z);
  if (u > REACH || u < -12) return FLAT;
  const shore = along(z);
  if (shore <= 0) return FLAT;
  // how far in the pattern this is: the crests are where it's a whole number of waves
  const s = u + WAVE.speed * t + 5 * Math.sin(z * 0.011) + 2.5 * Math.sin(z * 0.027 + 1.7);
  const n = Math.floor(s / WAVE.length + 0.5);
  const ahead = n * WAVE.length - s;
  // (some bigger than others, in sets)
  const big = 2.05 + 0.42 * Math.sin(n * 0.9) + 0.34 * Math.sin(n * 0.37 + 2);
  // where along it breaks first, and how far out
  const peak = Math.abs(((((z / 150 + 0.5 * Math.sin(n * 1.3)) % 1) + 1) % 1) - 0.5) * 2;
  const breaks = 74 + 76 * peak;
  const gone = breaks - u;
  const broken = smooth(0, 13, gone);
  // it grows as it comes in; broken, it's only as high as there's water under it for
  const grown = 0.16 + 0.84 * smooth(REACH, breaks + 6, u) ** 1.6;
  const spent = 1 - smooth(0, breaks, gone) * 0.74;
  const height = big * grown * spent * smooth(-10, 26, u) * shore * (1 - smooth(REACH - 60, REACH, u) * 0.999);
  // steep in front, the more so the nearer it is to breaking, and long behind
  const steep = smooth(58, 0, -gone);
  const width = ahead > 0 ? 9 - 5.9 * steep - 0.7 * broken : 14 - 5 * steep;
  const e = 1 / Math.cosh(ahead / width);
  // (and a trough before it)
  // (all of it over by half way to the next one, or there'd be a crease where they meet)
  const y = height * (e * e - 0.13 * Math.exp(-(((ahead - 2.4 * width) / (1.5 * width)) ** 2))) * (1 - smooth(22, 32, Math.abs(ahead)));
  return { y, broken, ahead, height };
}

/* --- Whoever's out there already ----------------------------------------------- */

/** how the crests wander along the beach, and where a wave breaks first: as in surfAt */
const bend = (z: number) => 5 * Math.sin(z * 0.011) + 2.5 * Math.sin(z * 0.027 + 1.7);
const shifted = (n: number) => 0.5 * Math.sin(n * 1.3);
/** each takes one wave in so many, from this far out (m), for so long (s) */
const TAKES = 5;
const OUTSIDE = 157;
const RIDE = 11.4;

export type Surfer = { x: number; z: number; yaw: number; doing: 'sit' | 'paddle' | 'ride' };

/** A surfer who's always out off one stretch of the beach (`home`, a z): waiting,
    then along the open face of a wave from its peak, just ahead of the white
    water, then the paddle back out. The city's own metres; yaw 0 is south, + east */
export function surferAt(i: number, home: number, t: number): Surfer {
  const way = i % 2 ? 1 : -1;
  const peakOf = (n: number) => 150 * (Math.round(home / 150 + shifted(n)) - shifted(n));
  const startOf = (n: number) => (n * WAVE.length - OUTSIDE - bend(peakOf(n))) / WAVE.speed;
  let n = Math.ceil((t * WAVE.speed + OUTSIDE + 10) / WAVE.length);
  while ((((n - i) % TAKES) + TAKES) % TAKES || startOf(n) > t) n--;
  const at = (time: number) => {
    let z = peakOf(n);
    let u = OUTSIDE;
    // (as far in as the wave is, and as far along as it hasn't broken yet)
    for (let k = 0; k < 4; k++) {
      u = n * WAVE.length - WAVE.speed * time - bend(z) - 1.7;
      z = peakOf(n) + way * 75 * (1 - Math.min(1, Math.max(0, (u - 77) / 76)));
    }
    return { x: beachLine(z) - u / 0.9948, z };
  };
  const since = t - startOf(n);
  if (since < RIDE) {
    const [a, b] = [at(t), at(t + 0.12)];
    return { ...a, yaw: Math.atan2(b.x - a.x, b.z - a.z), doing: 'ride' };
  }
  const from = at(startOf(n) + RIDE);
  const next = peakOf(n + TAKES);
  const to = { x: beachLine(next) - (OUTSIDE - 1.7) / 0.9948, z: next };
  const k = Math.min(1, (since - RIDE) / ((startOf(n + TAKES) - startOf(n) - RIDE) * 0.72));
  if (k >= 1) return { ...to, yaw: -Math.PI / 2 + 0.25 * way, doing: 'sit' };
  const go = k * k * (3 - 2 * k);
  return { x: from.x + (to.x - from.x) * go, z: from.z + (to.z - from.z) * go, yaw: Math.atan2(to.x - from.x, to.z - from.z), doing: 'paddle' };
}

const f = (v: number) => v.toFixed(5);
/** The same, for the sea's shader: `surf(where, when)` gives how high, how
    broken, and how far ahead of the crest in widths of it, with its height */
export const SURF_GLSL = `
  vec4 surf(vec2 at, float t) {
    float u = (${f(LINE.x)} + (at.y - ${f(LINE.Z0)}) * ${f(LINE.slope)} - at.x) * 0.9948;
    if (u > ${f(REACH)} || u < -12.0) return vec4(0.0);
    float shore = smoothstep(${f(FROM - EASE)}, ${f(FROM)}, at.y) * (1.0 - smoothstep(${f(TO)}, ${f(TO + EASE)}, at.y));
    if (shore <= 0.0) return vec4(0.0);
    float s = u + ${f(WAVE.speed)} * t + 5.0 * sin(at.y * 0.011) + 2.5 * sin(at.y * 0.027 + 1.7);
    float n = floor(s / ${f(WAVE.length)} + 0.5);
    float ahead = n * ${f(WAVE.length)} - s;
    float big = 2.05 + 0.42 * sin(n * 0.9) + 0.34 * sin(n * 0.37 + 2.0);
    float peak = abs(fract(at.y / 150.0 + 0.5 * sin(n * 1.3)) - 0.5) * 2.0;
    float breaks = 74.0 + 76.0 * peak;
    float gone = breaks - u;
    float broken = smoothstep(0.0, 13.0, gone);
    float grown = 0.16 + 0.84 * pow(1.0 - smoothstep(breaks + 6.0, ${f(REACH)}, u), 1.6);
    float spent = 1.0 - smoothstep(0.0, breaks, gone) * 0.74;
    float height = big * grown * spent * smoothstep(-10.0, 26.0, u) * shore * (1.0 - smoothstep(${f(REACH - 60)}, ${f(REACH)}, u) * 0.999);
    float steep = 1.0 - smoothstep(0.0, 58.0, -gone);
    float width = ahead > 0.0 ? 9.0 - 5.9 * steep - 0.7 * broken : 14.0 - 5.0 * steep;
    float e = 1.0 / cosh(clamp(ahead / width, -20.0, 20.0));
    float dip = (ahead - 2.4 * width) / (1.5 * width);
    return vec4(height * (e * e - 0.13 * exp(-dip * dip)) * (1.0 - smoothstep(22.0, 32.0, abs(ahead))), broken, ahead, height);
  }`;
