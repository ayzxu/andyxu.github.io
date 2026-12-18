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
});
