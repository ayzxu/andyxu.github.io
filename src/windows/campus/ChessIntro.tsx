/* ChessIntro — sitting down at the chess table is a challenge accepted, so
   it gets an entrance: the view blinks dark twice, a chessboard spirals in over
   it square by square from the edges to the middle, the screen splits on a
   diagonal with your king sliding in from one side and your opponent's from
   the other, VS slams down between them, and a text box types out the
   challenge before the whole thing opens out onto the table and the game.
   A little chiptune sting plays under it (at the campus's volume). Any key
   or click skips it; reduced motion never sees it. */

import { useEffect, useMemo, useRef, useState } from 'react';

/** Seconds, start to finish */
const LENGTH = 3.6;
/** Seconds a skip takes to fade it out (a cut straight to the table jumps) */
const SKIP_FADE = 0.22;
/** Seconds at the end it spends opening out onto the table (App.css chess-intro-out) */
const OPEN_OUT = 0.4;
const COLS = 8;
const ROWS = 8;

/** The squares in spiral order, outside in: each one's place in the order */
function spiral(cols: number, rows: number): number[] {
  const order: number[] = new Array(cols * rows);
  let top = 0;
  let left = 0;
  let bottom = rows - 1;
  let right = cols - 1;
  let n = 0;
  while (top <= bottom && left <= right) {
    for (let c = left; c <= right; c++) order[top * cols + c] = n++;
    for (let r = top + 1; r <= bottom; r++) order[r * cols + right] = n++;
    if (top < bottom) for (let c = right - 1; c >= left; c--) order[bottom * cols + c] = n++;
    if (left < right) for (let r = bottom - 1; r > top; r--) order[r * cols + left] = n++;
    top++;
    left++;
    bottom--;
    right--;
  }
  return order;
}

/** A short sting: a rising arpeggio in square waves, a thump for VS, and a
    two-note flourish as the text comes up */
function sting(volume: number) {
  if (volume <= 0) return () => {};
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => {};
  const ctx = new Ctx();
  const out = ctx.createGain();
  out.gain.value = 0.16 * volume;
  out.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.02;
  const note = (freq: number, at: number, len: number, type: OscillatorType = 'square', gain = 1) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0 + at);
    g.gain.linearRampToValueAtTime(gain, t0 + at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + at + len);
    o.connect(g).connect(out);
    o.start(t0 + at);
    o.stop(t0 + at + len + 0.02);
  };
  // the flashes: two blips
  note(1568, 0, 0.07);
  note(1568, 0.16, 0.07);
  // the board coming in: up an arpeggio, twice, the second a step higher
  const up = [392, 494, 587, 784];
  up.forEach((f, i) => note(f, 0.36 + i * 0.07, 0.09, 'square', 0.8));
  up.forEach((f, i) => note(f * 1.122, 0.66 + i * 0.07, 0.09, 'square', 0.8));
  // VS: a low thump and a crash of noise
  note(98, 1.32, 0.35, 'triangle', 1.6);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const src = ctx.createBufferSource();
  const ng = ctx.createGain();
  ng.gain.value = 0.5;
  src.buffer = noise;
  src.connect(ng).connect(out);
  src.start(t0 + 1.32);
  // the challenge: a bright two-note call
  note(1047, 2.25, 0.12, 'square', 0.7);
  note(1319, 2.38, 0.22, 'square', 0.7);
  // stopped (skipped, or over): faded out at once rather than left ringing,
  // then closed
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    try {
      out.gain.cancelScheduledValues(ctx.currentTime);
      out.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    } catch {
      /* closed already */
    }
    window.setTimeout(() => void ctx.close().catch(() => {}), 250);
  };
}

export default function ChessIntro({
  you,
  them,
  themNote,
  userWhite,
  volume,
  onDone,
}: {
  you: string;
  them: string;
  themNote: string;
  userWhite: boolean;
  volume: number;
  onDone: () => void;
}) {
  const order = useMemo(() => spiral(COLS, ROWS), []);
  const done = useRef(onDone);
  done.current = onDone;
  // skipped: faded out quickly, then gone (any key or a click)
  const [leaving, setLeaving] = useState(false);
  const leave = useRef(() => {});
  useEffect(() => {
    const stop = sting(volume);
    const t = window.setTimeout(() => done.current(), LENGTH * 1000);
    let fade = 0;
    const began = performance.now();
    leave.current = () => {
      // (in its last moments it's opening out on its own already: skipping
      // then would start the fade again from fully there, a flash)
      if (fade || performance.now() - began > (LENGTH - OPEN_OUT) * 1000) return;
      setLeaving(true);
      stop();
      fade = window.setTimeout(() => done.current(), SKIP_FADE * 1000);
    };
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      // (a key still held from sitting down repeats: that's not a skip)
      if (!e.repeat) leave.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(fade);
      window.removeEventListener('keydown', onKey);
      stop();
    };
    // (the volume it starts at is the volume it plays at)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const line = `${them.toUpperCase()} challenges you to a game of chess!`;
  return (
    <div className={leaving ? 'chess-intro is-leaving' : 'chess-intro'} role="presentation" onPointerDown={() => leave.current()} style={{ '--intro': `${LENGTH}s`, '--skip': `${SKIP_FADE}s` } as React.CSSProperties}>
      <div className="chess-intro-board" aria-hidden>
        {order.map((n, i) => {
          const r = Math.floor(i / COLS);
          const c = i % COLS;
          return <span key={i} className={(r + c) % 2 ? 'dark' : 'light'} style={{ animationDelay: `${0.4 + n * 0.0105}s` }} />;
        })}
      </div>
      <div className="chess-intro-flash" aria-hidden />
      <div className="chess-intro-duel" aria-hidden>
        {/* the two halves, cut on the diagonal; then whoever's on each, over
            them and not cut with them (a name plate across the diagonal
            lost its corner, or half the name in a narrow window) */}
        <div className="chess-intro-side chess-intro-you" />
        <div className="chess-intro-side chess-intro-them" />
        <div className="chess-intro-fighter chess-intro-you">
          <span className="chess-intro-piece">{userWhite ? '♔' : '♚'}</span>
          <span className="chess-intro-plate">
            <b>{you}</b>
            <small>{userWhite ? 'White' : 'Black'}</small>
          </span>
        </div>
        <div className="chess-intro-fighter chess-intro-them">
          <span className="chess-intro-piece">{userWhite ? '♚' : '♔'}</span>
          <span className="chess-intro-plate">
            <b>{them}</b>
            <small>{themNote}</small>
          </span>
        </div>
        <span className="chess-intro-lines" />
        <span className="chess-intro-vs">VS</span>
      </div>
      <p className="chess-intro-text" role="status">
        <span style={{ '--chars': line.length } as React.CSSProperties}>{line}</span>
        <i aria-hidden>▼</i>
      </p>
    </div>
  );
}
