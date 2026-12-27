/* CampusWindow — Carnegie Mellon, open world. Run around the campus as it
   is mapped in OpenStreetMap, on the real hills, or take the flyover. Ride
   a motorcycle (or a scooter, or a kart, made over in the garage) and drift
   it round corners; strap on a jetpack; throw snowballs.

   Click into the view and the mouse turns the camera, no dragging; Esc
   gives the cursor back (the window stays open). On touch, drag to look.

   Photo mode (P) hides the HUD, can stop the world, and frees the camera
   to fly anywhere; a look grades the picture, the shutter saves it, and a
   link brings anyone else to the same view. The view can go full screen.

   Loaded only when opened (Three.js is large). It follows Settings →
   Appearance like the rest of the desktop, and has settings of its own:
   graphics (quality, the time of day, the camera, render distance, texture
   filtering), the view (field of view, bobbing, brightness, vignette,
   sharpness) and the controls (mouse sensitivity, inverted look). */

import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { useSettings } from '../../lib/settings';
import { launchQuery } from '../../lib/launchQuery';
import CampusScene, { type HudEls } from './CampusScene';
import BootWatch from './BootWatch';
import { useBoot } from './bootContext';
import { loadHumans } from './humans';
import { initialPlayer, parkBeside, type Mode, type PlayerState } from './runner';
import { dismount, mount, syncRider } from './drive';
import { carToTake, jack, leaveCar, resetJack, takeCar } from './carjack';
import { foldWings } from './glide';
import { CHESS_SEAT, CHESS_TABLE, CORE, LANDMARKS, floorAt, isFree, viewpointFor, type Viewpoint } from './world';
import ChessIntro from './ChessIntro';
import { ACTIVITIES, activityFor, type ActivityId } from './activities';
import { groundDrawn, loadOutskirts, outskirtPlaces, readyAt, subscribeOutskirts, worldNamed, type Place } from './outskirts';
import { TOUR, TOUR_CHESS } from './tour';
import type { WindowId } from '../../components/windowConfig';
import { chessLive, publishChess } from '../../lib/chessLive';
import { chessDuel, leaveChess, subscribeChessDuel } from './chessNet';
import { LOOK_LABEL, PHOTO_FOV, forgetSharedView, photo, readSharedView, shareLink, type Look, type SharedView } from './photo';
import {
  MESSAGE_MAX,
  PATTERNS,
  SWATCHES,
  cleanText,
  decodePaint,
  loadPaint,
  paintLink,
  sanitizePaint,
  savePaint,
  type FencePaint,
  type FencePattern,
} from './fencePaint';
import { sim } from './sim';
import { HardToggle } from './HardToggle';
import { snowOut } from './snowy';
import { hardVersion, isHard, setHard, subscribeHard } from './hardMode';
import { courtNear, endMatch, match, matchInput, rematch, startMatch, subscribeMatch } from './hoopsGame';
import { HoopsHud } from './HoopsHud';
import { endTennis, rematchTennis, startTennis, subscribeTennis, tennis, tennisCourtNear, tennisInput } from './tennisGame';
import { TennisHud } from './TennisHud';
import { lawnInput } from './lawn';
import { endSpike, rematchSpike, spike, spikeNear, startSpike, subscribeSpike } from './spikeballGame';
import { SpikeHud } from './SpikeHud';
import { endPenalties, penalty, penaltyButton, penaltyNear, rematchPenalties, startPenalties, subscribePenalty } from './penalty';
import { PenaltyHud } from './PenaltyHud';
import { againContest, contest, stage, contestButton, endContest, startContest, steerPick, subscribeContest } from './contest';
import { DunkHud } from './DunkHud';
import { Curtain } from './Curtain';
import { drawCurtain } from './fade';
import { NextPanel } from './NextPanel';
import { ChatButton, ChatLayer } from './ChatLayer';
import { chat, onMet, openChat } from './chat';
import { onSent, pickUp, quitMatch } from './friend';
import { callNext, hasLine, lineAt, neverMind, nextVersion, subscribeNext, yourCourt } from './gotNext';
import { offered } from './feed';
import { Feed } from './Feed';
import type { Court } from './onlineProtocol';
import { endVolley, rematchVolley, startVolley, subscribeVolley, volley, volleyNear } from './volleyGame';
import { VolleyHud } from './VolleyHud';
import { hoopsAgain, hoopsAsked } from './hoopsNet';
import { tennisAgain, tennisAsked } from './tennisNet';
import { spikeAgain, spikeAsked } from './spikeNet';
import { volleyAgain, volleyAsked } from './volleyNet';
import type { NearCourt } from './Ballgames';
import { formatTime, leaveTrial, sectionAt, startTrial, trial, type Phase } from './trialState';
import { HASHES, MAX_YARDS, MIN_YARDS, VERDICT_LABEL, isGood, kick, leaveKick, pressKick, setKick, startKick, windFelt, type Hash, type KickPhase } from './kicking';
import {
  BUGGY,
  BODY_LABEL,
  GARAGE_BODIES,
  nextBody,
  loadCraft,
  saveCraft,
  PAINTS,
  STAT_LABEL,
  WHEEL_LABEL,
  loadGarage,
  saveGarage,
  specFor,
  barsFor,
  type GarageBody,
  type Garage,
  type Paint,
  type Stats,
  type Wheels,
} from './vehicle';
import {
  ANISO_LABEL,
  DISTANCE_RANGE,
  FOV_RANGE,
  QUALITY,
  QUALITY_LABEL,
  SEASON_LABEL,
  TIME_LABEL,
  WATER_LABEL,
  forQuality,
  getCampusGraphics,
  resetViewSettings,
  seasonFor,
  sensitivityScale,
  setCampusGraphics,
  useCampusGraphics,
  type Anisotropy,
  type Quality,
  type SeasonSetting,
  type TimeOfDay,
  type View,
  type WaterSetting,
  type FeedSetting,
} from './graphics';
import { ZOOM_IN, ZOOM_OUT } from './camera';
import { FPS_CAP_LABEL, type FpsCap } from './frameCap';
import { useHdrCan, type HdrCan } from './hdr';
import { WATER_BODIES, WATER_LABEL_OF, initialCraft, nextCraft, type WaterBody } from './craft';
import { launch, leaveCraft } from './afloat';
import type { Wetness } from './CampusScene';
import { CONTROLS_KEY, CURSOR_KEY, FULL_KEY, keyLabel, MAP_KEY, MOVE_KEYS, MUTE_KEY, PHOTO_KEYS, SKATE_KEYS, SWAP_KEY, TOPPLE_KEY, type SectionId } from './controls';
import { CampusMap, type Picked } from './CampusMap.tsx';
import { MiniMap } from './MiniMap';
import type { MapPlace } from './campusMap';
import { aboard, deckHeight, endFerris, eyeHeight, leaveFerris, resetWheel, rideWords, seated as inWheelCar, standSpot, startFerris, subscribeFerris, wheel, type FerrisPhase } from './ferris';
import { leaveTopple, restartTopple, startTopple, subscribeTopple, topple } from './toppleGame';
import { ToppleHud } from './ToppleHud';
import { BrawlHud } from './BrawlHud';
import { SkateHud } from './SkateHud';
import { endRun, skateRun, startRun } from './skateRun';
import { initialSkate } from './skate';
import { ControlsPanel } from './ControlsPanel';
import { Rail } from './Rail';
import { Sheet } from './Sheet';
import { isSheetTab } from './sheetTabs';
import { TechPanel } from './TechPanel';
import { promptsOf } from './prompts';
import { CursorFree } from './CursorFree';
import { BOTTOM_COLOURS, BUILD_LABEL, DEFAULT_CLOSET, FITS, HAIR_COLOURS, HAIR_LABEL, SKIN_TONES, TOP_COLOURS, fitsFor, loadCloset, saveCloset, type Build, type Closet, type Fit, type Hair, type Swatch } from './closet';
import { endGuide, guide, guideSeen, pauseGuide, resetGuide, startGuide, stepAt, STEPS, subscribeGuide } from './guide';
import { GuideCard } from './GuideCard';
import { CAR_BLURB, isCarBody } from './sportsCars';
import { carSpot, fits } from './carPark';
import { CarDash } from './CarHud';

/** A field of view as the lens that gives it on a full-frame camera */
const lens = (fov: number) => `${Math.round(12 / Math.tan((fov * Math.PI) / 360))} mm`;

/** Stand where a shared link looks from: on the ground under its camera,
    if there's room there (else the usual start, out on the Cut) */
function startAt(s: PlayerState, v: SharedView) {
  let floor = floorAt(v.x, v.z);
  let [x, z] = [v.x, v.z];
  // (a photo's taken from anywhere: up a wall, or against a lamp post. You're by the nearest clear spot)
  for (let r = 0; !isFree(x, z, 0.45, floor.y); r += 0.125) {
    if (r > 24) return;
    [x, z] = [v.x + Math.cos(r * 8 * 2.4) * r, v.z + Math.sin(r * 8 * 2.4) * r];
    floor = floorAt(x, z);
  }
  Object.assign(s, { x, z, y: floor.y, onDeck: floor.deck, yaw: v.yaw, facing: v.yaw, pitch: -0.15, camY: floor.y + 1.75 });
  Object.assign(s.ride, parkBeside(s.x, s.z, s.facing, specFor(loadGarage())));
}

const stamp = () => {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
};
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'campus';

/** Mouse movement while the pointer is locked counts for less than a drag */
const LOCKED_LOOK = 0.6;

/** The garage's rides, and its sports cars, a row of each */
const garageRow = (cars: boolean) => Object.fromEntries(Object.entries(BODY_LABEL).filter(([b]) => isCarBody(b) === cars)) as Record<GarageBody, string>;
const RIDE_LABEL = garageRow(false);
const CAR_LABEL = garageRow(true);
/** What each does on the water, a line under it; and its keys */
const CRAFT_BLURB: Record<WaterBody, string> = {
  jetski: 'Fast, loud and it jumps: off a wave, or with Space.',
  foil: 'Get it going and it lifts clear of the water, on a wing under it. Lean it round the turns.',
  surf: 'Paddle for a wave at Ocean Beach. As it takes you, you’re up: ride along the face, ahead of the white water.',
  canoe: 'A paddle, a stroke at a time. Quiet.',
};
const CRAFT_HINT: Record<WaterBody, string[]> = {
  jetski: ['Shift flat out', 'Space jump'],
  foil: ['Shift faster', 'Space pump it up'],
  surf: ['W paddle for a wave', 'Space stand up', 'A D along it'],
  canoe: ['W paddle', 'A D turn', 'Shift harder'],
};

/** How each paint shows in the garage's swatches */
const SWATCH: Record<Paint, string> = {
  cmu: PAINTS.cmu.colour,
  tartan:
    'repeating-linear-gradient(90deg, rgba(20,20,20,0.7) 0 5px, transparent 5px 12px, rgba(255,255,255,0.8) 12px 13px, transparent 13px 20px), repeating-linear-gradient(0deg, rgba(20,20,20,0.7) 0 5px, transparent 5px 12px, rgba(255,255,255,0.8) 12px 13px, transparent 13px 20px), #b3122b',
  midnight: PAINTS.midnight.colour,
  green: PAINTS.green.colour,
  gold: `linear-gradient(135deg, #f3d27a, ${PAINTS.gold.colour} 55%, #8a6a1c)`,
  bubblegum: PAINTS.bubblegum.colour,
  pearl: `linear-gradient(135deg, #ffffff, ${PAINTS.pearl.colour} 60%, #d8d2c4)`,
  carbon: 'repeating-conic-gradient(#2a2c30 0 25%, #141518 0 50%) 0 0 / 6px 6px',
};

/** A window too small for the desktop layout: the same line the phone shell is drawn at (App.css) */
export const SMALL_WINDOW = '(max-width: 767px), (max-height: 519px)';

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** A row of colours to pick one from; with `any`, the browser's own picker
    as one more */
function Swatches({ label, value, options, any, onChange }: { label: string; value: string; options: Swatch[]; any?: boolean; onChange: (hex: string) => void }) {
  const named = options.find(([hex]) => hex === value);
  return (
    <fieldset className="campus-setting">
      <legend>
        {label}
        {named ? ` · ${named[1]}` : ''}
      </legend>
      <div className="campus-swatches" role="radiogroup" aria-label={label}>
        {options.map(([hex, name]) => (
          <label key={hex} className={value === hex ? 'is-selected' : ''} title={name}>
            <input type="radio" name={`campus-closet-${label}`} checked={value === hex} onChange={() => onChange(hex)} />
            <span className="campus-swatch" style={{ background: hex }} />
            <span className="campus-visually-hidden">{name}</span>
          </label>
        ))}
        {any && (
          <label className={named ? '' : 'is-selected'} title="Any colour">
            <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label}: any colour`} />
          </label>
        )}
      </div>
    </fieldset>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="campus-setting">
      <legend>{label}</legend>
      <div className="settings-segmented campus-segmented" role="radiogroup" aria-label={label}>
        {(Object.keys(options) as T[]).map((k) => (
          <label key={k} className={value === k ? 'is-selected' : ''}>
            <input type="radio" name={`campus-${label}`} checked={value === k} onChange={() => onChange(k)} />
            {options[k]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A labelled slider with its value read out */
function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const id = useId();
  return (
    <div className="campus-slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{format(value)}</output>
      <input
        id={id}
        className="settings-slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

/** An on/off setting, the System 1 checkbox */
function Toggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={`campus-toggle${disabled ? ' is-off' : ''}`}>
      <span>{label}</span>
      <input type="checkbox" role="switch" className="settings-switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

const NO_HDR: Record<Exclude<HdrCan, 'yes'>, string> = {
  screen: "HDR needs an HDR screen, with HDR turned on in the computer's display settings. This one isn't showing it.",
  browser: "This browser can't draw in HDR. An up-to-date Chrome, Edge or Safari can.",
};
/** The HDR switch, and what's in the way of it if something is */
function Hdr({ on, modern }: { on: boolean; modern: boolean }) {
  const can = useHdrCan();
  if (!modern) return null;
  return (
    <>
      <Toggle label="HDR" checked={on && can === 'yes'} disabled={can !== 'yes'} onChange={(hdr) => setCampusGraphics({ hdr })} />
      {can !== 'yes' && <p className="campus-panel-note">{NO_HDR[can]}</p>}
    </>
  );
}

/** Esc held this long leaves full screen (ms; a tap pauses) */
const ESC_HOLD_MS = 450;

const FEED_LABEL: Record<FeedSetting, string> = { all: 'All', chat: 'Chat', games: 'Games', off: 'Off' };
const VIEW_LABEL: Record<View, string> = { behind: 'Behind', eyes: 'First person' };
const pct = (v: number) => `${Math.round(v * 100)}%`;

type Panel = 'settings' | 'garage' | 'closet' | 'paint' | 'controls' | 'tech' | 'menu' | 'map' | 'swap' | null;
/** Where to stand at a place beyond the campus: where its builder says, or
    the nearest clear ground to that if a building has it (its chunk may
    have arrived since), looking the way it says */
function farViewpoint(p: Place) {
  let [x, z] = [p.x, p.z];
  search: for (let ring = 0; ring <= 10 && !isFree(x, z, 0.6); ring++) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const [cx, cz] = [p.x + Math.cos(a) * ring * 6, p.z + Math.sin(a) * ring * 6];
      if (isFree(cx, cz, 0.6)) {
        [x, z] = [cx, cz];
        break search;
      }
    }
  }
  return { x, z, yaw: Math.atan2(-(p.tx - x), -(p.tz - z)), pitch: -0.08 };
}

/** what a Go to… entry for a place beyond the campus starts with */
const FAR = '__far:';
const farId = (world: string, place: string) => `${FAR}${world}:${place}`;
/** the Go to… entry for the chess table (the tour stops there) */
const CHESS = '__chess' satisfies ActivityId;
/** The game at the table, played on the table itself (its own chunk: the engine comes with it) */
const TableChess = lazy(() => import('./TableChess'));
/** and with somebody else (no engine wanted) */
const TableMatch = lazy(() => import('./TableMatch'));
// (the chess app is loaded while the challenge plays)
const loadChessApp = () => import('./TableChess');

/** The browser's Keyboard Lock (Chrome, Edge): in full screen, Esc comes to
    the page instead of leaving full screen (held down, it still leaves) */
type KeyboardLock = { lock?: (keys: string[]) => Promise<void>; unlock?: () => void };
const keyboardLock = () => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;

/** The race's clock, the split against the best run at the last gate, and
    the section you're in with what to do there. Written straight to the page
    each frame; the phase goes back up to the window when it changes. */
function RaceHud({ race, touch, onPhase }: { race: Phase; touch: boolean; onPhase: (p: Phase) => void }) {
  const time = useRef<HTMLSpanElement>(null);
  const split = useRef<HTMLSpanElement>(null);
  const where = useRef<HTMLSpanElement>(null);
  const hint = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let seen = trial.version;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (trial.version !== seen) {
        seen = trial.version;
        onPhase(trial.phase);
      }
      if (time.current) {
        time.current.textContent =
          trial.phase === 'ready' ? String(Math.ceil(-trial.clock)) : trial.clock < 0.8 && trial.phase === 'racing' ? 'Go!' : formatTime(trial.clock);
      }
      if (split.current) {
        const d = trial.delta;
        split.current.textContent = d === null ? (trial.best ? `Best ${formatTime(trial.best.time)}` : '') : `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`;
        split.current.dataset.ahead = d === null ? '' : d < 0 ? 'yes' : 'no';
      }
      const section = sectionAt(trial.progress);
      if (where.current) where.current.textContent = trial.phase === 'ready' ? 'Sweepstakes' : section.name;
      if (hint.current) {
        const off = trial.phase === 'racing' && trial.off > 20;
        hint.current.dataset.warn = off ? 'yes' : '';
        hint.current.textContent =
          trial.phase === 'ready'
            ? 'Get ready: two hills of pushing, the freeroll, the Chute, three more hills'
            : off
              ? 'Off the course: back to the road (and the lit gate)'
              : section.push
                ? `${section.hint} (${touch ? 'stick up' : 'hold W'})`
                : section.hint;
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [onPhase, touch]);
  return (
    <div className={`campus-race${race === 'ready' ? ' is-ready' : ''}`} aria-hidden>
      <span className="campus-race-where" ref={where} />
      <span className="campus-race-time" ref={time} />
      <span className="campus-race-split" ref={split} />
      <span className="campus-race-hint" ref={hint} />
    </div>
  );
}

/** On the Ferris wheel: how high you are, and how the ride's going.
    Written straight to the page each frame, like the race's. */
function FerrisHud({ touch }: { touch: boolean }) {
  const high = useRef<HTMLSpanElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const r = wheel.ride;
      if (!r) return;
      if (high.current) high.current.textContent = r.phase === 'call' ? '' : `${Math.max(0, Math.round(eyeHeight(r)))} m up`;
      if (words.current) {
        const leave = r.phase === 'call' ? 'walk away' : 'get off';
        const how = r.phase === 'down' || r.phase === 'leave' ? '' : touch ? ` (Exit to ${leave})` : ` (E to ${leave})`;
        words.current.textContent = rideWords(r) + how;
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [touch]);
  return (
    <div className="campus-race campus-ferris" aria-hidden>
      <span className="campus-race-where">Ferris wheel</span>
      <span className="campus-race-time" ref={high} />
      <span className="campus-race-hint" ref={words} />
    </div>
  );
}

const HASH_LABEL: Record<Hash, string> = { left: 'Left', middle: 'Middle', right: 'Right' };

/** The field goal: the distance, the wind, the meter as it runs, and how
    the last kick went, written straight to the page each frame; the phase
    and anything else shown in text go back up to the window when they
    change (kick.version). */
function KickHud({ touch, onChange }: { touch: boolean; onChange: () => void }) {
  const wind = useRef<HTMLSpanElement>(null);
  const fill = useRef<HTMLElement>(null);
  const hint = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let seen = -1;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (kick.version !== seen) {
        seen = kick.version;
        onChange();
      }
      if (wind.current) {
        const w = windFelt();
        wind.current.textContent = w.mph ? `Wind ${w.mph} mph, ${w.from}` : 'No wind';
      }
      if (fill.current) fill.current.style.width = `${Math.round(kick.meter * 100)}%`;
      if (hint.current) {
        const press = touch ? 'tap Kick' : 'Space or click';
        hint.current.dataset.warn = kick.verdict && !isGood(kick.verdict) ? 'yes' : '';
        hint.current.dataset.good = kick.verdict && isGood(kick.verdict) ? 'yes' : '';
        hint.current.textContent = kick.verdict
          ? VERDICT_LABEL[kick.verdict]
          : kick.phase === 'aim'
            ? `Aim ${kick.aim === 0 ? 'dead centre' : `${Math.abs(kick.aim).toFixed(1)}° ${kick.aim > 0 ? 'left' : 'right'}`} (${touch ? 'stick' : 'A/D or the mouse'}), then ${press} to start the meter${touch ? '' : '. W/S move the ball'}`
            : kick.phase === 'meter'
              ? `${press} again to set the power`
              : '';
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [onChange, touch]);
  const s = kick.stats;
  return (
    <div className="campus-race campus-kick" aria-hidden>
      <span className="campus-race-where">Field goal</span>
      <span className="campus-race-time">{kick.yards} yd</span>
      <span className="campus-race-split">{s.tried ? `${s.made}/${s.tried}${s.longest ? ` · long ${s.longest}` : ''}` : ''}</span>
      <span className="campus-race-hint" ref={wind} />
      <span className="campus-kick-meter" data-on={kick.phase === 'meter' ? 'yes' : ''}>
        <i ref={fill} />
      </span>
      <span className="campus-race-hint" ref={hint} />
    </div>
  );
}

export default function CampusWindow({ onOpenWindow }: { onOpenWindow?: (id: WindowId) => void } = {}) {
  const { theme } = useSettings();
  const graphics = useCampusGraphics();
  const reducedMotion = useMedia('(prefers-reduced-motion: reduce)');
  // the phone layout (stick, pad, the actions in a menu): for a finger, and
  // for any window as small as a phone's, where the desktop's rows of
  // buttons and its panels don't fit (the keys and the mouse work as ever)
  const coarse = useMedia('(pointer: coarse)');
  const small = useMedia(SMALL_WINDOW);
  const touch = coarse || small;
  // the loading screen over the window (CampusLoader): the code is here and
  // the world built; it lifts once the first frames, and the people, are in
  const boot = useBoot();
  useEffect(() => {
    boot.mounted();
    void loadHumans().then(() => boot.people());
  }, [boot]);
  // a shared link opens on its view (read once, as the window opens)
  const [opening] = useState(() => readSharedView(launchQuery));
  // a link to a painted Fence opens in front of it
  const [sharedFence] = useState(() => decodePaint(launchQuery.get('fence')));
  const [first] = useState(() => {
    // (no car of an earlier visit is still yours)
    resetJack();
    const s = initialPlayer();
    if (opening) startAt(s, opening);
    else if (sharedFence) {
      const l = LANDMARKS.find((m) => m.n === 'The Fence');
      if (l) {
        const v = viewpointFor(l.x, l.z, l.n);
        startAt(s, { x: v.x, y: floorAt(v.x, v.z).y, z: v.z, yaw: v.yaw, pitch: v.pitch, photo: false });
      }
    }
    return s;
  });
  const player = useRef<PlayerState>(first);
  /** a link to a world, till you've been taken there (or it turns out there's no such place to go) */
  const away = useRef(!!worldNamed(launchQuery.get('world') ?? ''));
  /** whether there's ground under you yet: opened out beyond the campus, it has to be fetched (the loading screen waits for it) */
  const standing = useCallback(() => {
    const { x, z } = player.current;
    if (x > CORE.minX && x < CORE.maxX && z > CORE.minZ && z < CORE.maxZ) return !away.current;
    return groundDrawn(x, z);
  }, []);
  // a link to somewhere out beyond the campus: there's no ground there to
  // stand on until its surroundings are in, so you're set down there then
  useEffect(() => {
    if (!opening || (opening.x > CORE.minX && opening.x < CORE.maxX && opening.z > CORE.minZ && opening.z < CORE.maxZ)) return;
    let live = true;
    void readyAt(opening.x, opening.z).then((ok) => {
      if (live && ok) startAt(player.current, opening);
    });
    return () => {
      live = false;
    };
  }, [opening]);
  const [mode, setMode] = useState<Mode>('walk');
  const [jetOn, setJetOn] = useState(false);
  const [locked, setLocked] = useState(false);
  const [place, setPlace] = useState<string | null>(null);
  const [nearFence, setNearFence] = useState(false);
  const [nearField, setNearField] = useState(false);
  const [nearChess, setNearChess] = useState(false);
  /** by a car you could take, and in one you took */
  const [nearCar, setNearCar] = useState(false);
  const [inCar, setInCar] = useState(false);
  /** by the Ferris wheel, and on it (its phase: your car coming round,
      stepping in, riding, stepping out) */
  const [nearWheel, setNearWheel] = useState(false);
  // in the skate park; and the ride that was swapped for a board there, to swap back
  const [nearPark, setNearPark] = useState(false);
  const lent = useRef<GarageBody | null>(null);
  const wheelPhase = useSyncExternalStore<FerrisPhase | null>(subscribeFerris, () => wheel.ride?.phase ?? null);
  const onFerris = wheelPhase !== null;
  useEffect(() => () => resetJack(), []);
  // the games keep their state in their modules: closing the campus ends
  // whatever was on, so it isn't still running when the campus opens again
  useEffect(
    () => () => {
      endMatch();
      endTennis();
      endVolley();
      endSpike();
      endPenalties();
      endContest();
      leaveChess();
      quitMatch();
      leaveTopple();
      if (kick.phase !== 'off') leaveKick();
      if (trial.phase !== 'off') leaveTrial();
      resetWheel();
    },
    [],
  );
  const [nearCourt, setNearCourt] = useState<NearCourt>(null);
  // whether there's snow to throw: a click's a snowball, or a punch
  const [snowy, setSnowy] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => setSnowy(snowOut()), 400);
    return () => window.clearInterval(id);
  }, []);
  /** where you'd be in line for a game with whoever's here: the court you're by, or the chess table */
  const courtHere: Court | null = nearCourt ?? (nearChess ? 'chess' : null);
  useSyncExternalStore(subscribeHard, hardVersion);
  const hardHere = !!courtHere && isHard(courtHere);
  const hooping = useSyncExternalStore(subscribeMatch, () => match.on);
  const playingTennis = useSyncExternalStore(subscribeTennis, () => tennis.on);
  const toppling = useSyncExternalStore(subscribeTopple, () => topple.on);
  const [nearTrack, setNearTrack] = useState(false);
  const playingVolley = useSyncExternalStore(subscribeVolley, () => volley.on);
  const playingSpike = useSyncExternalStore(subscribeSpike, () => spike.on);
  const takingPenalties = useSyncExternalStore(subscribePenalty, () => penalty.on);
  const dunking = useSyncExternalStore(subscribeContest, () => contest.on);
  const dunkDoes = useSyncExternalStore(subscribeContest, contestButton);
  /** in line for a game with whoever's here (gotNext.ts) */
  useSyncExternalStore(subscribeNext, nextVersion);
  const inLine = yourCourt();
  /** what a shootout's button does now ('' : nothing) */
  const penaltyDoes = useSyncExternalStore(subscribePenalty, penaltyButton);
  const penaltyKicking = useSyncExternalStore(subscribePenalty, () => penalty.on && penalty.turn === 'you' && !penalty.replay && (penalty.phase === 'set' || penalty.phase === 'run'));
  /** on the grass, in the volleyball or the spikeball */
  const onLawn = playingVolley || playingSpike;
  const [kicking, setKicking] = useState<KickPhase>('off');
  /** re-render the kick's panel when its state changes */
  const [, setKickSeen] = useState(0);
  // the Fence's paint: yours, or (opened from a link) someone else's to look at
  const [fence, setFence] = useState<FencePaint>(() => sharedFence ?? loadPaint());
  const paintFence = (patch: Partial<FencePaint>) =>
    setFence((f) => {
      const next = sanitizePaint({ ...f, ...patch });
      savePaint(next);
      return next;
    });
  const [panel, setPanel] = useState<Panel>(null);
  const [owned, setGarage] = useState<Garage>(loadGarage);
  /** what you have for the water, and whether it's that you're on (or it's floating where you left it) rather than what's in the garage */
  const [craft, setCraft] = useState<WaterBody>(loadCraft);
  const [afloat, setAfloat] = useState(false);
  const garage = useMemo<Garage>(() => (afloat ? { ...owned, body: craft } : owned), [owned, craft, afloat]);
  /** by the water, in it, or on it */
  const [wet, setWet] = useState<Wetness>('dry');
  const onWater = useCallback((where: Wetness) => setWet(where), []);
  const [closet, setCloset] = useState<Closet>(loadCloset);
  const [muted, setMuted] = useState(false);
  /** the row of rides shows for a moment after a swap by key: which swap it was */
  const [swapped, setSwapped] = useState(0);
  const [shooting, setShooting] = useState(() => !!opening?.photo);
  const [frozen, setFrozen] = useState(true);
  const [look, setLook] = useState<Look>(opening?.look ?? 'natural');
  const [zoom, setZoom] = useState(() => opening?.fov ?? getCampusGraphics().fov);
  const [flash, setFlash] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const fullRef = useRef(false);
  /** the cursor was freed by us (a panel, the chess table), not by Esc */
  const selfUnlock = useRef(false);
  /** what the pointer-lock listener needs to know, kept current */
  const pauseable = useRef(true);
  const hud = useRef<HudEls>({ speed: null, drift: null, fuel: null, fps: null, hop: null, hopSpeed: null, hopChain: null, online: null, music: null });
  const [race, setRace] = useState<Phase>('off');
  /** the stop of Andy's tour you're at */
  const [tourAt, setTourAt] = useState<number | null>(null);
  const tourNext = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  /** Kit's guide to the controls: on, and the move she's showing (none while she cheers) */
  const guideOn = useSyncExternalStore(subscribeGuide, () => guide.on && !guide.paused);
  const guideMove = useSyncExternalStore(subscribeGuide, () => (guide.on && !guide.paused && guide.cheer <= 0 ? stepAt(guide.at).id : null));

  /** places out beyond the campus, a group a world, once they've loaded */
  const farPlaces = useSyncExternalStore(subscribeOutskirts, outskirtPlaces);
  const farOnMap = useMemo<MapPlace[]>(() => farPlaces.flatMap((g) => g.places.map((p) => ({ id: farId(g.world, p.n), n: p.n, x: p.x, z: p.z, kind: 'far' as const, rank: 250, from: 0 }))), [farPlaces]);

  const onPlace = useCallback((name: string | null) => setPlace(name), []);
  const onNearFence = useCallback((near: boolean) => setNearFence(near), []);
  const onNearField = useCallback((near: boolean) => setNearField(near), []);
  const onNearTrack = useCallback((near: boolean) => setNearTrack(near), []);
  const onNearChess = useCallback((near: boolean) => setNearChess(near), []);
  const onNearCar = useCallback((near: boolean) => setNearCar(near), []);
  const onNearWheel = useCallback((near: boolean) => setNearWheel(near), []);
  const onNearPark = useCallback((near: boolean) => setNearPark(near), []);
  /** thrown off the ride in a crash: on foot (the scene's already put you there) */
  const onThrown = useCallback(() => {
    setMode('walk');
    setInCar(false);
  }, []);
  const onNearCourt = useCallback((near: NearCourt) => setNearCourt(near), []);
  // at the chess table: the Chess app opens on the desktop, the mouse freed for it
  // sat at the chess table, playing whoever's there
  const [seated, setSeated] = useState(false);
  // and the challenge before the game (not under reduced motion)
  const [intro, setIntro] = useState(false);
  /** `side`: which of its two seats (the far one's the Regular's, when it's them you're playing) */
  const sitDown = (side: 1 | -1) => {
    const s = player.current;
    if (!CHESS_TABLE) return;
    const { x, z, yaw } = CHESS_TABLE;
    s.seat = { x: x + Math.sin(yaw) * CHESS_SEAT * side, z: z + Math.cos(yaw) * CHESS_SEAT * side, facing: side > 0 ? yaw : yaw + Math.PI };
    chessLive.side = side;
    chessLive.sat = true;
    setPanel(null);
    unlock();
    setSeated(true);
    setIntro(!reducedMotion);
  };
  const playChess = () => {
    if (!CHESS_TABLE || player.current.mode !== 'walk' || aboard()) return;
    sitDown(1);
    void loadChessApp();
  };
  const standUp = () => {
    const s = player.current;
    if (s.seat && CHESS_TABLE) {
      // a step back from the seat, still facing the table
      const { facing } = s.seat;
      const back = CHESS_SEAT + 0.8;
      Object.assign(s, { x: CHESS_TABLE.x + Math.sin(facing) * back, z: CHESS_TABLE.z + Math.cos(facing) * back, facing, yaw: facing, pitch: -0.2 });
    }
    s.seat = null;
    chessLive.sat = false;
    setSeated(false);
    setIntro(false);
    focusView();
  };
  // sent to the table to play somebody else (chessNet.ts), and up again when that's done with
  const seatRef = useRef({ sitDown, standUp });
  seatRef.current = { sitDown, standUp };
  useEffect(() => {
    let on = false;
    return subscribeChessDuel(() => {
      if (chessDuel.on === on) return;
      on = chessDuel.on;
      if (on) {
        // (set out afresh, your colour your side)
        publishChess(chessDuel.game.fen(), chessDuel.colour);
        seatRef.current.sitDown(chessDuel.side);
      } else {
        seatRef.current.standUp();
        if (chessDuel.dropped) setNote('Your connection to the game dropped');
      }
    });
  }, []);
  /** at it with somebody else: it's on, or it's over */
  const chessing = useSyncExternalStore(subscribeChessDuel, () => (!chessDuel.on ? null : chessDuel.over ? 'over' : 'on'));
  /** Whoever you were playing's gone: the Regular, and in line for the next */
  const playRegular = () => {
    leaveChess();
    callNext('chess');
    playChess();
  };
  const onKickChange = useCallback(() => {
    setKicking(kick.phase);
    setKickSeen(kick.version);
  }, []);

  useEffect(() => saveGarage(owned), [owned]);
  useEffect(() => saveCraft(craft), [craft]);
  useEffect(() => saveCloset(closet), [closet]);

  /* --- Opening on a shared view; photo mode's state lives outside React ---- */
  useEffect(() => {
    forgetSharedView(launchQuery);
    launchQuery.delete('fence');
    if (opening?.time) setCampusGraphics({ time: opening.time });
    if (opening?.season) setCampusGraphics({ season: opening.season });
    if (opening?.photo) {
      Object.assign(photo, { on: true, fresh: false, x: opening.x, y: opening.y, z: opening.z, yaw: opening.yaw, pitch: opening.pitch });
      photo.fov = opening.fov ?? getCampusGraphics().fov;
      photo.look = opening.look ?? 'natural';
      sim.paused = true;
    }
    return () => {
      photo.on = false;
      photo.shutter = null;
      sim.paused = false;
    };
  }, [opening]);

  // a word about what just happened (saved, copied), for a moment
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), 2600);
    return () => window.clearTimeout(t);
  }, [note]);

  /* --- Full screen: the view alone, filling the display --------------------- */
  const canFull = typeof document !== 'undefined' && !!document.fullscreenEnabled;
  useEffect(() => {
    const el = root.current;
    const onChange = () => {
      const on = !!el && document.fullscreenElement === el;
      setFull(on);
      fullRef.current = on;
      // in full screen Esc pauses (where the browser lets the page have it)
      if (on) void keyboardLock()?.lock?.(['Escape']).catch(() => {});
      else keyboardLock()?.unlock?.();
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (el && document.fullscreenElement === el) void document.exitFullscreen().catch(() => {});
    };
  }, []);
  const toggleFull = () => {
    const el = root.current;
    if (!el) return;
    if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => {});
    else void el.requestFullscreen?.().catch(() => {});
    el.focus();
  };
  // with the garage open, the camera circles the ride
  useEffect(() => {
    player.current.showroom = panel === 'garage';
    // and with the closet open, you
    player.current.dressing = panel === 'closet';
  }, [panel]);

  /* --- Pointer lock: click in, and the mouse turns the view --------------- */
  useEffect(() => {
    const el = root.current;
    const onChange = () => {
      const on = !!el && document.pointerLockElement === el;
      setLocked(on);
      // in full screen, the browser taking the cursor back (Esc) pauses
      // (but not from the chat: there it's only the box being put away)
      if (!on && fullRef.current && !selfUnlock.current && pauseable.current && !chat.open) setPanel('settings');
      selfUnlock.current = false;
    };
    const onMove = (e: MouseEvent) => {
      if (!el || document.pointerLockElement !== el) return;
      const g = getCampusGraphics();
      const k = LOCKED_LOOK * sensitivityScale(g.sensitivity);
      // (some browsers spike on the first event after locking)
      const dx = THREE.MathUtils.clamp(e.movementX, -300, 300);
      const dy = THREE.MathUtils.clamp(e.movementY, -300, 300);
      player.current.lookDX += dx * k;
      player.current.lookDY += dy * k * (g.invertY ? -1 : 1);
    };
    document.addEventListener('pointerlockchange', onChange);
    document.addEventListener('mousemove', onMove);
    return () => {
      document.removeEventListener('pointerlockchange', onChange);
      document.removeEventListener('mousemove', onMove);
      if (el && document.pointerLockElement === el) document.exitPointerLock();
    };
  }, []);

  const lock = () => {
    const el = root.current;
    if (!el?.requestPointerLock) return;
    try {
      // a promise in newer browsers; refused for a moment after Esc, so just try again on the next click
      const p = el.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch {
      /* not allowed here (a sandboxed frame): dragging still works */
    }
  };
  const unlock = () => {
    if (document.pointerLockElement !== root.current) return;
    selfUnlock.current = true;
    document.exitPointerLock();
  };
  // a game's over and its result is up, with buttons to click: the cursor
  // back for them, and the mouse taken again once one's picked
  const relock = useRef(false);
  const freeCursor = () => {
    if (document.pointerLockElement !== root.current) return;
    relock.current = true;
    unlock();
  };
  const backToView = () => {
    if (!relock.current) return;
    relock.current = false;
    lock();
  };
  // Esc in full screen: the cursor free, and the settings, with a way out
  const pause = () => {
    unlock();
    setPanel('settings');
  };
  const resume = () => {
    setPanel(null);
    lock();
    focusView();
  };
  useEffect(() => {
    pauseable.current = !panel && !shooting && !seated;
  });
  // sat at the table, focus may be anywhere (the board, the desktop): any
  // key skips the challenge, and Esc stands you up, wherever it's pressed
  const standRef = useRef({ standUp, gotNext: () => {}, full: () => {} });
  useEffect(() => {
    if (!seated) return;
    const onKey = (e: KeyboardEvent) => {
      // (the challenge skips itself, fading out: ChessIntro.tsx)
      if (intro) {
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        // (playing somebody else, you're asked first: TableMatch.tsx)
        if (chessDuel.on) return;
        e.preventDefault();
        standRef.current.standUp();
        return;
      }
      // something to say, or somebody else to play: unless it's another window on the desktop that has the keys
      const at = document.activeElement;
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || (at && at !== document.body && !root.current?.contains(at)) || at?.closest('input, textarea, select')) return;
      if (e.code === 'Slash' || (e.code === 'Enter' && !at?.closest('button'))) {
        e.preventDefault();
        openChat();
      } else if (e.code === 'KeyN' && !chessDuel.on) standRef.current.gotNext();
      else if (e.code === FULL_KEY) standRef.current.full();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [seated, intro]);

  const openPanel = (p: Exclude<Panel, null>) => {
    // (not in the middle of a game: the garage and the closet take the view round your ride, or you)
    if ((p === 'garage' || p === 'closet') && inGame && panel !== p) return;
    const next = panel === p ? null : p;
    setPanel(next);
    unlock();
    // (shut again by its own button: the keys are yours again, not the button's)
    if (next === null) focusView();
    if (next === 'garage') {
      const s = player.current;
      // (and off the Ferris wheel)
      offWheel(s);
      // (the garage is for your own ride: out of a car you took)
      if (jack.car) {
        getOff(s);
        setMode('walk');
      }
      // bring the ride over if it's been left across campus
      if (s.mode === 'walk' && (s.ride.gone || Math.hypot(s.ride.x - s.x, s.ride.z - s.z) > 10)) Object.assign(s.ride, parkBeside(s.x, s.z, s.facing, specFor(garage)));
    }
  };

  /** The map: the cursor's free over it, and the mouse taken again after */
  const openMap = () => {
    if (document.pointerLockElement === root.current) relock.current = true;
    openPanel('map');
  };
  const closeMap = () => {
    setPanel(null);
    focusView();
    backToView();
  };

  /* --- Modes: on foot, riding, the flyover; the jetpack -------------------- */
  const focusView = () => root.current?.focus();
  /** Shut the sheet: in full screen that's the pause over, and the mouse taken again */
  const closeSheet = () => {
    if (full) resume();
    else {
      setPanel(null);
      focusView();
    }
  };

  /** Off the ride, or out of a car you took: with `jump`, in a leap (E,
      or the button); otherwise stood beside it at once */
  const getOff = (s: PlayerState, jump = false) => {
    if (jack.car) leaveCar(s, jump);
    else if (afloat) leaveCraft(s, specFor(garage));
    else dismount(s, jump, specFor(garage));
    setInCar(false);
  };

  /** E: by a car, take it; otherwise on or off the ride (or out of the car) */
  const toggleRide = () => {
    const s = player.current;
    // on the Ferris wheel, E gets you off (it takes you down first)
    if (aboard()) {
      leaveFerris();
      focusView();
      return;
    }
    if (kick.phase !== 'off') endFieldGoal();
    const car = s.mode === 'walk' && race === 'off' && !s.seat && !inGame ? carToTake(s) : null;
    if (s.mode === 'walk' && !car && nearWheel && race === 'off' && !s.seat && !inGame && !toppling) {
      rideWheel();
      return;
    }
    // (thrown off it and not yet on your feet: not yet)
    if (s.thrown) return;
    if (s.mode === 'ride') {
      // (still getting on: not yet)
      if (s.boarding) return;
      getOff(s, true);
      setMode('walk');
    } else if (car) {
      takeCar(s, car);
      setInCar(true);
      setNearCar(false);
      setMode('ride');
    } else if (s.mode === 'walk') {
      if (nearPark) getOnBoard();
      // (in the water, or by it with something for it picked out)
      else if (s.swim || (afloat && wet === 'near')) launchCraft();
      else {
        setAfloat(false);
        mount(s, specFor(owned));
        setMode('ride');
      }
    }
    focusView();
  };
  /** Onto the water: the one that's floating by you, or a new one beside you */
  const launchCraft = (body: WaterBody = craft) => {
    const s = player.current;
    if (s.mode !== 'walk' || s.seat || s.thrown || race !== 'off') return;
    if (body !== craft || !afloat) s.ride.craft = undefined;
    if (!launch(s)) return;
    setCraft(body);
    setAfloat(true);
    setMode('ride');
    setPanel(null);
    focusView();
  };
  /** Another one under you, going as it was; in the water beside you if you're swimming */
  const swapCraft = (body: WaterBody) => {
    const s = player.current;
    if (!canSwap || s.boarding || s.thrown) return;
    if (s.mode === 'ride' && s.ride.craft) s.ride.craft = { ...initialCraft(), vx: s.ride.craft.vx, vz: s.ride.craft.vz };
    setCraft(body);
    setSwapped((n) => n + 1);
    if (panel === 'swap') setPanel(null);
    if (s.mode === 'walk' && s.swim) launchCraft(body);
    focusView();
  };
  /** To the nearest good water for it, to put it in: a surfboard wants waves */
  const toWater = () => {
    const s = player.current;
    const bay = s.x < -20000 || craft === 'surf';
    pendingLaunch.current = true;
    goTo(farId(bay ? 'sanfrancisco' : 'pittsburgh', craft === 'surf' ? 'Ocean Beach' : bay ? 'Crissy Field' : 'Monongahela riverbank'));
  };
  const pendingLaunch = useRef(false);
  /** In the skate park it's a skateboard, whatever's in your garage */
  const getOnBoard = () => {
    const s = player.current;
    if (s.mode !== 'walk' || s.seat || s.thrown || race !== 'off') return;
    const board = { ...owned, body: 'skate' as const };
    setAfloat(false);
    if (owned.body !== 'skate') {
      lent.current = owned.body as GarageBody;
      setGarage(board);
    }
    mount(s, specFor(board));
    setMode('ride');
    focusView();
  };
  // (off it, and out of the park: your own ride's back)
  useEffect(() => {
    if (nearPark || mode !== 'walk' || !lent.current) return;
    const body = lent.current;
    lent.current = null;
    setGarage((g) => (g.body === 'skate' ? { ...g, body } : g));
  }, [nearPark, mode]);
  /** A score run in the park: on the board, from a count of three */
  const toggleRun = () => {
    if (skateRun.phase === 'ready' || skateRun.phase === 'on') endRun(skateRun);
    else startRun(skateRun);
    focusView();
  };
  /* --- The Ferris wheel ------------------------------------------------------------ */
  /** Ask for a ride: your car comes round to the deck as you walk onto it */
  const rideWheel = () => {
    const s = player.current;
    if (s.mode !== 'walk' || s.seat || race !== 'off' || inGame || toppling) return;
    if (kick.phase !== 'off') endFieldGoal();
    foldWings(s.glide);
    if (startFerris(s.x, s.z)) {
      s.airborne = false;
      setNearWheel(false);
      setPanel(null);
    }
    focusView();
  };
  const getOffWheel = () => {
    leaveFerris();
    focusView();
  };
  /** Off the wheel at once (gone somewhere else): sat in a car, you're put
      back on its deck */
  const offWheel = (s: PlayerState) => {
    if (!aboard()) return;
    if (inWheelCar()) {
      const spot = standSpot(wheel.ride!.side);
      Object.assign(s, { x: spot.x, z: spot.z, y: deckHeight(), vx: 0, vz: 0, vy: 0, airborne: false });
    }
    endFerris();
  };

  /** The Ride button: always your own ride, even beside a car */
  const toggleOwnRide = () => {
    const s = player.current;
    offWheel(s);
    // (not mid-match on the grass: you're one of the four)
    if (onLawn && s.mode === 'walk') return;
    if (kick.phase !== 'off') endFieldGoal();
    if (s.mode === 'ride') {
      if (s.boarding) return;
      getOff(s, true);
      setMode('walk');
    } else if (s.mode === 'walk') {
      if (s.swim || (afloat && wet === 'near')) launchCraft();
      else {
        setAfloat(false);
        mount(s, specFor(owned));
        setMode('ride');
      }
    }
    focusView();
  };
  const takeNearCar = () => {
    const s = player.current;
    const car = s.mode === 'walk' && race === 'off' && !s.seat && !inGame ? carToTake(s) : null;
    if (car) {
      if (kick.phase !== 'off') endFieldGoal();
      takeCar(s, car);
      setInCar(true);
      setNearCar(false);
      setMode('ride');
    }
    focusView();
  };

  /** Another ride chosen in the garage: a car needs more room than a
      scooter did, so it's moved to where there is some */
  const chooseRide = (body: GarageBody) => {
    const s = player.current;
    const next = { ...owned, body };
    const spec = specFor(next);
    const r = s.ride;
    // (what was for the water stays in it)
    if (r.craft) Object.assign(r, parkBeside(s.x, s.z, s.facing, spec), { craft: undefined });
    setAfloat(false);
    if (spec.car && !jack.car && !fits(r.x, r.z, r.y, r.heading, spec)) {
      const spot = carSpot(s.x, s.z, s.y, s.facing, spec);
      if (spot) Object.assign(r, { ...spot, y: floorAt(spot.x, spot.z).y, speed: 0, slide: 0, pitch: 0, lean: 0 });
      if (s.mode === 'ride') syncRider(s);
    }
    setGarage(next);
  };

  /** Another ride under you (or, on foot, stood beside you), as it was
      going; `on` gets you onto it */
  const swapTo = (body: GarageBody, on = false) => {
    const s = player.current;
    // (nor in the air, or halfway onto the last one)
    if (!canSwap || s.boarding || s.thrown || s.seat || s.swim || (s.mode === 'ride' && (s.ride.airborne || s.ride.craft))) return;
    const next = { ...owned, body };
    if (body !== garage.body) {
      if (skateRun.phase === 'ready' || skateRun.phase === 'on') endRun(skateRun);
      // (chosen, so it's yours to keep after the skate park)
      lent.current = null;
      const spec = specFor(next);
      if (s.mode === 'walk') Object.assign(s.ride, parkBeside(s.x, s.z, s.facing, spec));
      else Object.assign(s.ride, { speed: Math.max(-4, Math.min(spec.maxSpeed, s.ride.speed)), drift: 0, driftTime: 0, tier: 0, slide: 0, boost: 0, lean: 0, pitch: 0, skate: initialSkate() });
      chooseRide(body);
    }
    if (on && s.mode === 'walk') {
      mount(s, specFor(next));
      setMode('ride');
    }
    setSwapped((n) => n + 1);
    if (panel === 'swap') setPanel(null);
    focusView();
  };
  // (the row goes again on its own)
  useEffect(() => {
    if (!swapped) return;
    const t = window.setTimeout(() => setSwapped(0), 2600);
    return () => window.clearTimeout(t);
  }, [swapped]);

  const toggleJet = () => {
    if (onLawn || aboard()) return;
    if (kick.phase !== 'off') endFieldGoal();
    const j = player.current.jet;
    j.equipped = !j.equipped;
    j.thrust = 0;
    setJetOn(j.equipped);
    focusView();
  };

  /* --- A field goal ------------------------------------------------------------- */
  const startFieldGoal = () => {
    const s = player.current;
    if (s.mode !== 'walk' || race !== 'off' || aboard()) return;
    s.jet.equipped = false;
    setJetOn(false);
    leaveTopple();
    if (startKick(s.x, s.z, s.facing)) {
      setKicking(kick.phase);
      setPanel(null);
    }
    focusView();
  };
  const endFieldGoal = () => {
    leaveKick();
    setKicking('off');
    focusView();
  };

  /* --- Tartan Topple on the track ------------------------------------------------- */
  const TOPPLE_CODES = ['KeyA', 'KeyS', 'KeyK', 'KeyL'];
  const startSprint = () => {
    const s = player.current;
    if (s.mode !== 'walk' || race !== 'off' || s.seat || aboard()) return;
    if (kick.phase !== 'off') endFieldGoal();
    endMatch();
    endTennis();
    endVolley();
    endSpike();
    endPenalties();
    endContest();
    s.jet.equipped = false;
    s.glide.on = false;
    setJetOn(false);
    for (const k of TOPPLE_CODES) s.keys.delete(k);
    if (startTopple()) {
      setPanel(null);
      setTourAt(null);
    }
    focusView();
  };
  const endSprint = () => {
    leaveTopple();
    for (const k of TOPPLE_CODES) player.current.keys.delete(k);
    focusView();
  };
  const againSprint = () => {
    for (const k of TOPPLE_CODES) player.current.keys.delete(k);
    restartTopple();
    focusView();
  };

  /* --- A 2-on-2 on the nearest court ------------------------------------------- */
  const startHoops = () => {
    const s = player.current;
    if (s.mode !== 'walk' || race !== 'off' || aboard()) return;
    if (kick.phase !== 'off') endFieldGoal();
    leaveTopple();
    s.jet.equipped = false;
    s.glide.on = false;
    setJetOn(false);
    const h = courtNear(s.x, s.z);
    const t = h ? null : tennisCourtNear(s.x, s.z);
    if (h) startMatch(h);
    else if (t) startTennis(t, s.x, s.z);
    else if (volleyNear(s.x, s.z)) startVolley(s.x, s.z);
    else if (spikeNear(s.x, s.z)) startSpike(s.x, s.z);
    else if (penaltyNear(s.x, s.z)) startPenalties(s.x, s.z);
    setPanel(null);
    setTourAt(null);
    focusView();
  };
  /** A dunk contest at the nearest basket (or as many as you like on your own) */
  const startDunks = (practice = false) => {
    const s = player.current;
    const h = contest.hoop ?? courtNear(s.x, s.z);
    if (!h || s.mode !== 'walk' || race !== 'off' || aboard()) return;
    if (kick.phase !== 'off') endFieldGoal();
    leaveTopple();
    s.jet.equipped = false;
    s.glide.on = false;
    setJetOn(false);
    s.keys.clear();
    s.throwAsk = false;
    setPanel(null);
    setTourAt(null);
    focusView();
    toHall(() => startContest(h, practice));
  };
  /** Into the hall (or round again) behind a curtain: it's up when everyone's there, and it starts then */
  const toHall = (start: () => void) => {
    drawCurtain(
      () => {
        start();
        contest.held = true;
      },
      () => !contest.on || stage.drawn > 5,
      () => (contest.held = false),
    );
  };
  /** It's your turn on court: whatever you were at, on foot now */
  const readyToPlay = () => {
    const s = player.current;
    if (shooting) leavePhoto();
    if (seated) standUp();
    setTourAt(null);
    if (kick.phase !== 'off') endFieldGoal();
    leaveTopple();
    if (trial.phase !== 'off') endRace();
    leaveHoops();
    foldWings(s.glide);
    s.jet.equipped = false;
    setJetOn(false);
    s.keys.clear();
    // (from the middle of the bay, even)
    ashore(s);
    if (s.mode !== 'walk') switchMode('walk');
    else offWheel(s);
    setPanel(null);
    focusView();
  };
  const readyRef = useRef(readyToPlay);
  readyRef.current = readyToPlay;
  useEffect(() => {
    onSent(() => readyRef.current());
    // (a reload in the middle of a match: back to it, once you can see it)
    const go = () => {
      if (boot.get().stage !== 'ready') return;
      stop();
      pickUp();
    };
    const stop = boot.subscribe(go);
    const t = window.setTimeout(go);
    return () => {
      window.clearTimeout(t);
      stop();
      onSent(null);
    };
  }, [boot]);
  /** Somebody else is on campus, the first time there is: how to talk to them */
  const metRef = useRef(() => {});
  metRef.current = () => {
    if (!inGame && race === 'off' && !shooting) setNote(touch ? 'Someone’s here! Tap the speech bubble to say hi' : 'Someone’s here! Press Enter to say hi');
  };
  useEffect(() => {
    onMet(() => metRef.current());
    return () => onMet(null);
  }, []);
  /** Back in line where you've just been playing */
  const backInLine = () => {
    const court = yourCourt();
    quitMatch();
    if (court) callNext(court);
    focusView();
  };
  /** what's said is in the lines down the side */
  const chatDownSide = graphics.feed === 'all' || graphics.feed === 'chat';
  /** You could go off to a game somebody's waiting for: not in one (but for the Regular's), nor halfway round a race */
  const free = () => !inGame && !chessDuel.on && race === 'off' && !shooting && !toppling && kicking === 'off';
  /** Off to a court somebody's waiting at (feed.ts) */
  const goJoin = (court: Court) => {
    if (!free()) return;
    if (tourAt !== null) endTour();
    goTo(`__${court}`);
    backToView();
  };
  /** In line at the court you're by, or out of it; by none, off to wherever somebody's just said they're waiting */
  const gotNext = () => {
    if (!courtHere || !hasLine(courtHere)) {
      const court = graphics.feed === 'all' || graphics.feed === 'games' ? offered() : null;
      if (court) goJoin(court);
      return;
    }
    if (inLine === courtHere) neverMind();
    else callNext(courtHere);
    focusView();
  };
  standRef.current = { standUp, gotNext, full: () => canFull && toggleFull() };
  const leaveHoops = () => {
    if (contest.on) {
      // (back out onto the court, the way you came in)
      drawCurtain(() => {
        endContest();
        focusView();
        backToView();
      });
      return;
    }
    endMatch();
    endTennis();
    endVolley();
    endSpike();
    endPenalties();
    endContest();
    focusView();
    backToView();
  };
  /** Whoever you were playing's gone: the same again, against the computer */
  const playComputer = () => {
    const g = penalty.goal;
    quitMatch();
    if (g) startPenalties(g.x + g.ox * 14, g.z + g.oz * 14);
  };
  /** The shootout's button: run up, then held for the power; and let go of */
  const pressPenalty = () => {
    player.current.throwAsk = true;
    player.current.keys.add('Mouse0');
    focusView();
  };
  const liftPenalty = () => player.current.keys.delete('Mouse0');
  /** The contest's button: held to run in, let go of to jump, and pressed in time after */
  const pressDunk = () => {
    player.current.throwAsk = true;
    player.current.keys.add('Mouse0');
    focusView();
  };
  /** A rematch, from the result's button */
  const again = (rematchIt: () => void) => () => {
    rematchIt();
    focusView();
    backToView();
  };
  const inGame = hooping || playingTennis || onLawn || takingPenalties || dunking;
  /** The map in the corner: out of the way of a game, a photo, a full panel, and (where thumbs go) of a strip or a menu */
  const radar =
    graphics.radar && !shooting && !seated && mode !== 'fly' && !inGame && kicking === 'off' && !toppling && panel !== 'map' && !isSheetTab(panel) && !(touch && (panel === 'swap' || panel === 'menu'));
  const skating = mode === 'ride' && garage.body === 'skate' && !inCar && race === 'off';
  const swimming = mode === 'walk' && wet === 'in';
  const boating = mode === 'ride' && afloat && !inCar && race === 'off';
  /** what's for the water's what there is to pick from */
  const onTheWater = swimming || boating;

  /* --- The buggy race ---------------------------------------------------------- */
  const startRace = () => {
    const s = player.current;
    if (s.mode === 'fly') return;
    setTourAt(null);
    offWheel(s);
    if (kick.phase !== 'off') endFieldGoal();
    endMatch();
    endTennis();
    endVolley();
    endSpike();
    endPenalties();
    endContest();
    leaveTopple();
    s.jet.equipped = false;
    setJetOn(false);
    if (jack.car) getOff(s);
    ashore(s);
    setAfloat(false);
    startTrial(s);
    setMode('ride');
    setPanel(null);
    setRace(trial.phase);
    focusView();
  };
  const endRace = () => {
    leaveTrial();
    setRace('off');
    focusView();
  };

  /** Out of the water, wherever you're being put instead: what you were on stays afloat behind you */
  const ashore = (s: PlayerState) => {
    s.swim = null;
    if (s.mode !== 'ride' || !s.ride.craft) return;
    s.mode = 'walk';
    s.boarding = null;
    setMode('walk');
  };

  const switchMode = (next: Mode) => {
    const s = player.current;
    offWheel(s);
    ashore(s);
    if (s.mode === 'ride') getOff(s);
    s.mode = next;
    setMode(next);
    focusView();
  };

  const goTo = (name: string, ready = false) => {
    // a thing to do (where its own button shows), or a landmark (where it's best seen from)
    const activity = activityFor(name);
    const landmark = activity ? undefined : LANDMARKS.find((m) => m.n === name);
    // …or somewhere out beyond the campus: where the world's builder says to stand and look
    const far = name.startsWith(FAR) ? outskirtPlaces().flatMap((g) => g.places.map((p) => ({ ...p, id: farId(g.world, p.n) }))).find((p) => p.id === name) : undefined;
    // (its chunk first, so its buildings are solid before a spot is picked among them)
    if (far && !ready) {
      void readyAt(far.x, far.z).then((ok) => ok && goTo(name, true));
      return;
    }
    const v = far
      ? farViewpoint(far)
      : activity
        ? activity.arrive()
        : landmark && viewpointFor(landmark.x, landmark.z, landmark.n);
    if (v) arrive(v, far ? far.n : activity ? activity.place : name);
  };
  /** Set down at a viewpoint, on foot or on your ride; the place line calls
      it `called` till you walk off (nothing: whatever's nearest) */
  const arrive = (v: Viewpoint, called: string | null) => {
    if (seated) standUp();
    if (kick.phase !== 'off') endFieldGoal();
    leaveTopple();
    endFerris();
    // (a game or a race doesn't follow you across campus)
    leaveHoops();
    if (trial.phase !== 'off') endRace();
    const behind = graphics.view === 'behind';
    const floor = floorAt(v.x, v.z);
    const s = player.current;
    // (a car you took stays on its road: you go on foot)
    if (jack.car) getOff(s);
    // (and what you were on in the water stays in it)
    ashore(s);
    // (wings folded: you land there on foot)
    foldWings(s.glide);
    const riding = s.mode === 'ride';
    Object.assign(s, {
      x: v.x,
      z: v.z,
      y: floor.y,
      vx: 0,
      vz: 0,
      vy: 0,
      airborne: false,
      onDeck: floor.deck,
      yaw: v.yaw,
      facing: v.yaw,
      // from behind, look a little lower so the runner and the landmark share the frame
      pitch: behind ? THREE.MathUtils.clamp(v.pitch - 0.1, -1.1, 0.5) : v.pitch,
      camY: floor.y + 1.75,
      mode: (riding ? 'ride' : 'walk') as Mode,
      goal: called === null ? null : { n: called, x: v.x, z: v.z },
    });
    if (riding) {
      const spec = specFor(garage);
      // (a car, where there's room for one)
      const spot = (spec.car && carSpot(v.x, v.z, floor.y, v.yaw, spec)) || { x: v.x, z: v.z, heading: v.yaw };
      Object.assign(s.ride, { ...spot, y: floor.y, onDeck: floor.deck, speed: 0, vy: 0, airborne: false });
      Object.assign(s.ride, { drift: 0, tier: 0, boost: 0, slide: 0, pitch: 0, lean: 0 });
      syncRider(s);
    }
    setMode(riding ? 'ride' : 'walk');
    focusView();
  };

  /** Go there, on the map: one of the places Go to… has, or a building or a
      lawn (where it's best seen from), or just that spot */
  const goFromMap = async (to: Picked) => {
    setPanel(null);
    focusView();
    backToView();
    const p = to.place;
    if (p && (p.kind === 'play' || p.kind === 'sight' || p.kind === 'far')) return goTo(p.id);
    const f = player.current.facing;
    const inside = to.x > CORE.minX && to.x < CORE.maxX && to.z > CORE.minZ && to.z < CORE.maxZ;
    // (out in the city, its streets first)
    if (!inside && !(await readyAt(to.x, to.z))) return;
    if (p && inside) arrive(viewpointFor(to.x, to.z, p.n), p.n);
    else arrive(farViewpoint({ n: to.n, x: to.x, z: to.z, tx: to.x - Math.sin(f) * 40, tz: to.z - Math.cos(f) * 40 }), null);
  };

  // a link to one of the worlds (…/cmu/?world=lynbrook) opens there, at its first place
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  useEffect(() => {
    const world = worldNamed(launchQuery.get('world') ?? '');
    if (!world) return;
    let live = true;
    void loadOutskirts().then(() => {
      if (!live) return;
      // (used up only once it's acted on: in development this effect runs twice)
      launchQuery.delete('world');
      const first = outskirtPlaces().find((g) => g.world === world)?.places[0];
      if (first) goToRef.current(farId(world, first.n));
      else away.current = false;
    });
    return () => {
      live = false;
    };
  }, []);

  /* --- Andy's tour ---------------------------------------------------------------- */
  const tourTo = (i: number) => {
    const stop = TOUR[i];
    if (!stop) return;
    setTourAt(i);
    goTo(stop.place === TOUR_CHESS ? CHESS : stop.place);
  };
  const startTour = () => {
    setPanel(null);
    tourTo(0);
  };
  const endTour = () => {
    setTourAt(null);
    focusView();
  };
  // (the move focuses the view; keep the keyboard on the tour's buttons)
  useEffect(() => {
    if (tourAt !== null) tourNext.current?.focus();
  }, [tourAt]);

  /* --- Kit's guide: on a first visit, a moment after the campus opens ------------ */
  useEffect(() => {
    // (not when a link opened on a view or a Fence: they came to see that)
    if (opening || sharedFence || guideSeen()) return;
    const t = window.setTimeout(() => {
      const s = player.current;
      if (s.mode === 'walk' && !photo.on && !s.seat && !aboard()) startGuide(s);
    }, 1600);
    return () => window.clearTimeout(t);
  }, [opening, sharedFence]);
  // closed part way: it shows again next time
  useEffect(() => () => resetGuide(), []);
  // a panel open, photo mode or the chess table: she waits
  useEffect(() => pauseGuide(!!panel || shooting || seated), [panel, shooting, seated]);
  /** Swapping rides without the garage: not mid-game or mid-race, nor out of a car that isn't yours */
  const canSwap = race === 'off' && !inGame && !toppling && !onFerris && kicking === 'off' && mode !== 'fly' && !inCar && !seated;
  // off to a race, a game, the flyover or the tour: you've moved on
  const busy = race !== 'off' || hooping || playingTennis || onLawn || kicking !== 'off' || toppling || mode === 'fly' || tourAt !== null || onFerris;
  useEffect(() => {
    if (busy) endGuide();
  }, [busy]);
  // (taken to the water: into it, as soon as it's there)
  const launchRef = useRef(launchCraft);
  launchRef.current = launchCraft;
  useEffect(() => {
    if ((wet !== 'near' && wet !== 'in') || !pendingLaunch.current) return;
    pendingLaunch.current = false;
    launchRef.current();
  }, [wet]);
  const showGuide = () => {
    const s = player.current;
    if (busy || s.seat) return;
    if (s.mode === 'ride') {
      getOff(s);
      setMode('walk');
    }
    setPanel(null);
    startGuide(s);
    focusView();
  };
  /** a touch button Kit's asking for, pulsing */
  const wants = (label: string) => {
    if (!touch || !guideMove) return '';
    const step = STEPS.find((x) => x.id === guideMove)!;
    if (guideMove === 'jet' && label === 'Jet' && jetOn) return '';
    return step.touch.includes(label) ? ' campus-guide-pulse' : '';
  };

  const toggleView = () => setCampusGraphics({ view: graphics.view === 'behind' ? 'eyes' : 'behind' });

  /* --- Photo mode ------------------------------------------------------------ */
  const enterPhoto = () => {
    Object.assign(photo, { on: true, fresh: true, fov: graphics.fov, look });
    sim.paused = frozen;
    setZoom(graphics.fov);
    setPanel(null);
    setShooting(true);
    focusView();
  };
  const leavePhoto = () => {
    photo.on = false;
    photo.shutter = null;
    sim.paused = false;
    const s = player.current;
    s.keys.clear();
    s.jump = false;
    s.throwAsk = false;
    setShooting(false);
    focusView();
  };
  const takePhoto = () => {
    if (photo.shutter) return;
    const name = `cmu-${slug(place ?? 'campus')}-${stamp()}.png`;
    photo.shutter = (shot) => {
      if (!shot) {
        setNote('The photo couldn’t be saved');
        return;
      }
      const url = URL.createObjectURL(shot);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
      setNote(`Saved ${name}`);
    };
    if (!reducedMotion) setFlash((f) => f + 1);
  };
  const copyLink = async () => {
    const url = shareLink({ x: photo.x, y: photo.y, z: photo.z, yaw: photo.yaw, pitch: photo.pitch, photo: true, fov: photo.fov, time: graphics.time, season: seasonFor(graphics.season), look: photo.look });
    try {
      await navigator.clipboard.writeText(url);
      setNote('Link copied: it opens on this view');
    } catch {
      window.prompt('A link to this view:', url);
    }
  };
  const copyFenceLink = async () => {
    const url = paintLink(fence);
    try {
      await navigator.clipboard.writeText(url);
      setNote('Link copied: it opens at the Fence, painted like this');
    } catch {
      window.prompt('A link to your Fence:', url);
    }
  };
  const setPhotoZoom = (fov: number) => {
    const v = Math.max(PHOTO_FOV[0], Math.min(PHOTO_FOV[1], fov));
    photo.fov = v;
    setZoom(v);
  };

  /* --- Keyboard: only while the view itself has focus, so Space, the arrows
     and the letters still work the HUD's buttons, menus and sliders -------- */
  /** The press of Esc that's down: when, whether it has left full screen
      yet, and whether it was the press that paused */
  const escPress = useRef({ at: 0, left: false, paused: false });
  const onKeyDown = (e: React.KeyboardEvent) => {
    // at the chess table, Esc stands you up; nothing else plays meanwhile
    // (sat at the chess table, the window-wide listener has the keys)
    if (seated) return;
    if (e.key === 'Escape') {
      const press = escPress.current;
      if (e.repeat) {
        // held down: it leaves full screen, once, rather than opening and
        // closing the menu on every repeat of the key
        e.preventDefault();
        if (full && !press.left && e.timeStamp - press.at >= ESC_HOLD_MS) {
          press.left = true;
          // (and takes back the pause this same press began)
          if (press.paused) setPanel(null);
          // (the cursor is given back by us, so losing it isn't taken for a pause)
          unlock();
          void document.exitFullscreen().catch(() => {});
        }
        return;
      }
      escPress.current = { at: e.timeStamp, left: false, paused: full && !panel && !shooting };
    }
    if (e.key === 'Escape' && panel) {
      e.preventDefault();
      if (full && isSheetTab(panel)) resume();
      else {
        setPanel(null);
        focusView();
      }
      return;
    }
    if (e.key === 'Escape' && full && !shooting) {
      e.preventDefault();
      pause();
      return;
    }
    // (with the pointer locked, the browser keeps Esc to give the cursor back)
    if (e.key === 'Escape' && shooting) {
      leavePhoto();
      return;
    }
    // Tab: the cursor back, whatever you're doing, and nothing else (Esc, in
    // full screen, pauses). Only while the view has the mouse: without it,
    // Tab goes on to the buttons as it does anywhere
    if (e.code === CURSOR_KEY && document.pointerLockElement === root.current && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      // (and taken again after whatever it was wanted for: a ride, the map)
      if (!e.repeat) freeCursor();
      return;
    }
    if (e.target !== e.currentTarget) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const s = player.current;
    // O: full screen on or off, whatever you're doing
    if (e.code === FULL_KEY) {
      if (!e.repeat && canFull) toggleFull();
      return;
    }
    if (shooting) {
      if (e.code === 'KeyP') {
        if (!e.repeat) leavePhoto();
      } else if (e.code === 'Enter') {
        if (!e.repeat) takePhoto();
      } else if (PHOTO_KEYS.has(e.code)) {
        e.preventDefault();
        s.keys.add(e.code);
      }
      return;
    }
    // something to say (in a shootout, Enter's a kick)
    if (e.code === 'Slash' || (e.code === 'Enter' && !penalty.on && !contest.on)) {
      // (or the press would be typed into the box, or send it)
      e.preventDefault();
      if (!e.repeat) openChat();
      return;
    }
    if (aboard() && s.mode === 'walk') {
      // on the Ferris wheel: E gets off; the mouse looks about, F throws a
      // snowball, V, P, M, I and H as ever; nothing else moves you
      switch (e.code) {
        case 'KeyE':
          if (!e.repeat) getOffWheel();
          return;
        case 'KeyF':
        case 'KeyV':
        case 'KeyP':
        case MAP_KEY:
        case MUTE_KEY:
        case 'KeyX':
        case CONTROLS_KEY:
        case 'Escape':
          break;
        default:
          if (MOVE_KEYS.has(e.code)) e.preventDefault();
          return;
      }
    }
    if (topple.on && s.mode === 'walk') {
      // Tartan Topple: A, S, K and L are the legs (held, read by the scene);
      // R starts again (or Space, once you're down); T leaves. Nothing else
      // moves you, and the window's own keys (H, M, I, P, Esc) still work.
      switch (e.code) {
        case 'KeyA':
        case 'KeyS':
        case 'KeyK':
        case 'KeyL':
          e.preventDefault();
          s.keys.add(e.code);
          return;
        case 'KeyR':
          if (!e.repeat) againSprint();
          return;
        case 'Space':
          e.preventDefault();
          if (!e.repeat && (topple.runner.phase === 'down' || topple.runner.phase === 'won')) againSprint();
          return;
        case TOPPLE_KEY:
          if (!e.repeat) endSprint();
          return;
        case CONTROLS_KEY:
        case MAP_KEY:
        case MUTE_KEY:
        case 'KeyP':
        case 'Escape':
          break;
        default:
          if (MOVE_KEYS.has(e.code)) e.preventDefault();
          return;
      }
    }
    if (kick.phase !== 'off') {
      // lining up a kick: Space kicks, W and S walk the spot in and back,
      // A and D (below) aim; K or Done leaves
      switch (e.code) {
        case 'Space':
          e.preventDefault();
          if (!e.repeat) pressKick();
          return;
        case 'KeyW':
        case 'ArrowUp':
          e.preventDefault();
          setKick({ yards: kick.yards - 1 });
          return;
        case 'KeyS':
        case 'ArrowDown':
          e.preventDefault();
          setKick({ yards: kick.yards + 1 });
          return;
        case 'KeyK':
          if (!e.repeat) endFieldGoal();
          return;
        case 'KeyF':
          return;
      }
    }
    if (tennis.on && s.mode === 'walk') {
      // tennis: Space (or F, or a click) hits, Q (or a right click) slices,
      // E lobs, Shift drops a charge; no jump, jetpack or ride mid-match
      if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) tennisInput.cancel = true;
      switch (e.code) {
        case 'Space':
          e.preventDefault();
          if (!e.repeat) s.throwAsk = true;
          return;
        case 'KeyE':
          if (!e.repeat) tennisInput.lob = true;
          return;
        case 'KeyJ':
          return;
      }
    }
    if ((volley.on || spike.on) && s.mode === 'walk') {
      // volleyball and spikeball: F (or a click) plays it, Q (or a right
      // click) the other touch, Space jumps; no ride or jetpack mid-match
      switch (e.code) {
        case 'KeyF':
          if (!e.repeat) s.throwAsk = true;
          s.keys.add('KeyF');
          return;
        case 'KeyQ':
          if (!e.repeat) lawnInput.alt = true;
          return;
        case 'KeyE':
        case 'KeyJ':
          return;
      }
    }
    if (penalty.on && s.mode === 'walk') {
      // a penalty shootout: Space (or F, Enter, a click) runs up, and held
      // fills the power; C chips it and Shift stutters; the arrows or WASD
      // aim, or dive and step along the line (below); nothing else mid-kick
      switch (e.code) {
        case 'Space':
        case 'Enter':
        case 'KeyF':
          e.preventDefault();
          if (!e.repeat) s.throwAsk = true;
          s.keys.add(e.code);
          return;
        case 'KeyC':
          s.keys.add('KeyC');
          return;
        case 'KeyE':
        case 'KeyJ':
        case 'KeyQ':
          return;
      }
    }
    if (contest.on && s.mode === 'walk') {
      // a dunk contest: Space (or F, Enter, a click) runs in, held, and jumps
      // as it's let go of, then each press in its time; before it, the arrows
      // (or WASD) choose
      switch (e.code) {
        case 'Space':
        case 'Enter':
        case 'KeyF':
          e.preventDefault();
          if (!e.repeat) s.throwAsk = true;
          s.keys.add(e.code);
          return;
        case 'ArrowUp':
        case 'KeyW':
        case 'ArrowDown':
        case 'KeyS':
          e.preventDefault();
          if (!e.repeat || contest.phase === 'pick') steerPick(0, e.code === 'ArrowUp' || e.code === 'KeyW' ? -1 : 1);
          return;
        case 'ArrowLeft':
        case 'KeyA':
        case 'ArrowRight':
        case 'KeyD':
          e.preventDefault();
          if (!e.repeat || contest.phase === 'pick') steerPick(e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : 1, 0);
          return;
        case 'KeyB':
          if (!e.repeat) leaveHoops();
          return;
        case 'KeyP':
          break;
        default:
          return;
      }
    }
    // the 2-on-2: E dunks (held, you hang on the rim after); no ride mid-game
    if (match.on && s.mode === 'walk' && e.code === 'KeyE') {
      if (!e.repeat) matchInput.dunk = true;
      s.keys.add('KeyE');
      return;
    }
    // (and no jetpack mid-game either)
    if (match.on && s.mode === 'walk' && e.code === 'KeyJ') return;
    // on a skateboard, each trick has a key of its own; and B's a score run
    if (skating) {
      // (X skips Kit's guide while she's showing you round)
      if (SKATE_KEYS.has(e.code) && !(e.code === 'KeyX' && guide.on)) {
        e.preventDefault();
        s.keys.add(e.code);
        return;
      }
      if (e.code === 'KeyB' && nearPark) {
        if (!e.repeat) toggleRun();
        return;
      }
    }
    // 1 to 8: straight onto that ride
    const nth = /^Digit([1-9])$/.exec(e.code);
    if (nth) {
      if (e.repeat) return;
      // (on the water, what's for the water)
      if (onTheWater) {
        const next = WATER_BODIES[Number(nth[1]) - 1];
        if (next) swapCraft(next);
        return;
      }
      const body = GARAGE_BODIES[Number(nth[1]) - 1];
      if (body) swapTo(body, true);
      return;
    }
    switch (e.code) {
      case 'KeyK':
        if (!e.repeat && nearField) startFieldGoal();
        return;
      case 'KeyT':
        if (!e.repeat && nearTrack && mode === 'walk' && race === 'off' && !inGame) startSprint();
        return;
      case 'KeyC':
        // (held, in the water: down)
        if (s.swim) s.keys.add('KeyC');
        else if (!e.repeat && nearChess && mode === 'walk') playChess();
        // (by a basket: a dunk contest)
        else if (!e.repeat && nearCourt === 'hoops' && mode === 'walk' && !inGame) startDunks();
        return;
      case 'KeyB':
        if (!e.repeat && (match.on || tennis.on || volley.on || spike.on || penalty.on)) leaveHoops();
        else if (!e.repeat && nearCourt && mode === 'walk') startHoops();
        return;
      case 'KeyQ':
        if (!e.repeat && match.on) matchInput.pass = true;
        if (!e.repeat && tennis.on) tennisInput.q = true;
        return;
      case 'KeyP':
        if (!e.repeat) enterPhoto();
        return;
      case 'Space':
        e.preventDefault();
        if (!e.repeat) s.jump = true;
        s.keys.add('Space');
        return;
      case 'KeyV':
        if (!e.repeat) toggleView();
        return;
      case 'KeyE':
        if (!e.repeat) toggleRide();
        return;
      case 'KeyJ':
        if (!e.repeat) toggleJet();
        return;
      case 'KeyF':
        // held, F keeps throwing snowballs; in a 2-on-2 it's held for a
        // shot, and the key's repeats aren't more presses (or a swipe or a
        // shove, with F still down, would go straight up for a shot)
        // (nor's a punch: that's one a press)
        if (!e.repeat || (!match.on && snowOut())) s.throwAsk = true;
        s.keys.add('KeyF');
        return;
      case 'KeyG':
        if (!e.repeat) openPanel('garage');
        return;
      case 'KeyN':
        // (the turbo, held, in a sports car: the scene reads it; on foot by a court, you've got next)
        if (s.mode === 'walk') {
          if (!e.repeat && !inGame) gotNext();
          return;
        }
        s.keys.add('KeyN');
        return;
      case 'KeyU':
        if (!e.repeat) openPanel('closet');
        return;
      case CONTROLS_KEY:
        if (!e.repeat) openPanel('controls');
        return;
      case MUTE_KEY:
        if (!e.repeat) setMuted((m) => !m);
        return;
      case MAP_KEY:
        if (!e.repeat) openMap();
        return;
      case SWAP_KEY:
        if (!e.repeat && onTheWater) swapCraft(nextCraft(craft));
        else if (!e.repeat) swapTo(nextBody(garage.body));
        return;
      case 'KeyR':
        if (race !== 'off' && !e.repeat) startRace();
        return;
      case 'KeyX':
        if (!e.repeat && guide.on) endGuide();
        // (by a court: how good the ones you'll play are)
        else if (!e.repeat && courtHere && !inGame && mode === 'walk') setHard(courtHere, !isHard(courtHere));
        return;
    }
    if (!MOVE_KEYS.has(e.code)) return;
    e.preventDefault();
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) s.glideAsk = true;
    s.keys.add(e.code);
  };
  const onKeyUp = (e: React.KeyboardEvent) => player.current.keys.delete(e.code);
  const onBlur = () => player.current.keys.clear();

  /* --- Clicks: into the view to lock the pointer (then a click throws, a snowball or a punch);
     on touch, or where the pointer can't be locked, drag to look ---------- */
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    const s = player.current;
    if (document.pointerLockElement === root.current) {
      if (e.button === 0) {
        if (shooting) takePhoto();
        else if (kick.phase !== 'off') pressKick();
        else {
          s.throwAsk = true;
          s.keys.add('Mouse0');
        }
      } else if (e.button === 2 && tennis.on) tennisInput.q = true;
      else if (e.button === 2 && (volley.on || spike.on)) lawnInput.alt = true;
      return;
    }
    if ((e.target as HTMLElement).tagName !== 'CANVAS') return;
    focusView();
    setPanel(null);
    // (in a dunk contest, anywhere's the button: down to run, up to jump, and each press after)
    if (contest.on) {
      s.throwAsk = true;
      s.keys.add('Mouse0');
      return;
    }
    // (in goal at a shootout: the side of the picture that's pressed is the way you go)
    if (penalty.on && penalty.turn === 'them' && (penalty.phase === 'set' || penalty.phase === 'run' || penalty.phase === 'flight')) {
      const box = e.currentTarget.getBoundingClientRect();
      const code = e.clientX < box.left + box.width / 2 ? 'ArrowLeft' : 'ArrowRight';
      heldBy.current.set(e.pointerId, code);
      s.keys.add(code);
      return;
    }
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    // (never at the chess table: the mouse is the board's there)
    if (e.pointerType === 'mouse') {
      if (!seated) lock();
    }
    else {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      s.fly.dragging = true;
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    // while locked the pointer's position holds still, so this adds nothing
    const g = getCampusGraphics();
    const k = sensitivityScale(g.sensitivity);
    player.current.lookDX += (e.clientX - d.x) * k;
    player.current.lookDY += (e.clientY - d.y) * k * (g.invertY ? -1 : 1);
    d.x = e.clientX;
    d.y = e.clientY;
  };
  const endDrag = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    player.current.fly.dragging = false;
  };
  const onWheel = (e: React.WheelEvent) => {
    if ((e.target as HTMLElement).tagName !== 'CANVAS' && document.pointerLockElement !== root.current) return;
    const s = player.current;
    if (shooting) setPhotoZoom(photo.fov * Math.exp(e.deltaY * 0.001));
    else if (s.mode === 'fly') s.fly.radius = Math.max(180, Math.min(1100, s.fly.radius + e.deltaY * 0.6));
    else s.zoom = Math.max(ZOOM_IN, Math.min(ZOOM_OUT, s.zoom * Math.exp(e.deltaY * 0.0014)));
  };

  /* --- Touch: a stick in the corner to run or ride (push it to the edge to
     sprint), and buttons for the rest ------------------------------------- */
  const stick = useRef<HTMLDivElement>(null);
  /* The knob is moved by hand, not through state: a thumb on the stick
     reports dozens of times a second, and each would re-render this whole
     window while the game is running. */
  const knob = useRef<HTMLSpanElement>(null);
  const setJoy = (x: number, y: number) => {
    player.current.joy = { x, y };
    if (knob.current) knob.current.style.transform = `translate(${x * 26}px, ${y * 26}px)`;
  };
  const onStick = (e: React.PointerEvent) => {
    if (e.type === 'pointerdown') (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (e.type !== 'pointerdown' && !(e.buttons & 1)) return;
    const r = stick.current!.getBoundingClientRect();
    let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    setJoy(x, y);
  };
  const releaseStick = () => setJoy(0, 0);
  // (the stick goes on the Ferris wheel, at the chess table, up in the
  // flyover: with a thumb still on it, it's let go of, or you'd walk off on
  // your own when it came back)
  const holdStick = useCallback((el: HTMLDivElement | null) => {
    stick.current = el;
    if (!el) player.current.joy = { x: 0, y: 0 };
  }, []);
  /** A button held down, as a key. The pad's buttons are the same DOM nodes
      from one layout to the next, so a finger lets go of the key it pressed
      (kept by pointer), not whatever key the button stands for by then. */
  const heldBy = useRef(new Map<number, string>());
  // (a finger lifted anywhere: the button may be gone from under it by then)
  useEffect(() => {
    const held = heldBy.current;
    const s = player.current;
    const lift = (e: PointerEvent) => {
      const code = held.get(e.pointerId);
      if (code === undefined) return;
      held.delete(e.pointerId);
      s.keys.delete(code);
    };
    window.addEventListener('pointerup', lift, true);
    window.addEventListener('pointercancel', lift, true);
    return () => {
      window.removeEventListener('pointerup', lift, true);
      window.removeEventListener('pointercancel', lift, true);
    };
  }, []);
  const holdKey = (code: string, also?: () => void) => {
    const release = (e: React.PointerEvent) => {
      const held = heldBy.current.get(e.pointerId);
      if (held === undefined) return;
      heldBy.current.delete(e.pointerId);
      player.current.keys.delete(held);
    };
    return {
      onPointerDown: (e: React.PointerEvent) => {
        e.preventDefault();
        heldBy.current.set(e.pointerId, code);
        player.current.keys.add(code);
        also?.();
      },
      onPointerUp: release,
      onPointerCancel: release,
      onPointerLeave: release,
      onLostPointerCapture: release,
    };
  };

  const modern = theme === 'modern';
  const q = QUALITY[graphics.quality];
  const stats = barsFor(garage);
  /** in a sports car: your own, or one you took */
  const sporty = mode === 'ride' && race === 'off' && isCarBody((inCar && jack.spec?.body) || garage.body);

  // the line along the bottom: only what matters here and now; every key is
  // on the controls page (H)
  const loose = locked ? `${CURSOR_KEY} frees the cursor` : '';
  const esc = locked && full ? 'Esc pauses, held leaves full screen' : '';
  // (muted, say so: nothing else on screen does)
  const helpKey = `${muted ? `${keyLabel(MUTE_KEY)} unmute · ` : ''}${keyLabel(CONTROLS_KEY)} controls`;
  const hintParts = seated
    ? // (at the chess table: the mouse is the board's)
      // (and what else there is to do has a button)
      [canFull && !full ? `${keyLabel(FULL_KEY)} full screen` : '']
    : dunking
      ? ['B leave the contest', canFull && !full ? `${keyLabel(FULL_KEY)} full screen` : '', helpKey]
    : mode === 'fly'
      ? [locked ? 'Move the mouse to turn and climb' : 'Click, then move the mouse to turn and climb', loose, helpKey, esc]
      : mode === 'ride'
        ? skating
          ? [locked ? '' : 'Click to look around', 'Space ollie', 'Q kickflip', 'F grab', 'T Christ air', 'Z backflip', nearPark ? 'B score run' : '', 'E get off', loose, helpKey]
          : boating
          ? [locked ? '' : 'Click to look around', ...CRAFT_HINT[craft], 'Y swap', 'E get off', loose, helpKey]
          : [locked ? '' : 'Click to look around', sporty ? 'N turbo' : '', 'Shift drift', `E ${inCar ? 'get out' : 'get off'}`, loose, helpKey, esc]
        : onFerris
          ? [locked ? '' : 'Click to look around', wheelPhase === 'call' ? 'E walk away' : 'E get off', 'V view', loose, helpKey, esc]
          : [
            locked ? '' : 'Click to look around',
            swimming ? `Shift crawl · C dive · Space up, and out at a dock · E get on a ${WATER_LABEL_OF[craft].toLowerCase()}` : '',
            wet === 'near' && afloat && race === 'off' && !inGame && !nearCar ? `E launch the ${WATER_LABEL_OF[craft].toLowerCase()}` : '',
            nearCar && race === 'off' && !inGame ? 'E take the car' : nearWheel && race === 'off' && !inGame && !toppling ? 'E ride the Ferris wheel' : '',
            nearPark && !nearCar && race === 'off' && !inGame ? 'E get on a skateboard' : '',
            jetOn && !inGame ? 'Shift in the air to glide' : '',
            inGame ? 'B leave the game' : nearCourt === 'hoops' && race === 'off' && !nearChess ? 'C dunk contest' : '',
            !inGame && nearCourt && race === 'off' ? `B play ${COURT_NAME[nearCourt]}${hardHere ? ' on hard' : ''} · X hard mode ${hardHere ? 'off' : 'on'}${hasLine(nearCourt) ? ` · N got next` : ''}` : '',
            nearField && kicking === 'off' && race === 'off' && !inGame ? 'K kick a field goal' : '',
            nearTrack && !toppling && race === 'off' && !inGame ? `${keyLabel(TOPPLE_KEY)} run Tartan Topple` : '',
            nearChess && !inGame ? `C play chess${!nearCourt ? `${hardHere ? ' on hard' : ''} · X hard mode ${hardHere ? 'off' : 'on'}${hasLine('chess') ? ' · N got next' : ''}` : ''}` : '',
            loose,
            helpKey,
            esc,
          ];
  const hint = promptsOf(hintParts).map((p, i) => (
    <span key={i}>
      {p.key && <kbd>{p.key}</kbd>}
      {p.text}
    </span>
  ));
  // the controls page opens on what you're doing now
  const now: SectionId =
    mode === 'fly'
      ? 'fly'
      : race !== 'off'
        ? 'race'
        : kicking !== 'off'
          ? 'kick'
          : toppling
            ? 'topple'
            : hooping
            ? 'hoops'
            : playingTennis
              ? 'tennis'
              : playingVolley
                ? 'volley'
                : playingSpike
                  ? 'spike'
                  : takingPenalties
                  ? 'penalty'
                  : dunking
                  ? 'dunk'
                  : onFerris
                    ? 'wheel'
                  : skating
                ? 'skate'
                : swimming
                ? 'swim'
                : boating
                ? 'water'
                : mode === 'ride'
                ? 'ride'
                : jetOn && !touch
                  ? 'jet'
                  : 'walk';

  /* The actions. Out over the view: only the ones for here and now, the
     map, the rides and the menu, where all the rest wait (on a touch screen
     Ride, Jetpack and Take car go on the pad) */
  /** the key that does the same, on its button */
  const cap = (code: string) => !touch && <kbd aria-hidden>{keyLabel(code)}</kbd>;
  const paintButton = nearFence && mode !== 'fly' && (
    <button type="button" className="mac-button" aria-expanded={panel === 'paint'} aria-controls="campus-paint" onClick={() => openPanel('paint')}>
      Paint the Fence
    </button>
  );
  const tourButton = tourAt === null && race === 'off' && !inGame && TOUR.length > 0 && (
    <button type="button" className="mac-button" aria-controls="campus-tour" onClick={startTour}>
      Andy's tour
    </button>
  );
  const gotoSelect = (
    <label className="campus-goto">
      <span className="campus-visually-hidden">Go to a place on campus</span>
      <select
        value=""
        onChange={(e) => {
          if (e.target.value) {
            if (panel === 'menu' || panel === 'map') setPanel(null);
            goTo(e.target.value);
            backToView();
          }
        }}
      >
        <option value="">Go to…</option>
        <optgroup label="Places">
          {LANDMARKS.map((l) => (
            <option key={l.n} value={l.n}>
              {l.n}
            </option>
          ))}
        </optgroup>
        <optgroup label="Things to do">
          {ACTIVITIES.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </optgroup>
        {farPlaces.map((g) => (
          <optgroup key={g.world} label={g.menu}>
            {g.places.map((p, i) => (
              // (two places in one town can share a name: the key can't be the name alone)
              <option key={`${p.n}:${i}`} value={farId(g.world, p.n)}>
                {p.n}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
  const launchButton = wet === 'near' && mode === 'walk' && race === 'off' && !inGame && (
    <button type="button" className="mac-button" onClick={() => launchCraft()}>
      {touch ? WATER_LABEL_OF[craft] : `Launch a ${WATER_LABEL_OF[craft].toLowerCase()}`}
    </button>
  );
  const boardButton = nearPark && race === 'off' && !inGame && (mode === 'walk' || skating) && (
    <button type="button" className="mac-button" onClick={mode === 'walk' ? getOnBoard : toggleRun}>
      {mode === 'walk' ? (touch ? 'Skate' : 'Get on a skateboard') : touch ? 'Run' : 'Score run'}
    </button>
  );
  const takeCarButton = mode === 'walk' && nearCar && race === 'off' && !inGame && (
    <button type="button" className="mac-button" aria-label={touch ? 'Take car' : undefined} onClick={takeNearCar}>
      {touch ? 'Car' : 'Take car'}
    </button>
  );
  const wheelButton = mode === 'walk' && race === 'off' && !inGame && !toppling && (onFerris || (nearWheel && !nearCar)) && (
    <button type="button" className="mac-button" aria-pressed={onFerris} onClick={onFerris ? getOffWheel : rideWheel}>
      {onFerris ? (wheelPhase === 'call' ? 'Walk away' : 'Get off the wheel') : touch ? 'Ride the wheel' : 'Ride the Ferris wheel'}
    </button>
  );
  const rideButton = mode !== 'fly' && !(onLawn && mode === 'walk') && !onFerris && (
    <button type="button" className={`mac-button${mode === 'walk' ? wants('Ride') : ''}`} onClick={toggleOwnRide}>
      {mode === 'ride' ? (inCar ? 'Get out' : 'Get off') : 'Ride'}
      {cap('KeyE')}
    </button>
  );
  const jetButton = mode === 'walk' && !onLawn && !onFerris && (
    <button
      type="button"
      className={`mac-button${wants('Jet')}`}
      aria-label={touch ? 'Jetpack' : undefined}
      aria-pressed={jetOn}
      onClick={toggleJet}
    >
      {touch ? 'Jet' : jetOn ? 'Jetpack on' : 'Jetpack'}
      {cap('KeyJ')}
    </button>
  );
  const gameButton = mode === 'walk' && race === 'off' && (nearCourt || inGame) && (
    <button type="button" className="mac-button" aria-pressed={inGame} onClick={inGame ? leaveHoops : startHoops}>
      {inGame ? 'Leave game' : nearCourt ? `Play ${COURT_NAME[nearCourt]}` : ''}
    </button>
  );
  const dunkButton = mode === 'walk' && race === 'off' && nearCourt === 'hoops' && !inGame && (
    <button type="button" className="mac-button" onClick={() => startDunks()}>
      Dunk contest
      {!nearChess && cap('KeyC')}
    </button>
  );
  /** who's waiting at the court you're by */
  const nextHere = courtHere && hasLine(courtHere) ? lineAt(courtHere) : null;
  const nextButton = mode === 'walk' && race === 'off' && !inGame && nextHere && (
    <button type="button" className={`mac-button${nextHere.waiting && inLine !== courtHere ? ' default' : ''}`} aria-pressed={inLine === courtHere} onClick={gotNext}>
      {inLine === courtHere ? 'In line' : 'Got next'}
      {nextHere.waiting > 0 && ` · ${nextHere.waiting} of ${nextHere.places}`}
      {cap('KeyN')}
    </button>
  );
  /** how good they are, for the court you're by */
  const hardButton = mode === 'walk' && race === 'off' && !inGame && !toppling && courtHere && <HardToggle key="hard" game={courtHere} short={touch} cap={cap('KeyX')} />;
  const chessButton = mode === 'walk' && nearChess && (
    <button type="button" className="mac-button" onClick={playChess}>
      Play chess
    </button>
  );
  const kickButton = mode === 'walk' && race === 'off' && (nearField || kicking !== 'off') && (
    <button type="button" className="mac-button" aria-pressed={kicking !== 'off'} onClick={kicking === 'off' ? startFieldGoal : endFieldGoal}>
      {kicking === 'off' ? 'Kick a field goal' : 'Done kicking'}
    </button>
  );
  const toppleButton = mode === 'walk' && race === 'off' && !inGame && (nearTrack || toppling) && (
    <button type="button" className="mac-button" aria-pressed={toppling} onClick={toppling ? endSprint : startSprint}>
      {toppling ? 'Leave the track' : 'Run Tartan Topple'}
    </button>
  );
  const raceButton = mode !== 'fly' && (
    <button type="button" className="mac-button" onClick={race === 'off' ? startRace : endRace}>
      {race === 'off' ? 'Buggy race' : 'Leave race'}
    </button>
  );
  // (no changing ride or clothes in the middle of a game: away with them,
  // rather than two dead buttons over the court)
  const garageButton = (!inGame || panel === 'garage') && (
    <button type="button" className="mac-button" aria-expanded={panel === 'garage'} aria-controls="campus-garage" onClick={() => openPanel('garage')}>
      Garage
      {cap('KeyG')}
    </button>
  );
  const closetButton = (!inGame || panel === 'closet') && (
    <button type="button" className="mac-button" aria-expanded={panel === 'closet'} aria-controls="campus-closet" onClick={() => openPanel('closet')}>
      Closet
      {cap('KeyU')}
    </button>
  );
  const settingsButton = (
    <button type="button" className="mac-button campus-gear" aria-expanded={panel === 'settings'} aria-controls="campus-settings" onClick={() => openPanel('settings')}>
      Settings
    </button>
  );
  const photoButton = (
    <button type="button" className="mac-button" onClick={enterPhoto}>
      Photo
      {cap('KeyP')}
    </button>
  );
  const chatButton = (
    <button type="button" className="mac-button" onClick={openChat}>
      Chat
      {cap('Enter')}
    </button>
  );
  const flyButton = (
    <button type="button" className={`mac-button${mode === 'fly' ? ' default' : ''}`} onClick={() => switchMode(mode === 'fly' ? 'walk' : 'fly')}>
      {mode === 'fly' ? 'Return to ground' : 'Flyover'}
    </button>
  );
  const soundButton = (
    <button type="button" className="mac-button" aria-pressed={!muted} onClick={() => setMuted((m) => !m)}>
      {muted ? 'Sound off' : 'Sound on'}
      {cap(MUTE_KEY)}
    </button>
  );
  /** (round, with a picture, on a touch screen; in words with its key otherwise) */
  const round = touch ? ' campus-icon-button' : '';
  const mapButton = (
    <button type="button" className={`mac-button${round}`} aria-haspopup="dialog" aria-label="Map" title={touch ? 'Map' : `Map (${keyLabel(MAP_KEY)})`} onClick={openMap}>
      {touch ? (
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
          <path d="M1.5 3.5 6 2l4 1.5L14.5 2v10.5L10 14l-4-1.5L1.5 14ZM6 2v10.5M10 3.5V14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      ) : (
        <>
          Map
          {cap(MAP_KEY)}
        </>
      )}
    </button>
  );
  const swapButton = canSwap && (
    <button
      type="button"
      className={`mac-button${round}`}
      aria-expanded={panel === 'swap'}
      aria-controls="campus-swap"
      aria-label="Swap ride"
      title={touch ? 'Swap ride' : `Swap ride (${keyLabel(SWAP_KEY)})`}
      onClick={() => openPanel('swap')}
    >
      {touch ? (
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
          <path d="M2 5.5h11M10 2.5l3 3-3 3M14 10.5H3M6 7.5l-3 3 3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <>
          Swap ride
          {cap(SWAP_KEY)}
        </>
      )}
    </button>
  );
  const menuButton = (
    <button
      type="button"
      className={`mac-button campus-menu-button${round}`}
      aria-expanded={panel === 'menu'}
      aria-controls="campus-menu"
      aria-label="Menu"
      title="Menu"
      onClick={() => openPanel('menu')}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <path d="M2 4h12M2 8h12M2 12h12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      {!touch && 'Menu'}
    </button>
  );
  const photoSettings = (
    <>
      <Segmented<TimeOfDay> label="Time of day" value={graphics.time} options={TIME_LABEL} onChange={(time) => setCampusGraphics({ time })} />
      <Segmented<SeasonSetting> label="Season" value={graphics.season} options={SEASON_LABEL} onChange={(season) => setCampusGraphics({ season })} />
      <label className="campus-photo-look">
        <span>Look</span>
        <select
          value={look}
          onChange={(e) => {
            const v = e.target.value as Look;
            photo.look = v;
            setLook(v);
          }}
        >
          {(Object.keys(LOOK_LABEL) as Look[]).map((k) => (
            <option key={k} value={k}>
              {LOOK_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <Slider label="Lens" value={Math.round(PHOTO_FOV[0] + PHOTO_FOV[1] - zoom)} min={PHOTO_FOV[0]} max={PHOTO_FOV[1]} format={(v) => lens(PHOTO_FOV[0] + PHOTO_FOV[1] - v)} onChange={(v) => setPhotoZoom(PHOTO_FOV[0] + PHOTO_FOV[1] - v)} />
      <Toggle
        label="Stop the world"
        checked={frozen}
        onChange={(v) => {
          sim.paused = v;
          setFrozen(v);
        }}
      />
    </>
  );
  // (these stay out of the menu)
  const here = (touch ? [boardButton, launchButton, paintButton, !onFerris && wheelButton, !inGame && gameButton, dunkButton, nextButton, chessButton, hardButton, kicking === 'off' && kickButton, !toppling && toppleButton, mode === 'fly' && flyButton] : [launchButton, paintButton, takeCarButton, wheelButton, boardButton, gameButton, dunkButton, nextButton, chessButton, hardButton, kickButton, toppleButton, race !== 'off' && raceButton, mode === 'fly' && flyButton])
    .filter(Boolean)
    .map((b, i) => <Fragment key={i}>{b}</Fragment>);
  const helpButton = (
    <button
      type="button"
      className="mac-button campus-icon-button"
      aria-expanded={panel === 'controls'}
      aria-controls="campus-controls"
      aria-label="Controls"
      title={touch ? 'Controls' : `Controls (${keyLabel(CONTROLS_KEY)})`}
      onClick={() => openPanel('controls')}
    >
      ?
    </button>
  );
  const fullButton = canFull && (
    <button
      type="button"
      className="mac-button campus-icon-button"
      aria-pressed={full}
      aria-label={full ? 'Leave full screen' : 'Full screen'}
      title={`${full ? 'Leave full screen' : 'Full screen'}${touch ? '' : ` (${keyLabel(FULL_KEY)})`}`}
      onClick={toggleFull}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        {full ? (
          <path d="M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        ) : (
          <path d="M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        )}
      </svg>
    </button>
  );

  return (
    <div
      ref={root}
      className={`campus-content${locked ? ' is-locked' : ''}${shooting ? ' is-photo' : ''}${touch ? ' is-touch' : ''}`}
      tabIndex={0}
      role="application"
      aria-roledescription="3D campus"
      aria-label={
        mode === 'walk'
          ? `Carnegie Mellon campus. Click to look around with the mouse; Tab gives the cursor back. Run with W A S D or the arrow keys, hold Shift to sprint, Space to jump (hold it and swap between A and D in the air to bunny hop, faster with every hop), F or a click to ${snowy ? 'throw a snowball' : 'punch: three quick ones end in a kick'} (by a basketball court, B starts a 2-on-2: hold F and let go in the green to shoot, Q to pass, F on defence to steal, Space to block; by a soccer goal it starts a penalty shootout: the arrow keys aim, Space runs up, and Space again in the green shoots), E to ride (or, beside a car on the road, to take it), J for the jetpack (in the air with it on, Shift opens its wings to glide: look down to dive, up to climb, Space to boost), G for the garage, Y to swap your ride for the next, M for the map, U for the closet (your clothes, hair and colours), V to switch between the view from behind and first person, P for photo mode, \` to switch the look between 1984 and today, I to mute. H opens the controls page with every key; O puts the view in full screen.`
          : mode === 'ride'
            ? `Carnegie Mellon campus, ${inCar ? 'driving a car you took' : 'riding'}. W to go, S to brake, A and D to steer; hold Shift while steering to drift and let go to boost.${sporty ? ' Hold N for the turbo.' : ''} E to ${inCar ? 'get out' : 'get off'}. H for the controls, O for full screen.`
            : 'Carnegie Mellon campus, flyover. Move the mouse to turn and climb; scroll to come closer. H for the controls, O for full screen.'
      }
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={onBlur}
      onPointerDown={onPointerDown}
      onContextMenu={(e) => {
        // (a right click slices in tennis, and sets or smashes on the grass:
        // no menu over the court)
        if (tennis.on || volley.on || spike.on || penalty.on) e.preventDefault();
      }}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => {
        player.current.keys.delete('Mouse0');
        endDrag(e);
      }}
      onPointerCancel={endDrag}
      onWheel={onWheel}
    >
      <Canvas
        className="campus-canvas"
        shadows="percentage"
        dpr={modern ? q.dpr : 1}
        gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }}
        camera={{ fov: graphics.fov, near: 0.25, far: 3200, position: [0, 30, 0] }}
      >
        <BootWatch boot={boot} ground={standing} />
        <CampusScene
          theme={theme}
          graphics={graphics}
          reducedMotion={reducedMotion}
          player={player}
          garage={race === 'off' ? garage : BUGGY}
          closet={closet}
          hud={hud}
          fencePaint={fence}
          volume={muted || (shooting && frozen) ? 0 : graphics.volume}
          onPlace={onPlace}
          onNearFence={onNearFence}
          onNearField={onNearField}
          onNearTrack={onNearTrack}
          onNearChess={onNearChess}
          onNearCar={onNearCar}
          onNearWheel={onNearWheel}
          onNearPark={onNearPark}
          onWater={onWater}
          onThrown={onThrown}
          onNearCourt={onNearCourt}
          touch={touch}
        />
      </Canvas>

      {!shooting && <ChatLayer others={graphics.chat} aloud={takingPenalties || dunking || !chatDownSide} overhead={!seated || !chatDownSide} touch={touch} onDone={focusView} />}

      <div className="campus-hud">
        {/* (a shootout's as it'd be on television: only what's said over people's heads) */}
        {!shooting && !takingPenalties && !dunking && graphics.feed !== 'off' && <Feed shows={graphics.feed} others={graphics.chat} free={free()} near={courtHere} keys={!touch && mode === 'walk'} onGo={goJoin} onJoin={gotNext} />}
        {!shooting && (
          <p className="campus-place" aria-live="polite">
            {mode === 'fly' ? 'Flyover' : place ?? 'Carnegie Mellon University'}
            <span
              className="campus-online"
              ref={(el) => {
                hud.current.online = el;
              }}
            />
            <span
              className="campus-music"
              hidden
              ref={(el) => {
                hud.current.music = el;
              }}
            />
          </p>
        )}
        {graphics.showFps && (
          <p
            className="campus-fps"
            ref={(el) => {
              hud.current.fps = el;
            }}
          />
        )}

        {seated && intro && (
          <ChessIntro
            you="You"
            them={chessing ? chessDuel.name : 'The Regular'}
            themNote={chessing ? 'Here on campus' : 'Plays like Andy · ~1900'}
            userWhite={chessLive.userColor === 'white'}
            volume={muted ? 0 : graphics.volume}
            onDone={() => setIntro(false)}
          />
        )}
        {seated && !intro && (
          <Suspense fallback={<p className="campus-race campus-tablechess">Setting out the pieces…</p>}>
            {chessing ? (
              // (another match: set out afresh)
              <TableMatch key={chessDuel.match} onStand={leaveChess} onRegular={playRegular} />
            ) : (
              <TableChess onStand={standUp} next={nextHere} waiting={inLine === 'chess'} onNext={gotNext} />
            )}
          </Suspense>
        )}

        {!shooting && !seated && (
          <div className="campus-side">
            {touch ? (
              <>
                <div className="campus-actions campus-touch-bar">
                  {menuButton}
                  {mapButton}
                  {swapButton}
                  {helpButton}
                  {fullButton}
                </div>
                <div className="campus-actions campus-touch-here">
                  {here}
                  <ChatButton className={`mac-button${round}`} />
                </div>
              </>
            ) : (
              <div className="campus-actions">
                {here}
                {mapButton}
                {swapButton}
                {menuButton}
                {helpButton}
                {fullButton}
              </div>
            )}
            {panel === 'menu' && (
              <div
                className="campus-panel campus-menu"
                id="campus-menu"
                role="dialog"
                aria-label="Menu"
                // a button picked here closes the menu, after it's done what it does (or opened
                // its own panel in its place: before, the menu would be gone from under the click)
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest('button')) return;
                  setPanel((p) => (p === 'menu' ? null : p));
                  // (the button's gone, and the keys with it: Esc has to close what it opened)
                  focusView();
                }}
              >
                {gotoSelect}
                {touch ? inGame && gameButton : rideButton}
                {!touch && jetButton}
                {tourButton}
                {(touch || race === 'off') && raceButton}
                {garageButton}
                {closetButton}
                {photoButton}
                {!touch && chatButton}
                {mode !== 'fly' && flyButton}
                {settingsButton}
                {soundButton}
              </div>
            )}

            {inLine && !panel && !inGame && race === 'off' && tourAt === null && <NextPanel />}

            {tourAt !== null && TOUR[tourAt] && (
              <div className="campus-panel campus-tour" id="campus-tour" role="dialog" aria-label="Andy's tour">
                <p className="campus-panel-title">
                  {TOUR[tourAt].title}
                  <span className="campus-tour-count">
                    {tourAt + 1} of {TOUR.length}
                  </span>
                </p>
                <p className="campus-panel-note" aria-live="polite">
                  {TOUR[tourAt].caption}
                </p>
                {onOpenWindow && TOUR[tourAt].open && (
                  <div className="campus-tour-buttons">
                    {TOUR[tourAt].open!.map((o) => (
                      <button key={o.id} type="button" className="mac-button" onClick={() => onOpenWindow(o.id)}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="campus-tour-buttons">
                  <button type="button" className="mac-button" onClick={endTour}>
                    End tour
                  </button>
                  <button type="button" className="mac-button" disabled={tourAt === 0} onClick={() => tourTo(tourAt - 1)}>
                    Back
                  </button>
                  <button
                    ref={tourNext}
                    type="button"
                    className="mac-button default"
                    onClick={() => (tourAt + 1 < TOUR.length ? tourTo(tourAt + 1) : endTour())}
                  >
                    {tourAt + 1 < TOUR.length ? 'Next stop' : 'Finish'}
                  </button>
                </div>
              </div>
            )}

            {panel === 'paint' && (
              <div className="campus-panel campus-paint" id="campus-paint" role="dialog" aria-label="Paint the Fence">
                <p className="campus-panel-title">Paint the Fence</p>
                {(
                  [
                    ['base', 'Coat'],
                    ['accent', 'Second colour'],
                    ['ink', 'Lettering'],
                  ] as const
                ).map(([key, label]) => (
                  <fieldset key={key} className="campus-setting">
                    <legend>{label}</legend>
                    <div className="campus-swatches" role="radiogroup" aria-label={label}>
                      {SWATCHES.map((c) => (
                        <label key={c} className={fence[key] === c ? 'is-selected' : ''} title={c}>
                          <input type="radio" name={`campus-fence-${key}`} checked={fence[key] === c} onChange={() => paintFence({ [key]: c })} />
                          <span className="campus-swatch" style={{ background: c }} />
                          <span className="campus-visually-hidden">{c}</span>
                        </label>
                      ))}
                      <label className={SWATCHES.includes(fence[key]) ? '' : 'is-selected'} title="Any colour">
                        <input type="color" value={fence[key]} onChange={(e) => paintFence({ [key]: e.target.value })} aria-label={`${label}: any colour`} />
                      </label>
                    </div>
                  </fieldset>
                ))}
                <Segmented<FencePattern>
                  label="Pattern"
                  value={fence.pattern}
                  options={Object.fromEntries(PATTERNS.map((x) => [x.id, x.label])) as Record<FencePattern, string>}
                  onChange={(pattern) => paintFence({ pattern })}
                />
                <label className="campus-setting campus-paint-message">
                  <span>Message</span>
                  <input
                    type="text"
                    value={fence.text}
                    maxLength={MESSAGE_MAX}
                    placeholder="Say something"
                    onChange={(e) => paintFence({ text: cleanText(e.target.value) })}
                    onKeyDown={(e) => e.stopPropagation()}
                  />
                </label>
                <div className="campus-paint-buttons">
                  <button
                    type="button"
                    className="mac-button"
                    onClick={() => {
                      const pick = () => SWATCHES[Math.floor(Math.random() * SWATCHES.length)];
                      const base = pick();
                      let accent = pick();
                      while (accent === base) accent = pick();
                      paintFence({ base, accent, ink: accent, pattern: PATTERNS[Math.floor(Math.random() * PATTERNS.length)].id });
                    }}
                  >
                    Surprise me
                  </button>
                  <button type="button" className="mac-button" onClick={copyFenceLink}>
                    Copy link
                  </button>
                  <button
                    type="button"
                    className="mac-button default"
                    onClick={() => {
                      setPanel(null);
                      focusView();
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            {panel === 'closet' && (
              <div className="campus-panel campus-closet" id="campus-closet" role="dialog" aria-label="Closet">
                <p className="campus-panel-title">Closet</p>
                <Segmented<Build>
                  label="Body"
                  value={FITS[closet.fit].build}
                  options={BUILD_LABEL}
                  onChange={(build) => setCloset((c) => (FITS[c.fit].build === build ? c : { ...c, fit: Object.keys(fitsFor(build))[0] as Fit }))}
                />
                <Segmented<Fit> label="Fit" value={closet.fit} options={fitsFor(FITS[closet.fit].build) as Record<Fit, string>} onChange={(fit) => setCloset((c) => ({ ...c, fit }))} />
                <Swatches label="Top" value={closet.top} options={TOP_COLOURS} any onChange={(top) => setCloset((c) => ({ ...c, top }))} />
                <Swatches label="Bottom" value={closet.bottom} options={BOTTOM_COLOURS} any onChange={(bottom) => setCloset((c) => ({ ...c, bottom }))} />
                <Segmented<Hair> label="Hair" value={closet.hair} options={HAIR_LABEL} onChange={(hair) => setCloset((c) => ({ ...c, hair }))} />
                <Swatches label="Hair colour" value={closet.hairColour} options={HAIR_COLOURS} any onChange={(hairColour) => setCloset((c) => ({ ...c, hairColour }))} />
                <Swatches label="Skin" value={closet.skin} options={SKIN_TONES} onChange={(skin) => setCloset((c) => ({ ...c, skin }))} />
                <label className="campus-toggle">
                  Backpack
                  <input type="checkbox" checked={closet.pack} onChange={(e) => setCloset((c) => ({ ...c, pack: e.target.checked }))} />
                </label>
                <p className="campus-panel-note">Only you see this: to other visitors you’re still in the look the room gave you.</p>
                <div className="campus-tour-buttons">
                  <button type="button" className="mac-button" onClick={() => setCloset({ ...DEFAULT_CLOSET })}>
                    Reset
                  </button>
                  <button
                    type="button"
                    className="mac-button default"
                    onClick={() => {
                      setPanel(null);
                      focusView();
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            {panel === 'garage' && (
              <div className="campus-panel campus-garage" id="campus-garage" role="dialog" aria-label="Garage">
                <p className="campus-panel-title">Garage</p>
                <Segmented<GarageBody> label="Ride" value={garage.body as GarageBody} options={RIDE_LABEL} onChange={(body) => chooseRide(body)} />
                <Segmented<GarageBody> label="Sports cars" value={garage.body as GarageBody} options={CAR_LABEL} onChange={(body) => chooseRide(body)} />
                <Segmented<WaterBody>
                  label="For the water"
                  value={(afloat ? craft : '') as WaterBody}
                  options={WATER_LABEL_OF}
                  onChange={(body) => {
                    if (mode === 'ride' && !boating) return;
                    if (boating) return swapCraft(body);
                    player.current.ride.craft = undefined;
                    setCraft(body);
                    setAfloat(true);
                  }}
                />
                {afloat && <p className="campus-garage-note">{CRAFT_BLURB[craft]}</p>}
                {isCarBody(garage.body) && (
                  <p className="campus-garage-note">
                    {CAR_BLURB[garage.body]} {Math.round(specFor(garage).maxSpeed * 3.6)} km/h, {Math.round((specFor(garage).maxSpeed + specFor(garage).car!.turbo.top) * 3.6)} with the turbo on.
                  </p>
                )}
                {!afloat && (
                  <Segmented<Wheels> label="Wheels" value={garage.wheels} options={WHEEL_LABEL} onChange={(wheels) => setGarage((g) => ({ ...g, wheels }))} />
                )}
                <fieldset className="campus-setting">
                  <legend>Paint · {PAINTS[garage.paint].label}</legend>
                  <div className="campus-swatches" role="radiogroup" aria-label="Paint">
                    {(Object.keys(PAINTS) as Paint[]).map((k) => (
                      <label key={k} className={garage.paint === k ? 'is-selected' : ''} title={PAINTS[k].label}>
                        <input type="radio" name="campus-paint" checked={garage.paint === k} onChange={() => setGarage((g) => ({ ...g, paint: k }))} />
                        <span className="campus-swatch" style={{ background: SWATCH[k] }} />
                        <span className="campus-visually-hidden">{PAINTS[k].label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <dl className="campus-stats" hidden={afloat}>
                  {(Object.keys(STAT_LABEL) as (keyof Stats)[]).map((k) => (
                    <div key={k}>
                      <dt>{STAT_LABEL[k]}</dt>
                      <dd>
                        <span className="campus-stat" style={{ '--v': stats[k] / 6 } as React.CSSProperties} />
                        <span className="campus-visually-hidden">{stats[k].toFixed(2)} of 6</span>
                      </dd>
                    </div>
                  ))}
                </dl>
                <button
                  type="button"
                  className="mac-button default"
                  onClick={() => {
                    setPanel(null);
                    if (mode === 'walk' && afloat && wet === 'dry') toWater();
                    else if (mode === 'walk') toggleRide();
                    else focusView();
                  }}
                >
                  {mode === 'ride' ? 'Done' : afloat && wet === 'dry' ? 'Take it to the water' : afloat ? 'Launch it' : 'Ride it'}
                </button>
              </div>
            )}

          </div>
        )}
        {!shooting && canSwap && (panel === 'swap' || (swapped > 0 && !panel && !touch)) && (
          // (after a swap by key it shows which; under your thumbs it's only there to be picked from)
          <div className="campus-swap" id="campus-swap" role="group" aria-label="Swap ride">
            {onTheWater &&
              WATER_BODIES.map((b, i) => (
                <button
                  key={b}
                  type="button"
                  className="mac-button"
                  aria-pressed={craft === b}
                  onClick={() => {
                    swapCraft(b);
                    backToView();
                  }}
                >
                  {!touch && <kbd aria-hidden>{i + 1}</kbd>}
                  {WATER_LABEL_OF[b]}
                </button>
              ))}
            {!onTheWater && GARAGE_BODIES.map((b, i) => (
              <button
                key={b}
                type="button"
                className="mac-button"
                aria-pressed={garage.body === b}
                onClick={() => {
                  swapTo(b, true);
                  backToView();
                }}
              >
                {!touch && <kbd aria-hidden>{i + 1}</kbd>}
                {BODY_LABEL[b]}
              </button>
            ))}
          </div>
        )}
        {!shooting && !seated && isSheetTab(panel) && (
          <Sheet
            tab={panel}
            onTab={setPanel}
            onDone={closeSheet}
            top={
              full && (
                <div className="campus-pause">
                  <p className="campus-panel-title">Paused</p>
                  <button type="button" className="mac-button default" onClick={resume}>
                    Resume
                  </button>
                  <button type="button" className="mac-button" onClick={toggleFull}>
                    Exit full screen
                  </button>
                </div>
              )
            }
          >
            {panel === 'controls' && (
              <ControlsPanel now={now} touch={touch} canFull={canFull} full={full} onFull={toggleFull} onGuide={busy ? undefined : showGuide} onDone={closeSheet} />
            )}
            {panel === 'tech' && (
              <TechPanel
                touch={touch}
                onGo={
                  busy
                    ? undefined
                    : (id) => {
                        setPanel(null);
                        goTo(id);
                        focusView();
                      }
                }
                onDone={closeSheet}
              />
            )}
            {panel === 'settings' && (
              <div className="campus-sheet-body campus-settings" id="campus-settings" role="tabpanel" aria-label="Settings">
                <Rail
                  label="Settings"
                  groups={[
                    {
                      id: 'graphics',
                      title: 'Graphics',
                      body: (
                        <>
                          <p className="campus-panel-title">Graphics</p>
                          <Segmented<Quality>
                            label="Quality"
                            value={graphics.quality}
                            options={QUALITY_LABEL}
                            onChange={(quality) => setCampusGraphics(forQuality(quality, graphics))}
                          />
                          <Segmented<TimeOfDay> label="Time of day" value={graphics.time} options={TIME_LABEL} onChange={(time) => setCampusGraphics({ time })} />
                          <Segmented<SeasonSetting> label="Season" value={graphics.season} options={SEASON_LABEL} onChange={(season) => setCampusGraphics({ season })} />
                          <Segmented<View> label="Camera" value={graphics.view} options={VIEW_LABEL} onChange={(view) => setCampusGraphics({ view })} />
                          <Slider
                            label="Render distance"
                            value={graphics.distance}
                            min={DISTANCE_RANGE[0]}
                            max={DISTANCE_RANGE[1]}
                            step={50}
                            format={(v) => (v >= DISTANCE_RANGE[1] ? 'Far' : `${(v / 1000).toFixed(2)} km`)}
                            onChange={(distance) => setCampusGraphics({ distance })}
                          />
                          <Segmented<`${Anisotropy}`>
                            label="Anisotropic filtering"
                            value={String(graphics.aniso) as `${Anisotropy}`}
                            options={ANISO_LABEL}
                            onChange={(a) => setCampusGraphics({ aniso: Number(a) as Anisotropy })}
                          />
                          <Toggle label="Clouds" checked={graphics.clouds} onChange={(clouds) => setCampusGraphics({ clouds })} />
                          <Segmented<WaterSetting> label="Water" value={graphics.water} options={WATER_LABEL} onChange={(water) => setCampusGraphics({ water })} />
                          <Toggle label="San Francisco fog" checked={graphics.seaFog} onChange={(seaFog) => setCampusGraphics({ seaFog })} />
                          <Toggle label="Blood" checked={graphics.blood} onChange={(blood) => setCampusGraphics({ blood })} />
                          <Toggle label="Chat from other people" checked={graphics.chat} onChange={(chat) => setCampusGraphics({ chat })} />
                          <Segmented<FeedSetting> label="Chat and announcements" value={graphics.feed} options={FEED_LABEL} onChange={(feed) => setCampusGraphics({ feed })} />
                          <Toggle label="Highlight replays" checked={graphics.replays} onChange={(replays) => setCampusGraphics({ replays })} />
                          <Hdr on={graphics.hdr} modern={modern} />
                          <Segmented<`${FpsCap}`>
                            label="FPS cap"
                            value={`${graphics.fpsCap}`}
                            options={FPS_CAP_LABEL}
                            onChange={(n) => setCampusGraphics({ fpsCap: Number(n) as FpsCap })}
                          />
                          <Toggle label="Show FPS" checked={graphics.showFps} onChange={(showFps) => setCampusGraphics({ showFps })} />
                        </>
                      ),
                    },
                    {
                      id: 'view',
                      title: 'View',
                      body: (
                        <>
                          <p className="campus-panel-title">View</p>
                          <Slider
                            label="Field of view"
                            value={graphics.fov}
                            min={FOV_RANGE[0]}
                            max={FOV_RANGE[1]}
                            format={(v) => (v >= 110 ? 'Quake Pro' : `${v}°`)}
                            onChange={(fov) => setCampusGraphics({ fov })}
                          />
                          <Slider
                            label="FOV effects"
                            value={Math.round(graphics.fovEffects * 100)}
                            min={0}
                            max={100}
                            format={(v) => (v ? `${v}%` : 'Off')}
                            onChange={(v) => setCampusGraphics({ fovEffects: v / 100 })}
                          />
                          <Toggle label="Mini-map" checked={graphics.radar} onChange={(radar) => setCampusGraphics({ radar })} />
                          <Toggle label="View bobbing" checked={graphics.bobbing} onChange={(bobbing) => setCampusGraphics({ bobbing })} />
                          <Slider
                            label="Brightness"
                            value={Math.round(graphics.brightness * 100)}
                            min={0}
                            max={100}
                            format={(v) => (v === 0 ? 'Moody' : v === 100 ? 'Bright' : `${v}%`)}
                            onChange={(v) => setCampusGraphics({ brightness: v / 100 })}
                          />
                          <Slider
                            label="Vignette"
                            value={Math.round(graphics.vignette * 100)}
                            min={0}
                            max={100}
                            format={(v) => (v ? `${v}%` : 'Off')}
                            onChange={(v) => setCampusGraphics({ vignette: v / 100 })}
                          />
                          <Slider
                            label="Sharpness"
                            value={Math.round(graphics.sharpness * 100)}
                            min={0}
                            max={100}
                            format={(v) => (v ? `${v}%` : 'Off')}
                            onChange={(v) => setCampusGraphics({ sharpness: v / 100 })}
                          />

                          {!modern && <p className="campus-panel-note">Classic draws in one bit, always by day, so sharpness has nothing to do.</p>}
                        </>
                      ),
                    },
                    {
                      id: 'sound',
                      title: 'Sound',
                      body: (
                        <>
                          <p className="campus-panel-title">Sound</p>
                          <Slider
                            label="Volume"
                            value={Math.round(graphics.volume * 100)}
                            min={0}
                            max={100}
                            format={(v) => (v ? `${v}%` : 'Off')}
                            onChange={(v) => setCampusGraphics({ volume: v / 100 })}
                          />
                          <Slider
                            label="Buskers' music"
                            value={Math.round(graphics.music * 100)}
                            min={0}
                            max={100}
                            format={(v) => (v ? `${v}%` : 'Off')}
                            onChange={(v) => setCampusGraphics({ music: v / 100 })}
                          />
                        </>
                      ),
                    },
                    {
                      id: 'mouse',
                      title: 'Mouse',
                      body: (
                        <>
                          <p className="campus-panel-title">Mouse</p>
                          <Slider
                            label="Mouse sensitivity"
                            value={Math.round(graphics.sensitivity * 100)}
                            min={0}
                            max={100}
                            format={(v) => pct(sensitivityScale(v / 100))}
                            onChange={(v) => setCampusGraphics({ sensitivity: v / 100 })}
                          />
                          <Toggle label="Invert mouse" checked={graphics.invertY} onChange={(invertY) => setCampusGraphics({ invertY })} />
                        </>
                      ),
                    },
                  ]}
                />
                <div className="campus-sheet-foot">
                  <button type="button" className="mac-button" onClick={resetViewSettings}>
                    Reset view settings
                  </button>
                  <button type="button" className="mac-button default" onClick={closeSheet}>
                    {full ? 'Resume' : 'Done'}
                  </button>
                </div>
              </div>
            )}
          </Sheet>
        )}

        {locked && mode === 'walk' && !shooting && <span className="campus-crosshair" aria-hidden />}

        {shooting && (
          <div className="campus-panel campus-photo" role="toolbar" aria-label="Photo mode">
            <p className="campus-photo-hint">
              {touch
                ? 'Drag to look · the stick flies the camera'
                : `${locked ? '' : 'Click to look · '}WASD fly · Space up · Q down · Shift faster · scroll to zoom · ${locked ? 'click' : 'Enter'} takes the photo · ${locked ? `${CURSOR_KEY} frees the cursor · ` : ''}Esc or P to leave`}
            </p>
            <div className="campus-photo-row">
              {touch ? (
                // (on a phone the view is small: the settings fold away)
                <details className="campus-photo-more">
                  <summary>Time, season, look, lens</summary>
                  <div className="campus-photo-row">{photoSettings}</div>
                </details>
              ) : (
                photoSettings
              )}
              <div className="campus-photo-buttons">
                <button type="button" className="mac-button" onClick={leavePhoto}>
                  Done
                </button>
                <button type="button" className="mac-button" onClick={() => void copyLink()}>
                  Copy link
                </button>
                <button type="button" className="mac-button default" onClick={takePhoto}>
                  Take photo
                </button>
              </div>
            </div>
          </div>
        )}
        {flash > 0 && <span key={flash} className="campus-flash" aria-hidden />}
        {note && (
          <p className="campus-note" role="status">
            {note}
          </p>
        )}

        {radar && <MiniMap player={player} onOpen={openMap} />}
        {sporty && !panel && !shooting && <CarDash hud={hud} />}
        {mode === 'ride' && !sporty && !panel && !shooting && (
          <div className="campus-speedo" aria-hidden>
            <span
              className="campus-speed"
              ref={(el) => {
                hud.current.speed = el;
              }}
            >
              0
            </span>
            <small>km/h</small>
            {/* (a skateboard's tricks have a line of their own: SkateHud.tsx) */}
            {!skating && (
              <span
                className="campus-drift"
                ref={(el) => {
                  hud.current.drift = el;
                }}
              />
            )}
          </div>
        )}

        {mode === 'walk' && !panel && !shooting && (
          <div
            className={`campus-speedo campus-hop${jetOn ? ' campus-hop-jet' : ''}`}
            aria-hidden
            hidden
            ref={(el) => {
              hud.current.hop = el;
            }}
          >
            <span
              className="campus-speed"
              ref={(el) => {
                hud.current.hopSpeed = el;
              }}
            >
              0
            </span>
            <small>km/h</small>
            <span
              className="campus-drift"
              ref={(el) => {
                hud.current.hopChain = el;
              }}
            />
          </div>
        )}

        {race !== 'off' && !shooting && <RaceHud race={race} touch={touch} onPhase={setRace} />}
        {(skating || nearPark) && !shooting && <SkateHud player={player} touch={touch} />}
        {mode === 'walk' && !inGame && !shooting && <BrawlHud />}
        {onFerris && mode === 'walk' && !shooting && <FerrisHud touch={touch} />}
        {kicking !== 'off' && !shooting && <KickHud touch={touch} onChange={onKickChange} />}
        {toppling && !shooting && <ToppleHud touch={touch} onAgain={againSprint} onDone={endSprint} />}
        {kicking !== 'off' && !shooting && (
          <div className="campus-panel campus-kick-panel" role="group" aria-label="Field goal">
            <div className="campus-kick-distance">
              <button
                type="button"
                className="mac-button"
                aria-label="Closer"
                disabled={kick.yards <= MIN_YARDS || kicking === 'meter' || kicking === 'runup' || kicking === 'flight'}
                onClick={() => {
                  setKick({ yards: kick.yards - 5 });
                  focusView();
                }}
              >
                −5
              </button>
              <span>
                {kick.yards} yards
                <small>ball on the {kick.yards - 17}</small>
              </span>
              <button
                type="button"
                className="mac-button"
                aria-label="Further"
                disabled={kick.yards >= MAX_YARDS || kicking === 'meter' || kicking === 'runup' || kicking === 'flight'}
                onClick={() => {
                  setKick({ yards: kick.yards + 5 });
                  focusView();
                }}
              >
                +5
              </button>
            </div>
            <Segmented<Hash>
              label="Spot"
              value={kick.hash}
              options={Object.fromEntries(HASHES.map((h) => [h, HASH_LABEL[h]])) as Record<Hash, string>}
              onChange={(hash) => {
                setKick({ hash });
                focusView();
              }}
            />
            <div className="campus-race-buttons">
              <button
                type="button"
                className="mac-button default"
                disabled={kicking === 'runup' || kicking === 'flight'}
                onClick={() => {
                  pressKick();
                  focusView();
                }}
              >
                {kicking === 'meter' ? 'Set power' : kicking === 'result' ? 'Next kick' : 'Kick'}
              </button>
              <button type="button" className="mac-button" onClick={endFieldGoal}>
                Done
              </button>
            </div>
          </div>
        )}
        {race === 'done' && !shooting && trial.result && (
          <div className="campus-panel campus-race-done" role="dialog" aria-label="Buggy race result">
            <CursorFree free={freeCursor} />
            <p className="campus-panel-title">{trial.result.record ? 'New record!' : 'Finished'}</p>
            <p className="campus-race-final">{formatTime(trial.result.time)}</p>
            <p className="campus-race-note">
              {trial.result.previous === null
                ? 'Your first run. Next time, its ghost races you.'
                : trial.result.record
                  ? `${(trial.result.previous - trial.result.time).toFixed(2)} s faster than your best. The ghost is this run now.`
                  : `Your best is ${formatTime(trial.result.previous)}, ${(trial.result.time - trial.result.previous).toFixed(2)} s faster.`}
            </p>
            <div className="campus-race-buttons">
              <button
                type="button"
                className="mac-button default"
                onClick={() => {
                  startRace();
                  backToView();
                }}
              >
                Race again
              </button>
              <button
                type="button"
                className="mac-button"
                onClick={() => {
                  endRace();
                  backToView();
                }}
              >
                Done
              </button>
            </div>
          </div>
        )}

        {hooping && !shooting && <HoopsHud touch={touch} onRematch={again(rematch)} onAgain={hoopsAgain} asked={hoopsAsked()} onLeave={leaveHoops} onOver={freeCursor} />}
        {playingTennis && !shooting && <TennisHud touch={touch} onRematch={again(rematchTennis)} onAgain={tennisAgain} asked={tennisAsked()} onLeave={leaveHoops} onOver={freeCursor} />}
        {playingVolley && !shooting && <VolleyHud touch={touch} onRematch={again(rematchVolley)} onAgain={volleyAgain} asked={volleyAsked()} onLeave={leaveHoops} onOver={freeCursor} />}
        {playingSpike && !shooting && <SpikeHud touch={touch} onRematch={again(rematchSpike)} onAgain={spikeAgain} asked={spikeAsked()} onLeave={leaveHoops} onOver={freeCursor} />}
        {takingPenalties && !shooting && <PenaltyHud touch={touch} onPress={pressPenalty} onLift={liftPenalty} onRematch={again(rematchPenalties)} onComputer={again(playComputer)} onNext={backInLine} onLeave={leaveHoops} onOver={freeCursor} />}

        {dunking && !shooting && <DunkHud touch={touch} onPress={pressDunk} onLift={liftPenalty} onAgain={again(() => toHall(againContest))} onPractice={() => startDunks(true)} onLeave={leaveHoops} onCursor={freeCursor} />}
        <Curtain />

        {mode === 'walk' && jetOn && !panel && !shooting && (
          <div
            className="campus-fuel"
            aria-hidden
            ref={(el) => {
              hud.current.fuel = el;
            }}
          >
            <span>Fuel</span>
            <i />
          </div>
        )}

        {mode !== 'fly' &&
          (touch && toppling ? (
            // Tartan Topple: the thighs under the left thumb, the knees
            // under the right, held like keys; Again and Leave between
            !shooting && (
              <div className="campus-touch-buttons campus-topple-pads">
                <div className="campus-topple-side">
                  <button type="button" className="mac-button" {...holdKey('KeyA')}>
                    Thigh A
                  </button>
                  <button type="button" className="mac-button" {...holdKey('KeyS')}>
                    Thigh S
                  </button>
                </div>
                <div className="campus-topple-mid">
                  <button type="button" className="mac-button" onClick={againSprint}>
                    Again
                  </button>
                  <button type="button" className="mac-button" onClick={endSprint}>
                    Leave
                  </button>
                </div>
                <div className="campus-topple-side">
                  <button type="button" className="mac-button" {...holdKey('KeyK')}>
                    Knee K
                  </button>
                  <button type="button" className="mac-button" {...holdKey('KeyL')}>
                    Knee L
                  </button>
                </div>
              </div>
            )
          ) : touch && panel ? null : touch ? (
            // (a panel open takes the thumbs' half of the view: the stick and
            // the pad go, rather than poke out from behind it)
            <>
              {/* (none on the Ferris wheel: it takes you round; nor sat at the chess table; nor in a dunk contest: it's all the one button) */}
              {!onFerris && !seated && !dunking && (
                <div
                  ref={holdStick}
                  className={`campus-stick${guideMove === 'move' ? ' campus-guide-pulse' : ''}`}
                  aria-hidden
                  onPointerDown={onStick}
                  onPointerMove={onStick}
                  onPointerUp={releaseStick}
                  onPointerCancel={releaseStick}
                >
                  <span ref={knob} className="campus-stick-knob" />
                </div>
              )}
              {/* the pad, by the right thumb: the main button big in the
                  corner, the rest around it */}
              <div className="campus-touch-buttons campus-pad">
                {seated ? null : shooting ? (
                  <>
                    <button type="button" className="mac-button campus-pad-main" {...holdKey('Space')}>
                      Up
                    </button>
                    <button type="button" className="mac-button" {...holdKey('KeyQ')}>
                      Down
                    </button>
                  </>
                ) : mode === 'ride' && race !== 'off' ? (
                  // (getting off the buggy is leaving the race: that's in the menu)
                  <>
                    <button type="button" className="mac-button campus-pad-main" {...holdKey('Drift')}>
                      Drift
                    </button>
                    <button type="button" className="mac-button" aria-label="Start the race again" onClick={startRace}>
                      Again
                    </button>
                  </>
                ) : skating ? (
                  // (the score run's up by the menu: it's the park's, not a trick)
                  <>
                    <button type="button" className="mac-button campus-pad-main" {...holdKey('Drift')}>
                      Ollie
                    </button>
                    <button type="button" className="mac-button" aria-label="Kickflip" {...holdKey('KeyQ')}>
                      Flip
                    </button>
                    <button type="button" className="mac-button" aria-label="Grab the board" {...holdKey('Grab')}>
                      Grab
                    </button>
                    <button type="button" className="mac-button" aria-label="Christ air" {...holdKey('Big')}>
                      Air
                    </button>
                    <button type="button" className="mac-button" aria-label="Shove-it" {...holdKey('KeyC')}>
                      Shuv
                    </button>
                    <button type="button" className="mac-button" aria-label="Backflip" {...holdKey('Over')}>
                      Over
                    </button>
                    <button type="button" className="mac-button" aria-label="Get off" onClick={toggleOwnRide}>
                      Exit
                    </button>
                  </>
                ) : boating ? (
                  <>
                    <button type="button" className="mac-button campus-pad-main" {...holdKey('Space')}>
                      {craft === 'surf' ? 'Stand' : 'Hop'}
                    </button>
                    <button type="button" className="mac-button" aria-label="Get off" onClick={toggleOwnRide}>
                      Exit
                    </button>
                    <button type="button" className="mac-button campus-pad-turbo" {...holdKey('ShiftLeft')}>
                      Fast
                    </button>
                  </>
                ) : swimming ? (
                  <>
                    <button type="button" className="mac-button campus-pad-main" {...holdKey('Space')}>
                      Up
                    </button>
                    <button type="button" className="mac-button" aria-label="Dive" {...holdKey('Dive')}>
                      Dive
                    </button>
                    <button type="button" className="mac-button" aria-label={`Get on a ${WATER_LABEL_OF[craft].toLowerCase()}`} onClick={toggleOwnRide}>
                      Ride
                    </button>
                  </>
                ) : mode === 'ride' ? (
                  <>
                    <button type="button" className="mac-button campus-pad-main" {...holdKey('Drift')}>
                      Drift
                    </button>
                    <button type="button" className="mac-button" aria-label={inCar ? 'Get out' : 'Get off'} onClick={toggleOwnRide}>
                      Exit
                    </button>
                    {sporty && (
                      <button type="button" className="mac-button campus-pad-turbo" {...holdKey('Turbo')}>
                        Turbo
                      </button>
                    )}
                  </>
                ) : onFerris ? (
                  <>
                    <button type="button" className="mac-button campus-pad-main" aria-label={wheelPhase === 'call' ? 'Walk away' : 'Get off the wheel'} onClick={getOffWheel}>
                      Exit
                    </button>
                    {snowy && (
                      <button
                        type="button"
                        className="mac-button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          player.current.throwAsk = true;
                        }}
                      >
                        Throw
                      </button>
                    )}
                  </>
                ) : playingTennis ? (
                  <>
                    <button
                      type="button"
                      className="mac-button campus-pad-main"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        player.current.throwAsk = true;
                      }}
                    >
                      Hit
                    </button>
                    <button
                      type="button"
                      className="mac-button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        tennisInput.q = true;
                      }}
                    >
                      Slice
                    </button>
                    <button
                      type="button"
                      className="mac-button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        tennisInput.lob = true;
                      }}
                    >
                      Lob
                    </button>
                    <button
                      type="button"
                      className="mac-button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        tennisInput.cancel = true;
                      }}
                      aria-label="Cancel the shot"
                    >
                      Stop
                    </button>
                  </>
                ) : onLawn ? (
                  <>
                    <button type="button" className="mac-button campus-pad-main" {...holdKey('KeyF', () => (player.current.throwAsk = true))}>
                      Hit
                    </button>
                    <button
                      type="button"
                      className="mac-button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        lawnInput.alt = true;
                      }}
                    >
                      {playingVolley ? 'Set' : 'Smash'}
                    </button>
                    <button type="button" className={`mac-button${wants('Jump')}`} {...holdKey('Space', () => (player.current.jump = true))}>
                      Jump
                    </button>
                    <button type="button" className="mac-button" aria-label="Sprint" {...holdKey('ShiftLeft')}>
                      Dash
                    </button>
                  </>
                ) : dunking ? (
                  // (the arrows are across from it: DunkPad)
                  dunkDoes && (
                    <button type="button" className="mac-button campus-pad-main" {...holdKey('KeyF', () => (player.current.throwAsk = true))}>
                      {dunkDoes}
                    </button>
                  )
                ) : takingPenalties ? (
                  // (in goal, it's the stick; the button waves your arms at them)
                  penaltyDoes && (
                    <>
                      <button type="button" className="mac-button campus-pad-main" {...holdKey('KeyF', () => (player.current.throwAsk = true))}>
                        {penaltyDoes === 'Run up' ? (
                          <>
                            Run
                            <br />
                            up
                          </>
                        ) : penaltyDoes === 'Time it' ? (
                          'Tap!'
                        ) : (
                          penaltyDoes
                        )}
                      </button>
                      {penaltyKicking && (
                        <>
                          <button type="button" className="mac-button" {...holdKey('KeyC')}>
                            Chip
                          </button>
                          <button type="button" className="mac-button" aria-label="Stutter" {...holdKey('ShiftLeft')}>
                            Fake
                          </button>
                        </>
                      )}
                    </>
                  )
                ) : hooping ? (
                  <>
                    <button type="button" className="mac-button campus-pad-main" {...holdKey('KeyF', () => (player.current.throwAsk = true))}>
                      Shoot
                    </button>
                    <button
                      type="button"
                      className="mac-button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        matchInput.pass = true;
                      }}
                    >
                      Pass
                    </button>
                    <button type="button" className={`mac-button${wants('Jump')}`} {...holdKey('Space', () => (player.current.jump = true))}>
                      Jump
                    </button>
                    <button type="button" className="mac-button campus-pad-dunk" {...holdKey('KeyE', () => (matchInput.dunk = true))}>
                      Dunk
                    </button>
                    <button type="button" className="mac-button" {...holdKey('ShiftLeft')}>
                      Turbo
                    </button>
                  </>
                ) : kicking !== 'off' ? null : (
                  <>
                    <button
                      type="button"
                      className={`mac-button campus-pad-main${wants('Jump')}`}
                      {...holdKey('Space', () => (player.current.jump = true))}
                    >
                      {jetOn ? (
                        <>
                          Jump
                          <br />
                          fly
                        </>
                      ) : (
                        'Jump'
                      )}
                    </button>
                    <button
                      type="button"
                      className={`mac-button${wants(snowy ? 'Throw' : 'Punch')}`}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        player.current.throwAsk = true;
                      }}
                    >
                      {snowy ? 'Throw' : 'Punch'}
                    </button>
                    {jetOn && (
                      <button
                        type="button"
                        className={`mac-button${wants('Glide')}`}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          player.current.glideAsk = true;
                        }}
                      >
                        Glide
                      </button>
                    )}
                    {jetButton}
                    {rideButton}
                    {takeCarButton}
                  </>
                )}
              </div>
            </>
          ) : (
            !shooting && <p className="campus-hint">{hint}</p>
          ))}
        {mode === 'fly' && !touch && !shooting && <p className="campus-hint">{hint}</p>}

        {guideOn && !shooting && !seated && (
          <GuideCard player={player} touch={touch} onTour={TOUR.length > 0 ? startTour : undefined} onDone={focusView} />
        )}

        <p className={`campus-credit${farPlaces.some((g) => /NAIP/.test(g.credit)) ? ' campus-credit-long' : ''}`}>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </a>{' '}
          ·{' '}
          <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">
            {touch ? 'Terrain: AWS' : 'Terrain: AWS Terrain Tiles'}
          </a>
          {/* (worlds whose colours come from aerial photography, once they're in) */}
          {farPlaces.some((g) => /NAIP/.test(g.credit)) && (
            <>
              {' '}
              ·{' '}
              <a href="https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer" target="_blank" rel="noreferrer">
                Imagery: USDA NAIP
              </a>
            </>
          )}
        </p>
      </div>

      {panel === 'map' && !shooting && !seated && (
        <CampusMap player={player} far={farOnMap} touch={touch} still={reducedMotion} goto={gotoSelect} onGo={(to) => void goFromMap(to)} onClose={closeMap} />
      )}
    </div>
  );
}

/** what B (or the button) starts by each court */
const COURT_NAME: Record<NonNullable<NearCourt>, string> = { hoops: '2-on-2', tennis: 'tennis', volley: 'volleyball', spike: 'spikeball', penalty: 'a penalty shootout' };
