import { describe, expect, it } from 'vitest';
import { CampusOnline, DELAY, roomAddress, stateOf } from '../online';
import { BOUND, cleanState, FLAG, MAX_MESSAGE, IDLE_CLOSE, readFromRoom, readFromVisitor, ROOM_SIZE, ROOMS, S, STATE_LENGTH, type State } from '../onlineProtocol';

const still = (x = 0, z = 0, flags: number = FLAG.shown): State => {
  const s = new Array(STATE_LENGTH).fill(0);
  s[S.x] = x;
  s[S.z] = z;
  s[S.flags] = flags;
  return s;
};

describe('what the room accepts', () => {
  it('takes a state from the far corner of the furthest world, as it is sent', () => {
    // every number at its longest: the cities set down round the campus reach tens of kilometres
    const s = new Array(STATE_LENGTH).fill(-1234.56);
    s[S.x] = -BOUND + 0.01;
    s[S.z] = -BOUND + 0.01;
    s[S.y] = -499.99;
    const text = JSON.stringify({ s: s.map((v: number) => Math.round(v * 100) / 100) });
    expect(text.length).toBeLessThan(MAX_MESSAGE);
    s[S.flags] = FLAG.shown;
    const back = readFromVisitor(JSON.stringify({ s }));
    expect(back && 's' in back && back.s[S.x]).toBeCloseTo(-BOUND + 0.01, 2);
  });

  it('takes a good state, rounded', () => {
    const s = still(1.23456, -7.891);
    expect(cleanState(s)).toEqual([1.23, 0, -7.89, 0, 0, 0, FLAG.shown, 0, 0, 0, 0, 0, 0]);
  });

  it('turns away anything that is not a state', () => {
    for (const bad of [null, 'hi', {}, [1, 2, 3], new Array(STATE_LENGTH).fill('1'), [...still().slice(0, 12), NaN], [...still().slice(0, 12), Infinity], [...still(), 0]])
      expect(cleanState(bad)).toBeNull();
  });

  it('clamps numbers to sense', () => {
    const s = still(1e9, -1e9);
    s[S.speed] = 1e6;
    s[S.flags] = 99999;
    s[S.open] = 7;
    s[S.facing] = 10;
    const c = cleanState(s)!;
    expect(c[S.x]).toBe(BOUND);
    expect(c[S.z]).toBe(-BOUND);
    expect(c[S.speed]).toBe(120);
    expect(c[S.flags]).toBe(63);
    expect(c[S.open]).toBe(1);
    expect(Math.abs(c[S.facing])).toBeLessThanOrEqual(Math.PI);
  });

  it('ignores long or broken messages from a visitor', () => {
    expect(readFromVisitor(JSON.stringify({ s: still(5, 5) }))).not.toBeNull();
    expect(readFromVisitor('{')).toBeNull();
    expect(readFromVisitor(JSON.stringify({ s: still(), pad: 'x'.repeat(1000) }))).toBeNull();
    expect(readFromVisitor('null')).toBeNull();
    // (in line for a game: a court there is, or none)
    expect(readFromVisitor('{"n":1}')).toEqual({ n: 1 });
    expect(readFromVisitor('{"n":-1}')).toEqual({ n: -1 });
    expect(readFromVisitor('{"g":1}')).toEqual({ g: 1 });
    expect(readFromVisitor('{"e":0}')).toEqual({ e: 0 });
    for (const bad of ['{"n":99}', '{"n":1.5}', '{"n":"1"}', '{"g":2}', '{"e":2}', '{}']) expect(readFromVisitor(bad), bad).toBeNull();
  });

  it('checks what the room says', () => {
    expect(readFromRoom('{"t":"bye","id":3}')).toEqual({ t: 'bye', id: 3 });
    expect(readFromRoom('{"t":"join","id":3,"look":99}')).toBeNull();
    expect(readFromRoom('{"t":"s","id":3,"s":[1]}')).toBeNull();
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
    expect(roomAddress('https://a.workers.dev/', 2)).toBe('wss://a.workers.dev/room/2');
    expect(roomAddress('http://localhost:8787', 0)).toBe('ws://localhost:8787/room/0');
    expect(roomAddress('wss://a.dev', 1)).toBe('wss://a.dev/room/1');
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

  it('sends often while moving and rarely while still', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [] });
    const moving = still();
    moving[S.speed] = 5;
    for (let i = 0; i < 60; i++, r.tick(1 / 60)) r.online.offer(moving);
    expect(ws.sent.length).toBeGreaterThanOrEqual(9);
    expect(ws.sent.length).toBeLessThanOrEqual(11);
    ws.sent.length = 0;
    for (let i = 0; i < 300; i++, r.tick(1 / 60)) r.online.offer(still());
    expect(ws.sent.length).toBeGreaterThanOrEqual(4);
    expect(ws.sent.length).toBeLessThanOrEqual(6);
    // what goes out is what the room accepts
    expect(readFromVisitor(ws.sent[0])).not.toBeNull();
  });

  it('plays others back smoothly between their updates', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [[2, 0, null]] });
    // they walk 1 m every tenth of a second
    for (let i = 0; i <= 10; i++) {
      ws.say({ t: 's', id: 2, s: still(i, 0) });
      r.tick(0.1);
    }
    const out = still();
    // shown DELAY behind the last update: between the 9th and 10th metre
    r.tick(-0.1);
    expect(r.online.sample(2, out)).toBe(true);
    expect(out[S.x]).toBeCloseTo(10 - DELAY * 10, 1);
    r.tick(0.05);
    expect(r.online.sample(2, out)).toBe(true);
    expect(out[S.x]).toBeCloseTo(10 - (DELAY - 0.05) * 10, 1);
  });

  it('turns the short way round', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [] });
    const a = still();
    a[S.facing] = 3.0;
    const b = still();
    b[S.facing] = -3.0;
    ws.say({ t: 's', id: 2, s: a });
    r.tick(0.1);
    ws.say({ t: 's', id: 2, s: b });
    r.tick(DELAY - 0.05);
    const out = still();
    r.online.sample(2, out);
    // half way from 3.0 to -3.0 across π, not through 0
    expect(Math.abs(out[S.facing])).toBeGreaterThan(3.0);
  });

  it('hides someone who stops being heard, or is riding', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [] });
    ws.say({ t: 's', id: 2, s: still(0, 0, 0) });
    const out = still();
    r.tick(1);
    expect(r.online.sample(2, out)).toBe(false);
    ws.say({ t: 's', id: 2, s: still() });
    r.tick(1);
    expect(r.online.sample(2, out)).toBe(true);
    r.tick(10);
    expect(r.online.sample(2, out)).toBe(false);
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
      expect(urls).toEqual(['wss://campus.example.workers.dev/room/0']);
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

  it('tries the next room when one is full, and rests when all are', () => {
    const r = setup(ROOMS - 1);
    r.online.start();
    for (let i = 0; i < ROOMS; i++) {
      const ws = r.sockets[i];
      expect(ws.url.endsWith(`/room/${(ROOMS - 1 + i) % ROOMS}`)).toBe(true);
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
    for (let i = 0; i < ROOM_SIZE + 50; i++) ws.say({ t: i % 2 ? 'join' : 's', id: 1000 + i, look: 0, s: still() });
    expect(r.online.count).toBe(ROOM_SIZE);
    // those already in are still heard
    ws.say({ t: 's', id: 1000, s: still(3, 3) });
    expect(r.online.peers.get(1000)!.states.length).toBe(2);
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

  it('never sends a state the room would turn away', () => {
    const r = setup();
    r.online.start();
    const ws = r.sockets[0];
    ws.open();
    ws.say({ t: 'hi', id: 1, look: 0, peers: [] });
    const bad = still();
    bad[S.open] = NaN;
    r.online.offer(bad);
    expect(ws.sent.length).toBe(0);
    r.online.offer(still());
    expect(ws.sent.length).toBe(1);
  });

  it('stops for good when stopped', () => {
    const r = setup();
    r.online.start();
    r.sockets[0].drop();
    r.online.stop();
    expect(r.waits.length).toBe(0);
    expect(r.online.status).toBe('off');
  });

  it('describes the player as the room expects', () => {
    const out = stateOf(
      {
        x: 1,
        y: 2,
        z: 3,
        facing: 0.5,
        speed: 4,
        turnRate: 0,
        airborne: true,
        mode: 'walk',
        showroom: false,
        seat: null,
        jet: { equipped: true, thrust: 0.5 },
        glide: { on: true, open: 1, boost: 0, climb: 0.1, turn: 0.2, speed: 25 },
      },
      new Array(STATE_LENGTH).fill(0),
    );
    expect(out[S.flags]).toBe(FLAG.airborne | FLAG.jet | FLAG.gliding | FLAG.shown);
    expect(cleanState(out)).not.toBeNull();
  });

  it('shows you on a ride, and how fast it’s going; but not in the garage, or sat at the chess table', () => {
    const p = { x: 1, y: 2, z: 3, facing: 0.5, speed: -14, turnRate: 0.3, airborne: false, mode: 'ride', showroom: false, seat: null as unknown, jet: { equipped: true, thrust: 0 }, glide: { on: false, open: 0, boost: 0, climb: 0, turn: 0, speed: 0 } };
    const out = stateOf(p, new Array(STATE_LENGTH).fill(0));
    // (the jetpack's put away for it)
    expect(out[S.flags]).toBe(FLAG.shown | FLAG.riding);
    expect(out[S.speed]).toBe(14);
    expect(cleanState(out)![S.flags]).toBe(FLAG.shown | FLAG.riding);
    for (const hidden of [{ showroom: true }, { seat: {} }]) expect(stateOf({ ...p, ...hidden }, out)[S.flags] & FLAG.shown).toBe(0);
  });
});
