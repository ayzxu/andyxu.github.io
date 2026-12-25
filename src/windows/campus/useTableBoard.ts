/* useTableBoard — playing on the table's own board (ChessTable.tsx hands
   over the squares you click): a piece picked up, where it can go marked,
   and where it's put down. A pawn that's got to the end waits to be told
   what it's to be. Whoever it's against. */

import { useCallback, useEffect, useState } from 'react';
import type { Chess, Square } from 'chess.js';
import { chessLive, markChess } from '../../lib/chessLive';

type Piece = 'q' | 'r' | 'b' | 'n';
export function useTableBoard(g: Chess, fen: string, colour: 'white' | 'black', yours: boolean, play: (from: Square, to: Square, promotion?: Piece) => void) {
  const [selected, setSelected] = useState<Square | null>(null);
  const [promoting, setPromoting] = useState<{ from: Square; to: Square } | null>(null);
  const clear = useCallback(() => {
    setSelected(null);
    setPromoting(null);
  }, []);

  // a square of the table's board, clicked: pick a piece up, or put it down
  const pick = useCallback(
    (name: string) => {
      const sq = name as Square;
      if (!yours || promoting) return;
      const here = g.get(sq);
      const own = !!here && (here.color === 'w' ? 'white' : 'black') === colour;
      if (selected) {
        const moves = g.moves({ square: selected, verbose: true }).filter((m) => m.to === sq);
        if (moves.length) {
          if (moves.some((m) => m.promotion)) setPromoting({ from: selected, to: sq });
          else {
            clear();
            play(selected, sq);
          }
          return;
        }
      }
      setSelected(own && sq !== selected ? sq : null);
    },
    [yours, promoting, selected, g, colour, play, clear],
  );
  useEffect(() => {
    chessLive.pick = pick;
    return () => {
      chessLive.pick = null;
    };
  }, [pick]);
  // what's marked on the board: the piece in hand, and where it can go
  useEffect(() => {
    markChess({
      selected,
      targets: selected ? g.moves({ square: selected, verbose: true }).map((m) => ({ square: m.to, capture: m.flags.includes('c') || m.flags.includes('e') })) : [],
    });
    return () => markChess({ selected: null, targets: [] });
  }, [selected, fen, g]);

  const promote = (piece: Piece) => {
    if (!promoting) return;
    clear();
    play(promoting.from, promoting.to, piece);
  };
  return { promoting, promote, clear };
}
