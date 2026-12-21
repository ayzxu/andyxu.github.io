/* The chess challenge is skipped by any key, but not by the C that sat you
   down: its listener is added to the window while that keydown is still
   bubbling up to it, and used to hear it and end the challenge at once. */
import { describe, expect, it } from 'vitest';
import { skips } from '../chessIntroSkip';

describe("skipping the chess challenge", () => {
  it('is not done by the key press that began it (made before it was up)', () => {
    expect(skips({ repeat: false, timeStamp: 1000 }, 1004)).toBe(false);
    expect(skips({ repeat: false, timeStamp: 1004 }, 1004)).toBe(false);
  });

  it('nor by that key still held, repeating', () => {
    expect(skips({ repeat: true, timeStamp: 1500 }, 1004)).toBe(false);
  });

  it('is done by any key pressed after it began', () => {
    expect(skips({ repeat: false, timeStamp: 1005 }, 1004)).toBe(true);
    expect(skips({ repeat: false, timeStamp: 3000 }, 1004)).toBe(true);
  });
});
