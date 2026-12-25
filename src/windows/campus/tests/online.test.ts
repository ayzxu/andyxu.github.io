import { describe, expect, it } from 'vitest';
import { CampusOnline, roomAddress } from '../online';
import { AWAY_SECONDS, cleanWear, MAX_MESSAGE, MAX_RATE, IDLE_CLOSE, readFromRoom, readFromVisitor, ROOM_SIZE, ROOMS, VERSION } from '../onlineProtocol';
import { DELAY, newPose, packPose, type Pose } from '../pose';

/** Someone stood at (x, z), at `at` on their own clock; `more` of whatever else */
const still = (x = 0, z = 0, at = 0, more: (p: Pose) => void = () => {}): Pose => {
  const p = newPose();
  Object.assign(p, { x, z, at });
  more(p);
  return p;
};
const WEAR = [0, 0xc8977a, 0x1c1613, 0xa01b2e, 0x2e4164, 0, 0];

describe('what the room accepts', () => {
  it('takes what they’ve got on, if it’s something there is', () => {
    expect(cleanWear(WEAR)).toEqual(WEAR);
    for (const bad of [null, [], WEAR.slice(1), [...WEAR, 0], WEAR.map(String), [-1, ...WEAR.slice(1)], [0.5, ...WEAR.slice(1)], [0, 0x1000000, 0, 0, 0, 0, 0]]) expect(cleanWear(bad)).toBeNull();
  });

  it('ignores long or broken messages from a visitor', () => {
    const p = packPose(still(5, 5));
    expect(readFromVisitor(JSON.stringify({ p }))).toEqual({ p });
    expect(readFromVisitor(JSON.stringify({ w: WEAR }))).toEqual({ w: WEAR });
    expect(readFromVisitor('{')).toBeNull();
    expect(readFromVisitor(JSON.stringify({ p, pad: 'x'.repeat(MAX_MESSAGE) }))).toBeNull();
    for (const bad of ['hello', `${p}!`, p + p + p, 7, null]) expect(readFromVisitor(JSON.stringify({ p: bad }))).toBeNull();
    expect(readFromVisitor('null')).toBeNull();
    // (in line for a game: a court there is, or none)
    expect(readFromVisitor('{"n":1}')).toEqual({ n: 1 });
    expect(readFromVisitor('{"n":-1}')).toEqual({ n: -1 });
    expect(readFromVisitor('{"g":1}')).toEqual({ g: 1 });
    expect(readFromVisitor('{"e":0}')).toEqual({ e: 0 });
    expect(readFromVisitor('{"e":-1}')).toEqual({ e: -1 });
    for (const bad of ['{"n":99}', '{"n":1.5}', '{"n":"1"}', '{"g":2}', '{"e":2}', '{}']) expect(readFromVisitor(bad), bad).toBeNull();
    // (the chessboard: eight rows of pieces, whose move it is, and who's in which seat; or put away)
    for (const b of ['', 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b 1', '4k3/8/8/8/8/8/4P3/4K3 w 0']) {
      expect(readFromVisitor(JSON.stringify({ b }))).toEqual({ b });
      expect(readFromRoom(JSON.stringify({ t: 'b', id: 3, b }))).toEqual({ t: 'b', id: 3, b });
    }
    for (const b of ['hello', '8/8/8/8/8/8/8 w 1', '8/8/8/8/8/8/8/8 x 1', '8/8/8/8/8/8/8/9 w 1', '8/8/8/8/8/8/8/8 w 2', '8/8/8/8/8/8/8/8/8 w 1', 7, null, `${'11111111/'.repeat(8)} w 1`]) expect(readFromVisitor(JSON.stringify({ b })), String(b)).toBeNull();
  });

  it('checks what the room says', () => {
    expect(readFromRoom('{"t":"bye","id":3}')).toEqual({ t: 'bye', id: 3 });
    expect(readFromRoom('{"t":"join","id":3,"look":99}')).toBeNull();
    expect(readFromRoom('{"t":"p","id":3,"p":"no"}')).toBeNull();
    expect(readFromRoom('{"t":"w","id":3,"w":[1]}')).toBeNull();
    expect(readFromRoom('{"t":"evil"}')).toBeNull();
    expect(readFromRoom('nope')).toBeNull();
  });
});

/* --- the client, against a pretend room ------------------------------------------- */

class FakeSocket {
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(readonly url: string) {}
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  // the room's side
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  say(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

function setup(firstRoom = 0, random = () => 0.5) {
  let t = 100;
  const sockets: FakeSocket[] = [];
  const waits: { f: () => void; s: number }[] = [];
  const online = new CampusOnline({
    url: 'https://campus.example.workers.dev/',
    now: () => t,
    open: (u) => {
      const ws = new FakeSocket(u);
      sockets.push(ws);
      return ws;
    },
    later: (f, s) => {
      const w = { f, s };
      waits.push(w);
      return () => waits.splice(waits.indexOf(w), 1);
    },
    firstRoom,
    random,
  });
  return {
    online,
    sockets,
    waits,
    tick: (dt: number) => (t += dt),
    get t() {
      return t;
    },
  };
}

describe('online play', () => {
  it('finds the room at a ws address', () => {
    expect(roomAddress('https://a.workers.dev/', 2)).toBe(`wss://a.workers.dev/room/2?v=${VERSION}`);
    expect(roomAddress('http://localhost:8787', 0)).toBe(`ws://localhost:8787/room/0?v=${VERSION}`);
    expect(roomAddress('wss://a.dev', 1)).toBe(`wss://a.dev/room/1?v=${VERSION}`);
  });

  it('joins, lists the others, and drops those who leave', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 7, look: 2, peers: [[3, 1, still(10, 10)], [4, 0, null]] });
    expect(r.online.status).toBe('on');
    expect(r.online.count).toBe(2);
    ws.say({ t: 'join', id: 9, look: 5 });
    expect(r.online.count).toBe(3);
    ws.say({ t: 'bye', id: 3 });
    expect([...r.online.peers.keys()].sort()).toEqual([4, 9]);
  });

  it('never lists itself', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 7, look: 2, peers: [[7, 2, null]] });
    ws.say({ t: 's', id: 7, s: still() });
    expect(r.online.count).toBe(0);
  });

  it('sends often on the go, more as something’s struck, rarely stood still, and hardly at all alone', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [[2, 0, null, null]] });
    let t = 0;
    /** a minute's worth of frames of it, how many went out a second, and the most in any one */
    const a = (secs: number, how: (t: number) => Pose) => {
      ws.sent.length = 0;
      const at: number[] = [];
      for (let i = 0; i < secs * 60; i++, t += 1 / 60, r.tick(1 / 60)) if (r.online.offer(how(t))) at.push(t);
      return { rate: ws.sent.length / secs, most: Math.max(...at.map((x) => at.filter((y) => y >= x && y < x + 1).length)) };
    };
    const turned = (p: Pose, j: number, by: number) => {
      p.joints[j * 4] = Math.sin(by / 2);
      p.joints[j * 4 + 3] = Math.cos(by / 2);
    };
    const going = a(5, (t) => still(t * 5, 0, t, (p) => turned(p, 4, Math.sin(t * 6) * 0.8)));
    expect(going.rate).toBeGreaterThanOrEqual(11);
    expect(going.rate).toBeLessThanOrEqual(13);
    const hard = a(5, (t) => still(t * 5, 0, t, (p) => turned(p, 11, Math.sin(t * 25) * 1.4)));
    expect(hard.rate).toBeGreaterThan(going.rate + 4);
    // (never more than the room will take, with a few to spare for the chat)
    expect(hard.most).toBeLessThan(MAX_RATE - 4);
    const stood = a(10, (t) => still(9, 0, t));
    expect(stood.rate).toBeLessThanOrEqual(1.3);
    expect(stood.rate).toBeGreaterThanOrEqual(0.9);
    // what goes out is what the room accepts
    expect(readFromVisitor(ws.sent[0])).not.toBeNull();
    ws.say({ t: 'bye', id: 2 });
    expect(a(10, (t) => still(t * 5, 0, t)).rate).toBeLessThanOrEqual(0.3);
    // and somebody new hears at once where you are
    ws.sent.length = 0;
    ws.say({ t: 'join', id: 3, look: 1 });
    r.online.offer(still(1, 1, t));
    expect(ws.sent).toHaveLength(1);
  });

  it('says how you were the moment before you started, if you’d been still', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [[2, 0, null, null]] });
    let t = 0;
    const arm = (by: number) => still(0, 0, t, (p) => ((p.joints[44] = Math.sin(by / 2)), (p.joints[47] = Math.cos(by / 2))));
    for (let i = 0; i < 90; i++, t += 1 / 60, r.tick(1 / 60)) r.online.offer(arm(0));
    ws.sent.length = 0;
    for (let i = 1; i < 4; i++, t += 1 / 60, r.tick(1 / 60)) r.online.offer(arm(i * 0.3));
    expect(ws.sent.length).toBeGreaterThanOrEqual(2);
  });

  it('says what you’ve got on: when you come, and when it changes', () => {
    const r = setup();
    r.online.wear(WEAR);
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    expect(ws.sent).toEqual([]);
    ws.say({ t: 'hi', id: 1, look: 0, peers: [[2, 0, null, WEAR]] });
    expect(ws.sent).toEqual([JSON.stringify({ w: WEAR })]);
    r.online.wear([...WEAR]);
    expect(ws.sent).toHaveLength(1);
    r.online.wear([1, ...WEAR.slice(1)]);
    expect(ws.sent).toHaveLength(2);
    // and what they have
    expect(r.online.peers.get(2)!.wear).toEqual(WEAR);
    ws.say({ t: 'w', id: 2, w: [3, ...WEAR.slice(1)] });
    expect(r.online.peers.get(2)!.wear![0]).toBe(3);
  });

  it('plays others back a little behind, and hides anyone who stops being heard', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [[2, 0, null, null], [4, 0, packPose(still(7, 7, 30)), null]] });
    const out = newPose();
    // (there from before you came)
    expect(r.online.play(4, out)).toBe(true);
    expect(out.x).toBe(7);
    // they walk 1 m every tenth of a second
    expect(r.online.play(2, out)).toBe(false);
    for (let i = 0; i <= 10; i++) {
      ws.say({ t: 'p', id: 2, p: packPose(still(i, 0, 50 + i * 0.1)) });
      if (i < 10) r.tick(0.1);
    }
    expect(r.online.play(2, out)).toBe(true);
    expect(out.x).toBeCloseTo(10 - DELAY * 10, 1);
    r.tick(0.05);
    r.online.play(2, out);
    expect(out.x).toBeCloseTo(10 - (DELAY - 0.05) * 10, 1);
    r.tick(10);
    expect(r.online.play(2, out)).toBe(false);
  });

  it('has everybody start in the same room, so they meet', () => {
    for (let i = 0; i < 20; i++) {
      const urls: string[] = [];
      const open = (u: string) => {
        urls.push(u);
        return new FakeSocket(u);
      };
      const online = new CampusOnline({ url: 'https://campus.example.workers.dev/', open });
      online.start();
      online.stop();
      expect(urls).toEqual([`wss://campus.example.workers.dev/room/0?v=${VERSION}`]);
    }
  });

  it('gets you in line for a game, keeps you there through a drop, and says when you’re on', () => {
    const sockets: FakeSocket[] = [];
    const went: unknown[] = [];
    let told = 0;
    const waits: (() => void)[] = [];
    const online = new CampusOnline({
      url: 'https://campus.example.workers.dev/',
      open: (u) => {
        sockets.push(new FakeSocket(u));
        return sockets[sockets.length - 1];
      },
      later: (f) => {
        waits.push(f);
        return () => {};
      },
      onLines: () => told++,
      onGo: (...a) => went.push(a),
    });
    online.start();
    const enter = (ws: FakeSocket) => {
      ws.readyState = 1;
      ws.say({ t: 'hi', id: 7, look: 1, peers: [] });
    };
    enter(sockets[0]);
    online.callNext(1);
    expect(sockets[0].sent).toEqual(['{"n":1}']);
    sockets[0].say({ t: 'next', c: [[1, [7, 9], []]] });
    expect(online.lines).toEqual([[1, [7, 9], []]]);
    expect(told).toBe(1);
    // dropped: nobody's in line as far as you know, and you're back in it as soon as you're back
    sockets[0].drop(1006);
    expect(online.lines).toEqual([]);
    waits.pop()!();
    enter(sockets[1]);
    expect(sockets[1].sent).toEqual(['{"n":1}']);
    sockets[1].say({ t: 'go', c: 1, code: 'ABC234', ids: [7, 9] });
    expect(went).toEqual([[1, 'ABC234', [7, 9]]]);
    // (nonsense is no match to go to)
    sockets[1].say({ t: 'go', c: 1, code: 'nope', ids: [7] });
    sockets[1].say({ t: 'go', c: 40, code: 'ABC234', ids: [7] });
    expect(went).toHaveLength(1);
    online.matchOver(true);
    online.callNext(-1);
    expect(sockets[1].sent.slice(1)).toEqual(['{"e":1}', '{"n":-1}']);
  });

  it('cut off from the room in the middle of a match, is back without getting in line for the next', () => {
    let playing = false;
    const socks: FakeSocket[] = [];
    const waits: (() => void)[] = [];
    const online = new CampusOnline({
      url: 'https://campus.example',
      open: (u) => (socks.push(new FakeSocket(u)), socks[socks.length - 1]),
      later: (f) => (waits.push(f), () => {}),
      random: () => 0,
      busy: () => playing,
    });
    const last = () => socks[socks.length - 1];
    const hi = () => {
      last().open();
      last().say({ t: 'hi', id: 7, look: 2, peers: [] });
    };
    online.start();
    hi();
    online.callNext(5);
    online.board('4k3/8/8/8/8/8/4P3/4K3 w 1');
    playing = true;
    last().drop();
    waits.pop()!();
    hi();
    // (the board's still there for everyone to see)
    expect(last().sent).toEqual(['{"b":"4k3/8/8/8/8/8/4P3/4K3 w 1"}']);
    // nor on coming back to the page
    online.away(newPose());
    online.away(null);
    expect(last().sent.some((m) => m.includes('"n"'))).toBe(false);
    // it's done with: and so you're back in it, dropped or not
    playing = false;
    online.board('');
    last().drop();
    waits.pop()!();
    hi();
    expect(last().sent).toEqual(['{"n":5}']);
  });

  it('knows how the chessboard stands, of whoever’s playing on it', () => {
    const ws = new FakeSocket('');
    const online = new CampusOnline({ url: 'https://campus.example', open: () => ws, later: () => () => {} });
    online.start();
    ws.open();
    const board = '4k3/8/8/8/8/8/4P3/4K3 w 0';
    ws.say({ t: 'hi', id: 7, look: 2, peers: [[3, 1, null, null, 0, board], [4, 0, null, null, 0]] });
    expect([3, 4].map((id) => online.peers.get(id)!.board)).toEqual([board, '']);
    ws.say({ t: 'b', id: 4, b: board });
    ws.say({ t: 'b', id: 3, b: '' });
    expect([3, 4].map((id) => online.peers.get(id)!.board)).toEqual(['', board]);
  });

  it('tries the next room when one is full, and rests when all are', () => {
    const r = setup(ROOMS - 1);
    r.online.start();
    for (let i = 0; i < ROOMS; i++) {
      const ws = r.sockets[i];
      expect(ws.url.endsWith(`/room/${(ROOMS - 1 + i) % ROOMS}?v=${VERSION}`)).toBe(true);
      ws.open();
      ws.say({ t: 'full' });
      expect(ws.closed).toBe(true);
    }
    expect(r.sockets.length).toBe(ROOMS);
    expect(r.waits.length).toBe(1);
    expect(r.waits[0].s).toBe(60);
  });

  it('reconnects after a drop, waiting longer each time', () => {
    const r = setup();
    r.online.start();
    r.sockets[0].drop();
    expect(r.waits[0].s).toBe(1);
    r.waits.shift()!.f();
    r.sockets[1].drop();
    expect(r.waits[0].s).toBe(2);
    r.waits.shift()!.f();
    expect(r.sockets.length).toBe(3);
    // in again: the next drop starts from a short wait
    r.sockets[2].open();
    r.sockets[2].say({ t: 'hi', id: 1, look: 0, peers: [] });
    r.sockets[2].drop();
    expect(r.waits[0].s).toBe(1);
  });

  it('spreads out its waits, so a dropped room is not rushed all at once', () => {
    const low = setup(0, () => 0);
    low.online.start();
    low.sockets[0].drop();
    expect(low.waits[0].s).toBe(0.5);
    const high = setup(0, () => 0.999);
    high.online.start();
    high.sockets[0].drop();
    expect(high.waits[0].s).toBeCloseTo(1.5, 2);
  });

  it('keeps no more others than a room holds', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [] });
    for (let i = 0; i < ROOM_SIZE + 50; i++) ws.say({ t: i % 2 ? 'join' : 'p', id: 1000 + i, look: 0, p: packPose(still()) });
    expect(r.online.count).toBe(ROOM_SIZE);
    // those already in are still heard
    ws.say({ t: 'p', id: 1000, p: packPose(still(3, 3, 1)) });
    expect(r.online.peers.get(1000)!.track.latest!.x).toBe(3);
    // and someone leaving makes room
    ws.say({ t: 'bye', id: 1000 });
    ws.say({ t: 'join', id: 5, look: 1 });
    expect(r.online.peers.has(5)).toBe(true);
  });

  it('let go for going quiet, comes back when it next has something to send', () => {
    const r = setup();
    r.online.start();
    r.sockets[0].open();
    r.sockets[0].say({ t: 'hi', id: 1, look: 0, peers: [] });
    r.sockets[0].drop(IDLE_CLOSE);
    expect(r.waits.length).toBe(0);
    expect(r.sockets.length).toBe(1);
    r.online.offer(still());
    expect(r.sockets.length).toBe(2);
    r.sockets[1].open();
    r.sockets[1].say({ t: 'hi', id: 2, look: 0, peers: [] });
    expect(r.online.status).toBe('on');
    // stopped while let go: nothing comes back
    r.sockets[1].drop(IDLE_CLOSE);
    r.online.stop();
    r.online.offer(still());
    expect(r.sockets.length).toBe(2);
  });

  it('has you still here with the page out of sight: left stood there, and saying so now and then', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [[2, 0, packPose(still(3, 3, 1)), null, 0]] });
    r.online.offer(still(8, 8, 1));
    ws.sent.length = 0;
    r.online.away(still(9, 9, 2));
    expect(ws.closed).toBe(false);
    expect(ws.sent.map((x) => readFromVisitor(x))).toEqual([{ p: packPose(still(9, 9, 2)) }, { a: 1 }]);
    // (nothing's drawn, and if it is it isn't said)
    expect(r.online.offer(still(8, 8, 3))).toBe(false);
    for (let i = 0; i < 5; i++) {
      r.tick(20);
      const w = r.waits.shift()!;
      expect(w.s).toBeLessThan(AWAY_SECONDS / 2);
      w.f();
    }
    expect(ws.sent.slice(2)).toEqual(Array(5).fill('{"a":1}'));
    // dropped meanwhile, and back in: there as you were, for whoever's there
    ws.drop();
    r.waits.splice(0).forEach((w) => w.f());
    const again = r.sockets[1];
    again.open();
    again.say({ t: 'hi', id: 3, look: 0, peers: [[2, 0, null, null, 0]] });
    expect(again.sent.map((x) => readFromVisitor(x)).slice(-2)).toEqual([{ p: packPose(still(9, 9, 2)) }, { a: 1 }]);
    // and looked at again, you're off
    again.sent.length = 0;
    r.online.away(null);
    expect(r.online.offer(still(9, 9, 20))).toBe(true);
    expect(again.sent[0]).toBe('{"a":0}');
    expect(readFromVisitor(again.sent[1])).toHaveProperty('p');
    expect(r.waits).toHaveLength(0);
  });

  it('has others still there while nobody’s looking at their page, however long; and gone when they’re gone', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [[2, 0, packPose(still(3, 3, 1)), null, 0], [5, 1, packPose(still(6, 6, 1)), null, 1]] });
    const out = newPose();
    ws.say({ t: 'a', id: 2, a: 1 });
    r.tick(300);
    for (const [id, x] of [[2, 3], [5, 6]]) {
      expect(r.online.play(id, out), `${id}`).toBe(true);
      expect(out.x).toBe(x);
    }
    // back, and moving at once
    ws.say({ t: 'a', id: 2, a: 0 });
    ws.say({ t: 'p', id: 2, p: packPose(still(4, 3, 40)) });
    r.tick(0.3);
    expect(r.online.play(2, out)).toBe(true);
    expect(out.x).toBe(4);
    r.tick(5);
    expect(r.online.play(2, out)).toBe(false);
    ws.say({ t: 'bye', id: 5 });
    expect(r.online.play(5, out)).toBe(false);
  });

  it('steps out of the line while you can’t see it, but not out of a match; and goes home in the end', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [] });
    r.online.callNext(2);
    ws.say({ t: 'next', c: [[2, [1], []]] });
    ws.sent.length = 0;
    r.online.away(still());
    expect(ws.sent).toContain('{"n":-1}');
    r.online.away(null);
    expect(ws.sent.slice(-2)).toEqual(['{"a":0}', '{"n":2}']);
    ws.say({ t: 'next', c: [[2, [], [1, 4]]] });
    ws.sent.length = 0;
    r.online.away(still());
    r.online.away(null);
    expect(ws.sent.filter((x) => x.includes('"n"'))).toEqual([]);
    // half an hour of it, and that's that; till you're back
    r.online.away(still());
    r.tick(31 * 60);
    r.waits.splice(0).forEach((w) => w.f());
    expect(ws.closed).toBe(true);
    expect(r.waits).toHaveLength(0);
    r.online.away(null);
    r.online.offer(still());
    expect(r.sockets).toHaveLength(2);
  });

  it('stays away once it’s told it’s from before the site last changed', () => {
    const r = setup();
    r.online.start();
    r.sockets[0].open();
    r.sockets[0].say({ t: 'old' });
    expect(r.online.status).toBe('old');
    r.sockets[0].drop(4005);
    // (however often the tab's gone back to)
    r.online.stop();
    r.online.start();
    r.online.offer(still());
    expect(r.sockets).toHaveLength(1);
    expect(r.waits).toHaveLength(0);
    expect(r.online.status).toBe('old');
  });

  it('stops for good when stopped', () => {
    const r = setup();
    r.online.start();
    r.sockets[0].drop();
    r.online.stop();
    expect(r.waits.length).toBe(0);
    expect(r.online.status).toBe('off');
  });
});
