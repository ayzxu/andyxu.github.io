/* buskMusic — the buskers' music: Andy's top 10, the same 30-second
   previews the Music window plays (Apple's public iTunes Search API, found
   at runtime), heard from where each busker stands. Each spot plays its
   songs one after another while you're within earshot; walk away and it
   lets go, so only the spot you're near fetches anything.

   Where the preview files may be read by the page (they're served for any
   site), each is decoded and played through Web Audio: turned down with
   distance and panned to where it comes from. Where they can't, it falls
   back to plain audio elements turned down by their volume (or, on phones
   that don't let a page set that, simply heard close by). Nothing plays
   until the first click or key in the campus, and nothing while the campus
   is muted, hidden or the Music window is playing.

   iPhones need three things more. Each audio element may only ever start
   if it was first asked to play inside a tap, so every spot's element is
   made and asked in the first one, before it has a song. Web Audio stays
   silent while the ring/silent switch is on, unless the page says it's
   playing music (Safari's audioSession), so it says so while a busker is
   heard, and goes back to the default when none is, so the campus doesn't
   cut off music from other apps for nothing. And a phone call or another
   app can pause the music's AudioContext, which is resumed when it can. */

import * as THREE from 'three';
import { findPreview } from '../../lib/itunesPreview';
import { FALLBACK_TRACKS, loadTopTracks, type TopTrack } from '../../lib/topTracks';
import { deskMusic } from '../../lib/nowPlaying';
import { HEAR, buskGain, buskSpots, playing, songAt, sourceOf } from './busking';

/** The music against the campus's other sounds */
const MIX = 0.55;
/** Decoded songs kept (a 30-second preview is ~10 MB decoded) */
const KEEP = 2;
/** Wait this long after a song can't be had before trying the next */
const RETRY = 4;
/** Where a page can't turn an element down (iPhones): heard from this loud on */
const AUDIBLE = 0.15;

/** Safari's audio session (16.4+): 'playback' plays through the silent switch */
type AudioSession = { type: string };
const audioSession = (): AudioSession | null =>
  (typeof navigator !== 'undefined' && (navigator as unknown as { audioSession?: AudioSession }).audioSession) || null;

type Lane = {
  /** songs moved on since this spot's first */
  turn: number;
  /** the song it's on, once found */
  song: TopTrack | null;
  /** fetching or decoding: don't start another */
  busy: boolean;
  /** not before this (seconds, performance clock): after a failure */
  wait: number;
  /** songs that couldn't be had in a row; past the list's length, give up */
  misses: number;
  // Web Audio
  src: AudioBufferSourceNode | null;
  gain: GainNode | null;
  pan: PannerNode | null;
  // plain audio element
  el: HTMLAudioElement | null;
  /** how loud it's heard here, 0 … 1 */
  level: number;
  /** when an element was last asked to play (a browser may refuse till a tap) */
  asked: number;
};

const now = () => performance.now() / 1000;

export class BuskMusic {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** decoded previews, by address */
  private buffers = new Map<string, Promise<AudioBuffer>>();
  /** 'buffer' until a preview can't be read by the page; then 'element' */
  private mode: 'buffer' | 'element' = 'buffer';
  /** whether this browser lets a page set an audio element's volume */
  private settable = true;
  private tracks: TopTrack[] = FALLBACK_TRACKS;
  private lanes: Lane[];
  private volume = 0;
  private hidden = false;
  private closed = false;
  /** the elements have been asked to play inside a tap */
  private blessed = false;
  /** a silent sound has gone through Web Audio inside a tap (older iPhones) */
  private primed = false;
  /** what this has set the page's audio session to, if anything */
  private session: string | null = null;
  /** when the context was last asked to carry on after something paused it */
  private nudged = -Infinity;
  private v = new THREE.Vector3();

  constructor() {
    this.lanes = buskSpots().map(() => ({ turn: 0, song: null, busy: false, wait: 0, misses: 0, src: null, gain: null, pan: null, el: null, level: 0, asked: -Infinity }));
    void loadTopTracks().then((live) => {
      if (live && !this.closed) this.tracks = live;
    });
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) throw new Error('no Web Audio');
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
      this.mode = 'element';
    }
  }

  /** On a click or a key: let sound start (phones only allow it then) */
  unlock() {
    if (this.closed || this.volume <= 0 || this.hidden) return;
    if (this.ctx) {
      void this.ctx.resume().catch(() => {});
      if (!this.primed) {
        this.primed = true;
        try {
          const s = this.ctx.createBufferSource();
          s.buffer = this.ctx.createBuffer(1, 1, 22050);
          s.connect(this.ctx.destination);
          s.start(0);
        } catch {
          /* nothing to prime */
        }
      }
    }
    // a phone lets an element start only if it was asked inside a tap: ask
    // every spot's now, whether or not it has a song yet (one without isn't
    // heard, and doesn't stop music from other apps)
    for (const l of this.lanes) {
      const el = (l.el ??= this.element());
      if (!el.paused) continue;
      if (l.song && el.getAttribute('src')) {
        if (this.mode === 'element') void el.play().catch(() => {});
      } else if (!this.blessed) {
        void el.play().catch(() => {});
        el.pause();
      }
    }
    this.blessed = true;
  }

  setVolume(v: number) {
    this.volume = v;
    this.sync();
  }

  setHidden(hidden: boolean) {
    this.hidden = hidden;
    this.sync();
  }

  /** Quiet: suspend everything; else carry on */
  private sync() {
    const quiet = this.volume <= 0 || this.hidden;
    if (this.ctx) {
      if (quiet) void this.ctx.suspend();
      else if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    }
    if (quiet) for (const l of this.lanes) if (l.el && !l.el.paused) l.el.pause();
  }

  /** Each frame: who's heard from the camera, and how loud */
  frame(camera: THREE.Camera) {
    if (this.closed) return;
    const quiet = this.volume <= 0 || this.hidden;
    const duck = deskMusic.playing ? 0 : 1;
    const cam = camera.position;
    if (this.ctx) {
      const l = this.ctx.listener;
      const f = camera.getWorldDirection(this.v);
      const t = this.ctx.currentTime;
      if (l.positionX) {
        l.positionX.setTargetAtTime(cam.x, t, 0.03);
        l.positionY.setTargetAtTime(cam.y, t, 0.03);
        l.positionZ.setTargetAtTime(cam.z, t, 0.03);
        l.forwardX.setTargetAtTime(f.x, t, 0.03);
        l.forwardY.setTargetAtTime(f.y, t, 0.03);
        l.forwardZ.setTargetAtTime(f.z, t, 0.03);
        l.upX.value = 0;
        l.upY.value = 1;
        l.upZ.value = 0;
      } else {
        l.setPosition(cam.x, cam.y, cam.z);
        l.setOrientation(f.x, f.y, f.z, 0, 1, 0);
      }
      if (this.master) this.master.gain.setTargetAtTime(quiet ? 0 : this.volume * MIX, t, 0.1);
      // paused by a call or another app ('interrupted' on iPhones): carry on
      if (!quiet && this.ctx.state !== 'running' && now() - this.nudged > 2) {
        this.nudged = now();
        void this.ctx.resume().catch(() => {});
      }
    }
    const spots = buskSpots();
    this.lanes.forEach((lane, i) => {
      const at = sourceOf(i, this.v);
      const d = at.distanceTo(cam);
      const near = d < HEAR;
      const level = buskGain(d, spots[i].kind) * (playing(i) ? 1 : 0) * duck;
      lane.level = near ? level : 0;
      if (!near || quiet) {
        // out of earshot: let it go (it'll be on its next song when you're back)
        if (!near) this.release(lane);
        return;
      }
      if (!this.sounding(lane) && !lane.busy && now() >= lane.wait && lane.misses <= this.tracks.length) void this.start(i, lane);
      if (lane.pan) setPos(lane.pan, at, this.ctx!.currentTime);
      if (lane.gain) lane.gain.gain.setTargetAtTime(level, this.ctx!.currentTime, 0.12);
      if (lane.el && this.mode === 'element' && lane.song) {
        const g = level * this.volume * MIX;
        if (this.settable) lane.el.volume = Math.min(1, g);
        // no volume on this phone: heard only close by
        else lane.el.muted = level < AUDIBLE;
        if (lane.el.paused && now() - lane.asked > 2) {
          lane.asked = now();
          void lane.el.play().catch(() => {});
        }
      }
    });
    this.say(!quiet && this.lanes.some((l) => this.sounding(l) && l.level > 0) ? 'playback' : 'auto');
  }

  /** Tell the page's audio session whether music is playing (and only
      change it once this has, so a page that set its own is left alone) */
  private say(type: 'playback' | 'auto') {
    if (type === (this.session ?? 'auto')) return;
    const s = audioSession();
    if (!s) return;
    try {
      s.type = type;
      this.session = type;
    } catch {
      /* not allowed here */
    }
  }

  /** What's heard loudest here, for the HUD: "title · artist", or null */
  heard(): string | null {
    if (this.volume <= 0 || this.hidden || deskMusic.playing) return null;
    let best: Lane | null = null;
    for (const l of this.lanes) if (this.sounding(l) && l.level > 0.12 && (!best || l.level > best.level)) best = l;
    return best?.song ? `${best.song.title} · ${best.song.artist}` : null;
  }

  private sounding(l: Lane) {
    return l.src !== null || (this.mode === 'element' && l.song !== null);
  }

  /** Find a spot's song and start it */
  private async start(i: number, lane: Lane) {
    lane.busy = true;
    const n = this.tracks.length;
    const song = this.tracks[songAt(i, lane.turn, n)];
    try {
      const found = await findPreview(song.title, song.artist);
      if (this.closed) return;
      if (!found) throw new Error('no preview');
      if (this.mode === 'buffer' && this.ctx) {
        try {
          const buffer = await this.decode(found.previewUrl);
          if (this.closed || !this.ctx) return;
          this.release(lane);
          const src = this.ctx.createBufferSource();
          src.buffer = buffer;
          lane.gain ??= this.ctx.createGain();
          lane.gain.gain.value = 0;
          if (!lane.pan) {
            lane.pan = this.ctx.createPanner();
            lane.pan.panningModel = 'equalpower';
            // loudness with distance is buskGain's job; the panner only says where
            lane.pan.distanceModel = 'linear';
            lane.pan.rolloffFactor = 0;
            lane.gain.connect(lane.pan).connect(this.master!);
          }
          src.connect(lane.gain);
          src.onended = () => {
            if (lane.src !== src) return;
            lane.src = null;
            lane.song = null;
            lane.turn++;
          };
          lane.song = song;
          lane.src = src;
          src.start();
          lane.misses = 0;
          return;
        } catch {
          // the file can't be read by the page (or decoded here): plain audio
          // elements from now on
          this.mode = 'element';
        }
      }
      const el = lane.el ?? (lane.el = this.element());
      el.onended = () => {
        el.removeAttribute('src');
        lane.song = null;
        lane.turn++;
      };
      // a song that won't load: the next, after a moment
      el.onerror = () => {
        if (!lane.song || !el.getAttribute('src')) return;
        el.removeAttribute('src');
        lane.song = null;
        lane.turn++;
        lane.misses++;
        lane.wait = now() + RETRY;
      };
      el.preload = 'auto';
      el.volume = 0;
      el.src = found.previewUrl;
      lane.song = song;
      lane.misses = 0;
    } catch {
      // not found, or the network: move on to the next song after a moment
      lane.song = null;
      lane.turn++;
      lane.misses++;
      lane.wait = now() + RETRY;
    } finally {
      lane.busy = false;
    }
  }

  /** An audio element for the fallback (and whether this browser lets a
      page turn one down: iPhones don't) */
  private element(): HTMLAudioElement {
    const a = new Audio();
    a.volume = 0.5;
    if (Math.abs(a.volume - 0.5) > 0.01) this.settable = false;
    a.volume = 0;
    return a;
  }

  private decode(url: string): Promise<AudioBuffer> {
    const hit = this.buffers.get(url);
    if (hit) {
      this.buffers.delete(url);
      this.buffers.set(url, hit);
      return hit;
    }
    const ctx = this.ctx!;
    const p = fetch(url, { mode: 'cors' })
      .then((r) => {
        if (!r.ok) throw new Error(`preview ${r.status}`);
        return r.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data));
    p.catch(() => this.buffers.delete(url));
    this.buffers.set(url, p);
    while (this.buffers.size > KEEP) this.buffers.delete(this.buffers.keys().next().value!);
    return p;
  }

  /** Stop a spot's song */
  private release(lane: Lane) {
    if (!lane.src && !lane.song) return;
    if (lane.src) {
      const src = lane.src;
      lane.src = null;
      try {
        src.stop();
      } catch {
        /* never started */
      }
      src.disconnect();
    }
    if (lane.el && lane.song) {
      lane.el.pause();
      lane.el.removeAttribute('src');
    }
    lane.song = null;
    lane.turn++;
  }

  close() {
    this.closed = true;
    for (const l of this.lanes) this.release(l);
    this.say('auto');
    this.buffers.clear();
    void this.ctx?.close();
  }
}

function setPos(p: PannerNode, at: THREE.Vector3, t: number) {
  if (p.positionX) {
    p.positionX.setTargetAtTime(at.x, t, 0.03);
    p.positionY.setTargetAtTime(at.y, t, 0.03);
    p.positionZ.setTargetAtTime(at.z, t, 0.03);
  } else p.setPosition(at.x, at.y, at.z);
}
