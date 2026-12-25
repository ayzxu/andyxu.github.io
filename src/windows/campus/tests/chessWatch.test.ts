/* A game at the chess table, for whoever's stood by it (chessWatch.ts):
   what the page in the first seat tells the campus, and what everyone else
   has on the table. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Net } from '../together';

class Socket {
  static last: Socket;
  readyState = 1;
  sent: string[] = [];
  onopen = null;
  onclose = null;
  onerror = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor() {
    Socket.last = this;
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {}
}
async function page() {
  vi.resetModules();
  vi.stubEnv('VITE_CAMPUS_ONLINE_URL', 'https://room.example');
  vi.stubGlobal('WebSocket', Socket);
  const [W, C, N] = await Promise.all([import('../chessWatch'), import('../chessNet'), import('../gotNext')]);
  C.chessWires.every = () => () => {};
  N.campusRoom!.start();
  const hear = (m: unknown) => Socket.last.onmessage!({ data: JSON.stringify(m) });
  hear({ t: 'hi', id: 7, look: 5, peers: [[9, 1, null, null, 0], [11, 2, null, null, 0]] });
  const boards = () => Socket.last.sent.map((x) => JSON.parse(x) as { b?: string }).flatMap((m) => (m.b === undefined ? [] : [m.b]));
  return { W, C, N, hear, boards };
}
const net = (me: 0 | 2, seed: number): Net => ({ who: me ? ['them', 'cpu', 'you', 'cpu'] : ['you', 'cpu', 'them', 'cpu'], me, host: 0, runs: !me, lag: 0.1, trip: () => 0.1, names: ['Teal', '', 'Amber', ''], seed, say: () => {} });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('a game at the chess table, stood by it', () => {
  it('is told to the campus by the page in the first seat, move by move, till it’s done with', async () => {
    const p = await page();
    p.C.chessTogether.start(net(0, 0), 0);
    expect(p.C.chessDuel.colour).toBe('white');
    p.C.playMove('e2', 'e4');
    p.C.chessTogether.hear([0, 2, 600, 0, -1, -1, p.C.packMove('e7', 'e5')], 2, 0.05);
    p.C.leaveChess();
    expect(p.boards()).toEqual([
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w 1',
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b 1',
      'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w 1',
      '',
    ]);
  });

  it('is only told the once: the page in the other seat says nothing', async () => {
    const p = await page();
    p.C.chessTogether.start(net(2, 1), 0);
    expect([p.C.chessDuel.colour, p.C.chessDuel.side]).toEqual(['white', -1]);
    p.C.playMove('e2', 'e4');
    p.C.leaveChess();
    expect(p.boards()).toEqual([]);
  });

  it('is on everyone else’s table, the right way round; and nobody’s when they’ve done, or gone', async () => {
    const p = await page();
    expect(p.W.theirGame()).toBeNull();
    p.hear({ t: 'b', id: 9, b: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b 0' });
    expect(p.W.theirGame()).toEqual({ fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1', white: false });
    p.hear({ t: 'b', id: 9, b: '' });
    expect(p.W.theirGame()).toBeNull();
    // (a board of the wrong shape is no board)
    p.hear({ t: 'b', id: 11, b: '8/8/8/8/8/8/8/ppp w 1' });
    expect(p.W.theirGame()).toBeNull();
    p.hear({ t: 'b', id: 11, b: '4k3/8/8/8/8/8/8/4K3 w 1' });
    expect(p.W.theirGame()?.white).toBe(true);
    p.hear({ t: 'bye', id: 11 });
    expect(p.W.theirGame()).toBeNull();
  });
});
