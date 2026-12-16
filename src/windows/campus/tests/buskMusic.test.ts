import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

/* The music, run against a stand-in for the browser: an AudioContext that
   records what's made of it, audio elements, fetch, and the iTunes lookup. */

vi.mock('../../../lib/itunesPreview', () => ({
  findPreview: vi.fn(async (title: string, artist: string) => ({ previewUrl: `https://audio.example/${encodeURIComponent(title)}.m4a`, trackName: title, artistName: artist, trackTimeMillis: 30000 })),
}));
vi.mock('../../../lib/topTracks', async (orig) => ({
  ...(await orig<typeof import('../../../lib/topTracks')>()),
  loadTopTracks: vi.fn(async () => null),
}));

type Src = { buffer: unknown; started: boolean; stopped: boolean; onended: (() => void) | null; connect: () => void; disconnect: () => void; start: () => void; stop: () => void };
const param = () => ({ value: 0, setTargetAtTime(v: number) { this.value = v; } });
let sources: Src[] = [];
let contexts: FakeCtx[] = [];
/** the sources that play a song (not the silent one that opens Web Audio) */
const songs = () => sources.filter((s) => (s.buffer as { duration?: number } | null)?.duration);

class FakeCtx {
  state = 'running';
  currentTime = 0;
  destination = {};
  listener = { positionX: param(), positionY: param(), positionZ: param(), forwardX: param(), forwardY: param(), forwardZ: param(), upX: param(), upY: param(), upZ: param() };
  constructor() {
    contexts.push(this);
  }
  createGain() {
    return { gain: param(), connect: (n: unknown) => n };
  }
  createPanner() {
    return { positionX: param(), positionY: param(), positionZ: param(), connect: (n: unknown) => n };
  }
  createBufferSource(): Src {
    const s: Src = {
      buffer: null,
      started: false,
      stopped: false,
      onended: null,
      connect() {},
      disconnect() {},
      start() {
        s.started = true;
      },
      stop() {
        s.stopped = true;
      },
    };
    sources.push(s);
    return s;
  }
  createBuffer() {
    return {};
  }
  decodeAudioData = vi.fn(async () => ({ duration: 30 }));
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
  close = vi.fn(async () => {});
}

/** set to make the elements act as an iPhone's: volume always reads 1 */
let fixedVolume = false;

class FakeAudio {
  src = '';
  private v = 1;
  get volume() {
    return fixedVolume ? 1 : this.v;
  }
  set volume(v: number) {
    this.v = v;
  }
  muted = false;
  paused = true;
  preload = '';
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  getAttribute() {
    return this.src || null;
  }
  play = vi.fn(async () => {
    this.paused = false;
  });
  pause() {
    this.paused = true;
  }
  removeAttribute() {
    this.src = '';
  }
}
let audios: FakeAudio[] = [];

const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

let corsOk = true;

beforeEach(() => {
  sources = [];
  contexts = [];
  audios = [];
  corsOk = true;
  fixedVolume = false;
  vi.stubGlobal('window', { AudioContext: FakeCtx });
  vi.stubGlobal('navigator', { audioSession: { type: 'auto' } });
  vi.stubGlobal(
    'Audio',
    class extends FakeAudio {
      constructor() {
        super();
        audios.push(this);
      }
    },
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (!corsOk) throw new TypeError('Failed to fetch');
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
    }),
  );
  vi.stubGlobal('btoa', (s: string) => Buffer.from(s, 'binary').toString('base64'));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function setup() {
  const busking = await import('../busking');
  const { people } = await import('../crowdSim');
  const { BuskMusic } = await import('../buskMusic');
  const { deskMusic } = await import('../../../lib/nowPlaying');
  people.length = 0;
  busking.joinBuskers();
  const spots = busking.buskSpots();
  const cam = new THREE.PerspectiveCamera();
  /** the camera a few metres in front of spot i */
  const at = (i: number, d: number) => {
    const s = spots[i];
    cam.position.set(s.x + Math.sin(s.yaw) * d, s.y + 1.6, s.z + Math.cos(s.yaw) * d);
    cam.lookAt(s.x, s.y + 1.2, s.z);
    cam.updateMatrixWorld();
  };
  return { busking, spots, cam, at, BuskMusic, deskMusic };
}

describe('busk music', () => {
  it('plays the spot you walk up to, and nothing else', async () => {
    const { spots, cam, at, BuskMusic, busking } = await setup();
    const m = new BuskMusic();
    m.setVolume(0.7);
    m.unlock();
    const g = spots.findIndex((s) => s.kind === 'guitar');
    at(g, 4);
    m.frame(cam);
    await flush();
    m.frame(cam);
    expect(songs().length).toBe(1);
    expect(songs()[0].started).toBe(true);
    const first = busking.songAt(g, 0, 10);
    const { FALLBACK_TRACKS } = await import('../../../lib/topTracks');
    expect(m.heard()).toBe(`${FALLBACK_TRACKS[first].title} · ${FALLBACK_TRACKS[first].artist}`);
    // only the one preview fetched
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  it('goes on to the next song when one ends, and lets go when you walk away', async () => {
    const { spots, cam, at, BuskMusic, busking } = await setup();
    const { FALLBACK_TRACKS } = await import('../../../lib/topTracks');
    const m = new BuskMusic();
    m.setVolume(0.7);
    m.unlock();
    const g = spots.findIndex((s) => s.kind === 'dj');
    at(g, 5);
    m.frame(cam);
    await flush();
    songs()[0].onended!();
    m.frame(cam);
    await flush();
    m.frame(cam);
    expect(songs().length).toBe(2);
    const second = FALLBACK_TRACKS[busking.songAt(g, 1, 10)];
    expect(m.heard()).toBe(`${second.title} · ${second.artist}`);
    // walk off past earshot: stopped, and nothing new started
    at(g, 150);
    m.frame(cam);
    await flush();
    m.frame(cam);
    expect(songs()[1].stopped).toBe(true);
    expect(songs().length).toBe(2);
    expect(m.heard()).toBeNull();
  });

  it('is quieter further off, silent while the Music window plays and stops when muted', async () => {
    const { spots, cam, at, BuskMusic, deskMusic } = await setup();
    const m = new BuskMusic();
    m.setVolume(0.7);
    m.unlock();
    const g = spots.findIndex((s) => s.kind === 'boombox');
    at(g, 3);
    m.frame(cam);
    await flush();
    m.frame(cam);
    const lane = () => (m as unknown as { lanes: { gain: { gain: { value: number } } | null }[] }).lanes[g];
    const close = lane().gain!.gain.value;
    at(g, 25);
    m.frame(cam);
    const far = lane().gain!.gain.value;
    expect(close).toBeGreaterThan(0.5);
    expect(far).toBeLessThan(close / 3);
    expect(far).toBeGreaterThan(0);
    deskMusic.playing = true;
    m.frame(cam);
    expect(lane().gain!.gain.value).toBe(0);
    expect(m.heard()).toBeNull();
    deskMusic.playing = false;
    m.setVolume(0);
    expect(contexts[0].suspend).toHaveBeenCalled();
    expect(m.heard()).toBeNull();
  });

  it('falls back to audio elements when the previews cannot be read by the page', async () => {
    corsOk = false;
    const { spots, cam, at, BuskMusic } = await setup();
    const m = new BuskMusic();
    m.setVolume(0.7);
    m.unlock();
    const g = spots.findIndex((s) => s.kind === 'guitar');
    at(g, 3);
    m.frame(cam);
    await flush();
    m.frame(cam);
    // every spot's element was made (and asked to play) in the tap
    expect(audios.length).toBe(spots.length);
    const el = (m as unknown as { lanes: { el: FakeAudio }[] }).lanes[g].el;
    expect(el.src).toMatch(/^https:\/\/audio\.example\//);
    expect(el.play).toHaveBeenCalled();
    const near = el.volume;
    expect(m.heard()).not.toBeNull();
    at(g, 30);
    m.frame(cam);
    expect(near).toBeGreaterThan(0.2);
    expect(el.volume).toBeLessThan(near / 3);
    // too faint there to name the song
    expect(m.heard()).toBeNull();
    // the busker knocked flat: the music stops
    const w = (await import('../busking')).performer(g)!;
    w.fall = 1;
    at(g, 3);
    m.frame(cam);
    expect(el.volume).toBe(0);
    w.fall = 0;
    m.close();
  });

  it('asks every element to play inside the first tap, before any has a song', async () => {
    const { spots, BuskMusic } = await setup();
    const m = new BuskMusic();
    m.setVolume(0.7);
    m.unlock();
    expect(audios.length).toBe(spots.length);
    for (const a of audios) {
      expect(a.play).toHaveBeenCalledTimes(1);
      expect(a.paused).toBe(true);
    }
    // later taps don't ask the empty ones again
    m.unlock();
    for (const a of audios) expect(a.play).toHaveBeenCalledTimes(1);
    m.close();
  });

  it("on an iPhone, plays through the silent switch only while a busker's heard", async () => {
    const { spots, cam, at, BuskMusic } = await setup();
    const session = (navigator as unknown as { audioSession: { type: string } }).audioSession;
    const m = new BuskMusic();
    m.setVolume(0.7);
    m.unlock();
    const g = spots.findIndex((s) => s.kind === 'guitar');
    at(g, 150);
    m.frame(cam);
    expect(session.type).toBe('auto');
    at(g, 4);
    m.frame(cam);
    await flush();
    m.frame(cam);
    expect(session.type).toBe('playback');
    at(g, 150);
    m.frame(cam);
    expect(session.type).toBe('auto');
    at(g, 4);
    m.frame(cam);
    await flush();
    m.frame(cam);
    m.close();
    expect(session.type).toBe('auto');
  });

  it('carries on after a call or another app pauses the music', async () => {
    const { spots, cam, at, BuskMusic } = await setup();
    const m = new BuskMusic();
    m.setVolume(0.7);
    m.unlock();
    at(spots.findIndex((s) => s.kind === 'dj'), 5);
    m.frame(cam);
    const ctx = contexts[0];
    ctx.resume.mockClear();
    ctx.state = 'interrupted';
    m.frame(cam);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    // not over and over
    m.frame(cam);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    m.close();
  });

  it("where volume can't be set, a busker is heard from a few steps off", async () => {
    corsOk = false;
    fixedVolume = true;
    const { spots, cam, at, BuskMusic } = await setup();
    const m = new BuskMusic();
    m.setVolume(0.7);
    m.unlock();
    const g = spots.findIndex((s) => s.kind === 'guitar');
    at(g, 6);
    m.frame(cam);
    await flush();
    m.frame(cam);
    const el = (m as unknown as { lanes: { el: FakeAudio }[] }).lanes[g].el;
    expect(el.src).not.toBe('');
    expect(el.muted).toBe(false);
    at(g, 40);
    m.frame(cam);
    expect(el.muted).toBe(true);
    m.close();
  });

  it('makes nothing until the campus has been clicked', async () => {
    const { spots, cam, at, BuskMusic } = await setup();
    const m = new BuskMusic();
    // volume never set: as when the campus is muted or not yet started
    at(spots.findIndex((s) => s.kind === 'guitar'), 3);
    m.frame(cam);
    await flush();
    expect(songs().length).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
});
