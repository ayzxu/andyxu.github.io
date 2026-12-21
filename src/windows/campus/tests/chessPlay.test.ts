/* The game on the chess table: each new position worked back to the move
   that made it, and the move played out in time. */

import { beforeEach, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { chessLive, publishChess, START_POSITION, type ChessState } from '../../../lib/chessLive';
import {
  KNOCK,
  SEAT_FOV,
  PIECE_SCALE,
  PIECE_TOP,
  SQUARE,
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
});

describe('the view, sat at the table', () => {
  it('is from overhead, your side at the bottom, with the whole board and what is beside it in it: wide window or a phone held upright', () => {
    const t = Math.tan((SEAT_FOV * Math.PI) / 360);
    for (const aspect of [0.46, 0.56, 1, 1.5, 2.2]) {
      const v = seatView(aspect);
      const far = Math.hypot(v.up, v.back);
      // overhead: tipped from your side by no more than 25°, so your own head (0.7 m out, half a metre up) isn't over the near rank
      const tip = Math.atan2(v.back, v.up);
      expect(tip).toBeGreaterThan(0.3);
      expect(tip).toBeLessThan(0.44);
      expect(0.31 + 0.5 * Math.tan(tip)).toBeLessThan(0.6);
      // the board (0.62 m with its border) fits top to bottom, the taken pieces (to ±0.43 m) side to side, with the board moved aside
      expect(2 * t * far, `aspect ${aspect}`).toBeGreaterThanOrEqual(0.62 * (256 / 224) * 0.98);
      expect(t * far * aspect - v.aside, `aspect ${aspect}`).toBeGreaterThanOrEqual(0.43);
      // and it fills at least half of the view's shorter side
      expect(0.544 / (2 * t * far * Math.min(1, aspect)), `aspect ${aspect}`).toBeGreaterThan(0.5);
      // over the heads of the two sat at it (theirs are half a metre over the table)
      expect(v.up).toBeGreaterThan(1.2);
    }
    // in on the board when something's taken
    expect(seatView(1.5, 1).up).toBeLessThan(seatView(1.5, 0).up * 0.9);
    // a wide view has the board right of the middle; a tall one has it in the middle
    expect(seatView(2.2).aside).toBeGreaterThan(0.1);
    expect(seatView(0.5).aside).toBe(0);
  });
});
