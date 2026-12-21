/* The chess challenge's styles (App.css, ChessIntro.tsx): no white flash,
   and a skip fades out in every theme, still taking clicks as it goes. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../../App.css', import.meta.url), 'utf8');
/** The declarations of the first rule with exactly this selector */
const rule = (sel: string) => {
  const i = css.indexOf(`${sel} {`);
  expect(i, sel).toBeGreaterThanOrEqual(0);
  return css.slice(i, css.indexOf('}', i));
};

/** The declarations of the rule whose whole selector is this (not one it's the tail of, nor a list it's in) */
const own = (sel: string) => {
  let i = -1;
  do i = css.indexOf(`\n${sel} {`, i + 1);
  while (i > 0 && css[i - 1] === ',');
  expect(i, sel).toBeGreaterThanOrEqual(0);
  return css.slice(i, css.indexOf('}', i));
};

describe('the chess challenge', () => {
  it('blinks dark, never white', () => {
    expect(rule('.chess-intro-flash')).not.toMatch(/background:\s*#fff(fff)?\b|background:\s*white/i);
  });

  it('fades out when skipped, in the classic theme too (whose own rule names the animation)', () => {
    expect(rule('.chess-intro.is-leaving')).toContain('chess-intro-skip');
    expect(rule(':root[data-theme="classic"] .chess-intro.is-leaving')).toContain('chess-intro-skip');
  });

  it("keeps taking clicks while it fades (a double-click's second mustn't reach the view and take the mouse)", () => {
    expect(rule('.chess-intro.is-leaving')).not.toContain('pointer-events: none');
  });

  it('cuts the two halves on the diagonal but not whoever is on them (a name plate lost its corner to the cut)', () => {
    expect(rule('.chess-intro-side.chess-intro-you')).toContain('clip-path');
    expect(rule('.chess-intro-side.chess-intro-them')).toContain('clip-path');
    for (const sel of ['.chess-intro-fighter', '.chess-intro-fighter.chess-intro-you', '.chess-intro-fighter.chess-intro-them', '.chess-intro-you', '.chess-intro-them']) expect(own(sel)).not.toContain('clip-path');
    // the kings and plates are in the fighters, not the halves
    const tsx = readFileSync(new URL('../ChessIntro.tsx', import.meta.url), 'utf8');
    expect(tsx).toMatch(/className="chess-intro-side chess-intro-you" \/>/);
    expect(tsx).toMatch(/className="chess-intro-side chess-intro-them" \/>/);
    expect(tsx.match(/chess-intro-fighter/g)).toHaveLength(2);
  });

  it('keeps each king beside its plate, sized to the narrower of the window\'s width and height', () => {
    expect(own('.chess-intro-fighter')).toContain('display: flex');
    expect(rule('.chess-intro-piece')).toMatch(/font-size:\s*min\(/);
    expect(rule('.chess-intro-plate')).not.toContain('position: absolute');
  });
});
