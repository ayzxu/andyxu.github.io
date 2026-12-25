/* Down the side (feed.ts, Feed.tsx): what's said, who's come and gone, and
   who's waiting for a game, with the way there; each there while it's news. */

import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
}

/** A page in the room as visitor 7, with these others (id, and look) in it */
async function page(others: [number, number][] = []) {
  vi.resetModules();
  vi.stubEnv('VITE_CAMPUS_ONLINE_URL', 'https://room.example');
  vi.stubGlobal('WebSocket', Socket);
  const [F, N, C] = await Promise.all([import('../feed'), import('../gotNext'), import('../chat')]);
  for (const court of ['hoops', 'volley', 'tennis'] as const) N.playedBy(court, { go: () => {}, off: () => {} });
  N.campusRoom!.start();
  const hear = (m: unknown) => Socket.last.onmessage!({ data: JSON.stringify(m) });
  hear({ t: 'hi', id: 7, look: 5, peers: others.map(([id, look]) => [id, look, null, null, 0]) });
  /** what's up now, and what's still kept */
  const up = () => F.feed.entries.filter((e) => e.state === 'new').map((e) => `${e.who} ${e.text}`);
  const kept = () => F.feed.entries.map((e) => `${e.who} ${e.text}`);
  return { F, N, C, hear, up, kept };
}
const HOOPS = 2;
const TENNIS = 3;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('who’s waiting for a game', () => {
  it('is said as they do, with somewhere to go, and again now and then while they still are', async () => {
    const p = await page([[9, 0]]);
    p.hear({ t: 'next', c: [[HOOPS, [9], []]] });
    expect(p.up()).toContain('Teal is waiting for basketball');
    expect(p.F.offered()).toBe('hoops');
    // it fades, and there's nothing to press; and in a while it's said again
    vi.advanceTimersByTime(27_000);
    expect(p.up()).toEqual([]);
    expect(p.F.offered()).toBeNull();
    vi.advanceTimersByTime(64_000);
    expect(p.up()).toEqual(['Teal is still waiting for basketball']);
    expect(p.F.offered()).toBe('hoops');
    // they've gone off it: nor any more reminders
    p.hear({ t: 'next', c: [] });
    expect(p.F.offered()).toBeNull();
    vi.advanceTimersByTime(300_000);
    expect(p.kept().filter((x) => x.includes('basketball'))).toHaveLength(2);
  });

  it('is only the latest for each court, with how many there are, whatever else is said of the lines', async () => {
    const p = await page([[9, 0], [11, 1], [12, 2]]);
    vi.advanceTimersByTime(20_000);
    p.hear({ t: 'next', c: [[HOOPS, [9], []]] });
    p.hear({ t: 'next', c: [[HOOPS, [9, 11], []], [TENNIS, [12], []]] });
    p.hear({ t: 'next', c: [[HOOPS, [9, 11], []], [TENNIS, [12], []]] });
    expect(p.up()).toEqual(['Amber is up for basketball: 2 of 4', 'Green is waiting for tennis']);
    expect(p.F.offered()).toBe('tennis');
    // off they go to play
    p.hear({ t: 'next', c: [[HOOPS, [], [9, 11]], [TENNIS, [12], []]] });
    expect(p.up()).toEqual(['Green is waiting for tennis']);
  });

  it('isn’t you, nor anywhere to go when you’re in the line yourself; nor for a game that isn’t played so', async () => {
    const p = await page([[9, 0]]);
    vi.advanceTimersByTime(20_000);
    p.N.callNext('hoops');
    p.hear({ t: 'next', c: [[HOOPS, [7], []]] });
    expect(p.up()).toEqual([]);
    p.hear({ t: 'next', c: [[HOOPS, [7, 9], []]] });
    expect(p.up()).toEqual(['Teal is up for basketball: 2 of 4']);
    expect(p.F.offered()).toBeNull();
    p.hear({ t: 'next', c: [[HOOPS, [7, 9], []], [5, [9], []]] });
    expect(p.up()).toHaveLength(1);
  });
});

describe('who’s come, and gone', () => {
  it('is said once, and not for a connection that’s dropped and picked up', async () => {
    const p = await page([[9, 0], [11, 1]]);
    expect(p.up()).toEqual(['Teal and Amber are here']);
    p.hear({ t: 'join', id: 12, look: 2 });
    p.hear({ t: 'join', id: 12, look: 2 });
    expect(p.up()).toEqual(['Teal and Amber are here', 'Green is here']);
    p.hear({ t: 'bye', id: 12 });
    vi.advanceTimersByTime(2000);
    p.hear({ t: 'join', id: 13, look: 2 });
    vi.advanceTimersByTime(10_000);
    expect(p.kept()).toEqual(['Teal and Amber are here', 'Green is here']);
    p.hear({ t: 'bye', id: 13 });
    expect(p.up()).toEqual([]);
    vi.advanceTimersByTime(5000);
    expect(p.up()).toEqual(['Green left']);
    // (nor is it all gone through again when it's yours that's dropped)
    p.hear({ t: 'hi', id: 8, look: 5, peers: [[9, 0, null, null, 0]] });
    expect(p.up()).toEqual(['Green left']);
  });
});

describe('down the side', () => {
  type How = { shows?: 'all' | 'chat' | 'games'; others?: boolean; free?: boolean; near?: string | null };
  async function said() {
    const p = await page([[9, 0]]);
    const { Feed } = await import('../Feed');
    p.hear({ t: 'm', id: 9, m: 'anyone for <hoops>?' });
    p.hear({ t: 'next', c: [[HOOPS, [9], []]] });
    const html = (x: How = {}) => renderToStaticMarkup(<Feed shows={x.shows ?? 'all'} others={x.others ?? true} free={x.free ?? true} near={x.near ?? null} keys onGo={() => {}} onJoin={() => {}} />);
    /** its lines, as they read, and what each is at */
    const lines = (x?: How) => [...html(x).matchAll(/<p [^>]*data-state="(\w+)"[^>]*>(.*?)<\/p>/g)].map((m) => `${m[2].replace(/<button.*?>/, ' [').replace('</button>', ']').replace(/<kbd.*?>/, ' ').replace(/<.*?>/g, '')}${m[1] === 'new' ? '' : ` (${m[1]})`}`);
    return { ...p, html, lines };
  }

  it('has the way there on it, and N to go; and once you’re there, it’s to join', async () => {
    const p = await said();
    expect(p.lines()).toEqual(['Teal is here', 'Teal: anyone for &lt;hoops&gt;?', 'Teal is waiting for basketball [Go there N]']);
    expect(p.lines({ near: 'hoops' })[2]).toBe('Teal is waiting for basketball [Join N]');
    // (by another court, N's for that one)
    expect(p.lines({ near: 'tennis' })[2]).toBe('Teal is waiting for basketball [Go there]');
    // in a game yourself, it's only to know
    expect(p.lines({ free: false })[2]).toBe('Teal is waiting for basketball');
  });

  it('fades, and is all there again with the box you write in open', async () => {
    const p = await said();
    vi.advanceTimersByTime(12_500);
    expect(p.lines()).toEqual(['Teal: anyone for &lt;hoops&gt;? (going)', 'Teal is waiting for basketball [Go there N]']);
    vi.advanceTimersByTime(30_000);
    expect(p.lines()).toEqual([]);
    p.C.openChat();
    expect(p.lines()).toEqual(['Teal is here', 'Teal: anyone for &lt;hoops&gt;?', 'Teal is waiting for basketball [Go there]']);
    p.C.closeChat();
    expect(p.lines()).toEqual([]);
  });

  it('is what you’ve said you want to see', async () => {
    const p = await said();
    expect(p.lines({ shows: 'chat' })).toEqual(['Teal: anyone for &lt;hoops&gt;?']);
    expect(p.lines({ shows: 'games' })).toEqual(['Teal is waiting for basketball [Go there N]']);
    expect(p.html({ others: false })).not.toContain('anyone for');
  });

  it('keeps no more than there’s any use for', async () => {
    const p = await page();
    for (let i = 0; i < 200; i++) p.F.lineSaid(null, `line ${i}`);
    expect(p.F.feed.entries.length).toBeLessThanOrEqual(60);
    expect(p.kept()[p.F.feed.entries.length - 1]).toBe('You line 199');
  });
});
