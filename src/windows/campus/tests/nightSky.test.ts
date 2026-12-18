/* The campus night sky: that the star catalogue is the real sky (every star
   inside its constellation's official boundary), that the Asteroids app's
   orbits land where they should, and that NASA is asked once a visit. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import * as A from 'astronomy-engine';
import { mul, planetApparent, separation, skyFrame } from '../../../lib/astro';
import type { NeoOrbit } from '../../../lib/asteroids';
import { DEEP_SKY, STARS } from '../starCatalog';
import { asteroidApparent, asteroidMagnitude, toKepler } from '../skyAsteroids';

const DEG = Math.PI / 180;

describe('the star catalogue', () => {
  it('puts every star inside the constellation it names', () => {
    const misplaced = STARS.filter(([con, ra, dec]) => A.Constellation(ra, dec).symbol !== con);
    expect(misplaced).toEqual([]);
  });

  it('puts every galaxy and nebula in its constellation too', () => {
    const where: Record<string, string> = {
      'Andromeda Galaxy (M31)': 'And',
      'Triangulum Galaxy (M33)': 'Tri',
      "Bode's Galaxy (M81)": 'UMa',
      'Whirlpool Galaxy (M51)': 'CVn',
      'Orion Nebula (M42)': 'Ori',
      'Lagoon Nebula (M8)': 'Sgr',
      'Hercules Cluster (M13)': 'Her',
      'North America Nebula': 'Cyg',
    };
    for (const o of DEEP_SKY) if (where[o.name]) expect(A.Constellation(o.ra, o.dec).symbol, o.name).toBe(where[o.name]);
  });
});

describe('asteroids in the sky', () => {
  /** Mars's elements as NASA's orbit lookup would give them (degrees, deg/day, epoch J2000) */
  const marsLike: NeoOrbit = {
    a: 1.52371034,
    e: 0.0933941,
    i: 1.84969142,
    om: 49.55953891,
    w: -23.94362959 - 49.55953891,
    ma: -4.55343205 - -23.94362959,
    n: 19140.30268499 / 36525,
    epochJd: 2451545,
    orbitClass: null,
  };

  it("propagates NASA's elements to where the planet on that orbit really is", () => {
    const rock = { id: 'mars', name: 'Mars', hazardous: false, diameterM: 1, el: toKepler(marsLike) };
    for (const ms of [Date.UTC(2026, 11, 11, 3), Date.UTC(2027, 5, 1)]) {
      const f = skyFrame(ms);
      const err = separation(mul(f.horizon, asteroidApparent(rock, f).dir), mul(f.horizon, planetApparent('Mars', f).dir));
      // the planet's elements drift a little over the decades; a fixed orbit doesn't
      expect(err / DEG).toBeLessThan(0.5);
    }
  });

  it('gives a sensible magnitude for a small rock passing close', () => {
    // a 100 m rock at the Moon's distance is around ninth magnitude: binoculars
    const m = asteroidMagnitude(100, 1);
    expect(m).toBeGreaterThan(7.5);
    expect(m).toBeLessThan(10.5);
    expect(asteroidMagnitude(100, 20)).toBeGreaterThan(m);
  });
});

describe('asking NASA', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('fetches the feed once a visit, keeps only objects with orbits, and survives NASA being down', async () => {
    const feed = {
      near_earth_objects: {} as Record<string, unknown[]>,
    };
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    feed.near_earth_objects[day] = ['1', '2'].map((id) => ({
      id,
      name: `(2026 X${id})`,
      nasa_jpl_url: '',
      is_potentially_hazardous_asteroid: id === '2',
      estimated_diameter: { meters: { estimated_diameter_min: 50, estimated_diameter_max: 70 } },
      close_approach_data: [{ epoch_date_close_approach: Date.now(), relative_velocity: { kilometers_per_second: '10' }, miss_distance: { kilometers: String(Number(id) * 400000) } }],
    }));
    const orbit = {
      orbital_data: {
        epoch_osculation: '2461000.5',
        eccentricity: '0.2',
        semi_major_axis: '1.1',
        inclination: '3',
        ascending_node_longitude: '80',
        perihelion_argument: '120',
        mean_anomaly: '40',
        mean_motion: '0.85',
      },
    };
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('/feed')) return new Response(JSON.stringify(feed));
      if (url.includes('/neo/1')) return new Response(JSON.stringify(orbit));
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetch);
    const { loadSkyAsteroids } = await import('../skyAsteroids');
    const first = await loadSkyAsteroids();
    const again = await loadSkyAsteroids();
    expect(first.map((a) => a.name)).toEqual(['2026 X1']);
    expect(again).toBe(first);
    expect(fetch.mock.calls.filter(([u]) => String(u).includes('/feed'))).toHaveLength(1);

    vi.resetModules();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline');
      }),
    );
    const { loadSkyAsteroids: offline } = await import('../skyAsteroids');
    expect(await offline()).toEqual([]);
    // (a failed fetch isn't kept for the visit: back online, the next open asks again)
    vi.stubGlobal('fetch', fetch);
    expect((await offline()).map((a) => a.name)).toEqual(['2026 X1']);
  });
});
