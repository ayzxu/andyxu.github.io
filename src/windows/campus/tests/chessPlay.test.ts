/* The game on the chess table: each new position worked back to the move
   that made it, and the move played out in time. */

import { beforeEach, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { chessLive, publishChess, START_POSITION, type ChessState } from '../../../lib/chessLive';
import {
  CAPTURES,
  KNOCK,
  SEAT_FOV,
  PIECE_SCALE,
  PIECE_TOP,
  SQUARE,
  attackerAt,
  shardAt,
  shardCount,
  victimAt,
  TOP,
  boardOf,
  hopAt,
  kingTilt,
  knockedAt,
  resetTable,
  seatView,
  squareAt,
  squareIndex,
  squareName,
  squareUnder,
  stepTable,
  tableMove,
  tablePlay,
  takenOf,
  timelineOf,
  tippedKing,
  trayAt,
} from '../chessPlay';
import { CHESS_TOP } from '../world';

const DT = 1 / 60;
const quiet: ChessState = { check: false, over: null, mood: 'idle', sound: null };
/** the move's still in the air: not yet on its square */
const inAir = () => {
  const a = tablePlay.anim;
  return !!a && !a.sounded;
};
let frame = 0;
const step = (sounds?: string[]) => stepTable(++frame, DT, false, (s) => sounds?.push(s));
/** Play SAN moves from the start; the positions before and after the last */
function after(...sans: string[]) {
  const g = new Chess();
  let prev = g.fen();
  for (const s of sans) {
    prev = g.fen();
    g.move(s);
  }
  return { prev, next: g.fen(), g };
}

beforeEach(() => {
  publishChess(START_POSITION, 'white', quiet);
  resetTable();
});

describe('the move between two positions', () => {
  it('is a piece from one square to another', () => {
    const { prev, next } = after('e4');
    expect(tableMove(prev, next)).toEqual({ white: true, hops: [{ piece: 'P', from: squareIndex('e2'), to: squareIndex('e4') }], captured: null, promote: null });
    const b = after('e4', 'Nf6');
    expect(tableMove(b.prev, b.next)).toEqual({ white: false, hops: [{ piece: 'n', from: squareIndex('g8'), to: squareIndex('f6') }], captured: null, promote: null });
  });

  it('with what it took: where the taker lands, or beside it, en passant', () => {
    const x = after('e4', 'd5', 'exd5');
    expect(tableMove(x.prev, x.next)).toMatchObject({ hops: [{ piece: 'P', from: squareIndex('e4'), to: squareIndex('d5') }], captured: { piece: 'p', at: squareIndex('d5') } });
    const ep = after('e4', 'a6', 'e5', 'd5', 'exd6');
    expect(tableMove(ep.prev, ep.next)).toMatchObject({ hops: [{ piece: 'P', from: squareIndex('e5'), to: squareIndex('d6') }], captured: { piece: 'p', at: squareIndex('d5') } });
  });

  it('castling is the king, then the rook round it: either side, either colour', () => {
    const k = after('e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Bc5', 'O-O');
    expect(tableMove(k.prev, k.next)!.hops).toEqual([
      { piece: 'K', from: squareIndex('e1'), to: squareIndex('g1') },
      { piece: 'R', from: squareIndex('h1'), to: squareIndex('f1') },
    ]);
    const q = after('d4', 'd5', 'Nc3', 'Nc6', 'Bf4', 'Bf5', 'Qd2', 'Qd7', 'O-O-O', 'O-O-O');
    expect(tableMove(q.prev, q.next)!.hops).toEqual([
      { piece: 'k', from: squareIndex('e8'), to: squareIndex('c8') },
      { piece: 'r', from: squareIndex('a8'), to: squareIndex('d8') },
    ]);
  });

  it('a pawn that gets there becomes what it was promoted to, taking or not', () => {
    const g = new Chess('8/P6k/8/8/8/8/7K/1n6 w - - 0 1');
    const prev = g.fen();
    g.move({ from: 'a7', to: 'a8', promotion: 'n' });
    expect(tableMove(prev, g.fen())).toMatchObject({ hops: [{ piece: 'P', to: squareIndex('a8') }], promote: 'N', captured: null });
    const h = new Chess('1r5k/P7/8/8/8/8/7K/8 w - - 0 1');
    const p2 = h.fen();
    h.move({ from: 'a7', to: 'b8', promotion: 'q' });
    expect(tableMove(p2, h.fen())).toMatchObject({ promote: 'Q', captured: { piece: 'r', at: squareIndex('b8') } });
  });

  it('is nothing for anything that is not one move: a new game, a jump, the same side twice, rubbish', () => {
    const two = after('e4', 'e5');
    expect(tableMove(START_POSITION, two.next)).toBeNull();
    expect(tableMove(two.next, START_POSITION)).toBeNull();
    expect(tableMove(START_POSITION, START_POSITION)).toBeNull();
    expect(tableMove('nonsense', START_POSITION)).toBeNull();
    expect(tableMove(START_POSITION, 'rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1')).toBeNull();
    expect(boardOf('8/8/8/8/8/8/8')).toBeNull();
  });

  it('agrees with a whole game, move for move', () => {
    const g = new Chess();
    const line = ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3', 'e5', 'Nb3', 'Be6', 'f3', 'Be7', 'Qd2', 'O-O', 'O-O-O', 'Nbd7', 'g4', 'b5', 'g5', 'b4', 'Ne2', 'Ne8', 'f4', 'a5', 'f5', 'a4', 'fxe6', 'axb3', 'exd7', 'bxa2'];
    for (const san of line) {
      const prev = g.fen();
      const mv = g.move(san);
      const m = tableMove(prev, g.fen())!;
      expect(m, san).not.toBeNull();
      expect(squareName(m.hops[0].from), san).toBe(mv.from);
      expect(squareName(m.hops[0].to), san).toBe(mv.to);
      expect(!!m.captured, san).toBe(!!mv.captured);
      expect(m.hops.length, san).toBe(mv.flags.includes('k') || mv.flags.includes('q') ? 2 : 1);
    }
  });
});

describe('the board on the table', () => {
  it('has your colour on your side, and a click finds the square it is over', () => {
    // you sit at +z: white's first rank there as white, black's as black
    expect(squareAt(squareIndex('e1'), true).z).toBeGreaterThan(0.2);
    expect(squareAt(squareIndex('e8'), false).z).toBeGreaterThan(0.2);
    // a is on your left as white (the table's −x), on your right as black
    expect(squareAt(squareIndex('a1'), true).x).toBeLessThan(-0.2);
    expect(squareAt(squareIndex('a1'), false).x).toBeGreaterThan(0.2);
    for (const white of [true, false]) {
      for (let i = 0; i < 64; i++) {
        const at = squareAt(i, white);
        expect(squareUnder(at.x, at.z, white)).toBe(i);
        expect(squareUnder(at.x + SQUARE * 0.4, at.z - SQUARE * 0.4, white)).toBe(i);
      }
      expect(squareUnder(SQUARE * 4.2, 0, white)).toBe(-1);
    }
  });

  it('lays what has been taken beside the board, on the table, each in a place of its own', () => {
    const g = new Chess('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    const taken = takenOf(boardOf(g.fen())!);
    expect(taken).toMatchObject({ p: 8, P: 8, q: 1, Q: 1, r: 2, n: 2, b: 2 });
    const spots: string[] = [];
    for (const piece of Object.keys(taken)) {
      for (let n = 0; n < taken[piece]; n++) {
        const s = trayAt(piece, n);
        // off the board (and its border), on the stone
        expect(Math.abs(s.x)).toBeGreaterThan(SQUARE * 4 * (256 / 224) + 0.02);
        expect(Math.hypot(s.x, s.z)).toBeLessThan(CHESS_TOP - 0.03);
        expect(s.y).toBe(TOP);
        spots.push(`${s.x.toFixed(3)},${s.z.toFixed(3)}`);
      }
    }
    expect(new Set(spots).size).toBe(spots.length);
    // white's down one side, black's down the other
    expect(Math.sign(trayAt('P', 0).x)).toBe(-Math.sign(trayAt('p', 0).x));
  });
});

describe('a move, in time', () => {
  it('is taken hold of where it stands, carried over the others, and set down on its square at the contact', () => {
    const { prev, next } = after('Nf3');
    const tl = timelineOf(tableMove(prev, next)!, true);
    const from = squareAt(squareIndex('g1'), true);
    const to = squareAt(squareIndex('f3'), true);
    expect(hopAt(tl, 0, 0)).toEqual(from);
    expect(hopAt(tl, 0, tl.grips[0].grasp)).toEqual(from);
    expect(hopAt(tl, 0, tl.contact)).toEqual(to);
    expect(hopAt(tl, 0, tl.end)).toEqual(to);
    // over a pawn's head on the way
    let high = 0;
    let jump = 0;
    let was = hopAt(tl, 0, 0);
    for (let t = 0; t <= tl.end; t += DT) {
      const p = hopAt(tl, 0, t);
      high = Math.max(high, p.y - TOP);
      jump = Math.max(jump, Math.hypot(p.x - was.x, p.y - was.y, p.z - was.z));
      was = { ...p };
    }
    expect(high).toBeGreaterThan(PIECE_TOP.p * PIECE_SCALE + 0.01);
    // (nothing snaps: a frame's worth of a brisk carry)
    expect(jump).toBeLessThan(0.03);
    // (it answers the click at once, and is down inside half a second)
    expect(tl.grips[0].grasp).toBeLessThan(0.06);
    expect(tl.contact).toBeGreaterThan(0.25);
    expect(tl.contact).toBeLessThan(0.5);
  });

  it('castling: the king down, then the rook over it', () => {
    const { prev, next } = after('e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Bc5', 'O-O');
    const tl = timelineOf(tableMove(prev, next)!, true);
    expect(tl.grips[1].grasp).toBeGreaterThan(tl.grips[0].land);
    const rook = squareAt(squareIndex('h1'), true);
    // the rook hasn't moved till the king's down
    expect(hopAt(tl, 1, tl.grips[0].land)).toEqual(rook);
    expect(hopAt(tl, 1, tl.grips[1].land)).toEqual(squareAt(squareIndex('f1'), true));
    expect(tl.end).toBeLessThan(1.2);
  });

  it('what is taken leaves its square as the taker lands, and comes to rest in its place beside the board', () => {
    const { prev, next } = after('e4', 'd5', 'exd5');
    const tl = timelineOf(tableMove(prev, next)!, true);
    expect(knockedAt(tl, tl.contact - DT, 0)).toBeNull();
    const first = knockedAt(tl, tl.contact, 0)!;
    const at = squareAt(squareIndex('d5'), true);
    expect(Math.hypot(first.x - at.x, first.z - at.z)).toBeLessThan(1e-9);
    const mid = knockedAt(tl, tl.contact + KNOCK * 0.4, 0)!;
    expect(mid.y).toBeGreaterThan(TOP + 0.08);
    expect(mid.roll).toBeGreaterThan(1);
    const end = knockedAt(tl, tl.contact + KNOCK, 0)!;
    const tray = trayAt('p', 0);
    expect(Math.hypot(end.x - tray.x, end.z - tray.z)).toBeLessThan(1e-9);
    expect(end.roll).toBe(0);
    expect(end.y).toBeCloseTo(TOP, 9);
    expect(tl.end).toBeGreaterThanOrEqual(tl.contact + KNOCK);
  });
});

describe('the table, frame by frame', () => {
  it('plays a new position out as its move, sounds it as the piece lands, then stands as the new position', () => {
    const { next } = after('e4');
    const sounds: string[] = [];
    publishChess(next, 'white', { ...quiet, sound: 'move-self' });
    step(sounds);
    expect(tablePlay.anim).not.toBeNull();
    expect(tablePlay.mover).toBe('user');
    // (still set out from the position before: the pawn's in the air, not on e4)
    expect(tablePlay.base).toBe(START_POSITION);
    const contact = tablePlay.anim!.contact;
    let landedAt = -1;
    let frames = 0;
    while (tablePlay.anim && frames++ < 300) {
      const t = tablePlay.anim.t;
      step(sounds);
      if (sounds.length && landedAt < 0) landedAt = t + DT;
    }
    expect(sounds).toEqual(['move-self']);
    // on the frame it lands: within one of the contact
    expect(Math.abs(landedAt - contact)).toBeLessThan(DT * 1.01);
    expect(tablePlay.base).toBe(next);
    expect(tablePlay.last).toEqual([squareIndex('e2'), squareIndex('e4')]);
    expect(tablePlay.mover).toBeNull();
  });

  it('a reply is whoever you are playing; a move arriving mid-air puts the one before straight down', () => {
    const a = after('e4');
    const b = after('e4', 'e5');
    const sounds: string[] = [];
    publishChess(a.next, 'white', { ...quiet, sound: 'move-self' });
    step(sounds);
    for (let k = 0; k < 10; k++) step(sounds);
    expect(sounds).toEqual([]);
    publishChess(b.next, 'white', { ...quiet, sound: 'move-opponent' });
    step(sounds);
    // (the first is down, and was heard; the second's now in the air)
    expect(sounds.length).toBe(1);
    expect(tablePlay.mover).toBe('andy');
    expect(boardOf(tablePlay.base)).toEqual(boardOf(a.next));
    while (tablePlay.anim) step(sounds);
    expect(tablePlay.base).toBe(b.next);
    expect(sounds.length).toBe(2);
  });

  it('sets a new game, a change of sides, or no motion wanted straight out', () => {
    const a = after('e4', 'e5');
    publishChess(a.next, 'white', quiet);
    step();
    expect(tablePlay.anim).toBeNull();
    expect(tablePlay.base).toBe(a.next);
    publishChess(START_POSITION, 'black', quiet);
    step();
    expect(tablePlay.anim).toBeNull();
    expect(tablePlay.userWhite).toBe(false);
    // no motion: the move's made at once, and still heard
    const sounds: string[] = [];
    const w = after('e4');
    publishChess(w.next, 'black', { ...quiet, sound: 'move-opponent' });
    stepTable(++frame, DT, true, (s) => sounds.push(s));
    expect(tablePlay.anim).toBeNull();
    expect(tablePlay.base).toBe(w.next);
    expect(sounds).toEqual(['move-opponent']);
  });

  it('steps once a frame, however many ask', () => {
    const { next } = after('e4');
    publishChess(next, 'white', quiet);
    step();
    const t = tablePlay.anim!.t;
    stepTable(frame, DT, false);
    stepTable(frame, DT, false);
    expect(tablePlay.anim!.t).toBe(t);
  });

  it('a king in check rocks on its square; a king that is mated goes over and lies there; the view comes in', () => {
    // fool's mate: black's queen to h4
    const m = after('f3', 'e5', 'g4', 'Qh4#');
    publishChess(m.prev, 'white', quiet);
    step();
    publishChess(m.next, 'white', { check: true, over: 'andy', mood: 'win', sound: 'game-end' });
    step();
    expect(tablePlay.anim).not.toBeNull();
    // (nothing tips while the queen's in the air)
    expect(tippedKing()).toBeNull();
    while (inAir()) step();
    let tip = tippedKing()!;
    // still stood, the moment she lands: it goes over half a second after
    expect(tip.tilt).toBe(0);
    while (tablePlay.anim) step();
    tip = tippedKing()!;
    expect(tip.at).toBe(squareIndex('e1'));
    for (let k = 0; k < 150; k++) step();
    tip = tippedKing()!;
    expect(tip.tilt).toBeCloseTo(Math.PI / 2, 2);
    expect(tablePlay.punch).toBeGreaterThan(0.9);
    // a check, not mate: it rocks and comes to rest upright
    const c = after('e4', 'f5', 'Qh5+');
    publishChess(c.prev, 'white', quiet);
    step();
    publishChess(c.next, 'white', { check: true, over: null, mood: 'sweating', sound: 'move-check' });
    step();
    while (inAir()) step();
    let most = 0;
    for (let k = 0; k < 60; k++) {
      step();
      const t = tippedKing();
      expect(t?.at ?? squareIndex('e8')).toBe(squareIndex('e8'));
      most = Math.max(most, Math.abs(t?.tilt ?? 0));
    }
    expect(most).toBeGreaterThan(0.05);
    expect(most).toBeLessThan(0.25);
    expect(kingTilt(3, false)).toBeCloseTo(0, 4);
    expect(chessLive.state.check).toBe(true);
  });

  it('a game given up long after the last move: the king goes over then, not all at once', () => {
    const m = after('e4', 'e5', 'Nf3');
    publishChess(m.prev, 'black', quiet);
    step();
    publishChess(m.next, 'black', quiet);
    for (let k = 0; k < 60 * 12; k++) step();
    expect(tippedKing()).toBeNull();
    const { dirty } = tablePlay;
    publishChess(m.next, 'black', { ...quiet, over: 'user' });
    step();
    expect(tippedKing()).toEqual({ at: squareIndex('e1'), tilt: 0 });
    let last = 0;
    for (let k = 0; k < 60 * 3; k++) {
      step();
      const { tilt } = tippedKing()!;
      expect(Math.abs(tilt - last)).toBeLessThan(0.25);
      last = tilt;
    }
    expect(last).toBeCloseTo(Math.PI / 2, 2);
    // (and drawn all the way down)
    expect(tablePlay.dirty - dirty).toBeGreaterThan(60);
  });
});

describe('the view, sat at the table', () => {
  const t = Math.tan((SEAT_FOV * Math.PI) / 360);
  /** Where a spot over the table comes in the picture (−1 … 1, right and up), so far toward them and so high over the table top */
  const seen = (v: ReturnType<typeof seatView>, aspect: number, toward: number, high: number, right = 0) => {
    // (from `back` behind what's looked at and `up` over it, looking down at it)
    const d = Math.hypot(v.up, v.back);
    const z = toward - v.ahead;
    const depth = (v.up * (v.up - high) + v.back * (v.back + z)) / d;
    return { x: (right - v.aside) / (depth * t * aspect), y: (v.back * (high - v.up) + v.up * (z + v.back)) / d / (depth * t) };
  };

  it('is from overhead, your side at the bottom, the board in the middle with all that is beside it, whatever the shape of the window', () => {
    for (const aspect of [0.46, 0.56, 1, 1.5, 2.2]) {
      // (a phone held upright has room to spare, title bar and all)
      for (const covered of aspect < 1 ? [0] : [0, 0.07]) {
        const v = seatView(aspect, 0, covered);
        const what = `aspect ${aspect}, ${covered} covered`;
        // tipped from your side by no more than 25°, so your own head (0.7 m out, half a metre up) isn't over the near rank
        const tip = Math.atan2(v.back, v.up);
        expect(tip).toBeGreaterThan(0.3);
        expect(tip).toBeLessThan(0.44);
        expect(0.31 + 0.5 * Math.tan(tip)).toBeLessThan(0.6);
        expect(v.up).toBeGreaterThan(1.2);
        // the board's corners (0.62 m with its border), and the taken pieces (to 0.43 m) either side
        expect(v.aside).toBe(0);
        for (const end of [-0.31, 0.31]) expect(Math.abs(seen(v, aspect, end, 0).y), what).toBeLessThan(0.72);
        for (const end of [-0.31, 0.31]) expect(seen(v, aspect, end, 0, 0.43).x, what).toBeLessThan(1);
        // in the middle, near enough, of what can be seen of the picture
        const middle = (seen(v, aspect, 0.31, 0).y + seen(v, aspect, -0.31, 0).y) / 2;
        expect(Math.abs(middle + covered), what).toBeLessThan(0.16);
        // and the two of you at either end of it: their head (0.6 m out, half a metre up) and shoulders, and yours
        expect(seen(v, aspect, 0.62, 0.5).y, what).toBeLessThan(1 - 2 * covered);
        expect(seen(v, aspect, -0.62, 0.5).y, what).toBeGreaterThan(-1);
      }
    }
    // in on the board when something's taken
    expect(seatView(1.5, 1).up).toBeLessThan(seatView(1.5, 0).up * 0.9);
  });

  it('is of the board alone on a phone held sideways: as big as it goes, and to the right of the card', () => {
    for (const aspect of [1.9, 2.2, 2.5]) {
      const v = seatView(aspect, 0, 0, true);
      expect(v.aside).toBeGreaterThan(0.1);
      expect(seen(v, aspect, 0.31, 0).y).toBeLessThan(1);
      expect(seen(v, aspect, -0.31, 0).y).toBeGreaterThan(-1);
      expect(seen(v, aspect, 0, 0, 0.43).x).toBeLessThan(1);
      expect(seen(v, aspect, 0.31, 0).y - seen(v, aspect, -0.31, 0).y).toBeGreaterThan(1.3);
    }
  });
});

describe('ten ways to take a piece', () => {
  // a bishop down the long diagonal, a knight, a pawn, and the queen next door
  const cases: [string, string, string, string][] = [
    ['4k3/8/8/8/8/2n5/1B6/4K3 w - - 0 1', 'b2', 'c3', 'near'],
    ['4k3/6r1/8/8/8/8/1B6/4K3 w - - 0 1', 'b2', 'g7', 'far'],
    ['4k3/8/8/3p4/8/4N3/8/4K3 w - - 0 1', 'e3', 'd5', 'knight'],
    ['4k3/8/8/8/8/3p4/4P3/4K3 w - - 0 1', 'e2', 'd3', 'pawn'],
  ];
  const taking = (fen: string, from: string, to: string) => {
    const g = new Chess(fen);
    g.move({ from, to });
    return tableMove(fen, g.fen())!;
  };
  const turns = (a: number) => Math.abs(a / (Math.PI * 2) - Math.round(a / (Math.PI * 2)));

  it('each has the taker start where it stood and end stood on the square, the taken piece untouched till it is hit and stood in its place beside the board after', () => {
    expect(CAPTURES.length).toBe(10);
    expect(new Set(CAPTURES).size).toBe(10);
    for (const style of CAPTURES) {
      for (const [fen, from, to, name] of cases) {
        const what = `${style} ${name}`;
        const move = taking(fen, from, to);
        const tl = timelineOf(move, true, style);
        expect(tl.style, what).toBe(style);
        expect(tl.contact, what).toBeGreaterThan(0.2);
        expect(tl.end - tl.contact, what).toBeGreaterThan(0.4);
        expect(tl.end, what).toBeLessThan(2.3);
        const a0 = attackerAt(tl, 0);
        const start = squareAt(squareIndex(from), true);
        expect(Math.hypot(a0.x - start.x, a0.z - start.z), what).toBeLessThan(1e-9);
        expect(a0.y, what).toBeCloseTo(TOP, 9);
        const home = squareAt(squareIndex(to), true);
        const tray = trayAt(move.captured!.piece, 0);
        let was = { ...a0 };
        let jump = 0;
        for (let t = 0; t <= tl.end + 1e-9; t += DT) {
          const a = attackerAt(tl, t);
          const v = victimAt(tl, t, 0);
          for (const X of [a, v]) for (const k of ['x', 'y', 'z', 'yaw', 'tilt', 'sx', 'sy', 'sz'] as const) expect(Number.isFinite(X[k]), `${what} ${k} at ${t.toFixed(2)}`).toBe(true);
          // the taker's never in the stone, and is always there
          expect(a.y, `${what} at ${t.toFixed(2)}`).toBeGreaterThan(TOP - 1e-9);
          expect(a.show, what).toBe(true);
          jump = Math.max(jump, Math.hypot(a.x - was.x, a.y - was.y, a.z - was.z));
          was = { ...a };
          if (t < tl.contact - 0.05) {
            // not yet hit: where it stood, as it stood
            expect(Math.hypot(v.x - home.x, v.z - home.z), `${what} at ${t.toFixed(2)}`).toBeLessThan(1e-9);
            expect([v.y, v.sx, v.sy, v.sz, v.tilt, v.yaw, v.show], `${what} at ${t.toFixed(2)}`).toEqual([TOP, 1, 1, 1, 0, 0, true]);
          }
        }
        // (nothing teleports: a frame of the fastest of them)
        expect(jump, what).toBeLessThan(0.06);
        const a = attackerAt(tl, tl.end);
        expect(Math.hypot(a.x - home.x, a.z - home.z), what).toBeLessThan(1e-9);
        expect(a.y - TOP, what).toBeLessThan(0.002);
        expect(Math.abs(a.tilt), what).toBeLessThan(0.01);
        expect(turns(a.yaw), what).toBeLessThan(0.005);
        expect(Math.abs(a.sy - 1) + Math.abs(a.sx - 1), what).toBeLessThan(0.01);
        const v = victimAt(tl, tl.end, 0);
        expect(v.show, what).toBe(true);
        expect(Math.hypot(v.x - tray.x, v.z - tray.z), what).toBeLessThan(1e-6);
        expect(Math.abs(v.y - TOP), what).toBeLessThan(0.003);
        expect(turns(v.tilt), what).toBeLessThan(0.005);
        expect(turns(v.yaw), what).toBeLessThan(0.005);
        expect(Math.abs(v.sy - 1) + Math.abs(v.sx - 1) + Math.abs(v.sz - 1), what).toBeLessThan(0.01);
        // any fragments are there when it's hit, on or over the board, and gone by the end
        const n = shardCount(style);
        for (let i = 0; i < n; i++) {
          expect(shardAt(tl, tl.contact - DT, i).show, what).toBe(false);
          const mid = shardAt(tl, tl.contact + 0.1, i);
          expect(mid.show && mid.sy > 0.003, what).toBe(true);
          for (let t = tl.contact; t <= tl.end; t += DT) expect(shardAt(tl, t, i).y, `${what} shard ${i}`).toBeGreaterThan(TOP - 1e-9);
          expect(shardAt(tl, tl.end, i).sy, what).toBeLessThan(1e-6);
        }
      }
    }
    expect(CAPTURES.filter((c) => shardCount(c) > 0)).toEqual(['shatter', 'crumble']);
  });

  it('each is its own thing: squashed flat, sent sky high, sunk in the board, slid along the stone, spun, felled', () => {
    const move = taking(cases[1][0], 'b2', 'g7');
    const at = (style: (typeof CAPTURES)[number], after: number) => {
      const tl = timelineOf(move, true, style);
      return { v: victimAt(tl, tl.contact + after, 0), a: attackerAt(tl, tl.contact + after), tl };
    };
    // stomped: flat as a coin, the taker stood on it; and the taker came from on high
    const stomp = at('stomp', 0.15);
    expect(stomp.v.sy).toBeLessThan(0.1);
    expect(stomp.v.sx).toBeGreaterThan(1.4);
    expect(stomp.a.y).toBeGreaterThan(TOP + 0.002);
    let high = 0;
    for (let t = 0; t < stomp.tl.contact; t += DT) high = Math.max(high, attackerAt(stomp.tl, t).y - TOP);
    expect(high).toBeGreaterThan(0.2);
    // pogo: flatter with each of three landings
    const p = [at('pogo', 0.1).v.sy, at('pogo', 0.4).v.sy, at('pogo', 0.68).v.sy];
    expect(p[0]).toBeGreaterThan(p[1] + 0.2);
    expect(p[1]).toBeGreaterThan(p[2] + 0.15);
    expect(at('pogo', 0.15).a.y).toBeGreaterThan(TOP + 0.08);
    // launched: a third of a metre up, at your face
    expect(at('launch', 0.375).v.y).toBeGreaterThan(TOP + 0.3);
    // sunk: under the board's top
    expect(at('sink', 0.3).v.y).toBeLessThan(TOP - 0.1);
    // slid: the taker never leaves the stone on the way in, and the taken piece never does on the way out
    const slide = timelineOf(move, true, 'slide');
    for (let t = 0; t <= slide.end; t += DT) {
      expect(attackerAt(slide, t).y).toBeCloseTo(TOP, 9);
      expect(victimAt(slide, t, 0).y).toBeCloseTo(TOP, 9);
    }
    // (drawn back first: behind where it stood)
    const back = attackerAt(slide, 0.13);
    const from = squareAt(squareIndex('b2'), true);
    const to = squareAt(squareIndex('g7'), true);
    expect((back.x - from.x) * (to.x - from.x) + (back.z - from.z) * (to.z - from.z)).toBeLessThan(0);
    // spun: both of them turning
    expect(at('spin', 0.1).v.yaw).toBeGreaterThan(Math.PI);
    expect(attackerAt(at('spin', 0).tl, at('spin', 0).tl.contact - 0.05).yaw).toBeGreaterThan(Math.PI * 4);
    // felled: on its side
    expect(at('topple', 0.3).v.tilt).toBeCloseTo(Math.PI / 2, 2);
    // shattered and crumbled: the piece itself is gone while its pieces fly
    expect(at('shatter', 0.2).v.show).toBe(false);
    expect(at('crumble', 0.2).v.show).toBe(false);
  });

  it('the table takes them in turn, one for each capture, round and round; en passant is only ever a knock', () => {
    const seen: string[] = [];
    tablePlay.captures = 0;
    for (let k = 0; k < 12; k++) {
      const [fen, from, to] = cases[k % cases.length];
      publishChess(fen, 'white', quiet);
      step();
      const g = new Chess(fen);
      g.move({ from, to });
      publishChess(g.fen(), 'white', { ...quiet, sound: 'capture' });
      step();
      seen.push(tablePlay.anim!.style);
      // the board's jolted as it lands, and it dies away
      while (inAir()) step();
      expect(tablePlay.jolt, seen[k]).toBeGreaterThan(0.1);
      while (tablePlay.anim) step();
      for (let i = 0; i < 40; i++) step();
      expect(tablePlay.jolt).toBeLessThan(0.02);
    }
    expect(seen.slice(0, 10)).toEqual([...CAPTURES]);
    expect(seen.slice(10)).toEqual(['knock', 'slide']);
    const ep = after('e4', 'a6', 'e5', 'd5', 'exd6');
    for (const style of CAPTURES) expect(timelineOf(tableMove(ep.prev, ep.next)!, true, style).style).toBe('knock');
    // and a move that takes nothing is just a move
    const quietMove = after('e4');
    expect(timelineOf(tableMove(quietMove.prev, quietMove.next)!, true, 'shatter').style).toBe('knock');
  });
});
