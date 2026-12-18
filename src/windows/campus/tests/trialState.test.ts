import { describe, expect, it } from 'vitest';
import { COURSE, FINISH, GATES, LENGTH, SECTIONS, START, formatTime, pointAt, sectionAt } from '../trialState';

describe('the buggy course', () => {
  it('runs about 1442 m', () => {
    expect(LENGTH).toBeGreaterThan(1437);
    expect(LENGTH).toBeLessThan(1447);
    expect(COURSE[COURSE.length - 1].d).toBe(LENGTH);
  });

  it('has its sections in order', () => {
    expect(SECTIONS.map((s) => s.name)).toEqual(['Hill 1', 'Hill 2', 'Freeroll', 'The Chute', 'Hill 3', 'Hill 4', 'Hill 5']);
    for (let i = 1; i < SECTIONS.length; i++) expect(SECTIONS[i].from).toBeGreaterThan(SECTIONS[i - 1].from);
    expect(SECTIONS[SECTIONS.length - 1].from).toBeLessThan(FINISH);
    // pushed up the hills, not on the freeroll or the Chute
    expect(SECTIONS.map((s) => s.push)).toEqual([true, true, false, false, true, true, true]);
  });

  it('runs downhill on the freeroll', () => {
    const free = SECTIONS.find((s) => s.name === 'Freeroll')!;
    const chute = SECTIONS.find((s) => s.name === 'The Chute')!;
    const at = (d: number) => COURSE[Math.round(d / 2)].y;
    expect(at(chute.from)).toBeLessThan(at(free.from) - 10);
  });

  it('puts gates in order between the start and the finish', () => {
    expect(GATES[0]).toBeGreaterThan(START);
    expect(GATES[GATES.length - 1]).toBe(FINISH);
    for (let i = 1; i < GATES.length; i++) expect(GATES[i]).toBeGreaterThan(GATES[i - 1]);
  });

  it('finds the section and the point at a distance', () => {
    expect(sectionAt(0).name).toBe('Hill 1');
    expect(sectionAt(LENGTH).name).toBe('Hill 5');
    const p = pointAt(100);
    const c = COURSE[50];
    expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeLessThan(0.01);
  });
});

describe('the race clock', () => {
  it('rounds before it splits off the minutes', () => {
    expect(formatTime(59.996)).toBe('1:00.00');
    expect(formatTime(119.999)).toBe('2:00.00');
    expect(formatTime(9.996)).toBe('0:10.00');
    expect(formatTime(83.456)).toBe('1:23.46');
    expect(formatTime(0)).toBe('0:00.00');
    expect(formatTime(-0.4)).toBe('0:00.00');
  });
});
