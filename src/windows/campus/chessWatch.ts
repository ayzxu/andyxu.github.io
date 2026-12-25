/* chessWatch — a game at the stone table, for whoever's stood by it. While
   two of you are playing, the page in the first seat tells the campus's room
   how the board stands after every move (onlineProtocol.ts, isBoard);
   everyone else's table shows that. */

import { chessDuel, subscribeChessDuel } from './chessNet';
import { boardOf } from './chessPlay';
import { campusRoom } from './gotNext';

subscribeChessDuel(() => {
  const { on, side, game, colour } = chessDuel;
  campusRoom?.board(on && side === 1 ? `${game.fen().split(' ').slice(0, 2).join(' ')} ${colour === 'white' ? 1 : 0}` : '');
});

let read = '';
let was: { fen: string; white: boolean } | null = null;
/** What's on the board, if anybody else is playing on it; and whether White's in the first seat */
export function theirGame(): { fen: string; white: boolean } | null {
  for (const p of campusRoom?.peers.values() ?? []) {
    if (!p.board) continue;
    if (p.board !== read) {
      read = p.board;
      const [rows, turn, white] = read.split(' ');
      was = boardOf(rows) ? { fen: `${rows} ${turn} - - 0 1`, white: white === '1' } : null;
    }
    return was;
  }
  return null;
}
