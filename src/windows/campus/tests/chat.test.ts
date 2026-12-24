/* The chat: what can be said (onlineProtocol.ts), who's shown what and for
   how long (chat.ts), and where on the screen it goes (chatPlace.ts). */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_MOST, cleanChat, LOOKS, MAX_MESSAGE, readFromRoom, readFromVisitor } from '../onlineProtocol';
import { CLEAR, placeSaid, spread, type Box, type Put } from '../chatPlace';
import { GHOSTS } from '../ghosts';

describe('what can be said', () => {
  it('is what was typed, on one line, and no longer than there’s room for', () => {
    expect(cleanChat('hey, want to play volleyball?')).toBe('hey, want to play volleyball?');
    expect(cleanChat('  two\n lines\tand   gaps ')).toBe('two lines and gaps');
    expect(cleanChat('é 你好 ¡hola! 🏐')).toBe('é 你好 ¡hola! 🏐');
    // (a family's one emoji of several, joined)
    expect(cleanChat('👨‍👩‍👧')).toBe('👨‍👩‍👧');
    expect([...cleanChat('🏐'.repeat(200))!]).toHaveLength(CHAT_MOST);
  });

  it('can’t hide anything, turn the text about, or climb over what’s above it', () => {
    expect(cleanChat('a\u202eb\u200bc\u0007d')).toBe('abcd');
    expect(cleanChat('z' + '\u0335'.repeat(60))!.length).toBeLessThanOrEqual(4);
  });

  it('is nothing at all if there’s nothing to see', () => {
    for (const bad of ['', '   ', '\u200b\u200d', '\u3164\u3164', '\u2800', null, 7, {}, ['hi']]) expect(cleanChat(bad), JSON.stringify(bad)).toBeNull();
  });

  it('fits in a message, however it’s written, and is checked on both sides', () => {
    for (const c of ['"', '\\', '🏐', 'é']) expect(JSON.stringify({ m: cleanChat(c.repeat(300)) }).length).toBeLessThan(MAX_MESSAGE);
    expect(readFromVisitor('{"m":" hi "}')).toEqual({ m: 'hi' });
    expect(readFromVisitor('{"m":""}')).toBeNull();
    expect(readFromRoom('{"t":"m","id":3,"m":"hi"}')).toEqual({ t: 'm', id: 3, m: 'hi' });
    expect(readFromRoom('{"t":"m","id":-1,"m":"hi"}')).toBeNull();
    expect(readFromRoom('{"t":"hush"}')).toEqual({ t: 'hush' });
  });

  it('is said by a ghost you can tell from the others', () => {
    expect(GHOSTS).toHaveLength(LOOKS);
    expect(new Set(GHOSTS.map((g) => g.name)).size).toBe(LOOKS);
    expect(new Set(GHOSTS.map((g) => g.glow)).size).toBe(LOOKS);
  });
});

/* --- Saying it, and hearing it ------------------------------------------------------------- */

class Socket {
  static last: Socket;
  readyState = 1;
  sent: string[] = [];
  onopen = null;
  onclose: ((e: unknown) => void) | null = null;
  onerror = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor() {
    Socket.last = this;
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {}
  hear(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
}

async function page(room: boolean) {
  vi.resetModules();
  vi.stubEnv('VITE_CAMPUS_ONLINE_URL', room ? 'https://room.example' : '');
  vi.stubGlobal('WebSocket', Socket);
  const C = await import('../chat');
  const { campusRoom } = await import('../gotNext');
  if (room) {
    campusRoom!.start();
    Socket.last.hear({ t: 'hi', id: 7, look: 1, peers: [[9, 4, null]] });
  }
  return { ...C, sent: () => Socket.last.sent, hear: (m: unknown) => Socket.last.hear(m), room: campusRoom };
}
const texts = (c: { said: { id: number; text: string }[] }) => c.said.map((s) => [s.id, s.text]);

describe('saying it', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('goes to the room, and is over your head once it’s gone out, as everyone has it', async () => {
    const p = await page(true);
    expect(p.say('  hello  ')).toBe(true);
    expect(p.sent()).toEqual(['{"m":"hello"}']);
    expect(p.chat.said).toEqual([]);
    p.hear({ t: 'm', id: 7, m: 'he**o' });
    expect(texts(p.chat)).toEqual([[p.YOU, 'he**o']]);
    // and what the other says is over theirs, in their colour
    p.hear({ t: 'm', id: 9, m: 'hi!' });
    expect(p.chat.said[1]).toMatchObject({ id: 9, look: 4, text: 'hi!' });
    // for as long as it takes to read
    vi.advanceTimersByTime(3000);
    expect(p.chat.said).toHaveLength(2);
    vi.advanceTimersByTime(2000);
    expect(p.chat.said).toEqual([]);
    expect(p.chat.note).toBe('');
  });

  it('says so if it never went, or you’re going on a bit', async () => {
    const p = await page(true);
    p.say('anyone?');
    vi.advanceTimersByTime(3100);
    expect(p.chat.note).toMatch(/didn’t get through/);
    vi.advanceTimersByTime(4000);
    expect(p.chat.note).toBe('');
    p.say('and another thing');
    p.hear({ t: 'hush' });
    expect(p.chat.note).toMatch(/One at a time/);
    vi.advanceTimersByTime(10_000);
    // cut off: only you see it, and you're told
    Socket.last.onclose?.({ code: 1006 });
    p.say('hello?');
    expect(texts(p.chat)).toEqual([[p.YOU, 'hello?']]);
    expect(p.chat.note).toMatch(/not connected/);
    p.room!.stop();
  });

  it('works by yourself, on a site with no room', async () => {
    const p = await page(false);
    expect(p.say('talking to myself')).toBe(true);
    expect(texts(p.chat)).toEqual([[p.YOU, 'talking to myself']]);
    expect(p.chat.note).toBe('');
    expect(p.say('  ')).toBe(false);
    expect(p.chat.said).toHaveLength(1);
  });

  it('has no more than a few up over anyone, the newest last', async () => {
    const p = await page(true);
    for (let i = 0; i < 6; i++) p.hear({ t: 'm', id: 9, m: `${i}` });
    p.hear({ t: 'm', id: 7, m: 'ok' });
    expect(texts(p.chat)).toEqual([[9, '3'], [9, '4'], [9, '5'], [p.YOU, 'ok']]);
  });

  it('keeps what you’d half written, and shows you writing only while you are', async () => {
    const p = await page(true);
    p.openChat();
    expect(p.youWriting()).toBe(false);
    p.chat.draft = 'wait for m';
    expect(p.youWriting()).toBe(true);
    p.closeChat('wait for m');
    expect(p.youWriting()).toBe(false);
    p.openChat();
    expect(p.chat.draft).toBe('wait for m');
    // sent: gone, and the box going isn't something being written
    p.closeChat('');
    p.closeChat('wait for m');
    expect(p.chat.draft).toBe('');
    // somebody else is, till they've said it
    p.writing(9, true);
    expect([...p.chat.writing]).toEqual([9]);
    p.hear({ t: 'm', id: 9, m: 'there' });
    expect(p.chat.writing.size).toBe(0);
  });

  it('knows who’s in a game with you: they’re on the court already, so their ghost isn’t', async () => {
    const p = await page(true);
    const N = await import('../gotNext');
    const go = vi.fn();
    N.playedBy('volley', { go, off: () => {} });
    N.callNext('volley');
    expect(N.playingWith(9)).toBe(false);
    p.hear({ t: 'go', c: 1, code: 'ABC234', ids: [9, 7] });
    expect(go).toHaveBeenCalledWith('ABC234', 1, 2, [expect.any(String), expect.any(String)]);
    expect([7, 8, 9].map(N.playingWith)).toEqual([false, false, true]);
    N.neverMind();
    expect(N.playingWith(9)).toBe(false);
  });

  it('greets you once, the first time there’s anyone here', async () => {
    const p = await page(true);
    const met = vi.fn();
    p.onMet(met);
    p.someoneHere(false);
    expect(met).not.toHaveBeenCalled();
    p.someoneHere(true);
    p.someoneHere(false);
    p.someoneHere(true);
    expect(met).toHaveBeenCalledTimes(1);
    expect(p.chat.company).toBe(true);
  });
});

/* --- Where it goes ----------------------------------------------------------------------------- */

describe('where it goes', () => {
  const [W, H, w, h] = [800, 500, 160, 40];
  const at = (right: number, up: number, ahead: number): Put => ({ ...placeSaid(right, up, ahead, Math.tan(0.6), W, H, w, h, { x: 0, y: 0, k: 1, edge: false }) });

  it('is over their head, a little smaller further off', () => {
    const p = at(0, 0, 8);
    expect(p).toEqual({ x: W / 2, y: H / 2, k: 1, edge: false });
    expect(at(2, 0, 8).x).toBeGreaterThan(p.x);
    expect(at(0, 1, 8).y).toBeLessThan(p.y);
    expect(at(0, 0, 200).k).toBeLessThan(1);
    expect(at(0, 0, 200).k).toBeGreaterThan(0.7);
  });

  it('stays all in the picture, on their side of it, wherever they are', () => {
    for (let a = 0; a < Math.PI * 2; a += 0.1)
      for (const up of [-20, 0, 20]) {
        const p = at(Math.sin(a) * 30, up, Math.cos(a) * 30);
        expect(p.x - (w * p.k) / 2).toBeGreaterThanOrEqual(CLEAR.side - 0.01);
        expect(p.x + (w * p.k) / 2).toBeLessThanOrEqual(W - CLEAR.side + 0.01);
        expect(p.y - h * p.k).toBeGreaterThanOrEqual(CLEAR.top - 0.01);
        expect(p.y).toBeLessThanOrEqual(H - CLEAR.foot);
        // (behind you, on the side to turn to)
        if (Math.cos(a) < -0.1 && Math.abs(Math.sin(a)) > 0.1) {
          expect(p.edge).toBe(true);
          expect(Math.sign(p.x - W / 2)).toBe(Math.sign(Math.sin(a)));
        }
      }
  });

  it('can all be read when they’re stood together, the nearest where it was', () => {
    const boxes: Box[] = [
      { x: 400, y: 300, w: 160, h: 40 },
      { x: 420, y: 305, w: 140, h: 40 },
      { x: 390, y: 290, w: 200, h: 60 },
      { x: 700, y: 300, w: 100, h: 40 },
    ];
    spread(boxes);
    expect(boxes[0].y).toBe(300);
    expect(boxes[3].y).toBe(300);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < i; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        const apart = Math.abs(a.x - b.x) * 2 >= a.w + b.w || a.y <= b.y - b.h || b.y <= a.y - a.h;
        expect(apart, `${i} and ${j}`).toBe(true);
      }
  });
});
