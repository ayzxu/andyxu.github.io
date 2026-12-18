import { describe, expect, it } from 'vitest';
import { apiUrl, checkedGame, fen, gameUrl, lastGame, latestArchive, rating, username } from './chessComData';

const GAME = {
  url: 'https://www.chess.com/game/live/123456',
  white: { username: 'mozandyque', result: 'win' },
  black: { username: 'some_one-2', result: 'resigned' },
  fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
  pgn: '1. e4 *',
};

describe('links', () => {
  it('keeps chess.com game links', () => {
    expect(gameUrl(GAME.url)).toBe(GAME.url);
    expect(gameUrl('https://chess.com/game/1')).toBe('https://chess.com/game/1');
  });

  it('drops anything that is not an https chess.com page', () => {
    expect(gameUrl('javascript:alert(1)')).toBeNull();
    expect(gameUrl('http://www.chess.com/game/1')).toBeNull();
    expect(gameUrl('https://www.chess.com.evil.example/game')).toBeNull();
    expect(gameUrl('https://evil.example/?u=https://www.chess.com')).toBeNull();
    expect(gameUrl('https://user@www.chess.com/game')).toBeNull();
    expect(gameUrl(42)).toBeNull();
  });

  it('fetches only from the API host', () => {
    expect(apiUrl('https://api.chess.com/pub/player/x/games/2026/12')).not.toBeNull();
    expect(apiUrl('https://www.chess.com/pub')).toBeNull();
    expect(apiUrl('https://example.com/pgn')).toBeNull();
    expect(latestArchive({ archives: ['https://api.chess.com/a', 'https://evil.example/b'] })).toBeNull();
    expect(latestArchive({ archives: ['https://api.chess.com/a'] })).toBe('https://api.chess.com/a');
    expect(latestArchive({ archives: 'nope' })).toBeNull();
    expect(latestArchive(null)).toBeNull();
  });
});

describe('fields', () => {
  it('keeps plain short user names only', () => {
    expect(username(' mozandyque ')).toBe('mozandyque');
    expect(username('<img src=x>')).toBeNull();
    expect(username('a'.repeat(33))).toBeNull();
    expect(username(undefined)).toBeNull();
  });

  it('keeps believable ratings and falls back otherwise', () => {
    expect(rating(1912, 1500)).toBe(1912);
    expect(rating('1912', 1500)).toBe(1500);
    expect(rating(99999, 1500)).toBe(1500);
    expect(rating(NaN, 1500)).toBe(1500);
    expect(rating(1500.5, 1400)).toBe(1400);
  });

  it('keeps valid positions only', () => {
    expect(fen(GAME.fen)).toBe(GAME.fen);
    expect(fen('not a fen')).toBeNull();
    expect(fen('8/8/8/8/8/8/8/8 w - - 0 1')).toBeNull(); // no kings
  });
});

describe('games', () => {
  it('passes a well-formed game through', () => {
    expect(checkedGame(GAME)).toEqual(GAME);
    expect(lastGame({ games: [{}, GAME] })).toEqual(GAME);
  });

  it('rejects a game with a bad link or missing side', () => {
    expect(checkedGame({ ...GAME, url: 'javascript:alert(1)' })).toBeNull();
    expect(checkedGame({ ...GAME, black: undefined })).toBeNull();
    expect(checkedGame({ ...GAME, white: { username: 'x', result: 5 } })).toBeNull();
    expect(lastGame({ games: [] })).toBeNull();
    expect(lastGame({ games: 'x' })).toBeNull();
  });

  it('drops a bad position or oversized PGN but keeps the game', () => {
    const g = checkedGame({ ...GAME, fen: 'garbage', pgn: 'x'.repeat(300_000) });
    expect(g?.fen).toBeUndefined();
    expect(g?.pgn).toBeUndefined();
    expect(g?.url).toBe(GAME.url);
  });
});
