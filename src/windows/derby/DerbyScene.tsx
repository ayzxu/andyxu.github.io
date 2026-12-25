/* DerbyScene — the race in 3D. The campus does the scenery (its sky and
   light, ground, buildings, trees, lamps, landmarks, the stadium and the
   Carnival, imported from CampusScene and friends, not copied), the
   circuit's paint and gantry go on top, the karts race on it, and the
   camera rides behind yours. The race is stepped here, once a frame,
   before anything is drawn; the HUD's numbers and the sound follow it.

   Nothing on campus that the race doesn't need comes along: no traffic
   (the roads are closed), no crowd, no grass, no snow. */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Theme } from '../../lib/settings';
import { Atmosphere, Buildings, Ground, Lamps, Landmarks, Trees } from '../campus/CampusScene';
import { Stadium } from '../campus/Stadium';
import { Sports } from '../campus/Sports';
import { Skatepark } from '../campus/SkateparkScene';
import { Carnival } from '../campus/CarnivalScene';
import { Shatter } from '../campus/Shatter';
import { ModernEffects, OneBitEffects } from '../campus/Effects';
import { QUALITY, lightingFor, type CampusGraphics, type Lighting } from '../campus/graphics';
import { SEASON } from '../campus/materials';
import { loadPaint } from '../campus/fencePaint';
import { initialPlayer } from '../campus/runner';
import { along, DRIFT_TIERS } from '../campus/drive';
import { CHESS_SEAT, CHESS_TABLE, clearOfBuildings, floorAt, groundAt } from '../campus/world';
import { sim } from '../campus/sim';
import { sfxQueue } from '../campus/sfx';
import { FrameCap } from '../campus/FrameCap';
import { Karts } from './Karts';
import { TrackDressing } from './TrackDressing';
import { DerbyAudio } from './DerbySound';
import { formatTime, ordinal } from './race';
import { COUNTDOWN, type Cue, type DerbyRace } from './sim';

/** The parts of the HUD written every frame, straight to the page */
export type DerbyHud = {
  place: HTMLElement | null;
  lap: HTMLElement | null;
  time: HTMLElement | null;
  lapTime: HTMLElement | null;
  speed: HTMLElement | null;
  meter: HTMLElement | null;
  map: HTMLCanvasElement | null;
  standings: HTMLOListElement | null;
  wrong: HTMLElement | null;
  /** speed lines round the edge, in a boost */
  rush: HTMLElement | null;
};

type Props = {
  race: DerbyRace;
  theme: Theme;
  graphics: CampusGraphics;
  still: boolean;
  /** 0…1, 0 when muted */
  volume: number;
  hud: React.RefObject<DerbyHud>;
  onCue: (c: Cue) => void;
  /** the steering assist is on (its antenna shows) */
  assist: boolean;
};

/** How far you can see, at most: the circuit is all within a few hundred metres */
const REACH = 1400;

export default function DerbyScene({ race, theme, graphics, still, volume, hud, onCue, assist }: Props) {
  const modern = theme === 'modern';
  const quality = QUALITY[graphics.quality];
  // the derby's own light: summer, at the track's time of day, whatever the campus is set to
  const time = race.track.def.time ?? 'afternoon';
  const look = useMemo<CampusGraphics>(() => ({ ...graphics, time, season: 'summer', distance: Math.min(graphics.distance, REACH) }), [graphics, time]);
  const [initial] = useState(() => lightingFor(time, 'summer'));
  const light = useRef<Lighting>(initial);
  // where the light and the lamps gather: a stand-in runner, riding your kart
  const [stand] = useState(() => {
    const p = initialPlayer();
    p.mode = 'ride';
    p.ride = race.player.ride;
    return p;
  });
  const focus = useRef(stand);
  const fence = useMemo(() => loadPaint(), []);
  const audio = useRef<DerbyAudio | null>(null);
  useLayoutEffect(() => {
    const was = SEASON.now;
    SEASON.now = 'summer';
    return () => {
      SEASON.now = was;
    };
  }, []);
  const finish = { vignette: graphics.vignette, sharpness: graphics.sharpness };

  return (
    <>
      <Stepper race={race} focus={focus} audio={audio} onCue={onCue} />
      <Atmosphere modern={modern} still={still} graphics={look} season="summer" quality={quality} player={focus} light={light} />
      <Ground modern={modern} />
      <Buildings modern={modern} light={light} />
      <Trees modern={modern} still={still} season="summer" />
      <Lamps modern={modern} light={light} player={focus} />
      <Landmarks fencePaint={fence} />
      <Stadium modern={modern} light={light} />
      <Sports />
      <Skatepark modern={modern} light={light} />
      <Carnival light={light} />
      <EmptyTable />
      <Shatter player={focus} modern={modern} fenceColour={fence.base} />
      <TrackDressing track={race.track} modern={modern} />
      <Karts race={race} modern={modern} assist={assist} light={light} />
      <ChaseCam race={race} fov={graphics.fov} effects={still ? 0 : graphics.fovEffects} />
      <HudFeed race={race} hud={hud} modern={modern} />
      <SoundRig race={race} audio={audio} volume={volume} />
      {/* (no cap here: only the frames nobody sees, under the screensaver, let go) */}
      <FrameCap cap={0} />
      {modern ? <ModernEffects quality={quality} light={light} finish={finish} /> : <OneBitEffects finish={finish} />}
      {/* (last, so whatever the others do when something changes is done before it asks for a frame) */}
      <PauseHold race={race} theme={theme} graphics={graphics} still={still} assist={assist} />
    </>
  );
}

/* --- Paused: the picture held ------------------------------------------------------ */

/** How long the picture is drawn for once paused, or once its look changes
    while paused, before it's held: the camera eases to a stop and the light
    to where it's going well inside it. Counted in the frames drawn, as
    everything that eases is (a pause while the tab's hidden settles when
    it's back) */
const SETTLE = 3;

/** Paused, nothing moves, so drawing the same picture every frame is all
    cost (a whole frame's work, sixty times a second, for as long as the
    panel's up). Once it has settled the canvas stops drawing (R3F's 'demand'
    loop, idle until asked), and starts again on resume. A new size, a new
    theme or graphics, the assist switched in the pause panel, or coming back
    to the tab draws it again, and settles it again. (Anything else that asks
    for a frame, such as the desktop behind changing its picture and the
    window drawn again with it, gets the one frame it asks for, of a picture
    that's already settled.) */
function PauseHold({ race, theme, graphics, still, assist }: { race: DerbyRace; theme: Theme; graphics: CampusGraphics; still: boolean; assist: boolean }) {
  const paused = useSyncExternalStore(race.subscribe, () => race.paused);
  const get = useThree((s) => s.get);
  // (a resize redraws the canvas by itself, but the effects resize their
  // targets after it: so it's settled again, below)
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  /** the scene's clock, which starts again from 0 whenever the frameloop
      changes: put back, as the Carnival's bulbs are timed by it */
  const clock = useRef(0);
  /** held while paused, and how much longer to draw before it is */
  const hold = useRef({ on: false, left: 0 });
  const again = useCallback(() => {
    const h = hold.current;
    if (!h.on) return;
    h.left = SETTLE;
    get().invalidate();
  }, [get]);

  useFrame((s, delta) => {
    clock.current = s.clock.elapsedTime;
    const h = hold.current;
    if (!h.on || h.left <= 0) return;
    h.left -= Math.min(delta, 0.05);
    if (h.left > 0) s.invalidate();
  }, -1000);

  useLayoutEffect(() => {
    if (!paused) return;
    const s = get();
    const h = hold.current;
    h.on = true;
    h.left = SETTLE;
    s.setFrameloop('demand');
    s.clock.elapsedTime = clock.current;
    s.invalidate();
    return () => {
      h.on = false;
      s.setFrameloop('always');
      s.clock.elapsedTime = clock.current;
    };
  }, [paused, get]);

  // a new look for the scene while paused is drawn, and settles in
  useEffect(() => again(), [again, size, dpr, theme, graphics, still, assist]);

  // back to the tab, or the picture lost and found again (a GPU reset)
  useEffect(() => {
    const canvas = get().gl.domElement;
    const back = () => {
      if (!document.hidden) again();
    };
    document.addEventListener('visibilitychange', back);
    canvas.addEventListener('webglcontextrestored', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      canvas.removeEventListener('webglcontextrestored', back);
    };
  }, [get, again]);
  return null;
}

/* --- The race, stepped ------------------------------------------------------------- */

function Stepper({
  race,
  focus,
  audio,
  onCue,
}: {
  race: DerbyRace;
  focus: React.RefObject<ReturnType<typeof initialPlayer>>;
  audio: React.RefObject<DerbyAudio | null>;
  onCue: (c: Cue) => void;
}) {
  const wasWrong = useRef(false);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    race.update(dt);
    // the campus's clock (the wind in the trees, what's knocked down growing back)
    if (!race.paused) sim.time += Math.min(dt, 0.05);
    const f = focus.current;
    const r = race.player.ride;
    // (a new race, a new kart to follow)
    f.ride = r;
    Object.assign(f, { x: r.x, y: r.y, z: r.z, facing: r.heading });
    for (const c of race.cues.splice(0)) {
      audio.current?.cue(c);
      onCue(c);
    }
    const wrong = race.wrongWay();
    if (wrong && !wasWrong.current) audio.current?.warn();
    wasWrong.current = wrong;
  }, -3);
  return null;
}

/* --- The camera ------------------------------------------------------------------------ */

const smooth = THREE.MathUtils.smoothstep;

function ChaseCam({ race, fov, effects }: { race: DerbyRace; fov: number; effects: number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const state = useMemo(() => ({ heading: race.player.ride.heading, pos: new THREE.Vector3(), aim: new THREE.Vector3(), orbit: 0, settled: false, shake: 0, air: false, airTime: 0 }), [race]);
  const want = useMemo(() => ({ pos: new THREE.Vector3(), aim: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3() }), []);

  useEffect(() => {
    camera.far = REACH + 100;
    camera.near = 0.2;
    camera.updateProjectionMatrix();
  }, [camera]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const r = race.player.ride;
    if (!race.paused) state.orbit += dt;

    /* behind the kart, swinging round after it a little late (so a drift shows) */
    let dh = r.heading - state.heading;
    dh -= Math.round(dh / (Math.PI * 2)) * Math.PI * 2;
    state.heading += dh * Math.min(1, dt * (r.drift ? 2.4 : 4));
    const back = along(state.heading);
    const v = Math.abs(r.speed);
    let dist = 5.6 + v * 0.05;
    const height = 2.2 + v * 0.02;
    const lift = r.y + (race.player.rescue > 0 ? Math.sin(Math.min(1, (1.4 - race.player.rescue) / 1.4) * Math.PI) * 3.2 : 0);
    // pulled in rather than through a wall
    for (let k = 0; k < 8; k++) {
      const x = r.x - back.x * dist;
      const z = r.z - back.z * dist;
      if (clearOfBuildings(x, z, 0.4, lift + height - 1)) break;
      dist *= 0.8;
    }
    want.a.set(r.x - back.x * dist, 0, r.z - back.z * dist);
    want.a.y = Math.max(lift + height, floorAt(want.a.x, want.a.z, lift + 2).y + 0.9);
    want.b.set(r.x + back.x * 3.5, lift + 1.0, r.z + back.z * 3.5);

    /* at the title card, a slow turn round the grid; on the flag, round you */
    const grid = race.track.pointAt(race.track.def.start - 12);
    const around = (cx: number, cz: number, cy: number, radius: number, rise: number, speed: number) => {
      const a = state.orbit * speed;
      // drawn in from any wall in the way
      let reach = radius;
      while (reach > 4 && !clearOfBuildings(cx + Math.cos(a) * reach, cz + Math.sin(a) * reach, 1, cy + rise - 2)) reach -= 1;
      want.pos.set(cx + Math.cos(a) * reach, 0, cz + Math.sin(a) * reach);
      want.pos.y = Math.max(cy + rise, groundAt(want.pos.x, want.pos.z) + 2);
      want.aim.set(cx, cy + 1, cz);
    };
    if (race.phase === 'title') {
      around(grid.x, grid.z, grid.y, 16, 6, 0.12);
    } else if (race.phase === 'finished' && race.player.progress.finished !== null) {
      around(r.x, r.z, r.y, 8, 2.6, 0.35);
    } else {
      want.pos.copy(want.a);
      want.aim.copy(want.b);
      if (race.phase === 'countdown') {
        // swooping down from the turn round the grid to behind you
        const k = smooth(race.clock, -COUNTDOWN - 0.8, -COUNTDOWN + 1.6);
        const a = state.orbit * 0.12;
        const ox = grid.x + Math.cos(a) * 16;
        const oz = grid.z + Math.sin(a) * 16;
        want.pos.set(ox + (want.a.x - ox) * k, grid.y + 6 + (want.a.y - grid.y - 6) * k, oz + (want.a.z - oz) * k);
        want.aim.set(grid.x + (want.b.x - grid.x) * k, grid.y + 1 + (want.b.y - grid.y - 1) * k, grid.z + (want.b.z - grid.z) * k);
      }
    }
    // a jump (a restart, a lift back onto the line, a long stall) is cut to, not flown
    const snap = !state.settled || race.phase === 'title' || state.pos.distanceTo(want.pos) > 30;
    const ease = snap ? 1 : 1 - Math.exp(-dt * 9);
    state.pos.lerp(want.pos, ease);
    state.aim.lerp(want.aim, snap ? 1 : 1 - Math.exp(-dt * 14));
    state.settled = true;
    // a knock jolts it, and so does coming down off a jump
    if (state.air && !r.airborne && state.airTime > 0.4) state.shake = Math.max(state.shake, Math.min(0.9, state.airTime * 0.6));
    state.airTime = r.airborne ? state.airTime + dt : 0;
    state.air = r.airborne;
    state.shake = Math.max(state.shake * Math.exp(-dt * 8), r.bump);
    camera.position.copy(state.pos);
    if (state.shake > 0.05) camera.position.add(want.a.set((Math.random() - 0.5) * state.shake * 0.25, (Math.random() - 0.5) * state.shake * 0.2, 0));
    camera.lookAt(state.aim);
    // wider with speed, and wider still in a boost
    const wide = fov + effects * (Math.min(1, v / 24) * 7 + (r.boost > 0 ? 6 : 0));
    if (Math.abs(camera.fov - wide) > 0.05) {
      camera.fov += (wide - camera.fov) * Math.min(1, dt * 4);
      camera.updateProjectionMatrix();
    }
  }, -0.5);
  return null;
}

/* --- The Regular's table, empty today ------------------------------------------------- */

function EmptyTable() {
  if (!CHESS_TABLE) return null;
  const { x, z, yaw } = CHESS_TABLE;
  const g = groundAt(x, z);
  return (
    <group position={[x, g, z]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.38, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.18, 0.26, 0.76, 12]} />
        <meshStandardMaterial color="#9d968a" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.79, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.92, 0.07, 0.92]} />
        <meshStandardMaterial color="#b9b2a5" roughness={0.85} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, 0.23, CHESS_SEAT * s]} castShadow receiveShadow>
          <cylinderGeometry args={[0.2, 0.22, 0.46, 10]} />
          <meshStandardMaterial color="#9d968a" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

/* --- The HUD's live numbers ------------------------------------------------------------- */

const TIER_LABEL = ['Drift', 'Mini-turbo', 'Super mini-turbo', 'Ultra mini-turbo'];

function HudFeed({ race, hud, modern }: { race: DerbyRace; hud: React.RefObject<DerbyHud>; modern: boolean }) {
  const last = useRef({ place: '', lap: '', time: '', lapTime: '', speed: '', meter: '', standings: '', wrong: false, rush: '', mapAt: 0 });
  /* the circuit drawn once, for the mini-map; the dots over it every few frames */
  const map = useMemo(() => {
    const pts = race.track.lanes.flatMap((L) => L.pts);
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const p of pts) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
    }
    return { x0, z0, span: Math.max(x1 - x0, z1 - z0), w: x1 - x0, h: z1 - z0 };
  }, [race]);

  useFrame((_, delta) => {
    const h = hud.current;
    if (!h) return;
    const l = last.current;
    const you = race.player;
    const set = (el: HTMLElement | null, key: 'place' | 'lap' | 'time' | 'lapTime' | 'speed', text: string) => {
      if (el && l[key] !== text) el.textContent = l[key] = text;
    };
    set(h.place, 'place', ordinal(you.place));
    set(h.lap, 'lap', `${race.lap()}/${race.track.def.laps}`);
    const clock = you.progress.finished ?? Math.max(0, race.clock);
    set(h.time, 'time', formatTime(clock));
    set(h.lapTime, 'lapTime', formatTime(race.phase === 'racing' || race.phase === 'finished' ? race.lapClock() : 0));
    set(h.speed, 'speed', String(Math.round(Math.abs(you.ride.speed) * 3.6)));

    /* the drift meter: charging toward each tier, then the boost running out */
    if (h.meter) {
      const r = you.ride;
      const charge = r.boost > 0 ? Math.min(1, r.boost / 1.9) : r.drift ? Math.min(1, r.driftTime / DRIFT_TIERS[2]) : 0;
      const state = r.boost > 0 ? 'boost' : r.drift ? `tier${r.tier}` : '';
      const key = `${state}:${charge.toFixed(2)}`;
      if (key !== l.meter) {
        l.meter = key;
        h.meter.dataset.state = state;
        h.meter.style.setProperty('--charge', charge.toFixed(3));
        const label = h.meter.querySelector('b');
        if (label) label.textContent = r.boost > 0 ? 'Boost!' : r.drift ? TIER_LABEL[r.tier] : 'Drift';
      }
    }

    const wrong = race.wrongWay();
    if (h.wrong && wrong !== l.wrong) h.wrong.hidden = !(l.wrong = wrong);
    if (h.rush) {
      const r = you.ride;
      const rush = race.phase === 'racing' && r.boost > 0 ? Math.min(1, 0.4 + r.boost) : 0;
      const key = rush.toFixed(2);
      if (key !== l.rush) h.rush.style.opacity = l.rush = key;
    }

    /* the standings down the side */
    if (h.standings) {
      const key = race.order.join(',') + race.racers.map((r) => (r.progress.finished !== null ? 'f' : '')).join('');
      if (key !== l.standings) {
        l.standings = key;
        const items = h.standings.children;
        race.order.forEach((k, n) => {
          const li = items[n] as HTMLElement | undefined;
          if (!li) return;
          const r = race.racers[k];
          li.dataset.you = r === you ? 'yes' : 'no';
          li.style.setProperty('--racer', r.profile.colour);
          li.textContent = `${n + 1} ${r.profile.name}${r.progress.finished !== null ? ' ✓' : ''}`;
        });
      }
    }

    /* the mini-map, a dozen times a second */
    l.mapAt += delta;
    const c = h.map;
    if (c && l.mapAt > 0.08) {
      l.mapAt = 0;
      const g = c.getContext('2d');
      if (!g) return;
      const W = c.width;
      const H = c.height;
      const pad = 8;
      const k = (Math.min(W, H) - pad * 2) / map.span;
      const ox = (W - map.w * k) / 2;
      const oz = (H - map.h * k) / 2;
      const px = (x: number) => ox + (x - map.x0) * k;
      const pz = (z: number) => oz + (z - map.z0) * k;
      g.clearRect(0, 0, W, H);
      g.lineJoin = 'round';
      g.lineCap = 'round';
      // every route: the outlines first, then the fills over them
      for (const pass of [0, 1]) {
        for (const L of race.track.lanes) {
          g.beginPath();
          L.pts.forEach((p, i) => (i ? g.lineTo(px(p.x), pz(p.z)) : g.moveTo(px(p.x), pz(p.z))));
          if (L.closed) g.closePath();
          g.strokeStyle = pass ? (modern ? 'rgba(255,255,255,0.92)' : '#ffffff') : modern ? 'rgba(20,22,28,0.55)' : '#000000';
          g.lineWidth = (pass ? 3.5 : 7) * (L.id ? 0.8 : 1);
          g.stroke();
        }
      }
      // the ramps and pads
      for (const f of race.track.features) {
        g.fillStyle = modern ? (f.kind === 'ramp' ? '#ffc21a' : '#ff6a00') : '#000000';
        g.fillRect(px(f.x) - 2, pz(f.z) - 2, 4, 4);
      }
      // the start line
      const s = race.track.pointAt(race.track.def.start);
      g.fillStyle = modern ? '#111111' : '#000000';
      g.fillRect(px(s.x) - 3, pz(s.z) - 3, 6, 6);
      // everyone, you last (on top)
      const order = [...race.racers.filter((r) => r !== you), you];
      for (const r of order) {
        const big = r === you;
        g.beginPath();
        g.arc(px(r.ride.x), pz(r.ride.z), big ? 5 : 3.6, 0, Math.PI * 2);
        g.fillStyle = modern ? r.profile.colour : big ? '#000000' : '#ffffff';
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = modern ? '#ffffff' : '#000000';
        g.stroke();
      }
    }
  });
  return null;
}

/* --- Sound --------------------------------------------------------------------------------- */

/** The race's audio, made on the first click or key in the window (browsers
    allow nothing sooner), suspended while hidden or muted */
function SoundRig({ race, audio, volume }: { race: DerbyRace; audio: React.RefObject<DerbyAudio | null>; volume: number }) {
  const { camera, gl } = useThree();
  const vol = useRef(volume);
  useEffect(() => {
    const area = gl.domElement.closest('.derby-content') ?? gl.domElement;
    const start = () => {
      if (!audio.current) {
        try {
          audio.current = new DerbyAudio(race.racers.length);
        } catch {
          return; // no Web Audio: a silent race
        }
        audio.current.volume(vol.current);
      }
      if (vol.current > 0 && !document.hidden) void audio.current.synth.ctx.resume();
      // (a context made while muted or hidden starts out running: hold it)
      else void audio.current.synth.ctx.suspend();
    };
    const onVisible = () => {
      const a = audio.current;
      if (!a) return;
      if (document.hidden) void a.synth.ctx.suspend();
      else if (vol.current > 0) void a.synth.ctx.resume();
    };
    area.addEventListener('pointerdown', start);
    area.addEventListener('keydown', start);
    area.addEventListener('touchend', start);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      area.removeEventListener('pointerdown', start);
      area.removeEventListener('keydown', start);
      area.removeEventListener('touchend', start);
      document.removeEventListener('visibilitychange', onVisible);
      audio.current?.close();
      audio.current = null;
    };
  }, [gl, race, audio]);
  useEffect(() => {
    vol.current = volume;
    const a = audio.current;
    if (!a) return;
    a.volume(volume);
    if (volume <= 0) void a.synth.ctx.suspend();
    else if (!document.hidden) void a.synth.ctx.resume();
  }, [volume, audio]);
  useFrame(() => {
    const a = audio.current;
    if (!a || a.synth.ctx.state !== 'running') {
      sfxQueue.length = 0;
      return;
    }
    a.frame(race, camera);
  });
  return null;
}
