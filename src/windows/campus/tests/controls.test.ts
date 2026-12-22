import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ACTION_KEYS, CONTROLS_KEY, CURSOR_KEY, controlsPage, FULL_KEY, keyLabel, MOVE_KEYS, PHOTO_KEYS } from '../controls';

const windowSource = readFileSync(fileURLToPath(new URL('../CampusWindow.tsx', import.meta.url)), 'utf8');

/** Every key code the window's key handler compares against */
const boundInWindow = () => {
  const handler = windowSource.slice(windowSource.indexOf('const onKeyDown = (e: React.KeyboardEvent)'), windowSource.indexOf('const onKeyUp'));
  const codes = new Set<string>();
  for (const m of handler.matchAll(/(?:case |e\.code === )'([A-Za-z0-9]+)'/g)) codes.add(m[1]);
  return codes;
};

const pageKeys = (touch: boolean, canFull = true) =>
  new Set(controlsPage('walk', touch, canFull).flatMap((s) => s.rows.flatMap((r) => r.keys)));

describe('the controls page', () => {
  it('gives full screen and the page keys nothing else in the campus answers to', () => {
    const taken = new Set<string>([...MOVE_KEYS, ...PHOTO_KEYS, ...ACTION_KEYS, ...boundInWindow()]);
    expect(taken.has(FULL_KEY)).toBe(false);
    expect(taken.has(CONTROLS_KEY)).toBe(false);
    expect(FULL_KEY).not.toBe(CONTROLS_KEY);
  });

  it('knows every key the window binds (a new one goes on the page)', () => {
    const known = new Set<string>([...MOVE_KEYS, ...PHOTO_KEYS, ...ACTION_KEYS]);
    for (const code of boundInWindow()) expect(known, code).toContain(code);
  });

  it('lists every key the window binds', () => {
    const shown = pageKeys(false);
    for (const code of [...MOVE_KEYS, ...ACTION_KEYS, CONTROLS_KEY, FULL_KEY]) {
      if (code.startsWith('Arrow')) continue; // (said in words: "or the arrow keys")
      expect(shown, code).toContain(keyLabel(code));
    }
  });

  it('has a key that only gives the cursor back, and the window minds it before what each game does with keys', () => {
    expect(pageKeys(false)).toContain(CURSOR_KEY);
    expect(pageKeys(true)).not.toContain(CURSOR_KEY);
    const handler = windowSource.slice(windowSource.indexOf('const onKeyDown = (e: React.KeyboardEvent)'));
    const at = handler.indexOf('e.code === CURSOR_KEY && document.pointerLockElement === root.current');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(handler.indexOf('if (e.target !== e.currentTarget) return;'));
  });

  it('opens on what you are doing now, with nothing lost', () => {
    const all = controlsPage('walk', false, true).map((s) => s.id).sort();
    for (const now of ['ride', 'hoops', 'tennis', 'penalty', 'kick', 'race', 'fly', 'jet'] as const) {
      const page = controlsPage(now, false, true);
      expect(page[0].id).toBe(now);
      expect(page.map((s) => s.id).sort()).toEqual(all);
    }
  });

  it('shows a phone its buttons, not keys, and says when full screen is not possible', () => {
    const shown = pageKeys(true, false);
    expect(shown).toContain('Stick');
    expect(shown).not.toContain('W');
    expect(shown).not.toContain(keyLabel(FULL_KEY));
    const touchFull = controlsPage('walk', true, true).flatMap((s) => s.rows);
    expect(touchFull.some((r) => r.keys.includes('Full screen'))).toBe(true);
    const noFull = controlsPage('walk', false, false).flatMap((s) => s.rows).find((r) => r.keys.includes(keyLabel(FULL_KEY)));
    expect(noFull?.what).toMatch(/doesn’t allow/);
  });

  it('puts the flyover first on touch too, now it has a section there', () => {
    expect(controlsPage('fly', true, true)[0].id).toBe('fly');
  });
});

describe('the controls page on touch', () => {
  it('has a section for everything the keyboard page has: nothing you can only learn with a keyboard', () => {
    const ids = (touch: boolean) => new Set(controlsPage('walk', touch, true).map((s) => s.id));
    const keyboard = ids(false);
    const touch = ids(true);
    for (const id of keyboard) expect(touch, id).toContain(id);
  });

  it('names buttons the window really draws: the race has its Again, the field goal its panel', () => {
    const page = controlsPage('race', true, true);
    expect(page[0].id).toBe('race');
    expect(page[0].rows.flatMap((r) => r.keys)).toContain('Again');
    // (drawn on the pad while a race is on, and it starts the race again)
    expect(windowSource).toMatch(/race !== 'off' \?[\s\S]{0,400}onClick=\{startRace\}>\s*Again/);
    const kick = controlsPage('kick', true, true)[0];
    expect(kick.id).toBe('kick');
    for (const k of ['−5', '+5', 'Kick', 'Done']) expect(kick.rows.flatMap((r) => r.keys), k).toContain(k);
    // and the walking buttons, which do nothing lined up for a kick, are put away
    expect(windowSource).toContain(") : kicking !== 'off' ? null : (");
  });
});
