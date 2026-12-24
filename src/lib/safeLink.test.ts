import { afterEach, describe, expect, it, vi } from 'vitest';
import { jplUrl } from './asteroids';
import { loadTopTracks } from './topTracks';

describe('links from other people', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps an object’s page at JPL, over https, and nothing else', () => {
    const page = 'https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=2465633';
    expect(jplUrl(page)).toBe(page);
    expect(jplUrl('http://ssd.jpl.nasa.gov/sbdb.cgi?sstr=2465633')).toBe('https://ssd.jpl.nasa.gov/sbdb.cgi?sstr=2465633');
    for (const bad of ['javascript:alert(1)', 'https://ssd.jpl.nasa.gov.evil.example/', 'https://evil.example/#ssd.jpl.nasa.gov', '', undefined, 7]) expect(jplUrl(bad)).toBeNull();
  });

  it('keeps a song’s page on Spotify; one that’s anywhere else still has its row, without the link', async () => {
    const song = (url: unknown) => ({ title: 'Song', artist: 'Someone', album: 'Album', time: '3:00', url });
    const good = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ tracks: [song(good), song('javascript:alert(1)'), song('https://open.spotify.com.evil.example/x'), song('')] })));
    expect((await loadTopTracks())?.map((t) => t.url)).toEqual([good, undefined, undefined, undefined]);
  });
});
