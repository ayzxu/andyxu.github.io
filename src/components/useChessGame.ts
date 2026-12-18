/* useChessGame — pulls live data from the public Chess.com API for the Fun
   window's chess panel: current ratings and the final position of the most
   recent game (PGN → FEN via chess.js). Logic preserved from the original
   Fun route; only repackaged as a reusable hook. */

import { useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import {
  apiUrl,
  lastGame as checkedLastGame,
  latestArchive,
  pgn as checkedPgn,
  rating,
  type CheckedGame,
} from '../lib/chessComData';

const USERNAME = 'mozandyque';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export type ChessRatings = { bullet: number; rapid: number; blitz: number };

export type LatestGame = {
  url: string;
  opponent: string;
  result: string;
  fen: string;
  userColor: 'white' | 'black';
};

/* Derive the final board position for a checked Chess.com game. */
async function getFinalFenFromGame(lastGame: CheckedGame): Promise<string> {
  const chess = new Chess();
  let finalFen: string | undefined;

  // Strategy 1: parse the PGN the API returns directly on the game object
  if (lastGame.pgn) {
    const pgnUrl = /^https?:\/\//.test(lastGame.pgn) ? apiUrl(lastGame.pgn) : null;
    try {
      if (pgnUrl) {
        // Rare case: PGN provided as a URL (only ever fetched from the API)
        const pgnResponse = await fetch(pgnUrl);
        const pgnText = pgnResponse.ok ? checkedPgn(await pgnResponse.text()) : null;
        if (pgnText) chess.loadPgn(pgnText);
      } else if (!/^https?:\/\//.test(lastGame.pgn)) {
        chess.loadPgn(lastGame.pgn);
      }
      if (chess.history().length > 0) finalFen = chess.fen();
    } catch (e) {
      console.error('Error loading PGN:', e);
    }
  }

  // Strategy 2: fall back to an API-provided FEN (already checked)
  if (!finalFen && lastGame.fen) finalFen = lastGame.fen;

  // Final fallback: the starting position
  return finalFen ?? START_FEN;
}

/* Build a LatestGame record from a checked Chess.com game. */
async function toLatestGame(lastGame: CheckedGame): Promise<LatestGame | null> {
  const me = USERNAME.toLowerCase();
  const isWhite = lastGame.white.username.toLowerCase() === me;
  // Only a game Andy actually played
  if (!isWhite && lastGame.black.username.toLowerCase() !== me) return null;
  const opponent = isWhite
    ? lastGame.black.username
    : lastGame.white.username;
  const myResult = isWhite ? lastGame.white.result : lastGame.black.result;

  let result = 'Draw';
  if (myResult === 'win') result = 'Won';
  else if (
    ['checkmated', 'resigned', 'timeout', 'abandoned'].includes(myResult)
  )
    result = 'Lost';

  return {
    url: lastGame.url,
    opponent,
    result,
    fen: await getFinalFenFromGame(lastGame),
    userColor: isWhite ? 'white' : 'black',
  };
}

/** Shown until (or if) the live Chess.com stats load: last known ratings */
const FALLBACK_RATINGS: ChessRatings = { bullet: 1500, rapid: 1900, blitz: 1300 };

export function useChessGame() {
  const [ratings, setRatings] = useState<ChessRatings>(FALLBACK_RATINGS);
  const [latestGame, setLatestGame] = useState<LatestGame | null>(null);

  useEffect(() => {
    // Ratings
    fetch(`https://api.chess.com/pub/player/${USERNAME}/stats`)
      .then((res) => res.json())
      .then((data) => {
        setRatings({
          bullet: rating(data?.chess_bullet?.last?.rating, FALLBACK_RATINGS.bullet),
          rapid: rating(data?.chess_rapid?.last?.rating, FALLBACK_RATINGS.rapid),
          blitz: rating(data?.chess_blitz?.last?.rating, FALLBACK_RATINGS.blitz),
        });
      })
      .catch((err) => console.error('Failed to fetch chess stats:', err));

    // Most recent game — newest monthly archive, then current month as backup
    fetch(`https://api.chess.com/pub/player/${USERNAME}/games/archives`)
      .then((res) => res.json())
      .then(async (archivesData) => {
        const latestArchiveUrl = latestArchive(archivesData);
        if (!latestArchiveUrl) return;
        const game = checkedLastGame(await (await fetch(latestArchiveUrl)).json());
        if (game) setLatestGame(await toLatestGame(game));
      })
      .catch(async (err) => {
        console.error('Failed to fetch games:', err);
        const date = new Date();
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        try {
          const data = await (
            await fetch(
              `https://api.chess.com/pub/player/${USERNAME}/games/${year}/${month}`,
            )
          ).json();
          const game = checkedLastGame(data);
          if (game) setLatestGame(await toLatestGame(game));
        } catch (fallbackErr) {
          console.error('Failed to fetch games (fallback):', fallbackErr);
        }
      });
  }, []);

  const boardFen = latestGame ? latestGame.fen : START_FEN;
  return { ratings, latestGame, boardFen };
}
