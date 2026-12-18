import { describe, expect, test } from 'vitest';
import { Position } from './position';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('Position undo stack', () => {
  test('survives a game longer than 1024 plies (game + search history)', () => {
    const pos = Position.fromFen(START);
    const shuffle = [
      ['g1', 'f3'],
      ['g8', 'f6'],
      ['f3', 'g1'],
      ['f6', 'g8'],
    ];
    const plies = 1600;
    for (let i = 0; i < plies; i++) {
      const [from, to] = shuffle[i % shuffle.length];
      const m = pos.findMove(from, to);
      expect(m).not.toBe(0);
      expect(pos.make(m)).toBe(true);
    }
    for (let i = 0; i < plies; i++) pos.unmake();
    expect(pos.toFen()).toBe(START);
  });
});
