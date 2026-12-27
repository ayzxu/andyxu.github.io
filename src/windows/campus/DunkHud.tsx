/* DunkHud — the dunk contest's graphics: who's up and what they need along
   the top, a name under each face, what you're going to do (the dunk, what
   it's over, how the ball gets to you), the presses coming along a lane to
   the ring they're pressed in, the judges' scores as they go up, how
   everyone stands, and who won.

   It reads contest.ts, re-rendering when that bumps its version; the lane
   and the clock are drawn straight to the page each frame. */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { HardTag, HardToggle } from './HardToggle';
import { choose, contest, contestStats, contestVersion, dunkerNow, faceNow, GOES, lane, needed, nudge, pressDir, pressedAt, subscribeContest, totalNow, type Dunker } from './contest';
import { feedOf, feedsFor, propOf, propsFor, starsOf, type Plan } from './contestJudge';
import { CursorFree } from './CursorFree';
import { wayOf, type Dir } from './contestDunk';
import { moveOf } from './dunkMoves';
import { DUNKS, type DunkGroup, type DunkId } from './dunks';
import { ReplayTag } from './ReplayTag';

type Props = {
  touch: boolean;
  /** the button's down, and up again (it's held to run, and let go of to jump) */
  onPress: () => void;
  onLift: () => void;
  onAgain: () => void;
  onPractice: () => void;
  onLeave: () => void;
  /** there's something to click: the cursor's wanted */
  onCursor?: () => void;
};

const GROUPS: [DunkGroup, string][] = [
  ['classic', 'Classics'],
  ['spin', 'Spins'],
  ['legs', 'Through the legs'],
  ['back', 'Behind the back'],
  ['rim', 'Elbows in'],
  ['air', 'Upside down'],
  ['show', 'Showtime'],
];
const ALL = Object.values(DUNKS);
const ROWS: { what: keyof Plan; label: string }[] = [
  { what: 'dunk', label: 'Dunk' },
  { what: 'prop', label: 'Over' },
  { what: 'feed', label: 'Ball' },
];

const clockOf = (s: number) => `${Math.floor(Math.ceil(s) / 60)}:${String(Math.ceil(s) % 60).padStart(2, '0')}`;

/** An arrow (one of the presses), turned its way */
const Arrow = ({ dir }: { dir: Dir }) => (
  <svg className="campus-dunk-arrow" data-dir={dir} viewBox="0 0 24 24" aria-hidden>
    <path d="M12 3.2 21 13h-5v7.6H8V13H3z" />
  </svg>
);
const WAY_WORD: Record<Dir, string> = { up: 'up', down: 'down', left: 'left', right: 'right' };
/** What it takes: each arrow in turn, and the slam */
function Combo({ dunk }: { dunk: DunkId }) {
  const ways = moveOf(dunk).beats.map((b) => wayOf(b[1]));
  return (
    <span className="campus-dunk-combo" role="img" aria-label={`Press ${ways.map((w) => WAY_WORD[w]).join(', ')}, then slam`}>
      {ways.map((w, i) => (
        <Arrow key={i} dir={w} />
      ))}
      <b>Slam</b>
    </span>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <span className="campus-dunk-stars" aria-label={`Difficulty ${n} of 5`}>
      <i style={{ width: `${(n / 5) * 100}%` }}>★★★★★</i>
      ★★★★★
    </span>
  );
}

/** Seconds left, drawn as they go */
function Clock() {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let was = '';
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const now = clockOf(contest.clock);
      if (now === was || !el.current) return;
      el.current.textContent = was = now;
      el.current.dataset.low = contest.clock < 15 ? 'yes' : '';
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);
  return <span className="campus-dunk-clock" ref={el} />;
}

/** The presses, coming along to the ring (px a second), and gone past it */
const PACE = 250;
function Lane() {
  const track = useRef<HTMLDivElement>(null);
  const word = useRef<HTMLParagraphElement>(null);
  const grip = useRef<HTMLSpanElement>(null);
  const beats = contest.beats;
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const el = track.current;
      if (!el) return;
      const notes = el.querySelectorAll<HTMLElement>('[data-note]');
      const all = lane();
      const pace = Math.min(PACE, el.clientWidth * 0.42);
      let next = true;
      if (grip.current) {
        grip.current.style.transform = `scaleX(${contest.grip.toFixed(3)})`;
        grip.current.dataset.low = contest.grip < 0.45 ? 'yes' : '';
      }
      // (what the next of them is: over the lane, where nothing runs into it)
      const said = all.find((b) => !b.mark)?.beat.word ?? '';
      if (word.current && word.current.textContent !== said) word.current.textContent = said;
      all.forEach((b, i) => {
        const n = notes[i];
        if (!n) return;
        // (once it's pressed it stays where it was, and goes)
        if (!b.mark) n.style.transform = `translateX(${(b.in * pace).toFixed(1)}px)`;
        n.dataset.grade = b.mark?.grade ?? '';
        n.dataset.next = !b.mark && next ? 'yes' : '';
        if (!b.mark) next = false;
        n.style.opacity = b.in * pace > el.clientWidth * 0.84 ? '0' : '';
      });
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [beats]);
  return (
    <>
    <p className="campus-dunk-word" ref={word} aria-hidden />
    <div className="campus-dunk-lane" ref={track} aria-hidden>
      <span className="campus-dunk-ring" />
      {beats.map((b, i) => (
        <span key={i} className="campus-dunk-note" data-note data-kind={b.kind}>
          <i>{b.dir && <Arrow dir={b.dir} />}</i>
        </span>
      ))}
      <span className="campus-dunk-grip">
        <span ref={grip} />
      </span>
    </div>
    </>
  );
}

/** How everyone stands in this round */
function Standings({ big = false }: { big?: boolean }) {
  const { round, field, dunkers } = contest;
  const ranked = field.map((i) => dunkers[i]).sort((a, b) => totalNow(b) - totalNow(a));
  const each = round === 3 ? 1 : 2;
  return (
    <ol className="campus-dunk-table" data-big={big || undefined}>
      {ranked.map((d, i) => (
        <li key={d.id} data-you={d.you || undefined} data-in={round === 1 && i < 2 ? 'yes' : undefined}>
          <b>{i + 1}</b>
          <span>{d.name}</span>
          {Array.from({ length: each }, (_, n) => (
            <i key={n}>{d.scores[round - 1][n]?.toFixed(1) ?? '–'}</i>
          ))}
          <strong>{d.scores[round - 1].length ? totalNow(d).toFixed(1) : '–'}</strong>
        </li>
      ))}
    </ol>
  );
}

function Strip({ d }: { d: Dunker }) {
  return (
    <div key={d.id} className="campus-pen-strip campus-dunk-strip" data-side={d.you ? 'us' : 'them'} style={d.rival ? ({ '--them': d.rival.look.top === '#d8dce3' ? '#7a828f' : d.rival.look.top } as React.CSSProperties) : undefined}>
      <b>{d.number}</b>
      <span>{d.name}</span>
      <small>{d.about}</small>
    </div>
  );
}

/** What you're going to do, and all fifty to choose from */
function Picker({ touch, onPress, onLift }: Pick<Props, 'touch' | 'onPress' | 'onLift'>) {
  const { plan, seen, row, practice, go } = contest;
  const [open, setOpen] = useState(false);
  const d = DUNKS[plan.dunk];
  const p = propOf(plan.prop);
  const f = feedOf(plan.feed);
  const said = { dunk: [d.name, d.about], prop: [p.name, p.about], feed: p.gives ? ['Held up for you', 'Take it out of their hands.'] : [f.name, f.about] };
  const some = { dunk: ALL.length, prop: propsFor(plan.dunk).length, feed: feedsFor(plan.dunk, plan.prop).length };
  const done = Object.keys(contestStats.book).length;
  return (
    <div className="campus-panel campus-dunk-pick" data-open={open || undefined} role="group" aria-label="Your next dunk" onPointerDown={(e) => e.stopPropagation()}>
      {open && (
        <div className="campus-dunk-book">
          <header>
            <b>All fifty</b>
            <span>{done ? `${done} landed` : 'None landed yet'}</span>
            <button type="button" className="mac-button" onClick={() => setOpen(false)}>
              Close
            </button>
          </header>
          {GROUPS.map(([g, name]) => (
            <section key={g} aria-label={name}>
              <h4>{name}</h4>
              <div>
                {ALL.filter((x) => x.group === g).map((x) => {
                  const best = contestStats.book[x.id as DunkId];
                  return (
                    <button
                      key={x.id}
                      type="button"
                      aria-pressed={x.id === plan.dunk}
                      data-used={seen.dunks.includes(x.id) || undefined}
                      onClick={() => {
                        choose({ dunk: x.id });
                        setOpen(false);
                      }}
                    >
                      {x.name}
                      <small>
                        {'★'.repeat(Math.max(1, Math.round(x.hard / 2)))}
                        {best ? ` · ${best.toFixed(1)}` : ''}
                      </small>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
      {!open && ROWS.map(({ what, label }, i) => (
        <div key={what} className="campus-dunk-row" data-at={!touch && row === i ? 'yes' : undefined} data-only={some[what] < 2 || undefined}>
          <small>{label}</small>
          <button type="button" className="mac-button" aria-label={`Last ${label.toLowerCase()}`} aria-disabled={some[what] < 2 || undefined} onClick={() => nudge(what, -1)}>
            ◀
          </button>
          <span aria-live="polite">
            <b>
              {said[what][0]}
              {what === 'dunk' && d.by && <em>{d.by}</em>}
            </b>
            {what === 'dunk' && <Combo dunk={plan.dunk} />}
            <i data-more={(!touch && row !== i) || undefined}>{what === 'dunk' && seen.dunks.includes(plan.dunk) ? 'Been done tonight: the judges won’t be surprised.' : said[what][1]}</i>
          </span>
          <button type="button" className="mac-button" aria-label={`Next ${label.toLowerCase()}`} aria-disabled={some[what] < 2 || undefined} onClick={() => nudge(what, 1)}>
            ▶
          </button>
        </div>
      ))}
      {!open && <footer>
        <Stars n={starsOf(plan)} />
        <button type="button" className="mac-button" onClick={() => setOpen(true)}>
          All {ALL.length}
        </button>
        {!touch && (
          <button
            type="button"
            className="mac-button default"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              onPress();
            }}
            onPointerUp={onLift}
            onPointerCancel={onLift}
          >
            {practice || go === 1 ? 'Run in' : `Go ${go}`}
          </button>
        )}
      </footer>}
      {!open && <p>{touch ? 'Hold Run in, let go at the green to jump, then the arrows' : 'Hold Space to run in, let go at the green, then the arrows in time'}</p>}
    </div>
  );
}

/** On a phone: the arrows, under the left thumb */
function Pad() {
  return (
    <div className="campus-dunk-pad" onPointerDown={(e) => e.stopPropagation()}>
      {(['up', 'left', 'right', 'down'] as const).map((dir) => (
        <button
          key={dir}
          type="button"
          className="mac-button"
          style={{ gridArea: dir }}
          aria-label={dir}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            pressDir(dir);
          }}
        >
          <Arrow dir={dir} />
        </button>
      ))}
    </div>
  );
}

/** What to do just now */
function cue(touch: boolean): string {
  const { phase, marks } = contest;
  if (phase !== 'run' || !dunkerNow().you) return '';
  if (!marks[0]) return 'Let go at the green to jump';
  const next = contest.beats[marks.findIndex((m) => !m)];
  if (!next) return touch ? 'Hold on to hang there' : '';
  return next.kind === 'slam' ? (touch ? 'Slam as it reaches the ring' : 'Space as it reaches the ring') : 'That arrow, as it reaches the ring';
}

export function DunkHud({ touch, onPress, onLift, onAgain, onPractice, onLeave, onCursor }: Props) {
  useSyncExternalStore(subscribeContest, contestVersion);
  // (whose face it is changes with time, not with the version)
  const [, tick] = useState(0);
  const faces = contest.on && contest.phase === 'faces';
  useEffect(() => {
    if (!faces) return;
    const t = window.setInterval(() => tick((n) => n + 1), 120);
    return () => window.clearInterval(t);
  }, [faces]);
  // (when each press was really made: it's judged by that)
  useEffect(() => {
    const note = (e: Event) => {
      if (!(e as KeyboardEvent).repeat) pressedAt(e.timeStamp);
    };
    const kinds = ['keydown', 'keyup', 'pointerdown', 'pointerup'] as const;
    for (const k of kinds) window.addEventListener(k, note, true);
    return () => {
      for (const k of kinds) window.removeEventListener(k, note, true);
    };
  }, []);
  if (!contest.on) return null;
  const { phase, round, practice, banner, timing, replay, go, cards, shown, score, winner, plan, view } = contest;
  const d = dunkerNow();
  const over = phase === 'over';
  const now = replay ? '' : cue(touch);
  const need = needed();
  const live = !over && !replay && phase !== 'intro' && phase !== 'faces' && phase !== 'final';
  const won = over && winner !== null ? contest.dunkers[winner] : null;
  const p = propOf(plan.prop);
  return (
    <>
      <CursorFree free={onCursor} />
      {phase === 'intro' && (
        <div className="campus-pen-title campus-dunk-title">
          <b>Slam Dunk Contest</b>
          <small>Four dunkers, five judges · two dunks each, the best two to a final</small>
        </div>
      )}
      {phase === 'faces' && <Strip d={faceNow()} />}
      {phase === 'ready' && <Strip d={d} />}
      {live && (
        <div className="campus-dunk-bug" role="status" aria-label={practice ? 'Dunk practice' : `Slam dunk contest, ${round === 1 ? 'round one' : round === 2 ? 'the final' : 'dunk-off'}: ${d.name} up`}>
          <small>{practice ? 'Practice' : round === 1 ? 'Round 1' : round === 2 ? 'Final' : 'Dunk-off'}</small>
          <HardTag on={contest.hard} />
          <b data-you={d.you || undefined}>{d.name}</b>
          {!practice && (
            <span className="campus-dunk-goes" aria-label={`Go ${go} of ${GOES}`}>
              {Array.from({ length: GOES }, (_, i) => (
                <i key={i} data-gone={i < go - 1 || undefined} data-at={i === go - 1 || undefined} />
              ))}
            </span>
          )}
          {!practice && d.you && phase !== 'judges' && phase !== 'table' && <Clock />}
          {need !== null && phase !== 'table' && score === null && <em>{need > 50 ? 'Out of reach' : `Needs ${Math.max(40, need).toFixed(1)}`}</em>}
        </div>
      )}
      {phase === 'ready' && (
        <p className="campus-dunk-doing">
          {DUNKS[plan.dunk].name}
          {p.half > 0 && <span>over {p.over}</span>}
        </p>
      )}
      {banner && !replay && !over && (
        <p key={`banner-${banner.id}`} className="campus-pen-call campus-dunk-call" data-tone={banner.tone} aria-live="polite">
          <span>{banner.text}</span>
        </p>
      )}
      {timing && phase === 'run' && (
        <p key={`timing-${timing.id}`} className="campus-spike-timing campus-pen-timing campus-dunk-timing" data-tone={timing.tone} aria-live="polite">
          {timing.text}
        </p>
      )}
      {phase === 'run' && d.you && <Lane />}
      {phase === 'run' && d.you && touch && <Pad />}
      {phase === 'pick' && d.you && <Picker touch={touch} onPress={onPress} onLift={onLift} />}
      {now && <p className="campus-pen-now campus-dunk-now">{now}</p>}
      {replay && (
        <>
          <ReplayTag skip={touch ? 'Skip to go on' : 'Space to skip'} />
          <div key={view} className="campus-pen-wipe" aria-hidden />
          <p className="campus-dunk-doing" data-low>
            {DUNKS[plan.dunk].name}
          </p>
        </>
      )}
      {phase === 'judges' && (
        <div className="campus-dunk-cards" role="status" aria-label={score !== null ? `${score.toFixed(1)} from the judges` : 'The judges'}>
          <span data-n={cards.length}>
            {cards.map((c, i) => (
              <i key={i} data-up={i < shown || undefined} data-best={c === 50 || undefined}>
                {i < shown ? c : ''}
              </i>
            ))}
          </span>
          {score !== null && (
            <b data-best={score === 50 || undefined}>
              {score.toFixed(1)}
              <small>
                {DUNKS[plan.dunk].name}
                {go > 1 ? ` · go ${go}` : ''}
              </small>
            </b>
          )}
        </div>
      )}
      {(phase === 'table' || phase === 'final') && (
        <div className="campus-dunk-board">
          <small>{phase === 'final' ? (round === 3 ? 'Dunk-off: one each' : 'The final: two more each') : round === 1 ? 'Round 1 · the top two go through' : round === 2 ? 'The final' : 'Dunk-off'}</small>
          <Standings />
        </div>
      )}
      {won && (
        <div className="campus-panel campus-hoops-final campus-pen-final campus-dunk-final" role="dialog" aria-label="The contest's over">
          <strong data-tone={won.you ? 'good' : 'bad'}>{won.you ? 'You win the dunk contest' : `${won.name} wins it`}</strong>
          {contest.settled && <span className="campus-pen-record">Level after a dunk-off. The judges chose</span>}
          <Standings big />
          <span className="campus-pen-record">
            {contestStats.best ? `Your best: ${contestStats.best.toFixed(1)}, ${contestStats.bestWas}` : 'Nothing landed yet'} · won {contestStats.won} of {contestStats.entered}
          </span>
          <div className="campus-race-buttons">
            <button type="button" className="mac-button default" onClick={onAgain}>
              Again
            </button>
            <HardToggle game="hoops" short={touch} />
            <button type="button" className="mac-button" onClick={onPractice}>
              Practice
            </button>
            <button type="button" className="mac-button" onClick={onLeave}>
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
