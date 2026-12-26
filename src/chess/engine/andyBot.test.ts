/* Hard mode's chess: the same Andy, seeing more of it and slipping up less. */
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { chooseMove } from './andyBot';
import { calibrated, type Calibration, type HumanModel } from './human/model';
import bookJson from '../data/opening-book.json';
import profileJson from '../data/style-profile.json';
import humanJson from '../data/human-model.json';
import type { AndyProfile, OpeningBook } from './types';

const BOOK = bookJson as unknown as OpeningBook;
const PROFILE = profileJson as unknown as AndyProfile;
const MODEL = calibrated(humanJson.model as unknown as HumanModel, (humanJson as { calibration?: Calibration }).calibration);
const mulberry = (a: number) => () => {
  a = (a + 0x6d2b79f5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), a | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe('hard mode', () => {
  it('beats his usual self a good deal more often than not', () => {
    let score = 0;
    const games = 4;
    for (let g = 0; g < games; g++) {
      const r = mulberry(g * 31 + 5);
      const c = new Chess();
      const line: string[] = [];
      let ahead = 0;
      while (!c.isGameOver() && line.length < 90 && Math.abs(ahead) < 900) {
        const hard = (c.turn() === 'w') === (g % 2 === 0);
        const m = chooseMove(c.fen(), PROFILE, BOOK, MODEL, r, { nodes: hard ? 7000 : 3500, hard, history: line })!;
        line.push(m.from + m.to + (m.promotion ?? ''));
        c.move({ from: m.from, to: m.to, promotion: m.promotion });
        if (m.source !== 'book') ahead = m.evalCp * (hard ? 1 : -1);
      }
      score += ahead > 150 ? 1 : ahead < -150 ? 0 : 0.5;
    }
    console.log(`hard chess: ${score} of ${games} off his usual self`);
    expect(score).toBeGreaterThanOrEqual(2.5);
  }, 60000);
  it('plays legal moves to the end of a game, from either side, book and all', () => {
    const c = new Chess();
    const r = mulberry(9);
    const line: string[] = [];
    while (!c.isGameOver() && line.length < 50) {
      const m = chooseMove(c.fen(), PROFILE, BOOK, MODEL, r, { nodes: 2000, hard: true, history: line })!;
      line.push(m.from + m.to + (m.promotion ?? ''));
      c.move({ from: m.from, to: m.to, promotion: m.promotion });
      expect(c.fen()).toBe(m.fen);
    }
    expect(line.length).toBeGreaterThan(20);
  });
});
