import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Your own body is in these files: if they don't come, you're the stand-in. */
const reply = (n: number) => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(n), blob: () => Promise.reject(new TypeError('Failed to fetch')) });
const fresh = async () => {
  vi.resetModules();
  return import('../peopleFiles');
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the people’s files', () => {
  it('are never read as a blob, which Chrome can’t do while they’re still being preloaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => reply(url.endsWith('.gz') ? 20 : 7)));
    const { fetchPeople } = await fresh();
    const [bin, picture] = await fetchPeople();
    expect(bin.byteLength).toBe(20);
    expect([picture.size, picture.type]).toEqual([7, 'image/webp']);
  });

  it('are asked for again when one doesn’t come, or comes back an error', async () => {
    let n = 0;
    const fetched = vi.fn(async (url: string) => {
      if (!url.endsWith('.gz')) return reply(7);
      n++;
      if (n === 1) throw new TypeError('Failed to fetch');
      return n === 2 ? { ...reply(0), ok: false, status: 503 } : reply(20);
    });
    vi.stubGlobal('fetch', fetched);
    const { fetchPeople } = await fresh();
    const got = fetchPeople();
    await vi.runAllTimersAsync();
    expect((await got)[0].byteLength).toBe(20);
    expect(n).toBe(3);
    // (and once they're here, that's that)
    await fetchPeople();
    expect(fetched).toHaveBeenCalledTimes(4);
  });

  it('don’t stay failed: whoever asks after that starts afresh', async () => {
    let down = true;
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (down) throw new TypeError('Failed to fetch');
      return reply(5);
    }));
    const { fetchPeople, AGAIN } = await fresh();
    const failed = expect(fetchPeople()).rejects.toThrow('Failed to fetch');
    await vi.runAllTimersAsync();
    await failed;
    expect(fetch).toHaveBeenCalledTimes(2 * (AGAIN.length + 1));
    down = false;
    expect((await fetchPeople())[0].byteLength).toBe(5);
  });
});
