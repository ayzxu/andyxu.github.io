/* A pretend match room for the tests (server/campus-online/src/match.ts, near
   enough), and the time it takes to hear through it: for games between
   copies of the page, each with modules of its own. */

import { expect } from 'vitest';
import { GRACE, PING, PONG, readFromPlayer, type Seat } from '../duelProtocol';

export type Sock = { readyState: number; send(d: string): void; close(c?: number): void; onopen: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: ((e: unknown) => void) | null; onerror: ((e: unknown) => void) | null };
export class Hall {
  t = 0;
  /** there and back, for each of them (s) */
  lag: number[];
  socks: (Sock | null)[] = [null, null, null, null];
  tokens = ['', '', '', ''];
  asked = [false, false, false, false];
  game = 0;
  /** how much has been said (messages, and characters) */
  said = 0;
  chars = 0;
  private due: { at: number; n: number; f: () => void }[] = [];
  private n = 0;
  private last = new Map<string, number>();
  constructor(lag: number[]) {
    this.lag = lag;
  }
  after(s: number, f: () => void) {
    const e = { at: this.t + s, n: this.n++, f };
    this.due.push(e);
    return () => void (this.due = this.due.filter((x) => x !== e));
  }
  private wire(way: string, seat: number, f: () => void) {
    const at = Math.max(this.last.get(way + seat) ?? 0, this.t + (this.lag[seat] / 2) * (0.9 + 0.3 * Math.random()));
    this.last.set(way + seat, at);
    this.after(at - this.t, f);
  }
  tick(dt: number) {
    this.t += dt;
    for (;;) {
      let best: (typeof this.due)[number] | null = null;
      for (const e of this.due) if (e.at <= this.t + 1e-9 && (!best || e.at < best.at || (e.at === best.at && e.n < best.n))) best = e;
      if (!best) return;
      this.due = this.due.filter((x) => x !== best);
      best.f();
    }
  }
  /** gone for good (the page shut) */
  shut = new Set<number>();
  open = (url: string): Sock => {
    const q = new URL(url).searchParams;
    const seat = Number(q.get('as'));
    const s: Sock = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, send: () => {}, close: () => {} };
    if (this.shut.has(seat)) throw new Error('nobody there');
    this.tokens[seat] = q.get('me')!;
    this.after(this.lag[seat], () => {
      s.readyState = 1;
      this.socks[seat] = s;
      s.onopen?.({});
      this.state();
    });
    s.send = (d) => this.wire('up', seat, () => this.socks[seat] === s && this.hear(seat as Seat, d, s));
    s.close = () => {
      s.readyState = 3;
      this.wire('up', seat, () => this.socks[seat] === s && this.gone(seat));
    };
    return s;
  };
  /** cut off: their place kept a while, and then not */
  cut(seat: number) {
    const s = this.socks[seat]!;
    s.readyState = 3;
    this.gone(seat);
    s.onclose?.({ code: 1006 });
  }
  private gone(seat: number) {
    this.socks[seat] = null;
    this.state();
    this.after(GRACE, () => !this.socks[seat] && (this.tokens[seat] = ''));
  }
  private tell(seat: number, text: string) {
    const s = this.socks[seat];
    if (s) this.wire('down', seat, () => s.onmessage?.({ data: text }));
  }
  private state() {
    const here = this.socks.map(Boolean);
    for (let me = 0; me < 4; me++) this.tell(me, JSON.stringify({ t: 'duel', me, here, game: this.game, kicks: ['', ''] }));
  }
  private hear(seat: Seat, d: string, s: Sock) {
    if (d === PING) return this.wire('down', seat, () => s.onmessage?.({ data: PONG }));
    this.said++;
    this.chars += d.length;
    const m = readFromPlayer(d);
    expect(m, d.slice(0, 200)).not.toBeNull();
    if (!m) return;
    if (m.t === 'bye') return this.gone(seat);
    if (m.t === 'again') {
      this.asked[seat] = true;
      if (this.socks.every((x, i) => !x || this.asked[i])) {
        this.game++;
        this.asked.fill(false);
        return this.state();
      }
    }
    for (let i = 0; i < 4; i++) if (i !== seat) this.tell(i, JSON.stringify(m.t === 'g' ? { ...m, by: seat } : m));
  }
}

/** What a page's connection needs, in this room: its sockets, and its clock */
export const lineTo = (room: Hall) => ({
  url: 'https://room.example',
  now: () => room.t,
  open: (u: string) => room.open(u),
  later: (f: () => void, s: number) => room.after(s, f),
  every: (f: () => void, s: number) => {
    let stop = () => {};
    const go = () => {
      stop = room.after(s, () => {
        f();
        go();
      });
    };
    go();
    return () => stop();
  },
});
