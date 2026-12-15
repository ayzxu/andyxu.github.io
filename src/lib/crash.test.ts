import { describe, expect, test } from 'vitest';
import { crashKind } from './crash';

describe('crashKind', () => {
  test('a window file missing after a deploy reads as stale, in each browser', () => {
    // Chrome, Firefox, Safari, and Vite's own preload of a window's CSS
    for (const message of [
      'Failed to fetch dynamically imported module: https://andyxu.dev/assets/ChessWindow-AfEc7ImV.js',
      'error loading dynamically imported module: https://andyxu.dev/assets/ChessWindow-AfEc7ImV.js',
      'Importing a module script failed.',
      'Unable to preload CSS for /assets/DerbyWindow-BKodb76T.css',
    ])
      expect(crashKind(new TypeError(message))).toBe('stale');
  });

  test("three.js failing to make a context reads as WebGL", () => {
    expect(crashKind(new Error('Error creating WebGL context.'))).toBe('webgl');
  });

  test('anything else is an ordinary failure', () => {
    expect(crashKind(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe('other');
    expect(crashKind('a thrown string')).toBe('other');
    // outside a browser there's no document, so WebGL is assumed to be there
    expect(crashKind(new Error('boom'), true)).toBe('other');
  });
});
