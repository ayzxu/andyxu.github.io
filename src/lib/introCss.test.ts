/* The startup film plays while the page is still loading, on whatever computer
   somebody has. What made it stutter was in the stylesheets: blurs being worked
   out afresh on every frame, some for things that couldn't even be seen. */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** Every rule for exactly this selector */
const rules = (text: string, selector: string) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, s]) => s.split(',').some((x) => x.trim() === selector)).map(([, , body]) => body);

describe('the startup film', () => {
  it('has no live blur in the desktop it’s carrying', () => {
    for (const part of ['*', '*::before', '*::after'])
      expect(rules(css('App.css'), `.screen-layer--film ${part}`).join(), part).toMatch(/[^-]backdrop-filter:\s*none !important/);
  });

  it('only moves and fades the machine and its cable: no filter on either', () => {
    const scene = readFileSync(new URL('../components/StartupScene.tsx', import.meta.url), 'utf8');
    const cable = scene.slice(scene.indexOf('ref={rig.cable}'));
    expect(cable).not.toMatch(/filter=/);
    expect(scene).not.toMatch(/mixBlendMode|var\(--/);
  });
});

describe('the Dock', () => {
  it('doesn’t draw the names that aren’t showing, blur and all', () => {
    const text = css('theme/modern-desktop.css');
    expect(rules(text, ':root[data-theme="modern"] .m-dock-tip').join()).toMatch(/visibility:\s*hidden/);
    for (const on of [':hover', ':focus-visible']) expect(rules(text, `:root[data-theme="modern"] .m-dock-btn${on} .m-dock-tip`).join()).toMatch(/visibility:\s*visible/);
  });
});
