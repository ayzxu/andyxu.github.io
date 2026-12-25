/* sounds — tiny fire-and-forget audio helpers for System 1 sound effects.
   All playback is best-effort: if the browser blocks or fails to play a clip
   (autoplay policy, unsupported codec), the UI carries on silently. */

import bassoUrl from '../assets/audio/basso.wav';
import clickUrl from '../assets/audio/click.mp3';
import startupDesktopUrl from '../assets/audio/startup-desktop.mp3';
import startupIphoneUrl from '../assets/audio/startup-iphone.mp3';

// Chess clips — filenames denominate the game event they accompany
import chessCaptureUrl from '../assets/audio/chess/capture.mp3';
import chessCastleUrl from '../assets/audio/chess/castle.mp3';
import chessGameEndUrl from '../assets/audio/chess/game-end.mp3';
import chessGameStartUrl from '../assets/audio/chess/game-start.mp3';
import chessIllegalUrl from '../assets/audio/chess/illegal.mp3';
import chessMoveCheckUrl from '../assets/audio/chess/move-check.mp3';
import chessMoveOpponentUrl from '../assets/audio/chess/move-opponent.mp3';
import chessMoveSelfUrl from '../assets/audio/chess/move-self.mp3';
import chessPromoteUrl from '../assets/audio/chess/promote.mp3';


/* --- Mute & volume (SFX controls in the menu bar) ------------------------- */

const MUTE_STORAGE_KEY = 'sfx-muted';
const VOLUME_STORAGE_KEY = 'sfx-volume';

function readStoredMute(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false; // storage unavailable (private mode, etc.)
  }
}

function readStoredVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null || raw.trim() === '') return 0.7;
    const parsed = Number(raw);
    // a garbled value falls back to the default, not full blast
    return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0.7;
  } catch {
    return 0.7;
  }
}

let muted = readStoredMute();
let masterVolume = readStoredVolume();

/* The menu bar and Settings both show volume and mute; each listens here so a
   change made in one shows up in the other */
const sfxListeners = new Set<() => void>();
const notifySfx = () => sfxListeners.forEach((fn) => fn());

export function subscribeSfx(fn: () => void): () => void {
  sfxListeners.add(fn);
  return () => sfxListeners.delete(fn);
}

/** Master SFX volume, 0–1. Scales every clip's own mix level. */
export function getSfxVolume(): number {
  return masterVolume;
}

/** Set master SFX volume (clamped to 0–1); persists across reloads. */
export function setSfxVolume(value: number): void {
  masterVolume = Math.min(1, Math.max(0, value));
  try {
    localStorage.setItem(VOLUME_STORAGE_KEY, String(masterVolume));
  } catch {
    /* storage unavailable — volume still applies for this session */
  }
  notifySfx();
}

/** Whether all sound effects are currently muted. */
export function isSfxMuted(): boolean {
  return muted;
}

/** Mute/unmute every sound effect; the choice persists across reloads. */
export function setSfxMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, value ? '1' : '0');
  } catch {
    /* storage unavailable — mute still applies for this session */
  }
  notifySfx();
}

/* --- Preloading ------------------------------------------------------------
   `new Audio(url)` only starts downloading when it's created, so a clip
   played for the first time lags behind the UI by its fetch+decode time.
   For sounds that must land on a precise beat (the startup chime against the
   boot animation), we buffer them ahead of time and play the warm element. */
const preloaded = new Map<string, HTMLAudioElement>();

function preload(url: string): void {
  if (preloaded.has(url)) return;
  try {
    const audio = new Audio(url);
    audio.preload = 'auto';
    preloaded.set(url, audio);
  } catch {
    /* no audio support — play() will fall back to a cold element */
  }
}

/** Warm the startup chime this device will play: App calls it as a startup
    film begins (long before power-on, which is seconds into it) and as the
    machine shuts down (before it can be switched back on). Not on a link to
    a window, which opens on the desktop with no chime: on a slow line that
    window wants the bandwidth. */
export function warmStartupChime(compact: boolean): void {
  preload(compact ? startupIphoneUrl : startupDesktopUrl);
}
// The AndyAI tour clicks right after boot — warm its mouse click too.
preload(clickUrl);

function play(url: string, volume = 1): void {
  if (muted || masterVolume <= 0) return;
  try {
    const audio = preloaded.get(url) ?? new Audio(url);
    audio.currentTime = 0;
    audio.volume = Math.min(1, Math.max(0, volume * masterVolume));
    void audio.play().catch(() => {});
  } catch {
    /* no audio support — stay silent */
  }
}

/** Classic "Basso" error beep — e.g. dropping a folder on the Trash. */
export function playBasso(): void {
  play(bassoUrl, 0.7);
}

/** Startup chime on power-on: Mac chime on desktop, iPhone chime on the
    phone-sized layout (which renders home-screen style app tiles). */
export function playStartupChime(compact: boolean): void {
  play(compact ? startupIphoneUrl : startupDesktopUrl, 0.3);
}

/* --- AndyAI tour clicks ------------------------------------------------------
   One soft mouse click per ghost press-down (releases are silent). Warmed at
   load: the tour plays right after boot and its clicks land on exact beats. */

export function playTourClick(): void {
  play(clickUrl, 0.6);
}

/* --- Synthesized UI sounds (WebAudio, no assets) --------------------------
   A few interface sounds are generated on the fly rather than shipped as
   files — small, tunable, and no download. They share one lazily-created
   AudioContext and, like the sampled clips, stay silent while muted or
   before the browser has unlocked audio (first user gesture). */

let uiCtx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;

/* A running context keeps the browser's audio thread and the sound device
   awake even while it plays nothing, for the rest of the visit. So a few
   seconds after the last sound it is put to sleep, and woken for the next.
   Only a context that has been running is put to sleep: the browser has
   unlocked it by then, so it can be woken from a timer as well as a click. */
const SLEEP_AFTER_MS = 5000;
/* Waking takes about 10 ms. A wake that takes much longer (iOS has
   interrupted the audio, or the browser holds the context back) would play
   the sound late, out of step with what it marks, so that sound is cut off,
   as it would be dropped on a context that isn't running. */
const WAKE_GIVE_UP_MS = 250;
let sleepTimer = 0;
/** Suspended by us, so the next sound wakes it; set before suspend() settles,
    while `state` may still read 'running'. */
let asleep = false;
/** Wakes asked for and not yet settled; a sound asked for meanwhile wakes it too */
let waking = 0;

function sleepLater(ctx: AudioContext): void {
  window.clearTimeout(sleepTimer);
  sleepTimer = window.setTimeout(() => {
    if (ctx.state !== 'running' || waking > 0) return;
    asleep = true;
    void ctx.suspend().catch(() => {});
  }, SLEEP_AFTER_MS);
}

function createUiContext(): AudioContext {
  const ctx = new AudioContext();
  // Whenever it starts running (unlocked by the first gesture, or back from
  // an iOS interruption) it starts counting down to sleep.
  ctx.addEventListener('statechange', () => {
    if (ctx.state === 'running' && !asleep) sleepLater(ctx);
  });
  return ctx;
}

/** Run `fn` with a live, unlocked AudioContext; a no-op when muted, when the
    volume is zero, or before the browser lets audio play. `fn` connects its
    sound to `out`. */
function withAudio(
  fn: (ctx: AudioContext, t: number, level: number, out: AudioNode) => void,
): void {
  if (muted || masterVolume <= 0) return;
  try {
    uiCtx = uiCtx ?? createUiContext();
    const ctx = uiCtx;
    if (asleep || waking > 0) {
      // Put to sleep by us: wake it. The sound is scheduled now, on the
      // stopped clock, so it starts the moment the device is back, however
      // busy the page is with whatever the click set off. Each sound asks to
      // wake, as a click may get through where a timer was held back.
      asleep = false;
      window.clearTimeout(sleepTimer);
      const out = ctx.createGain();
      out.connect(ctx.destination);
      fn(ctx, ctx.currentTime, masterVolume, out);
      const giveUp = window.setTimeout(() => out.disconnect(), WAKE_GIVE_UP_MS);
      waking += 1;
      void ctx
        .resume()
        .finally(() => {
          waking -= 1;
        })
        .then(() => {
          window.clearTimeout(giveUp);
          if (ctx.state === 'running') sleepLater(ctx);
        })
        .catch(() => {});
      return;
    }
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => {}); // unlocks after the first gesture
      return;
    }
    sleepLater(ctx);
    fn(ctx, ctx.currentTime, masterVolume, ctx.destination);
  } catch {
    /* no audio support — stay silent */
  }
}

/** A short buffer of white noise to slice clicks and slides out of. */
function noise(ctx: AudioContext): AudioBuffer {
  if (!noiseBuf || noiseBuf.sampleRate !== ctx.sampleRate) {
    const len = Math.ceil(ctx.sampleRate * 0.2);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/** Quiet tick as a window opens or closes — a touch brighter on open, lower
    on close. Deliberately soft: it fires on every window. */
export function playWindowClick(open: boolean): void {
  withAudio((ctx, t, level, out) => {
    const src = ctx.createBufferSource();
    src.buffer = noise(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = open ? 1500 : 950;
    bp.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16 * level, t);
    gain.gain.exponentialRampToValueAtTime(0.0004, t + 0.03);
    src.connect(bp).connect(gain).connect(out);
    src.start(t);
    src.stop(t + 0.035);
  });
}

/** A soft slide as a Puzzle tile skids into the gap — noise through a
    bandpass whose pitch sweeps down, like something sliding to a stop. */
export function playTileSlide(): void {
  withAudio((ctx, t, level, out) => {
    const src = ctx.createBufferSource();
    src.buffer = noise(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1300, t);
    bp.frequency.exponentialRampToValueAtTime(520, t + 0.09);
    bp.Q.value = 1.1;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.14 * level, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0004, t + 0.1);
    src.connect(bp).connect(gain).connect(out);
    src.start(t);
    src.stop(t + 0.11);
  });
}

/* --- Chess (Andy Chess Bot) ---------------------------------------------- */

const CHESS_SOUNDS = {
  'capture': chessCaptureUrl,
  'castle': chessCastleUrl,
  'game-end': chessGameEndUrl,
  'game-start': chessGameStartUrl,
  'illegal': chessIllegalUrl,
  'move-check': chessMoveCheckUrl,
  'move-opponent': chessMoveOpponentUrl,
  'move-self': chessMoveSelfUrl,
  'promote': chessPromoteUrl,
} as const;

export type ChessSound = keyof typeof CHESS_SOUNDS;

/** One clip per chess event — keys mirror the filenames in assets/audio/chess. */
export function playChessSound(name: ChessSound): void {
  play(CHESS_SOUNDS[name], 0.8);
}

