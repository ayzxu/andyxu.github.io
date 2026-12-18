/* skyAsteroids — the Asteroids app's near-Earth objects, put in the campus
   night sky where they really are.

   The same NASA NeoWs feed the Asteroids window reads (today's close
   approaches, closest first) and the same JPL orbital elements, cached the
   same way; from those, each rock's position over Pittsburgh at this moment,
   parallax included (at a few lunar distances the spot you stand on moves
   one by up to a degree), and its path across the stars over a day.

   Kind to NASA's rate limit: the feed is cached for the day in
   localStorage and asked for at most once a visit, only the closest few
   objects' orbits are looked up (and those are cached for a month), and
   nothing is fetched until the campus sky is dark. */

import { fetchNeoFeed, fetchOrbits, type NearEarthObject, type NeoOrbit } from '../../lib/asteroids';
import { apparentFromHelio, type SkyFrame } from '../../lib/astro';
import { heliocentricPosition, type KeplerElements, type Vec3 } from '../../lib/kepler';

/** How many of the day's closest approaches go in the sky */
export const SKY_ASTEROIDS = 10;

export type SkyAsteroid = {
  id: string;
  name: string;
  hazardous: boolean;
  diameterM: number;
  el: KeplerElements;
};

const DEG = Math.PI / 180;
const LUNAR_KM = 384_400;

export function toKepler(o: NeoOrbit): KeplerElements {
  return { a: o.a, e: o.e, i: o.i * DEG, om: o.om * DEG, w: o.w * DEG, ma: o.ma * DEG, n: o.n * DEG, epochJd: o.epochJd };
}

/* --- The day's feed, cached --------------------------------------------------- */

const FEED_KEY = 'sky-neo-feed-v1';

type CachedFeed = { day: string; objects: (Omit<NearEarthObject, 'approachTime'> & { approachTime: number })[] };

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function readFeed(): NearEarthObject[] | null {
  try {
    const raw = localStorage.getItem(FEED_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as CachedFeed;
    if (c.day !== today() || !Array.isArray(c.objects)) return null;
    return c.objects.map((o) => ({ ...o, approachTime: new Date(o.approachTime) }));
  } catch {
    return null;
  }
}

function writeFeed(objects: NearEarthObject[]) {
  try {
    const c: CachedFeed = { day: today(), objects: objects.map((o) => ({ ...o, approachTime: o.approachTime.getTime() })) };
    localStorage.setItem(FEED_KEY, JSON.stringify(c));
  } catch {
    /* best effort */
  }
}

let loading: Promise<SkyAsteroid[]> | null = null;

/** Today's closest few near-Earth objects with their orbits: fetched once a
    visit (later calls share the answer); an empty list if NASA can't be
    reached or is rate limiting, so the sky simply goes without */
export function loadSkyAsteroids(): Promise<SkyAsteroid[]> {
  loading ??= (async () => {
    let feed = readFeed();
    if (!feed) {
      try {
        feed = await fetchNeoFeed();
        writeFeed(feed);
      } catch {
        // (not kept: the next open asks again)
        loading = null;
        return [];
      }
    }
    const closest = feed.slice(0, SKY_ASTEROIDS);
    const orbits = new Map<string, NeoOrbit>();
    await fetchOrbits(
      closest.map((o) => o.id),
      (id, orbit) => {
        if (orbit) orbits.set(id, orbit);
      },
    );
    const found = closest.flatMap((o) => {
      const orbit = orbits.get(o.id);
      return orbit ? [{ id: o.id, name: o.name, hazardous: o.hazardous, diameterM: o.diameterM, el: toKepler(orbit) }] : [];
    });
    // (none of the orbits came: the next open asks again)
    if (!found.length) loading = null;
    return found;
  })();
  return loading;
}

/* --- Where they are ---------------------------------------------------------- */

/** Where an asteroid is from the observer: direction (equatorial of date) and
    distance in lunar distances */
export function asteroidApparent(a: SkyAsteroid, f: SkyFrame): { dir: Vec3; ld: number } {
  const { dir, km } = apparentFromHelio(f, heliocentricPosition(a.el, f.jd));
  return { dir, ld: km / LUNAR_KM };
}

/** A rough visual magnitude, for sizing the dot: H from the diameter at a
    typical albedo of 0.14, then the distance (the Sun's distance taken as
    1 AU, which it nearly is for anything passing this close) */
export function asteroidMagnitude(diameterM: number, ld: number): number {
  const H = 5 * Math.log10(1329 / (Math.max(diameterM, 1) / 1000) / Math.sqrt(0.14));
  const au = (ld * LUNAR_KM) / 149_597_870.7;
  return H + 5 * Math.log10(Math.max(au, 1e-5));
}
