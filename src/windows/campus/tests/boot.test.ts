/* The campus's loading screen: its stages end on real events, in order,
   and it lifts once the world (and, briefly waited for, the people) is drawn. */
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import {
  FIRST_FRAMES,
  NO_BOOT,
  ORDER,
  PEOPLE_FRAMES,
  PEOPLE_WAIT,
  STAGES,
  TICKER,
  afterOpening,
  createBoot,
  holdOpening,
  isOpening,
  startState,
  stepBoot,
  type BootState,
} from '../boot';
import { CampusBoot, CampusLoader } from '../CampusLoader';

const frames = (s: BootState, n: number, now = 0) => {
  for (let i = 0; i < n; i++) s = stepBoot(s, { type: 'frame', now });
  return s;
};

describe('the stages', () => {
  it('run in order along the bar, each aiming short of the next', () => {
    for (let i = 0; i < ORDER.length; i++) {
      const s = STAGES[ORDER[i]];
      expect(s.to).toBeGreaterThanOrEqual(s.at);
      if (i + 1 < ORDER.length) expect(s.to).toBeLessThan(STAGES[ORDER[i + 1]].at);
      expect(s.label.length).toBeGreaterThan(0);
    }
    expect(STAGES.code.at).toBe(0);
    expect(STAGES.ready.at).toBe(1);
  });

  it('waits on the code: frames before the window is up change nothing', () => {
    const s = frames(startState(0), 20);
    expect(s.stage).toBe('code');
  });

  it('goes to the scene once the window mounts, and on only after the first frames', () => {
    let s = stepBoot(startState(0), { type: 'mounted', now: 100 });
    expect(s.stage).toBe('scene');
    s = frames(s, FIRST_FRAMES - 1, 200);
    expect(s.stage).toBe('scene');
    s = frames(s, 1, 300);
    expect(s.stage).toBe('people');
  });

  it('lifts once the people have been drawn a few frames', () => {
    let s = frames(stepBoot(startState(0), { type: 'mounted', now: 0 }), FIRST_FRAMES, 10);
    s = stepBoot(s, { type: 'people' });
    s = frames(s, PEOPLE_FRAMES - 1, 20);
    expect(s.stage).toBe('people');
    s = frames(s, 1, 30);
    expect(s.stage).toBe('ready');
  });

  it("doesn't wait long for people who are slow to come", () => {
    let s = frames(stepBoot(startState(0), { type: 'mounted', now: 0 }), FIRST_FRAMES, 1000);
    s = frames(s, 5, 1000 + PEOPLE_WAIT - 1);
    expect(s.stage).toBe('people');
    s = frames(s, 1, 1000 + PEOPLE_WAIT);
    expect(s.stage).toBe('ready');
  });

  it('goes straight through when the people were already in (a second opening)', () => {
    let s = stepBoot(startState(0), { type: 'people' });
    s = stepBoot(s, { type: 'mounted', now: 0 });
    s = frames(s, FIRST_FRAMES, 5);
    expect(s.stage).toBe('ready');
  });

  it('never goes back', () => {
    let s = frames(stepBoot(startState(0), { type: 'mounted', now: 0 }), FIRST_FRAMES, 0);
    s = stepBoot(s, { type: 'mounted', now: 9 });
    expect(s.stage).toBe('people');
    const done = { ...s, stage: 'ready' as const };
    expect(stepBoot(done, { type: 'mounted', now: 0 })).toBe(done);
  });
});

describe('the store', () => {
  it('tells listeners of stage changes only, not of every frame', () => {
    let t = 0;
    const boot = createBoot(() => t);
    let told = 0;
    boot.subscribe(() => told++);
    boot.frame();
    expect(told).toBe(0);
    boot.mounted();
    expect(told).toBe(1);
    boot.frame();
    expect(told).toBe(1);
    boot.people();
    boot.frame();
    boot.frame();
    t = 50;
    for (let i = 0; i < 6; i++) boot.frame();
    expect(boot.get().stage).toBe('ready');
    expect(told).toBe(3);
  });

  it('outside a loading screen does nothing, and reads as done', () => {
    expect(NO_BOOT.get().stage).toBe('ready');
    expect(NO_BOOT.get()).toBe(NO_BOOT.get());
  });
});

describe('an opening, for the desktop behind it', () => {
  it('holds while any loading screen is up, and goes on once each is done (once each)', () => {
    let went = 0;
    expect(isOpening()).toBe(false);
    const a = holdOpening();
    const b = holdOpening();
    afterOpening(() => went++);
    expect(isOpening()).toBe(true);
    a();
    a();
    expect(isOpening()).toBe(true);
    expect(went).toBe(0);
    b();
    expect(isOpening()).toBe(false);
    expect(went).toBe(1);
    // only the once
    holdOpening()();
    expect(went).toBe(1);
  });

  it('can be called off', () => {
    let went = 0;
    const release = holdOpening();
    afterOpening(() => went++)();
    release();
    expect(went).toBe(0);
  });
});

describe('the screen', () => {
  it('draws the stage, a labelled progress bar and the skyline', () => {
    const html = renderToStaticMarkup(createElement(CampusLoader, { boot: createBoot() }));
    expect(html).toContain('Fetching the campus');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="0"');
    expect(html).toContain('cl-skyline');
    expect(html).toContain('cl-buggy');
    for (const line of TICKER) expect(html).toContain(line);
  });

  it('wraps the campus, the screen over it', () => {
    const html = renderToStaticMarkup(createElement(CampusBoot, null, createElement('div', { className: 'campus-content' })));
    expect(html.indexOf('campus-content')).toBeLessThan(html.indexOf('campus-loader'));
  });
});

describe('the styles', () => {
  const css = readFileSync(new URL('../campusLoader.css', import.meta.url), 'utf8');
  /** The body of every @keyframes block, matched brace by brace */
  const keyframes = [...css.matchAll(/@keyframes [\w-]+ \{/g)].map((m) => {
    let depth = 1;
    let i = m.index + m[0].length;
    const from = i;
    for (; depth > 0; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
    return css.slice(from, i - 1);
  });

  it('animate only transforms and opacity, which keep moving while the page is busy', () => {
    expect(keyframes.length).toBeGreaterThan(8);
    for (const body of keyframes) {
      const props = [...body.matchAll(/([a-z-]+):/g)].map((m) => m[1]);
      for (const p of props) expect(['opacity', 'transform']).toContain(p);
    }
  });

  it('move the bar and the buggy by transition on transform alone', () => {
    expect(css).toMatch(/\.cl-fill \{[^}]*transition: transform var\(--dur\)/);
    expect(css).toMatch(/\.cl-rider \{[^}]*transition: transform var\(--dur\)/);
  });

  it('keep the ticker cycle in step with the lines (6 × 2.6 s)', () => {
    expect(TICKER.length * 2.6).toBeCloseTo(15.6);
    expect(css).toContain('cl-ticker 15.6s');
  });

  it('calm down for reduced motion', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });
});
