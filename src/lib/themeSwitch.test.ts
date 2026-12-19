import { describe, expect, it } from 'vitest';
import { isThemeKey } from './themeSwitch';

const press = (over: Partial<KeyboardEvent> = {}, target: object | null = { tagName: 'DIV' }) =>
  ({ code: 'Backquote', repeat: false, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, target, ...over }) as KeyboardEvent;

describe('the key that changes the look', () => {
  it('is ` pressed on its own', () => {
    expect(isThemeKey(press())).toBe(true);
    expect(isThemeKey(press({}, null))).toBe(true);
    expect(isThemeKey(press({ code: 'KeyY' }))).toBe(false);
  });

  it('leaves the system its own: ⌘`, a held key, a press something else took', () => {
    for (const over of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { repeat: true }, { defaultPrevented: true }]) {
      expect(isThemeKey(press(over)), JSON.stringify(over)).toBe(false);
    }
  });

  it('is only a ` where you are typing', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) expect(isThemeKey(press({}, { tagName })), tagName).toBe(false);
    expect(isThemeKey(press({}, { tagName: 'DIV', isContentEditable: true }))).toBe(false);
  });
});
