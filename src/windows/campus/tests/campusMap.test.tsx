import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ACTIVITIES } from '../activities';
import { RADAR_DOWN, RADAR_FAR, RADAR_NEAR, Taken, ZOOM, campusPlaces, joined, middleOf, nameSpots, onEdge, onRadar, radarZoom, shortName, streetLines, toScreen, toWorld, wayTo, within, zoomAt } from '../campusMap';
import { CampusMap } from '../CampusMap.tsx';
import { MiniMap } from '../MiniMap';
import { meets } from '../mapPaint';
import { TILE, tilesAbout } from '../mapTiles';
import { ACTION_KEYS, CONTROLS_KEY, CURSOR_KEY, FULL_KEY, MAP_KEY, MUTE_KEY, SWAP_KEY, controlsPage } from '../controls';
import { initialPlayer } from '../runner';
import { GARAGE_BODIES, nextBody } from '../vehicle';
import { BUILDINGS, CORE, LANDMARKS, ROUTE_LINES } from '../world';

const windowSource = readFileSync(fileURLToPath(new URL('../CampusWindow.tsx', import.meta.url)), 'utf8');

describe('the view of the map', () => {
  const v = { x: -120, z: 40, k: 1.3 };

  it('has north up and east to the right, and a point goes there and back', () => {
    const [cx, cy] = toScreen(v, 800, 600, v.x, v.z);
    expect([cx, cy]).toEqual([400, 300]);
    expect(toScreen(v, 800, 600, v.x, v.z - 10)[1]).toBeLessThan(cy);
    expect(toScreen(v, 800, 600, v.x + 10, v.z)[0]).toBeGreaterThan(cx);
    const [x, z] = toWorld(v, 800, 600, ...toScreen(v, 800, 600, 33, -77));
    expect(x).toBeCloseTo(33);
    expect(z).toBeCloseTo(-77);
  });

  it('zooms with what is under the pointer staying there, and stops at either end', () => {
    const under = toWorld(v, 800, 600, 650, 120);
    const near = zoomAt(v, 800, 600, 650, 120, 2);
    expect(near.k).toBeCloseTo(2.6);
    expect(toWorld(near, 800, 600, 650, 120)[0]).toBeCloseTo(under[0]);
    expect(toWorld(near, 800, 600, 650, 120)[1]).toBeCloseTo(under[1]);
    expect(zoomAt(v, 800, 600, 0, 0, 1e6).k).toBe(ZOOM.max);
    expect(zoomAt(v, 800, 600, 0, 0, 1e-6).k).toBe(ZOOM.min);
    expect(zoomAt(v, 800, 600, 0, 0, 1e-6, 0.4).k).toBe(0.4);
  });
});

describe('the names on it', () => {
  it('has everything to do, with a pin, and every landmark (the Fence by its pin)', () => {
    const places = campusPlaces();
    for (const a of ACTIVITIES) {
      const p = places.find((x) => x.id === a.id);
      expect(p, a.label).toBeDefined();
      expect(p!.pin, a.label).toBeTruthy();
    }
    for (const l of LANDMARKS) if (l.n !== 'The Fence') expect(places.some((p) => p.id === l.n && p.kind === 'sight'), l.n).toBe(true);
    for (const n of ['Wean Hall', 'Baker Hall', 'Donner House', 'The Mall', 'Gesling Stadium', 'Donner Ditch']) expect(places.some((p) => p.n === n), n).toBe(true);
  });

  it('says each name once: not the landmark and its building both', () => {
    const names = campusPlaces().map((p) => p.n);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('Gates Center');
    expect(names).not.toContain('Gates Center for Computer Science');
  });

  it('puts a building’s name in or by the building, and has what matters most first', () => {
    const places = campusPlaces();
    for (let i = 1; i < places.length; i++) expect(places[i].rank).toBeLessThanOrEqual(places[i - 1].rank);
    const wean = places.find((p) => p.n === 'Wean Hall')!;
    expect(BUILDINGS.some((b) => b.name === 'Wean Hall' && within(b.ring, wean.x, wean.z))).toBe(true);
    for (const p of places) {
      if (p.kind !== 'hall') continue;
      expect(p.x, p.n).toBeGreaterThan(CORE.minX - 40);
      expect(p.x, p.n).toBeLessThan(CORE.maxX + 40);
      expect(Number.isFinite(p.z)).toBe(true);
    }
  });

  it('finds the middle of an outline whichever way round it runs', () => {
    const square: [number, number][] = [[100, 200], [110, 200], [110, 220], [100, 220]];
    for (const ring of [square, square.slice().reverse()]) {
      const m = middleOf(ring);
      expect(m.x).toBeCloseTo(105);
      expect(m.z).toBeCloseTo(210);
      expect(m.area).toBeCloseTo(200);
    }
  });

  it('lets a name on only where nothing has been written', () => {
    const t = new Taken();
    expect(t.take([0, 0, 50, 10])).toBe(true);
    expect(t.take([40, 5, 90, 15])).toBe(false);
    expect(t.take([60, 0, 90, 10])).toBe(true);
  });
});

describe('the streets', () => {
  it('are joined end to end from the pieces the map has them in', () => {
    const line = joined([[[10, 0], [20, 0]], [[0, 0], [10, 0]], [[30, 5], [20, 0]]]);
    expect(line).toHaveLength(1);
    expect(line[0]).toHaveLength(4);
    // (a divided road's two sides aren't one that doubles back)
    expect(joined([[[0, 0], [100, 0]], [[100, 0], [0, 1]]])).toHaveLength(2);
  });

  it('have their own names, none of a street lost, the wide ones first', () => {
    const lines = streetLines();
    for (const n of ['Forbes Ave', 'Morewood Ave', 'Frew St', 'Margaret Morrison St', 'Tech St', 'Schenley Dr']) expect(lines.some((l) => l.n === n), n).toBe(true);
    for (let i = 1; i < lines.length; i++) expect(lines[i].half).toBeLessThanOrEqual(lines[i - 1].half);
    const metres = (l: [number, number][]) => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);
    const raw = ROUTE_LINES.filter((r) => r.name === 'Forbes Avenue' && r.road).reduce((s, r) => s + metres(r.pts), 0);
    const got = lines.filter((l) => l.n === 'Forbes Ave').reduce((s, l) => s + l.len, 0);
    expect(got).toBeCloseTo(raw, 0);
  });

  it('are written along the street, right way up, and not round a corner', () => {
    const straight = { n: 'x', half: 4, len: 200, pts: [[200, 0], [0, 0]] as [number, number][] };
    const spots = nameSpots(straight, 40, 100);
    expect(spots).toHaveLength(2);
    for (const s of spots) expect(Math.abs(s.a)).toBeLessThan(1e-6);
    expect(nameSpots(straight, 220, 100)).toHaveLength(0);
    const bend = { n: 'x', half: 4, len: 80, pts: [[0, 0], [40, 0], [40, 40]] as [number, number][] };
    expect(nameSpots(bend, 60, 100)).toHaveLength(0);
    for (const l of streetLines()) for (const s of nameSpots(l, 60, 400)) expect(Math.abs(s.a), l.n).toBeLessThanOrEqual(Math.PI / 2 + 1e-9);
  });

  it('are shortened as a map does', () => {
    expect(shortName('Margaret Morrison Street')).toBe('Margaret Morrison St');
    expect(shortName('Forbes Avenue')).toBe('Forbes Ave');
    expect(shortName('Streeter Hall')).toBe('Streeter Hall');
  });
});

describe('where a place is from you', () => {
  it('is said in metres and winds', () => {
    expect(wayTo(0, 0, 0, -100)).toBe('100 m north of you');
    expect(wayTo(0, 0, 234, 0)).toBe('230 m east of you');
    expect(wayTo(0, 0, -100, 100)).toBe('140 m south-west of you');
    expect(wayTo(0, 0, 0, 2400)).toBe('2.4 km south of you');
    expect(wayTo(5, 5, 8, 9)).toBe('You’re here');
  });
});

describe('the map, open', () => {
  it('is a dialog with a way out, a list of places for those who can’t see it, and OpenStreetMap named', () => {
    const player = createRef<ReturnType<typeof initialPlayer>>();
    player.current = initialPlayer();
    for (const touch of [false, true]) {
      const html = renderToStaticMarkup(<CampusMap player={player as never} far={[]} touch={touch} still={false} goto={<select aria-label="Go to" />} onGo={() => {}} onClose={() => {}} />);
      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-label="Close the map"');
      expect(html).toContain('aria-label="Go to"');
      expect(html).toContain('openstreetmap.org/copyright');
      expect(html).toContain(touch ? 'Pinch to zoom' : 'Scroll to zoom');
    }
  });

  it('has a key of its own, and so do the sound and the next ride', () => {
    const keys = [MAP_KEY, MUTE_KEY, SWAP_KEY, CONTROLS_KEY, FULL_KEY, CURSOR_KEY];
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of [MAP_KEY, MUTE_KEY, SWAP_KEY]) expect(ACTION_KEYS as readonly string[]).toContain(k);
    for (const touch of [false, true]) expect(controlsPage('walk', touch, true).some((s) => s.id === 'map')).toBe(true);
  });
});

describe('the map in the corner', () => {
  it('has the way you are looking up, whichever way that is', () => {
    for (const look of [0, 0.7, Math.PI / 2, -2.4, 3]) {
      const [x, y] = onRadar(-Math.sin(look) * 40, -Math.cos(look) * 40, look, 0.8);
      expect(x).toBeCloseTo(0);
      expect(y).toBeCloseTo(-32);
      // (what's on your right is on its right)
      const [rx, ry] = onRadar(Math.cos(look) * 25, -Math.sin(look) * 25, look, 0.8);
      expect(rx).toBeCloseTo(20);
      expect(ry).toBeCloseTo(0);
    }
  });

  it('keeps what is off it at its edge, the way it is from you, and leaves what is on it alone', () => {
    const [w, h, pad] = [200, 134, 9];
    for (let a = 0; a < 6.3; a += 0.3) {
      const [x, y] = onEdge(Math.cos(a) * 900, Math.sin(a) * 900, w, h, pad);
      expect(Math.abs(x)).toBeLessThanOrEqual(w / 2 - pad + 1e-6);
      expect(y).toBeGreaterThanOrEqual(-(h * RADAR_DOWN - pad) - 1e-6);
      expect(y).toBeLessThanOrEqual(h * (1 - RADAR_DOWN) - pad + 1e-6);
      expect(Math.cos(Math.atan2(y, x) - a)).toBeCloseTo(1);
    }
    expect(onEdge(12, -20, w, h, pad)).toEqual([12, -20]);
  });

  it('shows further ahead the faster you go, and no further than it should', () => {
    expect(radarZoom(0)).toBe(RADAR_NEAR);
    expect(radarZoom(4)).toBe(RADAR_NEAR);
    expect(radarZoom(500)).toBeCloseTo(RADAR_FAR);
    for (let v = 0; v < 80; v += 2) expect(radarZoom(v + 2)).toBeLessThanOrEqual(radarZoom(v));
  });

  it('is drawn from pieces that cover all it shows, those under you first', () => {
    for (const [x, z, r] of [[0, 0, 150], [-311, 87, 210], [63.9, -128, 90]]) {
      const tiles = tilesAbout(x, z, r);
      const on = (px: number, pz: number) => tiles.findIndex(([i, j]) => px >= i * TILE && px <= (i + 1) * TILE && pz >= j * TILE && pz <= (j + 1) * TILE);
      expect(on(x, z)).toBeLessThan(4);
      for (let a = 0; a < 6.3; a += 0.1) for (const f of [0.3, 0.7, 0.999]) expect(on(x + Math.cos(a) * r * f, z + Math.sin(a) * r * f)).toBeGreaterThanOrEqual(0);
      expect(new Set(tiles.map(String)).size).toBe(tiles.length);
    }
  });

  it('draws only what comes into a piece', () => {
    const box = (minX: number, minZ: number, maxX: number, maxZ: number) => ({ minX, minZ, maxX, maxZ });
    expect(meets(box(0, 0, 10, 10), box(5, 5, 20, 20))).toBe(true);
    expect(meets(box(0, 0, 10, 10), box(2, 2, 3, 3))).toBe(true);
    expect(meets(box(0, 0, 10, 10), box(11, 0, 20, 10))).toBe(false);
  });

  it('is a button that opens the big one, out of the way of the keys, and can be turned off', () => {
    const player = createRef<ReturnType<typeof initialPlayer>>() as { current: ReturnType<typeof initialPlayer> };
    player.current = initialPlayer();
    const html = renderToStaticMarkup(<MiniMap player={player} onOpen={() => {}} />);
    expect(html).toMatch(/^<button[^>]*aria-label="Open the map"/);
    expect(html).toContain('tabindex="-1"');
    expect(windowSource).toContain('<MiniMap player={player} onOpen={openMap} />');
    expect(windowSource).toMatch(/const radar =[^;]*graphics\.radar/);
  });
});

describe('swapping rides', () => {
  it('goes round everything in the garage and back to where it began', () => {
    let body = GARAGE_BODIES[0];
    const seen = GARAGE_BODIES.map(() => (body = nextBody(body)));
    expect(new Set(seen)).toEqual(new Set(GARAGE_BODIES));
    expect(body).toBe(GARAGE_BODIES[0]);
    // (the buggy's not in it: from there, the first)
    expect(nextBody('buggy')).toBe(GARAGE_BODIES[0]);
    // the page says 1 to 8: as many as there are
    expect(GARAGE_BODIES).toHaveLength(8);
  });
});

describe('the menu', () => {
  it('closes after a button in it has done what it does, not before: gone from under the click, nothing would happen', () => {
    const menu = windowSource.slice(windowSource.indexOf('className="campus-panel campus-menu"'), windowSource.indexOf('{tourAt !== null && TOUR[tourAt] && ('));
    expect(menu).not.toContain('onClickCapture={');
    expect(menu).toContain("setPanel((p) => (p === 'menu' ? null : p))");
    // everything that used to be along the top is in it
    for (const b of ['gotoSelect', 'rideButton', 'jetButton', 'tourButton', 'raceButton', 'garageButton', 'closetButton', 'photoButton', 'flyButton', 'settingsButton', 'soundButton']) expect(menu, b).toContain(b);
  });
});
