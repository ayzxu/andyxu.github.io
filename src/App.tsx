/* App — the journey from the startup hardware to the interactive desktop.

     intro    → a film on one clock (see lib/introTimeline): on a first visit
                the title card, the machine rising out of the dark, the tube
                switching on, the welcome typing itself, and one camera move
                that dives into the screen; when powered on by hand, the same
                film from the moment the tube comes on
     desktop  → the live, interactive desktop (windows, menus, icons)
     shutdown → the camera pulls back out of the desktop to the machine, and
                the tube collapses to a dot
     exterior → the machine floats powered off until it's clicked back on
     orbit    → the camera stands back with the machine still on, and stays
                there until something is picked or it's sent back in. Reached
                from the Apple menu or /orbit

   Whenever the camera is back, the things Andy does orbit the machine
   (components/Orbit); as it dives they spiral into the screen.

   The picture on the tube *is* the desktop. It's mounted as the film starts,
   viewport-sized, and carried onto the glass by the same camera that moves
   the machine, so the dive ends with it at exactly 1:1 and the hand-off is
   nothing more than the camera letting go: no crossfade, no remount, no jump.
   Every frame is written straight to the DOM from the clock; React only
   re-renders at the phase boundaries, when nothing on screen changes.

   The machine floats throughout, on a second clock that never stops or
   speeds up, and the float dies away exactly as the camera lands.

   Any click, key or scroll during the intro fast-forwards the clock (it never
   jumps), and a hidden tab pauses it. Deep links and reduced-motion visitors
   start on the desktop. */

import { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import './App.css';
import Macintosh from './components/Macintosh';
import Iphone from './components/Iphone';
import Desktop, { type OpenRequest } from './components/Desktop';
import BootScreen from './components/BootScreen';
import Orbit, { type OrbitHandle } from './components/Orbit';
import { windowForRoute, type WindowId } from './components/windowConfig';
import { getViewport, isCompactIcons, isPinchZoomed, type Viewport } from './lib/windowBounds';
import { playStartupChime, warmStartupChime } from './lib/sounds';
import { replacePath } from './lib/address';
import { themeKeyDown } from './lib/themeSwitch';
import {
  IPHONE_GEOMETRY,
  MAC_GEOMETRY,
  computeStartupLayout,
  hoverPoint,
  hoverTransform,
  rasterTransform,
  rasterZoom,
  stageTransform,
  type StartupLayout,
} from './lib/startupGeometry';
import {
  DESK_PAINT,
  LEAN_FROM,
  PACE_FRAMES,
  POWER_AT,
  WARM_START,
  WELCOME_TEXT,
  heldStep,
  introFrame,
  isQuiet,
  leanFor,
  lowestFrame,
  type IntroFrame,
  type IntroMode,
  type Lean,
  type OrbitMode,
} from './lib/introTimeline';
import { tetherPath, tetherSwing, type TetherPath } from './lib/tether';
import type { OrbitBody } from './lib/orbitScene';

type Phase = 'intro' | 'desktop' | 'shutdown' | 'exterior' | OrbitMode;

const ORBIT_PATH = '/orbit';
const inOrbit = (phase: Phase): phase is OrbitMode => phase.startsWith('orbit');

const DESKTOP_PATHS = ['/projects', '/fun', '/about', '/resume', '/chess', '/writings', '/cmu', '/derby', '/desktop'];

/** How much faster the film runs once the visitor asks to skip */
const FAST_FORWARD = 3.2;
/** How fast the startup film plays, against the clock its beats are written
    on (introTimeline.ts): the whole opening, a fifth quicker */
const PLAY_RATE = 1.2;
/** Time constant (ms) of the ease into fast-forward, so the speed-up is felt
    as an acceleration rather than a lurch */
const FAST_FORWARD_EASE_MS = 90;
/** Time constant (ms) of the dissolve that clears the things in orbit away
    once the visitor skips, instead of whipping them in at speed */
const SKIP_DISSOLVE_MS = 110;
/** Longest frame step the clock will take, so a stalled or hidden tab
    resumes where it left off instead of skipping ahead */
const MAX_STEP_MS = 48;
/** The title card holds on black until its typeface is in, up to this long;
    after that it uses the fallback face for the whole shot (never a swap) */
const TITLE_FONT = '450 64px "Geist Variable"';
const TITLE_FONT_WAIT_MS = 900;
/** Steps the scanlines and grain come in by: each repaints the whole desktop,
    so not one for every frame of the landing */
const DETAIL_STEPS = 6;
/** For a moment behind the title card the machine's already there, too faint to
    see: so it's painted then, not in the frame it first shows */
const UNSEEN = 0.002;
/** The film uncovers the desktop only once its photo is in and decoded, and
    it has been painting under the boot screen for a moment, so nothing dark
    ever shows through; it waits on the boot screen up to this long (real ms)
    before going on regardless (see introTimeline's heldStep) */
const PICTURE_WAIT_MS = 6000;
const PAINT_LEAD_MS = 100;
/** Time constant (ms) of the ease back up to speed after such a wait */
const RESUME_EASE_MS = 320;
/** From this zoom up the desktop's picture is held as one texture and scaled,
    not redrawn (see .screen-layer--film[data-held]). Below it the picture is
    small enough to redraw cheaply, and shrinking a full-size texture further
    than half would make its fine patterns sparkle. */
const HOLD_FROM_ZOOM = 0.5;

/* GitHub Pages serves the pre-rendered deep links as directories, so the
   browser lands on e.g. /projects/ — drop the trailing slash before matching. */
function normalizedPath(): string {
  return window.location.pathname.replace(/\/+$/, '') || '/';
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function initialPhase(): Phase {
  if (normalizedPath() === ORBIT_PATH) return 'orbit';
  // deep links (any path that opens a window, e.g. /paint, /projects/<slug>)
  // start on the desktop; '/' plays the intro
  if (DESKTOP_PATHS.includes(normalizedPath()) || windowForRoute(normalizedPath())) {
    return 'desktop';
  }
  return prefersReducedMotion() ? 'desktop' : 'intro';
}

export default function App() {
  // Phones get the iPhone, everything else the Macintosh — chosen once.
  const [compact] = useState(() => isCompactIcons(getViewport()));
  const Device = compact ? Iphone : Macintosh;
  const geometry = compact ? IPHONE_GEOMETRY : MAC_GEOMETRY;

  // The route is read once at mount — deep links open their window.
  const [initialWindow] = useState<WindowId | undefined>(() =>
    windowForRoute(normalizedPath()),
  );
  const [phase, setPhase] = useState<Phase>(initialPhase);
  /** Which film the intro phase plays */
  const [film, setFilm] = useState<'cold' | 'warm'>('cold');
  /** A cold start mounts the desktop once the title is up, so its wallpapers
      don't compete with the title's typeface for the network */
  const [desktopMounted, setDesktopMounted] = useState(phase === 'desktop' || inOrbit(phase));
  /** What was last picked from orbit, for the desktop to open */
  const [request, setRequest] = useState<OpenRequest | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const desktopRef = useRef<HTMLDivElement>(null);
  const glassRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const typedRef = useRef<HTMLSpanElement>(null);
  const restRef = useRef<HTMLSpanElement>(null);
  const caretRef = useRef<HTMLElement>(null);
  const machineRef = useRef<HTMLDivElement>(null);
  const bloomRef = useRef<HTMLDivElement>(null);
  const cableRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<SVGSVGElement>(null);
  const pulseRef = useRef<HTMLElement>(null);
  const orbitRef = useRef<OrbitHandle>(null);
  const [rig] = useState(() => ({ machine: machineRef, bloom: bloomRef, cable: cableRef, glow: glowRef, pulse: pulseRef }));
  /** The desktop's first photo has loaded and decoded (Desktop says so) */
  const pictureReady = useRef(false);
  const markPictureReady = useCallback(() => {
    pictureReady.current = true;
  }, []);
  /** The float's clock: runs at 1× through every phase, never fast-forwards,
      so the bob carries on unbroken from film to exterior and back */
  const ambient = useRef(0);

  /* The camera maths runs on the root's own box, which is exactly what the
     screen layer fills, so 1:1 is 1:1 however the browser sizes `vh`. */
  const measure = (): Viewport => {
    const root = rootRef.current;
    return root && root.clientWidth
      ? { w: root.clientWidth, h: root.clientHeight }
      : getViewport();
  };
  const [layout, setLayout] = useState(() => computeStartupLayout(geometry, getViewport()));
  const layoutRef = useRef<StartupLayout>(layout);
  const tether = useMemo(() => tetherPath(geometry.tether, lowestFrame(layout, geometry)), [geometry, layout]);
  const tetherRef = useRef<TetherPath>(tether);
  tetherRef.current = tether;

  /* GitHub Pages serves 404.html for unknown paths, so the SPA boots with the
     bogus URL still in the address bar — send it back to '/'. */
  useEffect(() => {
    const path = normalizedPath();
    const known = path === '/' || path === ORBIT_PATH || DESKTOP_PATHS.includes(path);
    if (!known && !windowForRoute(path)) {
      replacePath('/');
    }
  }, []);

  /* The chime is fetched ahead of the film that plays it, and ahead of
     power-on as the machine shuts down; a link to a window, which opens on
     the desktop in silence, doesn't spend the line on it */
  useEffect(() => {
    if (phase === 'intro' || phase === 'shutdown') warmStartupChime(compact);
  }, [phase, compact]);

  useLayoutEffect(() => {
    const update = () => {
      // Pinch-zooming on iOS resizes the visual viewport, not the layout.
      if (isPinchZoomed()) return;
      const next = computeStartupLayout(geometry, measure());
      layoutRef.current = next;
      setLayout(next);
    };
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, [geometry]);

  const typedShown = useRef(-1);

  /* The film. Posed before first paint, so nothing is ever seen out of place,
     then frame by frame off the clock until the shot ends. */
  useLayoutEffect(() => {
    if (phase === 'desktop') return;
    const mode: IntroMode =
      phase === 'shutdown' || phase === 'exterior' || inOrbit(phase) ? phase : film;

    // Reduced motion: the orbit moves are cuts, straight to their last frame.
    const cut = inOrbit(phase) && prefersReducedMotion();
    let t = cut ? Infinity : mode === 'warm' ? WARM_START : 0;
    /** How far a skip has dissolved the things in orbit (0–1), or the
        computer not keeping up has */
    let skipped = 0;
    /** How long frames took behind the title card, and how long they've been
        taking lately (ms) over how many; and what's been done about it */
    const quiet: number[] = [];
    let pace = 0;
    let paced = 0;
    let lean: Lean = 'no';
    let odd = false;

    /** Write one frame of the film to the DOM. Elements that aren't mounted
        (yet, or any more) are simply skipped. */
    const paint = (f: IntroFrame, lay: StartupLayout) => {
      const stage = stageRef.current;
      if (stage) {
        stage.style.transform = stageTransform(f.camera, lay);
        stage.style.opacity = String(mode === 'cold' && isQuiet(t) ? UNSEEN : f.stageOpacity);
      }
      if (machineRef.current) machineRef.current.style.transform = hoverTransform(f.hover, lay);
      if (bloomRef.current) bloomRef.current.style.opacity = f.light.toFixed(3);
      // (everything from here on is moved in the scene's own px)
      const unit = lay.pxPerUnit;
      if (cableRef.current) {
        const swing = tetherSwing(geometry.tether, hoverPoint(geometry.tether.port, f.hover, geometry), f.sway);
        cableRef.current.style.transform = `translate(${(swing.x * unit).toFixed(2)}px, ${(swing.y * unit).toFixed(2)}px) rotate(${swing.turn.toFixed(3)}deg)`;
      }
      if (glowRef.current) glowRef.current.style.opacity = (0.46 * f.pulse.glow).toFixed(3);
      const pulse = pulseRef.current;
      if (pulse) {
        const lit = f.pulse.strength > 0.001;
        pulse.style.opacity = lit ? f.pulse.strength.toFixed(3) : '0';
        if (lit) {
          const at = tetherRef.current.at(f.pulse.at);
          pulse.style.transform = `translate(${(at.x * unit).toFixed(1)}px, ${(at.y * unit).toFixed(1)}px) translate(-50%, -50%) rotate(${at.angle.toFixed(3)}rad)`;
        }
      }
      const title = titleRef.current;
      if (title) {
        title.style.opacity = String(f.title.opacity);
        title.style.transform = `scale(${f.title.scale.toFixed(4)})`;
      }
      const screen = screenRef.current;
      if (screen) {
        screen.style.transform = rasterTransform(f.camera, lay, f.hover, {
          x: f.raster.squashX,
          y: f.raster.squashY,
        });
        screen.style.visibility = f.raster.shown ? 'visible' : 'hidden';
        // Close up, redrawing every window at a new size each frame is the
        // costliest thing in the film; hold the picture and let the GPU
        // scale it (it lands at exactly 1:1, so it is never stretched).
        screen.toggleAttribute(
          'data-held',
          f.raster.shown && rasterZoom(f.camera, lay) >= HOLD_FROM_ZOOM,
        );
        screen.style.opacity = String(f.raster.opacity);
        screen.style.setProperty('--fine-detail', (Math.round(f.fineDetail * DETAIL_STEPS) / DETAIL_STEPS).toFixed(3));
      }
      if (desktopRef.current) {
        desktopRef.current.style.visibility = f.desktopPainted ? '' : 'hidden';
      }
      if (glassRef.current) glassRef.current.style.opacity = String(f.glass);
      if (flashRef.current) flashRef.current.style.opacity = String(f.raster.flash);
      const cover = coverRef.current;
      if (cover) {
        cover.style.opacity = String(f.cover);
        cover.style.visibility = f.cover > 0 ? '' : 'hidden';
      }
      odd = !odd;
      orbitRef.current?.paint(f, lay, ambient.current, skipped, lean === 'half' && odd);
      if (caretRef.current) caretRef.current.style.visibility = f.caret ? '' : 'hidden';
      if (typedRef.current && restRef.current && f.typed !== typedShown.current) {
        typedShown.current = f.typed;
        typedRef.current.textContent = WELCOME_TEXT.slice(0, f.typed);
        restRef.current.textContent = WELCOME_TEXT.slice(f.typed);
      }
    };

    /** Real ms the desktop has been painting under the boot screen, and spent
        waiting for its picture */
    let paintedFor = 0;
    let waited = 0;
    /** The startup films (not shutdown or orbit): they can be skipped, and
        they hold the reveal for the desktop's picture */
    const skippable = mode === 'cold' || mode === 'warm';
    // (shutting down and the orbit moves keep their own pace)
    const playRate = skippable ? PLAY_RATE : 1;
    let rate = playRate;
    let targetRate = playRate;
    let easeMs = FAST_FORWARD_EASE_MS;
    let last: number | null = null;
    let running = mode !== 'cold';
    let chimed = !(mode === 'cold' || mode === 'warm');
    let frame = 0;
    let finished = false;
    typedShown.current = -1;

    const draw = () => {
      const f = introFrame(mode, t, ambient.current, layoutRef.current, geometry.crt);
      paint(f, layoutRef.current);
      return f;
    };

    /* Committed synchronously, inside this frame: the next paint must already
       be the new phase, never a half-updated mix of the two. */
    const finish = () => {
      finished = true;
      if (mode === 'orbit-out') {
        flushSync(() => setPhase('orbit'));
      } else if (mode === 'shutdown') {
        pictureReady.current = false;
        flushSync(() => {
          setPhase('exterior');
          setDesktopMounted(false);
        });
        replacePath('/');
      } else {
        // The last frame already shows the desktop at exactly 1:1; this only
        // hands it the controls and clears away the props around it.
        const screen = screenRef.current;
        if (screen) {
          screen.style.transform = 'none';
          screen.style.opacity = '';
          screen.removeAttribute('data-held');
          screen.style.removeProperty('--fine-detail');
        }
        flushSync(() => setPhase('desktop'));
      }
    };

    const tick = (now: number) => {
      const dt = last === null ? 0 : Math.min(now - last, MAX_STEP_MS);
      // (a tab that's been away isn't slow)
      if (last !== null && now - last < 400 && running && skippable && lean !== 'none') {
        if (t < LEAN_FROM) quiet.push(now - last);
        else {
          pace += (now - last - pace) / Math.min(PACE_FRAMES, ++paced);
          if (paced >= PACE_FRAMES && quiet.length) {
            // (the quicker of them: there's the odd hitch in there, loading)
            const next = leanFor(lean, pace, quiet.sort((a, b) => a - b)[quiet.length >> 2] ?? 0);
            if (next !== lean) paced = 0;
            lean = next;
          }
        }
      }
      ambient.current += dt;
      if (running) {
        rate += (targetRate - rate) * (1 - Math.exp(-dt / easeMs));
        if (targetRate > playRate || lean === 'none') skipped += (1 - skipped) * (1 - Math.exp(-dt / SKIP_DISSOLVE_MS));
        let step = dt * rate;
        if (t >= DESK_PAINT) paintedFor += dt;
        const ready = pictureReady.current && paintedFor >= PAINT_LEAD_MS;
        if (skippable && !ready && waited < PICTURE_WAIT_MS && dt > 0) {
          const held = heldStep(t, step, dt);
          if (held < step) {
            // Carry on from the speed it slowed to, never with a lurch
            waited += dt;
            step = held;
            rate = held / dt;
            easeMs = RESUME_EASE_MS;
          }
        }
        t += step;
      }
      last = now;
      const f = draw();
      if (!chimed && t >= POWER_AT) {
        chimed = true;
        playStartupChime(compact);
      }
      if (f.done) finish();
      else frame = requestAnimationFrame(tick);
    };

    const start = (titleFontLoaded: boolean) => {
      if (running || finished) return;
      titleRef.current?.classList.toggle('intro-title--fallback', !titleFontLoaded);
      running = true;
      // (a little at a time, between frames: the title's just coming up)
      startTransition(() => setDesktopMounted(true));
    };

    let fontTimer = 0;
    if (mode === 'cold') {
      const fonts = document.fonts;
      const loaded = () => fonts?.check(TITLE_FONT) ?? false;
      if (loaded()) start(true);
      else {
        fonts?.load(TITLE_FONT).then(() => start(loaded()), () => start(false));
        fontTimer = window.setTimeout(() => start(loaded()), TITLE_FONT_WAIT_MS);
      }
    }

    // Asking to skip speeds the film up; it never cuts. The gesture also
    // unlocks audio, so the chime still lands if the tube isn't on yet.
    const skip = () => {
      start(document.fonts?.check(TITLE_FONT) ?? false);
      targetRate = FAST_FORWARD;
      easeMs = FAST_FORWARD_EASE_MS;
    };
    if (skippable) {
      window.addEventListener('pointerdown', skip);
      window.addEventListener('keydown', skip);
      window.addEventListener('wheel', skip, { passive: true });
    }

    draw();
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(fontTimer);
      window.removeEventListener('pointerdown', skip);
      window.removeEventListener('keydown', skip);
      window.removeEventListener('wheel', skip);
      finished = true;
    };
  }, [phase, film, geometry, compact]);

  const powerOn = () => {
    setFilm('warm');
    setDesktopMounted(true);
    setPhase('intro');
  };

  const live = phase === 'desktop';

  // ` changes the look from anywhere on the desktop, any window included
  useEffect(() => {
    if (!live) return;
    window.addEventListener('keydown', themeKeyDown);
    return () => window.removeEventListener('keydown', themeKeyDown);
  }, [live]);

  const enterOrbit = () => {
    setPhase('orbit-out');
    replacePath(ORBIT_PATH);
  };
  // Only from a standstill: a second press mid-dive mustn't restart it
  const leaveOrbit = useCallback(
    () => setPhase((p) => (p === 'orbit' ? 'orbit-in' : p)),
    [],
  );
  const openFromOrbit = (body: OrbitBody) => {
    setRequest((r) => ({ id: body.window, section: body.section, nonce: (r?.nonce ?? 0) + 1 }));
    setPhase('orbit-in');
  };

  return (
    <div
      ref={rootRef}
      style={{
        position: 'relative',
        height: '100vh',
        width: '100vw',
        background: '#000000',
        overflow: 'hidden',
      }}
    >
      {phase !== 'desktop' && (
        <div
          className="startup-stage-wrap"
          style={{ pointerEvents: phase === 'exterior' ? 'auto' : 'none' }}
        >
          {/* The stage carries the camera. It pivots on the glass centre, so
              a push-in closes on the screen, and lifts that centre to the
              viewport's as the dive lands. */}
          <div
            ref={stageRef}
            className={`startup-stage${
              phase === 'shutdown' || phase === 'orbit-out' ? '' : ' startup-stage--composited'
            }`}
            style={{ transformOrigin: `50% ${layout.originYPct}%` }}
          >
            <Device
              screen={phase === 'exterior' ? 'off' : 'on'}
              showPrompt={phase === 'exterior'}
              onPowerClick={phase === 'exterior' ? powerOn : undefined}
              height={layout.svgVh * layout.vh}
              tether={tether}
              rig={rig}
            />
          </div>
        </div>
      )}

      {/* The raster: the desktop itself, carried onto the glass by the same
          camera. Hands-off (inert) until the camera has landed. */}
      {desktopMounted && (
        <div
          ref={screenRef}
          className={`crt-screen screen-layer${live ? '' : ' screen-layer--film'}`}
          inert={!live}
        >
          <div ref={desktopRef} className="screen-desktop">
            <Desktop
              initialWindow={initialWindow}
              live={live}
              request={request}
              onOrbit={enterOrbit}
              onShutDown={() => setPhase('shutdown')}
              onPictureReady={markPictureReady}
            />
          </div>
          {phase === 'intro' && (
            <BootScreen
              coverRef={coverRef}
              typedRef={typedRef}
              restRef={restRef}
              caretRef={caretRef}
            />
          )}
          {!live && <div ref={glassRef} className="screen-glass" aria-hidden="true" />}
          {!live && <div ref={flashRef} className="screen-flash" aria-hidden="true" />}
        </div>
      )}

      {phase !== 'desktop' && (
        <Orbit
          ref={orbitRef}
          geometry={geometry}
          layout={layout}
          active={phase === 'orbit'}
          steadyView={prefersReducedMotion()}
          onPick={openFromOrbit}
          onReturn={leaveOrbit}
        />
      )}

      {phase === 'intro' && film === 'cold' && (
        <div ref={titleRef} className="intro-title" aria-hidden="true">
          <p>
            <span>Andy Xu’s</span>
            <span>Personal Computer</span>
          </p>
        </div>
      )}
    </div>
  );
}
