import { describe, expect, it } from 'vitest';
import { isEditable, keyAction, plyLabel, shownPly, stepView } from './replay';

describe('stepView', () => {
  it('steps back from the live game to the move before the last', () => {
    expect(stepView(null, 10, 'back')).toBe(9);
    expect(stepView(9, 10, 'back')).toBe(8);
  });

  it('stops at the start', () => {
    expect(stepView(1, 10, 'back')).toBe(0);
    expect(stepView(0, 10, 'back')).toBe(0);
    expect(stepView(null, 0, 'back')).toBeNull(); // nothing played yet
  });

  it('stepping forward onto the latest move is the live game again', () => {
    expect(stepView(8, 10, 'forward')).toBe(9);
    expect(stepView(9, 10, 'forward')).toBeNull();
    expect(stepView(null, 10, 'forward')).toBeNull();
  });

  it('jumps to the start and back to the game', () => {
    expect(stepView(null, 10, 'start')).toBe(0);
    expect(stepView(4, 10, 'live')).toBeNull();
  });

  it('a view past the end (after a new game) counts as live', () => {
    expect(stepView(30, 10, 'back')).toBe(9);
    expect(shownPly(30, 10)).toBe(10);
  });
});

describe('shownPly', () => {
  it('is the latest move when live', () => {
    expect(shownPly(null, 7)).toBe(7);
    expect(shownPly(3, 7)).toBe(3);
  });
});

describe('keyAction', () => {
  it('maps the arrows like chess.com and lichess', () => {
    expect(keyAction('ArrowLeft')).toBe('back');
    expect(keyAction('ArrowRight')).toBe('forward');
    expect(keyAction('ArrowUp')).toBe('start');
    expect(keyAction('Home')).toBe('start');
    expect(keyAction('ArrowDown')).toBe('live');
    expect(keyAction('End')).toBe('live');
    expect(keyAction('a')).toBeNull();
    expect(keyAction(' ')).toBeNull();
  });
});

describe('isEditable', () => {
  const el = (tag: string, extra: Record<string, unknown> = {}) =>
    ({ tagName: tag, ...extra }) as unknown as Element;

  it('leaves the keys to fields and sliders', () => {
    expect(isEditable(el('INPUT', { type: 'text' }))).toBe(true);
    expect(isEditable(el('INPUT', { type: 'range' }))).toBe(true);
    expect(isEditable(el('TEXTAREA'))).toBe(true);
    expect(isEditable(el('SELECT'))).toBe(true);
    expect(isEditable(el('DIV', { isContentEditable: true }))).toBe(true);
  });

  it('takes them over buttons and the page', () => {
    expect(isEditable(el('BUTTON'))).toBe(false);
    expect(isEditable(el('INPUT', { type: 'checkbox' }))).toBe(false);
    expect(isEditable(el('DIV'))).toBe(false);
    expect(isEditable(null)).toBe(false);
  });
});

describe('plyLabel', () => {
  it('numbers White and Black moves', () => {
    expect(plyLabel(1)).toBe('1.');
    expect(plyLabel(2)).toBe('1…');
    expect(plyLabel(23)).toBe('12.');
    expect(plyLabel(24)).toBe('12…');
  });
});
