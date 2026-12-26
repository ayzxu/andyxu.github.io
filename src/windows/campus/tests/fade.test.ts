/* The curtain: down, whatever's behind it changed, and up again when it's ready. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSES, curtain, drawCurtain, OPENS } from '../fade';

describe('a fade to black and back', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
  });
  it('nothing changes till it’s shut, and it’s shut till it’s ready', () => {
    let done = 0;
    let ready = false;
    let up = 0;
    drawCurtain(() => done++, () => ready, () => up++);
    expect(curtain.drawn).toBe('closing');
    vi.advanceTimersByTime(CLOSES - 10);
    expect(done).toBe(0);
    vi.advanceTimersByTime(20);
    expect([curtain.drawn, done, up]).toEqual(['shut', 1, 0]);
    vi.advanceTimersByTime(1500);
    expect(curtain.drawn).toBe('shut');
    ready = true;
    vi.advanceTimersByTime(60);
    expect([curtain.drawn, done, up]).toEqual(['opening', 1, 1]);
    vi.advanceTimersByTime(OPENS);
    expect(curtain.drawn).toBe('open');
  });
  it('something that never comes isn’t waited for', () => {
    let up = 0;
    drawCurtain(() => {}, () => false, () => up++);
    vi.advanceTimersByTime(9000);
    expect([curtain.drawn, up]).toEqual(['open', 1]);
  });
  it('asked for twice, it’s the last that happens, once', () => {
    const done: string[] = [];
    drawCurtain(() => done.push('a'));
    vi.advanceTimersByTime(100);
    drawCurtain(() => done.push('b'));
    vi.advanceTimersByTime(5000);
    expect(done).toEqual(['b']);
    expect(curtain.drawn).toBe('open');
  });
});
