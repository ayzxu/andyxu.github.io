/* Chess between two people (chessNet.ts, together.ts): whole games between
   two pages, each with modules of its own, and a pretend match room between
   them that takes its time. */

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Seat } from '../duelProtocol';
import { anything } from './anything';
import { Hall, lineTo } from './matchRoom';
import { mulberry } from './seeded';

/** Two pages, each with modules of its own (loaded the once: a new game starts afresh) */
const load = async () => {
  vi.resetModules();
  return Promise.all([import('../chessNet'), import('../together')]);
};
const loaded: Awaited<ReturnType<typeof load>>[] = [];
beforeAll(async () => void loaded.push(await load(), await load()));

function page(room: Hall, i: number) {
  const [C, T] = loaded[i];
  C.chessWires.now = () => room.t;
  C.chessWires.every = () => () => {};
  const outs: string[] = [];
  const together = T.makeTogether(C.chessTogether, {
    options: lineTo(room),
    later: (f, s) => room.after(s, f),
    over: (won) => outs.push(won ? 'won' : 'lost'),
    on: () => outs.push('on'),
    out: () => outs.push('out'),
  });
  const d = C.chessDuel;
  return { C, d, together, outs, fen: () => d.game.fen(), left: () => [C.clockOf(0), C.clockOf(1)] as const };
}
type Page = ReturnType<typeof page>;

const CODE = 'ABCDEF';
/** Two of them, sat down to a game (`code` decides who's White) */
function table(lag = [0.06, 0.09], code = CODE) {
  const room = new Hall([...lag, 0.06, 0.06]);
  const pages = [page(room, 0), page(room, 1)];
  pages.forEach((p, i) => p.together.sit(code, i as Seat, 2, ['Teal', 'Amber']));
  const run = (s: number) => {
    for (let t = 0; t < s; t += 0.05) {
      room.tick(0.05);
      for (const p of pages) p.C.chessTick();
    }
  };
  run(1);
  const white = () => pages.find((p) => p.d.colour === 'white')!;
  const black = () => pages.find((p) => p.d.colour === 'black')!;
  /** the moves, one side then the other, each a moment after the last */
  const play = (line: string, think = 1) => {
    for (const m of line.split(' ')) {
      const p = pages.find((x) => x.C.yourMove())!;
      run(think);
      expect(p.C.playMove(m.slice(0, 2), m.slice(2, 4), m[4] as 'q' | undefined), m).toBe(true);
      // (and it's got there)
      for (let i = 0; i < 40 && pages[0].d.codes.length !== pages[1].d.codes.length; i++) run(0.05);
    }
  };
  const same = () => {
    expect(pages[0].fen()).toBe(pages[1].fen());
    expect(pages[0].d.codes).toEqual(pages[1].d.codes);
  };
  return { room, pages, run, white, black, play, same };
}

const FOOLS = 'f2f3 e7e5 g2g4 d8h4';

// (up from the table, and out of the match, before the next)
afterEach(() => loaded.forEach(([C]) => C.leaveChess()));

describe('chess between two people', () => {
  it('sits them opposite each other, one of each colour, and knows each by name', () => {
    const { pages } = table();
    const [a, b] = pages.map((p) => p.d);
    expect([a.on, b.on]).toEqual([true, true]);
    expect([a.side, b.side]).toEqual([1, -1]);
    expect(new Set([a.colour, b.colour])).toEqual(new Set(['white', 'black']));
    expect([a.name, b.name]).toEqual(['Amber', 'Teal']);
    // and it isn't always the first in line who's White
    const firsts = new Set<string>();
    for (const code of ['ABCDEF', 'ABCDEG', 'ABCDEH', 'QRSTUV']) firsts.add(table(undefined, code).pages[0].d.colour);
    expect(firsts.size).toBe(2);
  });

  it('plays a game to mate, the same on both, and only the side to move moves', () => {
    const { pages, white, black, play, same, run, room } = table();
    expect(black().C.playMove('e7', 'e5')).toBe(false);
    expect(white().C.playMove('e2', 'e5')).toBe(false);
    play('f2f3 e7e5');
    same();
    expect(black().C.playMove('d7', 'd5')).toBe(false);
    play('g2g4 d8h4');
    same();
    expect(white().d.over).toEqual({ won: false, why: 'mate' });
    expect(black().d.over).toEqual({ won: true, why: 'mate' });
    // and the campus is told how it went, once it's been taken in
    run(8);
    expect(white().outs).toEqual(['lost']);
    expect(black().outs).toEqual(['won']);
    expect(room.said).toBeLessThan(40);
    expect(pages.every((p) => p.d.on)).toBe(true);
  });

  it('castles, takes in passing and promotes, on both boards alike', () => {
    const { play, same, pages } = table();
    play('e2e4 g8f6 e4e5 d7d5 e5d6 f6d5 d6c7 d5b6 g1f3 a7a6 f1c4 a6a5 e1g1 a5a4 c7b8n', 0.2);
    same();
    expect(pages[0].fen()).toBe('rNbqkb1r/1p2pppp/1n6/8/p1B5/5N2/PPPP1PPP/RNBQ1RK1 b kq - 0 8');
  });

  it('plays hundreds of moves at random between slow lines, the boards never apart', () => {
    const r = mulberry(5);
    for (const lag of [[0.05, 0.05], [0.4, 0.12]]) {
      const { pages, run, same } = table(lag);
      for (let i = 0; i < 240; i++) {
        run(0.6);
        if (pages[0].d.over) break;
        same();
        const p = pages.find((x) => x.C.yourMove())!;
        const all = p.d.game.moves({ verbose: true });
        const m = all[Math.floor(r() * all.length)];
        expect(p.C.playMove(m.from, m.to, m.promotion as 'q')).toBe(true);
      }
      run(1);
      same();
      expect(pages[0].d.codes.length).toBeGreaterThan(60);
      expect(!!pages[0].d.over).toBe(!!pages[1].d.over);
    }
  });

  it('runs the clock of whoever’s to move, and no time’s lost on the way', () => {
    const { white, black, play, run } = table([0.5, 0.5]);
    // (you've a moment to settle before the first)
    run(4);
    expect(white().left()[0]).toBe(600);
    play('e2e4 e7e5', 10);
    run(20);
    // White's been thinking for 20 s, on both pages
    const [w, b] = [white().left(), black().left()];
    expect(w[0]).toBeLessThan(581);
    expect(w[0]).toBeGreaterThan(570);
    expect(Math.abs(w[0] - b[1])).toBeLessThan(0.7);
    expect(Math.abs(w[1] - b[0])).toBeLessThan(0.7);
    // Black's stands still meanwhile
    const before = black().left()[0];
    run(5);
    expect(black().left()[0]).toBe(before);
    // half a second each way: taken off neither
    const had = white().left()[0];
    play('g1f3', 0);
    run(2);
    expect(had - white().left()[0]).toBeLessThan(0.1);
    expect(Math.abs(white().left()[1] - black().left()[0])).toBeLessThan(0.7);
  });

  it('is lost on time, and drawn if there’s nothing left to mate with', () => {
    const one = table();
    one.play('e2e4 e7e5');
    one.run(640);
    expect(one.white().d.over).toEqual({ won: false, why: 'time' });
    expect(one.black().d.over).toEqual({ won: true, why: 'time' });
    const two = table();
    two.play('e2e4 e7e5');
    // (Black's down to a king, on both)
    for (const p of two.pages) p.d.game.load('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
    two.run(640);
    expect(two.white().d.over).toEqual({ won: null, why: 'timeDraw' });
    expect(two.black().d.over).toEqual({ won: null, why: 'timeDraw' });
  });

  it('a page that’s stopped loses on time without having to say so', () => {
    const { room, white, black, play } = table();
    play('e2e4 e7e5');
    // (White's page is there, but asleep)
    for (let t = 0; t < 640; t += 0.05) {
      room.tick(0.05);
      black().C.chessTick();
    }
    expect(black().d.over).toEqual({ won: true, why: 'time' });
    white().C.chessTick();
    expect(white().d.over?.won).toBe(false);
  });

  it('a draw: offered, turned down, offered again after a move, and agreed', () => {
    const { white, black, play, run } = table();
    expect(white().C.canOffer()).toBe(false);
    play('e2e4 e7e5');
    white().C.offerDraw();
    run(0.5);
    expect([white().d.offer, black().d.offer]).toEqual(['you', 'them']);
    black().C.answerDraw(false);
    run(0.5);
    expect([white().d.offer, black().d.offer]).toEqual([null, null]);
    // (not asked again and again)
    expect(white().C.canOffer()).toBe(false);
    run(10);
    expect(black().d.offer).toBe(null);
    play('g1f3');
    white().C.offerDraw();
    run(0.5);
    // playing on's a no
    play('b8c6');
    expect([white().d.offer, black().d.offer]).toEqual([null, null]);
    black().C.offerDraw();
    run(0.5);
    white().C.answerDraw(true);
    run(0.5);
    expect(white().d.over).toEqual({ won: null, why: 'agreed' });
    expect(black().d.over).toEqual({ won: null, why: 'agreed' });
  });

  it('given up, and another: the colours change ends, and the campus knows it’s on again', () => {
    const { pages, white, black, play, run, same } = table();
    play('e2e4 e7e5');
    const was = white();
    white().C.resignChess();
    run(8);
    expect(white().d.over).toEqual({ won: false, why: 'resigned' });
    expect(black().d.over).toEqual({ won: true, why: 'resigned' });
    pages[0].together.again();
    run(0.5);
    expect(pages[1].together.link.wanted).toBe(true);
    pages[1].together.again();
    run(0.5);
    expect(pages.map((p) => p.d.over)).toEqual([null, null]);
    expect(was.d.colour).toBe('black');
    expect(pages.map((p) => p.outs[p.outs.length - 1])).toEqual(['on', 'on']);
    play(FOOLS);
    same();
    expect(was.d.over).toEqual({ won: true, why: 'mate' });
  });

  it('winner stays on: straight from that one into the next, against somebody else', () => {
    const { room, pages, white, black, play, run, same } = table();
    play(FOOLS);
    run(8);
    const winner = black();
    expect([white().outs, winner.outs]).toEqual([['lost'], ['won']]);
    // (the campus's room sends them off to another: here, with the same two)
    Object.assign(room, { socks: [null, null, null, null], tokens: ['', '', '', ''], game: 0 });
    pages.forEach((p, i) => p.together.sit('QRSTUV', i as Seat, 2, ['Teal', 'Green']));
    expect(pages.map((p) => p.d.on)).toEqual([false, false]);
    run(1);
    expect(pages.map((p) => [p.d.on, p.d.over, p.d.codes.length, p.d.dropped])).toEqual([[true, null, 0, false], [true, null, 0, false]]);
    expect(pages[0].d.name).toBe('Green');
    // (they never left the line)
    expect(pages.flatMap((p) => p.outs)).not.toContain('out');
    play(FOOLS);
    same();
  });

  it('getting up in the middle of it gives it up, at once', () => {
    const { white, black, play, run } = table();
    play('e2e4 e7e5');
    const [w, b] = [white(), black()];
    w.C.leaveChess();
    run(0.5);
    expect(w.d.on).toBe(false);
    expect(w.d.dropped).toBe(false);
    expect(w.outs).toEqual(['out']);
    expect(b.d.over).toEqual({ won: true, why: 'resigned' });
    expect(b.d.gone).not.toBe(null);
  });

  it('cut off in the middle and back: carries on from where it was, moves made meanwhile and all', () => {
    const { room, pages, white, black, play, run, same } = table();
    play('e2e4 e7e5');
    const w = white();
    const seat = pages.indexOf(w);
    room.cut(seat);
    // (a move made while there's nobody to tell)
    expect(w.C.playMove('g1', 'f3')).toBe(true);
    run(0.2);
    expect(black().d.gone).not.toBe(null);
    expect(black().d.codes.length).toBe(2);
    run(3);
    expect(black().d.gone).toBe(null);
    same();
    expect(black().d.codes.length).toBe(3);
    play('b8c6 f1b5');
    same();
  });

  it('cut off for good: the game’s the other’s, after a while; and one who never comes is no game', () => {
    const { room, pages, white, black, play, run } = table();
    play('e2e4 e7e5');
    const w = white();
    room.shut.add(pages.indexOf(w));
    room.cut(pages.indexOf(w));
    run(40);
    expect(black().d.over).toBe(null);
    // (and whoever's connection it was knows that's why)
    expect(w.d.on).toBe(false);
    expect(w.d.dropped).toBe(true);
    expect(w.outs).toEqual(['out']);
    run(25);
    expect(pages.find((p) => p !== w)!.d.over).toEqual({ won: true, why: 'gone' });
    const hall = new Hall([0.06, 0.06, 0.06, 0.06]);
    const alone = page(hall, 0);
    alone.together.sit(CODE, 0, 2, ['Teal', 'Amber']);
    for (let t = 0; t < 80; t += 0.05) {
      hall.tick(0.05);
      alone.C.chessTick();
    }
    expect(alone.d.over).toEqual({ won: true, why: 'absent' });
  });

  it('a move that’s lost on the way is said again', () => {
    const { room, pages, white, black, play, run, same } = table();
    play('e2e4 e7e5');
    const w = white();
    const s = room.socks[pages.indexOf(w)]!;
    const { send } = s;
    s.send = () => {};
    w.C.playMove('g1', 'f3');
    s.send = send;
    run(1);
    expect(black().d.codes.length).toBe(2);
    run(5);
    same();
    expect(black().d.codes.length).toBe(3);
  });

  it('takes only what the rules allow from the other page, whatever it says', () => {
    const { pages, white, black, play } = table();
    play('e2e4 e7e5');
    const b: Page = black();
    const pack = b.C.packMove;
    const hear = (d: number[]) => b.C.chessTogether.hear(d, 0, 0.05);
    const fen = b.fen();
    // White to move: not a move of Black's, nor one there isn't, nor two at once
    hear([0, 3, 590, 0, -1, -1, pack('d7', 'd5')]);
    hear([0, 3, 590, 0, -1, -1, pack('e1', 'e8')]);
    hear([0, 4, 590, 0, -1, -1, pack('g1', 'f3'), pack('b8', 'c6')]);
    hear([0, 3, 590, 0, -1, -1, 99999]);
    hear([0, 3, 590, 0, -1, -1, 1.5]);
    expect(b.fen()).toBe(fen);
    // no agreeing to a draw that wasn't offered, nor saying I've run out or was away
    for (const word of [3, 4, 5]) hear([0, 2, 590, word, -1, -1]);
    expect(b.d.over).toBe(null);
    // nor more time than they had, nor a draw offered from some way off
    hear([0, 2, 1e6, 0, 500, -1]);
    expect(b.left()[1]).toBeLessThanOrEqual(600);
    expect(b.d.offer).toBe(null);
    const r = mulberry(8);
    for (let i = 0; i < 4000; i++) hear(anything(r, [0, 1, 0]));
    for (let i = 0; i < 4000; i++) hear([0, ...anything(r, [1, 2, 3, 4])]);
    expect(b.d.codes.length).toBeLessThan(5);
    expect(Number.isFinite(b.left()[0] + b.left()[1])).toBe(true);
    expect(pages.length + white().d.codes.length).toBeGreaterThan(2);
  });

  it('packs a move into a number and back', () => {
    const { C } = page(new Hall([0, 0, 0, 0]), 0);
    for (const [f, t, p] of [['a8', 'h1', undefined], ['h1', 'a8', 'q'], ['e2', 'e4', undefined], ['b7', 'a8', 'n']] as const)
      expect(C.unpackMove(C.packMove(f, t, p))).toEqual({ from: f, to: t, promotion: p });
    for (const bad of [-1, 5 * 4096, 0.5, NaN, Infinity]) expect(C.unpackMove(bad)).toBe(null);
    expect([600, 599.2, 61, 9.94, 0.04, -3].map(C.clockText)).toEqual(['10:00', '10:00', '1:01', '0:09.9', '0:00.0', '0:00.0']);
  });
});
