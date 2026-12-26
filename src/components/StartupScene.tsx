/* StartupScene — the shared stage for the startup hardware, lit like a
   product shot: a dark void with a soft fall of light behind the machine,
   and the machine floating in it, its cable hanging down out of frame.

   It's built as layers, each painted once, that App then only moves and
   fades. Nothing here is redrawn from one frame to the next: the machine's
   shading and the cable's coils are far too much to paint sixty times a
   second while the page is still loading.

     room     → the soft fall of light behind the machine
     machine  → the chassis, the plug and the dark screen glass (bobbed and
                rolled)
     bloom    → the light the lit picture throws across the bezel, riding the
                machine
     cable    → the cable (swung from the plug: lib/tether.ts), and over it its
                afterglow and the pulse of power that runs along it

   The lit picture itself isn't drawn here: it's the live desktop, laid over
   the glass by App and moved by the same transforms.

     screen 'off' → dark glass, optionally with a blinking power prompt
     screen 'on'  → dark glass under the raster App lays on top */

import type { ReactNode, RefObject } from 'react';
import type { DeviceGeometry } from '../lib/startupGeometry';
import type { TetherPath } from '../lib/tether';

/** The layers App animates */
export type SceneRig = {
  machine: RefObject<HTMLDivElement | null>;
  bloom: RefObject<HTMLDivElement | null>;
  cable: RefObject<HTMLDivElement | null>;
  glow: RefObject<SVGSVGElement | null>;
  pulse: RefObject<HTMLElement | null>;
};

/** The pulse of light: its length along the cable, and across (scene units) */
const PULSE = { long: 86, wide: 17 };

export type StartupDeviceProps = {
  screen: 'off' | 'on';
  onPowerClick?: () => void;
  /** Show the blinking power prompt on the off screen */
  showPrompt?: boolean;
  /** Scene height in px — the camera maths is done in px, so no vh here */
  height: number;
  /** The cable, as it hangs */
  tether: TetherPath;
  rig: SceneRig;
};

type StartupSceneProps = StartupDeviceProps & {
  geometry: DeviceGeometry;
  /** The device artwork */
  chassis: ReactNode;
  /** The cable's plug, drawn on the machine so it floats with it */
  plug: ReactNode;
  /** Cable colours: its shaded edge and its body, and the body's width */
  cable: { edge: string; body: string; width: number };
  prompt: string;
  glassRx: number;
  /** Drawn over the chassis, under the screen light */
  children?: ReactNode;
};

export default function StartupScene({
  screen,
  onPowerClick,
  showPrompt = false,
  height,
  tether,
  rig,
  geometry,
  chassis,
  plug,
  cable,
  prompt,
  glassRx,
  children,
}: StartupSceneProps) {
  const { viewW, viewH, glass } = geometry;
  const off = screen === 'off';
  const cx = glass.x + glass.w / 2;
  const cy = glass.y + glass.h / 2;
  const viewBox = `0 0 ${viewW} ${viewH}`;
  const glassRect = {
    x: glass.x,
    y: glass.y,
    width: glass.w,
    height: glass.h,
    rx: glassRx,
  };
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  return (
    <div
      className="scene"
      onClick={off ? onPowerClick : undefined}
      style={{ width: `${(height * viewW) / viewH}px`, height: `${height}px` }}
    >
      {/* Room light: drawn past the scene's edges (overflow visible) and
          faded by its gradient alone, so it has no edges anywhere */}
      <svg className="scene-layer" viewBox={viewBox} aria-hidden="true">
        <defs>
          <radialGradient id="roomFalloff">
            <stop offset="0%" stopColor="#262c31" stopOpacity="0.62" />
            <stop offset="55%" stopColor="#15191c" stopOpacity="0.3" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx={cx} cy={cy + 150} rx={viewW * 0.95} ry={viewH * 0.72} fill="url(#roomFalloff)" />
      </svg>

      {/* The machine floats about its glass centre, like the camera pivots */}
      <div
        ref={rig.machine}
        className="scene-machine"
        style={{ transformOrigin: `50% ${pct(cy, viewH)}` }}
      >
        <svg className="scene-layer" viewBox={viewBox}>
          <defs>
            <radialGradient id="phosphor" cx="50%" cy="46%" r="62%">
              <stop offset="0%" stopColor="#1d2620" />
              <stop offset="70%" stopColor="#0c100d" />
              <stop offset="100%" stopColor="#050706" />
            </radialGradient>
            <pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse">
              <rect width="4" height="1.4" fill="#000000" fillOpacity="0.22" />
            </pattern>
            <filter id="glow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="2.4" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {chassis}
          {plug}

          <rect {...glassRect} fill="url(#phosphor)" />
          {off && showPrompt && (
            <text
              x={cx}
              y={cy + 8}
              textAnchor="middle"
              className="animate-blink"
              fill="#7dffb0"
              filter="url(#glow)"
              fontFamily='"VT323", monospace'
              fontSize="24"
              letterSpacing="1"
            >
              {prompt}
            </text>
          )}
          <rect {...glassRect} fill="url(#scan)" opacity="0.5" />

          {children}
        </svg>
        {/* Light thrown by the lit picture across the glass and bezel */}
        <div
          ref={rig.bloom}
          className="scene-bloom"
          style={{
            left: pct(cx - glass.w * 0.82, viewW),
            top: pct(cy - glass.h * 0.9, viewH),
            width: pct(glass.w * 1.64, viewW),
            height: pct(glass.h * 1.8, viewH),
          }}
        />
      </div>

      {/* The cable hangs from the plug, and swings about it */}
      <div
        ref={rig.cable}
        className="scene-layer scene-cable"
        style={{ transformOrigin: `${pct(geometry.tether.port.x, viewW)} ${pct(geometry.tether.port.y, viewH)}` }}
        aria-hidden="true"
      >
        <svg className="scene-layer" viewBox={viewBox}>
          <path d={tether.d} stroke={cable.edge} strokeWidth={cable.width + 1.6} />
          <path d={tether.d} stroke={cable.body} strokeWidth={cable.width} />
        </svg>
        <svg ref={rig.glow} className="scene-layer scene-cable-glow" viewBox={viewBox}>
          {/* (soft-edged by being drawn wide and faint, then narrower: a blur
              would cost more than the rest of the cable) */}
          {[9, 5.5, 2.5].map((w) => (
            <path key={w} d={tether.d} stroke="#d7e5ff" strokeOpacity="0.3" strokeWidth={cable.width + w} />
          ))}
        </svg>
        <i
          ref={rig.pulse}
          className="scene-pulse"
          style={{ width: pct(PULSE.long, viewW), height: pct(PULSE.wide, viewH) }}
        />
      </div>
    </div>
  );
}
