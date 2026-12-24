/* astro — where things are in the sky over one spot on Earth, right now.

   Just enough positional astronomy for the campus night sky: sidereal time,
   precession from J2000 to the date, the Sun (to ~0.01°), the Moon (the
   Astronomical Almanac's low-precision series, ~0.3°, with the parallax that
   shifts it by up to a degree for someone standing on the Earth), the bright
   planets (JPL's Keplerian elements, arcminutes over 1800–2050) and the turn
   from equatorial coordinates to the local horizon. Pure functions, no
   three.js, so the tests can check them against a full ephemeris.

   Conventions: angles in radians unless a name says otherwise; equatorial
   vectors are unit vectors with x toward the March equinox, z toward the
   north celestial pole; horizon vectors use the campus's axes, x east,
   y up and z south (north is −z). Nutation and aberration (both under 0.01°)
   are left out. */

import { earthHeliocentric, heliocentricPosition, jdFromMs, type KeplerElements, type Vec3 } from './kepler';

export { jdFromMs };

/** Carnegie Mellon, Pittsburgh */
export const PITTSBURGH = { latDeg: 40.4433, lonDeg: -79.9436 } as const;

const DEG = Math.PI / 180;
const J2000 = 2451545.0;
/** Mean obliquity of the ecliptic at J2000 */
const EPS_J2000 = 23.4392911 * DEG;
const AU_KM = 149_597_870.7;
const EARTH_RADIUS_KM = 6378.14;

/** A 3 × 3 matrix, row-major */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export function mul(m: Mat3, v: Vec3): Vec3 {
  return {
    x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
    y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
    z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
  };
}

export function mulMat(a: Mat3, b: Mat3): Mat3 {
  const out = new Array(9).fill(0) as Mat3;
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return out;
}

export function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/** The angle between two directions */
export function separation(a: Vec3, b: Vec3): number {
  const na = normalize(a);
  const nb = normalize(b);
  const cross = Math.hypot(na.y * nb.z - na.z * nb.y, na.z * nb.x - na.x * nb.z, na.x * nb.y - na.y * nb.x);
  return Math.atan2(cross, na.x * nb.x + na.y * nb.y + na.z * nb.z);
}

/** A unit vector from right ascension and declination */
export function fromRaDec(ra: number, dec: number): Vec3 {
  const c = Math.cos(dec);
  return { x: c * Math.cos(ra), y: c * Math.sin(ra), z: Math.sin(dec) };
}

/** Julian centuries since J2000 */
const centuries = (jd: number) => (jd - J2000) / 36525;

/* --- Time ------------------------------------------------------------------- */

/** Greenwich mean sidereal time, radians in [0, 2π) */
export function gmst(jd: number): number {
  const d = jd - J2000;
  const T = d / 36525;
  const deg = 280.46061837 + 360.98564736629 * d + 0.000387933 * T * T - (T * T * T) / 38710000;
  return (((deg % 360) + 360) % 360) * DEG;
}

/** Local mean sidereal time at an east longitude (degrees), radians */
export function localSiderealTime(jd: number, lonDeg: number): number {
  const t = gmst(jd) + lonDeg * DEG;
  return ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}

/* --- Frames ----------------------------------------------------------------- */

/** Rotation about x by a (a frame rotation: turns the axes, not the vector) */
function rx(a: number): Mat3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [1, 0, 0, 0, c, s, 0, -s, c];
}
function ry(a: number): Mat3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, 0, -s, 0, 1, 0, s, 0, c];
}
function rz(a: number): Mat3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, s, 0, -s, c, 0, 0, 0, 1];
}

/** Ecliptic → equatorial for an obliquity eps */
export const eclipticToEquatorial = (eps: number) => rx(-eps);

/** J2000 equatorial → equatorial of date (IAU 1976 precession) */
export function precession(jd: number): Mat3 {
  const T = centuries(jd);
  const as = DEG / 3600;
  const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T) * as;
  const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T) * as;
  const theta = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T) * as;
  return mulMat(rz(-z), mulMat(ry(theta), rz(-zeta)));
}

/** Equatorial of date → local horizon (x east, y up, z south), for a local
    sidereal time and a latitude */
export function horizonMatrix(lst: number, latDeg: number): Mat3 {
  const p = latDeg * DEG;
  const sl = Math.sin(lst);
  const cl = Math.cos(lst);
  const sp = Math.sin(p);
  const cp = Math.cos(p);
  return [-sl, cl, 0, cp * cl, cp * sl, sp, sp * cl, sp * sl, -cp];
}

/** Altitude and azimuth (from north through east) of a horizon vector */
export function altAz(h: Vec3): { alt: number; az: number } {
  const n = normalize(h);
  let az = Math.atan2(n.x, -n.z);
  if (az < 0) az += 2 * Math.PI;
  return { alt: Math.asin(Math.max(-1, Math.min(1, n.y))), az };
}

/** Everything needed to place the sky over one spot at one moment */
export type SkyFrame = {
  jd: number;
  /** local sidereal time */
  lst: number;
  latDeg: number;
  lonDeg: number;
  /** equatorial of date → horizon */
  horizon: Mat3;
  /** J2000 equatorial → horizon: what the star dome turns by */
  j2000ToHorizon: Mat3;
  /** J2000 equatorial → of date */
  precess: Mat3;
};

export function skyFrame(ms: number, latDeg: number = PITTSBURGH.latDeg, lonDeg: number = PITTSBURGH.lonDeg): SkyFrame {
  const jd = jdFromMs(ms);
  const lst = localSiderealTime(jd, lonDeg);
  const horizon = horizonMatrix(lst, latDeg);
  const precess = precession(jd);
  return { jd, lst, latDeg, lonDeg, horizon, precess, j2000ToHorizon: mulMat(horizon, precess) };
}

/** The observer's position from the Earth's centre, in Earth radii,
    equatorial of date (a sphere is close enough at this precision) */
function observer(f: SkyFrame): Vec3 {
  const p = f.latDeg * DEG;
  return { x: Math.cos(p) * Math.cos(f.lst), y: Math.cos(p) * Math.sin(f.lst), z: Math.sin(p) };
}

/* --- The Sun ---------------------------------------------------------------- */

/** The Sun's direction, equatorial of date */
export function sunEquatorial(jd: number): Vec3 {
  const d = jd - J2000;
  const L = (280.46 + 0.9856474 * d) * DEG;
  const g = (357.528 + 0.9856003 * d) * DEG;
  const lambda = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * d) * DEG;
  return mul(eclipticToEquatorial(eps), { x: Math.cos(lambda), y: Math.sin(lambda), z: 0 });
}

/* --- The Moon --------------------------------------------------------------- */

const sinD = (x: number) => Math.sin(x * DEG);
const cosD = (x: number) => Math.cos(x * DEG);

/** The Moon from the Earth's centre, equatorial of date, in Earth radii */
export function moonGeocentric(jd: number): Vec3 {
  const T = centuries(jd);
  const lambda =
    218.32 +
    481267.881 * T +
    6.29 * sinD(135.0 + 477198.87 * T) -
    1.27 * sinD(259.3 - 413335.36 * T) +
    0.66 * sinD(235.7 + 890534.22 * T) +
    0.21 * sinD(269.9 + 954397.74 * T) -
    0.19 * sinD(357.5 + 35999.05 * T) -
    0.11 * sinD(186.5 + 966404.03 * T);
  const beta =
    5.13 * sinD(93.3 + 483202.02 * T) +
    0.28 * sinD(228.2 + 960400.89 * T) -
    0.28 * sinD(318.3 + 6003.15 * T) -
    0.17 * sinD(217.6 - 407332.21 * T);
  const parallax =
    0.9508 +
    0.0518 * cosD(135.0 + 477198.87 * T) +
    0.0095 * cosD(259.3 - 413335.36 * T) +
    0.0078 * cosD(235.7 + 890534.22 * T) +
    0.0028 * cosD(269.9 + 954397.74 * T);
  const r = 1 / sinD(parallax);
  const eps = (23.439291 - 0.0130042 * T) * DEG;
  const ecl = { x: r * cosD(beta) * cosD(lambda), y: r * cosD(beta) * sinD(lambda), z: r * sinD(beta) };
  return mul(eclipticToEquatorial(eps), ecl);
}

/** The Moon as seen from the observer: its direction (equatorial of date),
    its distance in km, and the share of its face lit by the Sun */
export function moonTopocentric(f: SkyFrame): { dir: Vec3; km: number; illuminated: number } {
  const g = moonGeocentric(f.jd);
  const o = observer(f);
  const t = { x: g.x - o.x, y: g.y - o.y, z: g.z - o.z };
  const elongation = separation(g, sunEquatorial(f.jd));
  return {
    dir: normalize(t),
    km: Math.hypot(t.x, t.y, t.z) * EARTH_RADIUS_KM,
    illuminated: (1 - Math.cos(elongation)) / 2,
  };
}

/* --- The planets ------------------------------------------------------------ */

export type PlanetName = 'Mercury' | 'Venus' | 'Mars' | 'Jupiter' | 'Saturn';

/** JPL's approximate Keplerian elements (Standish, valid 1800–2050), J2000
    ecliptic: a (AU), e, I, L, ϖ, Ω (degrees), each with its rate per century,
    and the magnitude at 1 AU from both the Sun and the Earth */
const PLANETS: Record<PlanetName, { el: number[]; rate: number[]; v0: number; colour: string }> = {
  Mercury: {
    el: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593],
    rate: [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
    v0: -0.42,
    colour: '#e8dccb',
  },
  Venus: {
    el: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255],
    rate: [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
    v0: -4.4,
    colour: '#fff6e0',
  },
  Mars: {
    el: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    rate: [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
    v0: -1.52,
    colour: '#ffad7a',
  },
  Jupiter: {
    el: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    rate: [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
    v0: -9.4,
    colour: '#fff1da',
  },
  Saturn: {
    el: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    rate: [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
    v0: -8.88,
    colour: '#f5e2b0',
  },
};

export const PLANET_NAMES = Object.keys(PLANETS) as PlanetName[];
export const planetColour = (p: PlanetName) => PLANETS[p].colour;

function planetElements(p: PlanetName, jd: number): KeplerElements {
  const T = centuries(jd);
  const { el, rate } = PLANETS[p];
  const [a, e, i, L, varpi, om] = el.map((v, k) => v + rate[k] * T);
  return { a, e, i: i * DEG, om: om * DEG, w: (varpi - om) * DEG, ma: (L - varpi) * DEG, n: 0, epochJd: jd };
}

/** J2000 ecliptic → J2000 equatorial */
const ECL_TO_EQ_J2000 = eclipticToEquatorial(EPS_J2000);

/** A heliocentric J2000-ecliptic position (km) as seen from the observer:
    direction (equatorial of date) and distance (km) */
export function apparentFromHelio(f: SkyFrame, helioKm: Vec3): { dir: Vec3; km: number } {
  const earth = earthHeliocentric(f.jd);
  const geoEcl = { x: helioKm.x - earth.x, y: helioKm.y - earth.y, z: helioKm.z - earth.z };
  const geo = mul(f.precess, mul(ECL_TO_EQ_J2000, geoEcl));
  const o = observer(f);
  const t = { x: geo.x - o.x * EARTH_RADIUS_KM, y: geo.y - o.y * EARTH_RADIUS_KM, z: geo.z - o.z * EARTH_RADIUS_KM };
  return { dir: normalize(t), km: Math.hypot(t.x, t.y, t.z) };
}

/** A planet's direction (equatorial of date) and rough visual magnitude */
export function planetApparent(p: PlanetName, f: SkyFrame): { dir: Vec3; mag: number } {
  const helio = heliocentricPosition(planetElements(p, f.jd), f.jd);
  const { dir, km } = apparentFromHelio(f, helio);
  const r = Math.hypot(helio.x, helio.y, helio.z) / AU_KM;
  // the inner planets dim as they show us a thinner crescent (Hilton's phase terms)
  const earth = earthHeliocentric(f.jd);
  const i = separation({ x: -helio.x, y: -helio.y, z: -helio.z }, { x: earth.x - helio.x, y: earth.y - helio.y, z: earth.z - helio.z }) / DEG;
  const phase = p === 'Mercury' ? 0.038 * i - 0.000273 * i * i + 0.000002 * i * i * i : p === 'Venus' ? 0.0009 * i + 0.000239 * i * i - 0.00000065 * i * i * i : 0;
  return { dir, mag: PLANETS[p].v0 + 5 * Math.log10(r * (km / AU_KM)) + phase };
}
