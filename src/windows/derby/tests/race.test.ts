import { describe, expect, it } from 'vitest';
import { Track, type TrackDef } from '../track';
import { advance, formatTime, lapOf, lapTimes, ordinal, standings, startProgress, wrongWay, type Progress } from '../race';

/** A 100 m square, driven anticlockwise seen from above (north is −z) */
const SQUARE: TrackDef = {
  id: 'test',
  name: 'Test',
  blurb: '',
  line: [0, 0, 0, 25, 25, 25, 25, 0],
  half: 4,
  laps: 2,
  start: 0,
  scenery: 'campus',
  smooth: 0,
};
const track = new Track(SQUARE);

/** Drive a progress round the line from `from` to `to` metres (along the
    line's own run), a metre at a time, facing the way it runs (or not) */
function drive(p: Progress, from: number, to: number, clock: { t: number }, backwards = false) {
  const events: { lap?: number; finished?: boolean }[] = [];
  const dir = to >= from ? 1 : -1;
  for (let d = from; dir > 0 ? d <= to : d >= to; d += dir) {
    const at = track.pointAt(d);
    clock.t += 0.1;
    const heading = backwards ? at.heading + Math.PI : at.heading;
    const e = advance(p, track, at.x, at.z, heading, backwards ? 8 : 8 * dir, clock.t, 0.1, SQUARE.laps);
    if (e.lap || e.finished) events.push(e);
  }
  return events;
}

describe('the track', () => {
  it('measures the loop and its turns', () => {
    expect(track.length).toBeCloseTo(100, 5);
    // four left turns of a quarter each: the bends add up to a whole turn
    const total = track.pts.reduce((a, p) => a + p.curve, 0) * (track.length / track.pts.length);
    expect(Math.abs(total)).toBeCloseTo(Math.PI * 2, 1);
  });

  it('projects a point beside the line', () => {
    // 10 m down the first side (running south, +z), a metre to its east
    const p = track.project(1, 10);
    expect(p.s).toBeCloseTo(10, 0);
    // running south, east is to the left
    expect(p.lateral).toBeCloseTo(1, 1);
  });
});

describe('laps', () => {
  it('counts a lap each time round, and finishes after the last', () => {
    const p = startProgress(track, track.pointAt(-5).x, track.pointAt(-5).z, -5);
    const clock = { t: 0 };
    const events = drive(p, -5, 205, clock);
    expect(events).toEqual([{ lap: 1 }, { lap: 2, finished: true }]);
    expect(p.laps).toBe(2);
    expect(p.finished).not.toBeNull();
    expect(lapTimes(p)).toHaveLength(2);
    expect(lapOf(p, 2)).toBe(2);
  });

  it("doesn't count a lap twice for going back over the line", () => {
    const p = startProgress(track, 0, 0, 0);
    const clock = { t: 0 };
    drive(p, 0, 102, clock);
    expect(p.laps).toBe(1);
    // reverse back over the line, then forward again
    drive(p, 102, 95, clock);
    const again = drive(p, 95, 110, clock);
    expect(again).toEqual([]);
    expect(p.laps).toBe(1);
  });

  it('ignores a shortcut across the middle', () => {
    const p = startProgress(track, 0, 0, 0);
    const clock = { t: 0 };
    drive(p, 0, 20, clock);
    const run = p.run;
    // straight across to the far side: the run hardly moves
    advance(p, track, 25, 20, 0, 8, 1, 0.1, 2);
    expect(p.run - run).toBeLessThan(7);
  });
});

describe('wrong way', () => {
  it('is called after a moment of driving against the line, and cleared after', () => {
    const p = startProgress(track, 0, 0, 0);
    const clock = { t: 0 };
    drive(p, 0, 30, clock);
    expect(wrongWay(p)).toBe(false);
    drive(p, 30, 15, clock, true);
    expect(wrongWay(p)).toBe(true);
    drive(p, 15, 40, clock);
    expect(wrongWay(p)).toBe(false);
  });

  it("isn't called for a moment's spin", () => {
    const p = startProgress(track, 0, 0, 0);
    const clock = { t: 0 };
    drive(p, 0, 30, clock);
    drive(p, 30, 26, clock, true);
    expect(wrongWay(p)).toBe(false);
  });
});

describe('standings', () => {
  const at = (run: number, finished: number | null = null): Progress => ({ lane: 0, i: 0, u: 0, s: 0, run, lateral: 0, laps: 0, splits: [], finished, backwards: 0 });

  it('orders by distance run, finishers first by time', () => {
    const order = standings([at(150), at(310, 61.2), at(240), at(305, 60.1), at(-3)]);
    expect(order).toEqual([3, 1, 2, 0, 4]);
  });

  it('keeps grid order for a tie', () => {
    expect(standings([at(0), at(0), at(0)])).toEqual([0, 1, 2]);
  });

  it('says places and times', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
    expect(formatTime(83.456)).toBe('1:23.46');
    expect(formatTime(9.5)).toBe('0:09.50');
    // (rounded before the minutes split off: never 0:60.00)
    expect(formatTime(59.996)).toBe('1:00.00');
    expect(formatTime(9.996)).toBe('0:10.00');
    expect(formatTime(-1)).toBe('0:00.00');
  });
});

describe('routes off the loop', () => {
  /* the square again, with a short cut across its middle from the first side to the third */
  const FORKED: TrackDef = {
    ...SQUARE,
    branches: [{ name: 'Across', line: [0, 10, 12.5, 12.5, 25, 15] }],
  };
  const t = new Track(FORKED);
  const lane = t.lanes[1];

  it('maps a branch onto the stretch of loop it replaces', () => {
    expect(lane.from).toBeGreaterThan(5);
    expect(lane.from).toBeLessThan(15);
    // it rejoins on the third side, running back north: 25 m along it is 50 + 10
    expect(lane.to).toBeGreaterThan(55);
    expect(lane.to).toBeLessThan(65);
    for (const p of lane.pts) expect(t.gap(lane.from, p.s)).toBeGreaterThanOrEqual(-0.01);
  });

  it('walks onto a branch only when asked, and back onto the loop at its end', () => {
    const start = { lane: 0, u: 2 };
    expect(t.walk(start, 20, () => false)).toEqual({ lane: 0, u: 22 });
    const onto = t.walk(start, 15, () => true);
    expect(onto.lane).toBe(1);
    const through = t.walk(start, (lane.from - 2) + lane.length + 3, () => true);
    expect(through.lane).toBe(0);
    expect(through.u).toBeCloseTo(lane.to + 3, 0);
  });

  it('counts a racer on the branch as that far round the loop', () => {
    const p = startProgress(t, 0, 2, 2);
    const clock = { t: 0 };
    // down the first side to the fork, then across
    for (let d = 2; d <= lane.from; d += 1) {
      const at = t.pointAt(d);
      advance(p, t, at.x, at.z, at.heading, 8, (clock.t += 0.1), 0.1, 2);
    }
    for (let u = 0; u <= lane.length; u += 1) {
      const at = t.lanePoint(1, u);
      advance(p, t, at.x, at.z, at.heading, 8, (clock.t += 0.1), 0.1, 2);
    }
    expect(p.lane === 0 || p.lane === 1).toBe(true);
    // credited with the loop's distance at the rejoin, near enough
    expect(Math.abs(t.gap(p.s, lane.to))).toBeLessThan(4);
    expect(wrongWay(p)).toBe(false);
  });

  it('puts barriers along the sides, but not across the mouths of the fork', () => {
    const w = t.walls[0];
    // the outside of the square, away from the cross route, is walled nearly all round
    const share = (a: boolean[]) => a.filter(Boolean).length / a.length;
    expect(Math.max(share(w.left), share(w.right))).toBeGreaterThan(0.8);
    // where the branch leaves, the side it leaves by is open
    const mouth = t.index(lane.from + 2);
    expect(w.left[mouth] && w.right[mouth]).toBe(false);
  });
});

