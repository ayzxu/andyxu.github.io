/* chessRules — what the game on the table comes to in words and sounds,
   whoever it's against (TableChess.tsx, TableMatch.tsx). */

import type { Chess, Move } from 'chess.js';
import type { ChessSound } from '../../lib/sounds';

/** The clip for a move just played (as Andy Chess picks it): `g` already has the move */
export function soundFor(move: Move, g: Chess, byUser: boolean): ChessSound {
  if (g.isGameOver()) return 'game-end';
  if (g.inCheck()) return 'move-check';
  if (move.promotion) return 'promote';
  if (move.flags.includes('k') || move.flags.includes('q')) return 'castle';
  if (move.flags.includes('c') || move.flags.includes('e')) return 'capture';
  return byUser ? 'move-self' : 'move-opponent';
}

export const PROMOTE: { piece: 'q' | 'r' | 'b' | 'n'; label: string }[] = [
  { piece: 'q', label: 'Queen' },
  { piece: 'r', label: 'Rook' },
  { piece: 'b', label: 'Bishop' },
  { piece: 'n', label: 'Knight' },
];

/** The last three moves each, numbered */
export function lastMoves(history: string[]): string {
  const rows: string[] = [];
  for (let i = Math.max(0, Math.floor((history.length - 1) / 2) - 2) * 2; i < history.length; i += 2) rows.push(`${i / 2 + 1}. ${history[i]}${history[i + 1] ? ` ${history[i + 1]}` : ''}`);
  return rows.join('  ');
}
