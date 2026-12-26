/* Orbit — the things Andy does, and the places Andy has worked, in orbit
   around the machine. As the camera dives they spiral in, faster and faster,
   and the screen swallows them; as it pulls back they're flung out again.

   Two 1-bit canvases sandwich the machine, one behind it and one in front.
   Nothing here has a clock of its own: App calls `paint` once per frame, and
   the spiral is a pure function of how far the camera has got, so the two can
   never drift apart, however the film is skipped, paused or reversed.

   They're the last thing to be got ready, a piece at a time between frames:
   the page is still loading, and the title card's coming up.

   While the camera is standing back with the machine on, each thing also has
   an invisible button over it, stacked by depth so the machine hides what's
   behind it. There are no captions: names are for screen readers only. */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { IntroFrame } from '../lib/introTimeline';
import { hoverPoint, type DeviceGeometry, type StartupLayout } from '../lib/startupGeometry';
import { loadLogos } from '../lib/orbitLogos';
import { buildMesh } from '../lib/orbitMeshes';
import { OrbitRenderer, type OrbitDraw } from '../lib/orbitGL';
import {
  IDENTITY,
  ORBIT_BODIES,
  START_YAW,
  bodyAttitude,
  bodyOrbit,
  fall,
  orbitCamera,
  orbitTrack,
  project,
  spiralPosition,
  viewRotation,
  type OrbitBody,
} from '../lib/orbitScene';

export type OrbitHandle = {
  /** `gone` (0–1) is how far everything in orbit has been dissolved: by a
      skip (sped up, the swirl would whip past in a strobe of dithered
      streaks), or because the computer can't keep up. `spare`: let it go by
      this time, drawn as it was a frame ago. */
  paint: (f: IntroFrame, layout: StartupLayout, ambient: number, gone?: number, spare?: boolean) => void;
};

type OrbitProps = {
  geometry: DeviceGeometry;
  layout: StartupLayout;
  /** True while the camera is standing still and things can be picked */
  active: boolean;
  /** Reduced motion: the view neither drifts nor coasts. Things still orbit,
      slowly, just as the machine still bobs. */
  steadyView: boolean;
  onPick: (body: OrbitBody) => void;
  onReturn: () => void;
};

const TRACK_POINTS = 420;
/** How long it takes to dissolve in, if it's late */
const ARRIVE_MS = 350;
/** The view drifts round slowly on its own (radians per ms) */
const DRIFT = 0.000018;
const YAW_PER_PX = 0.0052;
const PITCH_PER_PX = 0.0038;
/** How far a drag may tip the view from its resting pitch */
const PITCH_RANGE = 0.24;
/** Past this many px a press is a drag, not a click */
const DRAG_SLOP = 5;
/** Dots trailing each thing as it falls, and how far back in the fall each is */
const TRAIL = 46;
const TRAIL_STEP = 0.0021;

const DEG = Math.PI / 180;

/* The sky behind the machine: faint specks, and Orion, high on the left as the
   camera first stands back. RA (hours) and declination (degrees), J2000. */
const ORION: [number, number][] = [
  [5.919, 7.41], [5.418, 6.35], [5.533, -0.3], [5.604, -1.2], [5.679, -1.94],
  [5.242, -8.2], [5.796, -9.67], [5.585, 9.93],
];
/** Where Orion's belt hangs in that first view, and how big it's drawn */
const ORION_AT = { x: -0.45, y: 0.22, scale: 0.6 };

function skyDots(pitch: number): Float32Array {
  const out: number[] = [];
  // Specks: a fixed pseudo-random scatter, so the sky is the same every time
  let seed = 1984;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 620; i++) {
    const z = rand() * 2 - 1;
    const a = rand() * 2 * Math.PI;
    const r = Math.sqrt(1 - z * z);
    out.push(r * Math.cos(a), z, r * Math.sin(a), -1, 1);
  }
  // Laid out as seen, then turned back into the sky's own frame (the view
  // rotation's inverse is its transpose)
  const rot = viewRotation(START_YAW, pitch);
  for (const [ra, dec] of ORION) {
    const x = -(ra - 5.6) * 15 * DEG * ORION_AT.scale + ORION_AT.x;
    const y = (dec + 1.2) * DEG * ORION_AT.scale + ORION_AT.y;
    const p = [0, 1, 2].map((c) => rot[0][c] * x + rot[1][c] * y - rot[2][c]);
    const l = Math.hypot(p[0], p[1], p[2]);
    out.push(p[0] / l, p[1] / l, p[2] / l, -1, 2);
  }
  return Float32Array.from(out);
}

const Orbit = forwardRef<OrbitHandle, OrbitProps>(function Orbit(
  { geometry, layout, active, steadyView, onPick, onReturn },
  ref,
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLCanvasElement>(null);
  const frontRef = useRef<HTMLCanvasElement>(null);
  const machineRef = useRef<HTMLButtonElement>(null);
  const bodyRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const renderers = useRef<OrbitRenderer[]>([]);

  const [hot, setHot] = useState<string | null>(null);
  const hotRef = useRef<string | null>(null);
  hotRef.current = active ? hot : null;

  const { inner, outer, size, pitch, cell } = layout.orbit;
  const orbits = useMemo(() => ORBIT_BODIES.map((b) => bodyOrbit(b, inner, outer)), [inner, outer]);

  const view = useRef({ yaw: START_YAW, tip: 0, spin: 0, clock: 0, rate: 1, last: -1, swirl: 0, shown: 0 });
  const lifts = useRef(ORBIT_BODIES.map(() => 0));
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  /** Set by a drag so the click that ends it isn't taken for a press */
  const dragged = useRef(false);

  /** What each renderer needs to know of the layout (kept for when they're ready) */
  const outfit = useRef<((r: OrbitRenderer) => void)[]>([]);

  /* Two contexts, one per canvas. Without WebGL2 there's simply nothing in
     orbit; the film plays on. Each step's a frame of its own, and the shaders
     compile meanwhile. */
  useEffect(() => {
    const made: OrbitRenderer[] = [];
    const add = (canvas: HTMLCanvasElement | null, side: 1 | -1) => () => {
      if (canvas) made.push(new OrbitRenderer(canvas, side));
      return true;
    };
    /** (true: on to the next) */
    const steps: (() => boolean)[] = [
      add(backRef.current, -1),
      add(frontRef.current, 1),
      buildMesh,
      () => made.every((r) => r.ready),
      ...[0, 1].map((i) => () => {
        made[i]?.load();
        if (made[i]) for (const f of outfit.current) f(made[i]);
        return true;
      }),
      () => {
        renderers.current = made;
        view.current.shown = 0;
        void loadLogos().then((logos) => {
          if (gone) return;
          for (const r of made) logos.forEach((image, id) => r.setLogo(id, image));
        });
        return true;
      },
    ];
    let gone = false;
    let frame = 0;
    let timer = 0;
    const next = () => {
      try {
        if (steps[0]()) steps.shift();
      } catch (error) {
        console.warn('Orbit: not drawn.', error);
        return;
      }
      if (steps.length) wait();
    };
    // (after a frame's been painted, not before)
    const wait = () => {
      frame = requestAnimationFrame(() => (timer = window.setTimeout(next)));
    };
    wait();
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      renderers.current = [];
      for (const r of made) r.dispose();
    };
  }, []);

  useLayoutEffect(() => {
    const sky = skyDots(pitch);
    outfit.current[0] = (r) => r.setSky(sky);
    renderers.current.forEach(outfit.current[0]);
  }, [pitch]);

  useLayoutEffect(() => {
    const data: number[] = [];
    // Bodies that share an orbit share a track: drawn once, under the first
    ORBIT_BODIES.forEach((b, i) => {
      if (ORBIT_BODIES.findIndex((o) => o.out === b.out) !== i) return;
      const track = orbitTrack(orbits[i], TRACK_POINTS);
      for (let j = 0; j < track.length; j += 3) {
        data.push(track[j], track[j + 1], track[j + 2], i, 1);
      }
    });
    const packed = Float32Array.from(data);
    outfit.current[1] = (r) => r.setTracks(packed);
    renderers.current.forEach(outfit.current[1]);
  }, [orbits]);

  useLayoutEffect(() => {
    outfit.current[2] = (r) => r.resize(layout.vw, layout.vh, cell);
    renderers.current.forEach(outfit.current[2]);
  }, [layout.vw, layout.vh, cell]);

  useEffect(() => {
    if (!active) return;
    rootRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onReturn();
      else if (e.key === 'ArrowLeft') view.current.spin = -0.0011;
      else if (e.key === 'ArrowRight') view.current.spin = 0.0011;
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onReturn]);

  /** Two see-through canvases the size of the window, with nothing on them,
      are still two to lay over the picture on every frame of the dive */
  const showing = useRef(true);
  const show = (on: boolean) => {
    if (on === showing.current) return;
    showing.current = on;
    for (const c of [backRef.current, frontRef.current]) if (c) c.style.visibility = on ? '' : 'hidden';
  };

  useImperativeHandle(ref, () => ({
    paint(f, lay, ambient, gone = 0, spare = false) {
      const v = view.current;
      const dt = v.last < 0 ? 0 : ambient - v.last;
      v.last = ambient;
      // Everything eases to a near stop under the pointer, so it can be caught
      const wanted = hotRef.current ? 0.04 : 1;
      v.rate += (wanted - v.rate) * (1 - Math.exp(-dt / 140));
      v.clock += dt * v.rate;
      if (!drag.current) {
        v.yaw += (steadyView ? 0 : DRIFT * dt * v.rate) + v.spin * dt;
        v.spin *= Math.exp(-dt / 260);
      }

      // Ready later than it was wanted (a slow line, a link straight here):
      // it dissolves in, rather than being there all at once
      const { current: ready } = renderers;
      // (and not while the title's fading up, or away)
      if (v.shown === 0 && f.title.opacity > 0 && f.title.opacity < 0.98) return;
      const first = ready.length > 0 && v.shown === 0;
      if (ready.length) v.shown = Math.min(1, v.shown + Math.max(dt, 1) / ARRIVE_MS);
      const there = (1 - gone) * (ready.length ? v.shown : 0);
      // The first time, with nothing to see yet, everything's drawn too faint
      // to show: a driver's last work on a shader is done when it's first used,
      // and that's a hitch better had behind the title card
      const appear = Math.max(first ? 1e-4 : 0, f.orbit.appear * there);

      const { swirl } = f.orbit;
      // Falling in, the past is behind (less swirl); flung out, it's ahead
      const past = swirl >= v.swirl ? -1 : 1;
      v.swirl = swirl;
      if (!active && (spare || appear <= 0)) {
        if (appear <= 0) for (const r of ready) r.wipe();
        if (appear <= 0) show(false);
        return;
      }
      show(true);

      const cam = orbitCamera(f.camera, lay);
      const tipped = pitch + v.tip;
      // The machine bobs, so what it swallows has to follow the glass
      const glass = hoverPoint(
        { x: geometry.glass.x + geometry.glass.w / 2, y: geometry.glass.y + geometry.glass.h / 2 },
        f.hover,
        geometry,
      );
      const mouth = geometry.body.y + geometry.body.h / 2 - glass.y;
      const at = (i: number, s: number) =>
        spiralPosition(ORBIT_BODIES[i], orbits[i], v.clock, v.yaw, tipped, s, mouth);

      const draws: OrbitDraw[] = [];
      const trail: number[] = [];
      ORBIT_BODIES.forEach((body, i) => {
        const lift = hotRef.current === body.id ? 1 : 0;
        lifts.current[i] += (lift - lifts.current[i]) * (1 - Math.exp(-dt / 90));
        const p = at(i, swirl);
        const fell = fall(body, swirl);
        const radius = size * body.size * (1 + 0.16 * lifts.current[i]) * (1 - fell ** 1.9);
        if (fell < 1) {
          draws.push({
            shape: body.shape,
            at: p,
            turn: bodyAttitude(body, v.clock + fell * 2600),
            size: radius,
            lift: lifts.current[i],
          });
        }
        if (swirl > 0 && swirl < 1) {
          for (let j = 4; j < TRAIL; j++) {
            const s = swirl + past * j * TRAIL_STEP;
            const was = fall(body, s);
            if (was <= 0 || was >= 1) continue;
            trail.push(...at(i, s), -9, j < 16 ? 2 : 1);
          }
        }

        const button = bodyRefs.current[i];
        if (!button || !active) return;
        const q = project(p, cam);
        const r = radius * q.k;
        const hit = Math.max(48, r * 1.9);
        // Behind the case, it isn't there to be picked
        const covered =
          p[2] < 0 &&
          Math.abs(q.x - cam.cx) < (geometry.body.w / 2) * cam.k &&
          Math.abs(q.y - cam.cy) < (geometry.body.h / 2) * cam.k;
        button.style.transform = `translate(${(q.x - hit / 2).toFixed(1)}px, ${(q.y - hit / 2).toFixed(1)}px)`;
        button.style.width = button.style.height = `${hit.toFixed(1)}px`;
        button.style.zIndex = String(1000 + Math.round(p[2]));
        button.dataset.covered = String(covered);
      });

      const machine = machineRef.current;
      if (machine && active) {
        const w = geometry.body.w * cam.k;
        const h = geometry.body.h * cam.k;
        machine.style.transform = `translate(${(cam.cx - w / 2).toFixed(1)}px, ${(cam.cy - h / 2 - f.hover.rise * cam.k).toFixed(1)}px)`;
        machine.style.width = `${w.toFixed(1)}px`;
        machine.style.height = `${h.toFixed(1)}px`;
      }

      const hotIndex = ORBIT_BODIES.findIndex((b) => b.id === hotRef.current);
      const bright =
        hotIndex < 0 ? -8 : ORBIT_BODIES.findIndex((b) => b.out === ORBIT_BODIES[hotIndex].out);
      const zoomed = Math.exp(0.12 * (f.camera.logScale - lay.orbit.pose.logScale));
      const trailDots = Float32Array.from(trail);
      for (const r of ready) {
        r.draw(cam, viewRotation(v.yaw, tipped), IDENTITY, draws, trailDots, {
          appear,
          tracks: Math.max(first ? 1e-4 : 0, f.orbit.tracks * there),
          bright,
          focal: Math.max(lay.vw, lay.vh) * 0.78 * zoomed,
          reach: lay.orbit.outer,
        });
      }
    },
  }));

  const onPointerDown = (e: React.PointerEvent) => {
    dragged.current = false;
    if (!active || e.button !== 0 || drag.current) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    view.current.spin = 0;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_SLOP) return;
      // Captured only once it's really a drag, so a plain press still clicks
      d.moved = true;
      dragged.current = true;
      rootRef.current?.setPointerCapture(e.pointerId);
      setHot(null);
    }
    const v = view.current;
    v.yaw += dx * YAW_PER_PX;
    v.tip = Math.max(-PITCH_RANGE, Math.min(PITCH_RANGE, v.tip + dy * PITCH_PER_PX));
    v.spin = steadyView ? 0 :Math.max(-0.004, Math.min(0.004, (dx * YAW_PER_PX) / 16));
    d.x = e.clientX;
    d.y = e.clientY;
  };
  const onPointerEnd = (e: React.PointerEvent) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  return (
    <>
      <canvas
        ref={backRef}
        className="orbit-canvas orbit-canvas--back"
        style={{ transform: `scale(${cell})` }}
        aria-hidden="true"
      />
      <canvas
        ref={frontRef}
        className="orbit-canvas orbit-canvas--front"
        style={{ transform: `scale(${cell})` }}
        aria-hidden="true"
      />
      <div
        ref={rootRef}
        className="orbit"
        role="region"
        aria-label="Orbit: things to open, circling the Macintosh. Press Escape for the desktop."
        tabIndex={-1}
        inert={!active}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        // Anywhere that isn't a thing dives back in
        onClick={() => active && !dragged.current && onReturn()}
      >
        {ORBIT_BODIES.map((body, i) => (
          <button
            key={body.id}
            ref={(el) => {
              bodyRefs.current[i] = el;
            }}
            type="button"
            className="orbit-body"
            aria-label={body.name}
            onClick={(e) => {
              e.stopPropagation();
              if (active && !dragged.current) onPick(body);
            }}
            onPointerEnter={(e) => e.pointerType === 'mouse' && !drag.current && setHot(body.id)}
            onPointerLeave={() => setHot((h) => (h === body.id ? null : h))}
            onFocus={(e) => e.currentTarget.matches(':focus-visible') && setHot(body.id)}
            onBlur={() => setHot((h) => (h === body.id ? null : h))}
          />
        ))}
        <button
          ref={machineRef}
          type="button"
          className="orbit-machine"
          aria-label="Back to the desktop"
        />
      </div>
    </>
  );
});

export default Orbit;
