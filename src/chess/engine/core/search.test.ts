import { describe, expect, test } from 'vitest';
import { Position } from './position';
import { Searcher } from './search';

describe('analyzeRoot', () => {
  test('a stalemating move glances (and replies) as a draw, not a win', () => {
    // KQ vs K: Black Ka8, White Kb6 + Qc1. Qc7 stalemates — a7/b7/b8 are
    // all covered and the king isn't in check.
    const pos = Position.fromFen('k7/8/1K6/8/8/8/8/2Q5 w - - 0 1');
    const stalemate = pos.findMove('c1', 'c7');
    expect(stalemate).not.toBe(0);
    const res = new Searcher(pos).analyzeRoot({ depth: 3, nodes: 50_000 });
    const rm = res.moves.find((m) => m.move === stalemate)!;
    expect(rm.glance).toBe(0);
    expect(rm.reply).toBe(0);
    expect(rm.deep).toBe(0);
    // and it still finds a real win
    expect(res.bestScore).toBeGreaterThan(500);
  });
});
