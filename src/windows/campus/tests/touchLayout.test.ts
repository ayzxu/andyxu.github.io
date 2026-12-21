import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { HINT_SHOWS, resetHints, takeHint } from '../hints';

const css = readFileSync(fileURLToPath(new URL('../../../App.css', import.meta.url)), 'utf8');
const touchCss = css.slice(css.indexOf('/* --- The campus on a touch screen'));

/** the pad's slots, from App.css: [right, bottom, size] in px */
const slots = () => {
  const main = /\.is-touch \.campus-pad > \.campus-pad-main \{[^}]*?width: (\d+)px/.exec(touchCss)!;
  const small = /\.is-touch \.campus-pad > \.mac-button \{[^}]*?width: (\d+)px/.exec(touchCss)!;
  const box = /\.is-touch \.campus-pad \{[^}]*?width: (\d+)px/.exec(touchCss)!;
  const out: [number, number, number][] = [[0, 0, Number(main[1])]];
  for (const m of touchCss.matchAll(/\.is-touch \.campus-pad > :nth-child\((\d)\) \{\s*right: (\d+)px;\s*bottom: (\d+)px;/g)) {
    expect(Number(m[1])).toBe(out.length + 1);
    out.push([Number(m[2]), Number(m[3]), Number(small[1])]);
  }
  return { out, box: Number(box[1]) };
};

describe('the campus on a touch screen', () => {
  it('has a slot on the pad for the most buttons it shows (walking, jetpack on, by a car: six)', () => {
    expect(slots().out.length).toBeGreaterThanOrEqual(6);
  });

  it('keeps the pad’s round buttons apart and inside the pad', () => {
    const { out, box } = slots();
    for (const [r, b, d] of out) {
      expect(r + d).toBeLessThanOrEqual(box);
      expect(b + d).toBeLessThanOrEqual(box);
    }
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const [r1, b1, d1] = out[i];
        const [r2, b2, d2] = out[j];
        const gap = Math.hypot(r1 + d1 / 2 - (r2 + d2 / 2), b1 + d1 / 2 - (b2 + d2 / 2)) - (d1 + d2) / 2;
        expect(gap, `slots ${i + 1} and ${j + 1}`).toBeGreaterThanOrEqual(6);
      }
  });

  it('gives every round button on the pad a word short enough to fit, and a target of 44px or more', () => {
    const src = readFileSync(fileURLToPath(new URL('../CampusWindow.tsx', import.meta.url)), 'utf8');
    const pad = src.slice(src.indexOf('campus-touch-buttons campus-pad'), src.indexOf("!shooting && <p className=\"campus-hint\">"));
    const words = [...pad.matchAll(/>\s*\n\s*([A-Z][a-z]+)\s*\n/g)].map((m) => m[1]);
    for (const k of ['jetButton', 'rideButton', 'takeCarButton']) {
      const body = src.slice(src.indexOf(`const ${k} =`), src.indexOf(');\n', src.indexOf(`const ${k} =`)));
      words.push(...[...body.matchAll(/^\s+\{touch \? '([^']+)'/gm)].map((m) => m[1]));
    }
    expect(words.length).toBeGreaterThan(12);
    for (const w of words) expect(w.length, w).toBeLessThanOrEqual(5);
    // the pad shrinks to 86% when the phone is sideways
    expect(Math.min(...slots().out.map((o) => o[2])) * 0.86).toBeGreaterThanOrEqual(44);
  });

  it('pins a game\'s prompt at one end only: top on a phone, never top and bottom (which stretched it into a slab over the game)', () => {
    const css = readFileSync(fileURLToPath(new URL('../../../App.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    // every rule that places the prompt, in order; the last word on `bottom` outside a media query must be the first
    const rules = [...css.matchAll(/\.campus-(?:hoops|lawn)-clear\s*\{([^}]*)\}/g)].map((m) => m[1]);
    const setsBottom = rules.map((r) => /(?:^|;|\s)bottom:\s*([^;]+);/.exec(r)?.[1]?.trim());
    // (over the line of keys at the bottom, two rows of it on a narrow window)
    expect(setsBottom[0]).toBe('96px');
    // after the base rule, nothing gives it a bottom again: only the phone rules, which take it away
    for (const b of setsBottom.slice(1)) if (b !== undefined) expect(b).toBe('auto');
    // and each phone rule that gives it a top takes the bottom away
    for (const r of rules.slice(1)) if (/\btop:/.test(r)) expect(r).toMatch(/bottom:\s*auto/);
  });

  it('gives the field goal panel\'s buttons a thumb-sized target, drawn small', () => {
    const css = readFileSync(fileURLToPath(new URL('../../../App.css', import.meta.url)), 'utf8');
    const ring = /\.is-touch \.campus-kick-panel \.mac-button::after \{[^}]*inset:\s*-(\d+)px/.exec(css);
    expect(ring).toBeTruthy();
    // (drawn 28px tall)
    expect(28 + 2 * Number(ring![1])).toBeGreaterThanOrEqual(44);
  });

  it('keeps a call on one line where it fits, and the field goal panel in the corner, out of the middle of the view', () => {
    const css = readFileSync(fileURLToPath(new URL('../../../App.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const banner = /\.campus-hoops-banner \{([^}]*)\}/.exec(css)![1];
    expect(banner).toMatch(/width:\s*max-content/);
    expect(banner).toMatch(/max-width:\s*calc\(100% - 32px\)/);
    const side = [...css.matchAll(/\.is-touch \.campus-kick-panel \{([^}]*)\}/g)].map((m) => m[1]).find((r) => /left:/.test(r));
    expect(side).toBeTruthy();
    expect(side).toMatch(/left:\s*auto/);
    expect(side).toMatch(/transform:\s*none/);
    // (beside the stick, not over it: 124px is the stick and its margins)
    expect(side).toMatch(/max-width:\s*min\(300px, calc\(100% - 124px\)\)/);
  });

  it('is also the layout for any window as small as a phone\'s, at the same line the phone shell is drawn at', () => {
    const src = readFileSync(fileURLToPath(new URL('../CampusWindow.tsx', import.meta.url)), 'utf8');
    const small = /export const SMALL_WINDOW = '([^']+)'/.exec(src)![1];
    const css = readFileSync(fileURLToPath(new URL('../../../App.css', import.meta.url)), 'utf8');
    expect(css).toContain(`@media ${small} {`);
    // a finger, or a small window: either gets the stick and the pad
    expect(src).toMatch(/const coarse = useMedia\('\(pointer: coarse\)'\);\s*const small = useMedia\(SMALL_WINDOW\);\s*const touch = coarse \|\| small;/);
  });

  it('leaves the computer layout alone: every rule in the touch section is for touch only', () => {
    const body = touchCss.replace(/\/\*[\s\S]*?\*\//g, '');
    // top-level selectors, and the ones inside @media blocks
    const selectors = [...body.matchAll(/(?:^|\})\s*([^{}@]+?)\s*\{/g)].map((m) => m[1].trim());
    expect(selectors.length).toBeGreaterThan(20);
    for (const sel of selectors) {
      // (commas inside :is() don't split; keyframe stops aren't selectors)
      for (const part of sel.split(/,(?![^(]*\))/).map((p) => p.trim())) {
        if (/^\d+%$/.test(part)) continue;
        expect(part, sel).toMatch(/^(\.campus-content\.is-touch|\.is-touch |\.campus-menu|\.campus-touch-hint|\.campus-photo-more)/);
      }
    }
  });
});

describe('help lines on a phone', () => {
  beforeEach(() => resetHints());

  it('show a few times a visit, then stop', () => {
    const shown = Array.from({ length: 5 }, () => takeHint('Tap Hit to toss'));
    expect(shown.filter(Boolean).length).toBe(HINT_SHOWS);
    expect(shown.slice(0, HINT_SHOWS).every(Boolean)).toBe(true);
  });

  it('count each line on its own', () => {
    for (let i = 0; i < HINT_SHOWS; i++) takeHint('a');
    expect(takeHint('a')).toBe(false);
    expect(takeHint('b')).toBe(true);
  });
});
