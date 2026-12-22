/* CarHud — a sports car's dial, in place of the plain speedometer: the revs
   round the outside with the red line at the top end, the turbo's meter
   inside them, the speed in the middle and the gear under it. The scene
   writes to it every frame (DashFeed), not React. */

import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { HudEls } from './CampusScene';
import { READY } from './turbo';
import type { PlayerState } from './runner';

/** The dial on the screen now, if there is one, and its gear */
const dial: { root: HTMLElement | null; gear: HTMLElement | null } = { root: null, gear: null };

/** Part of a circle round (100, 100): `from` and `to` are turns of the dial,
    0 at its bottom left, 1 at its bottom right (three quarters of the way round) */
function arc(r: number, from: number, to: number): string {
  const at = (t: number) => {
    const a = ((135 + 270 * t) * Math.PI) / 180;
    return `${(100 + Math.cos(a) * r).toFixed(2)} ${(100 + Math.sin(a) * r).toFixed(2)}`;
  };
  return `M ${at(from)} A ${r} ${r} 0 ${(to - from) * 270 > 180 ? 1 : 0} 1 ${at(to)}`;
}
/** Where the red starts */
const RED = 0.84;
const TICKS = Array.from({ length: 9 }, (_, i) => i / 8);

export function CarDash({ hud }: { hud: React.RefObject<HudEls> }) {
  return (
    <div
      className="campus-dash"
      aria-hidden
      ref={(el) => {
        dial.root = el;
      }}
    >
      <svg viewBox="0 0 200 184">
        <path className="campus-dash-track" d={arc(88, 0, 1)} />
        <path className="campus-dash-red" d={arc(88, RED, 1)} />
        <path className="campus-dash-revs" d={arc(88, 0, 1)} pathLength={1} />
        {TICKS.map((t) => (
          <path key={t} className={t >= RED ? 'campus-dash-tick is-red' : 'campus-dash-tick'} d={arc(76.5, t - 0.004, t + 0.004)} />
        ))}
        <path className="campus-dash-track is-turbo" d={arc(64, 0, 1)} />
        <path className="campus-dash-ready" d={arc(64, READY - 0.003, READY + 0.003)} />
        <path className="campus-dash-turbo" d={arc(64, 0, 1)} pathLength={1} />
      </svg>
      <span
        className="campus-speed"
        ref={(el) => {
          hud.current.speed = el;
        }}
      >
        0
      </span>
      <small>km/h</small>
      <span
        className="campus-dash-gear"
        ref={(el) => {
          dial.gear = el;
        }}
      >
        1
      </span>
      <span
        className="campus-drift"
        ref={(el) => {
          hud.current.drift = el;
        }}
      />
    </div>
  );
}

export function DashFeed({ player }: { player: React.RefObject<PlayerState> }) {
  const last = useRef({ root: null as HTMLElement | null, revs: '', turbo: '', state: '', gear: '' });
  useEffect(
    () => () => {
      last.current.root = null;
    },
    [],
  );
  useFrame(() => {
    const { root, gear } = dial;
    const c = player.current?.ride.car;
    if (!root || !c) return;
    const l = last.current;
    if (l.root !== root) Object.assign(l, { root, revs: '', turbo: '', state: '', gear: '' });
    const revs = Math.min(1, c.revs * 0.94).toFixed(3);
    if (revs !== l.revs) root.style.setProperty('--revs', (l.revs = revs));
    const turbo = c.turbo.meter.toFixed(3);
    if (turbo !== l.turbo) root.style.setProperty('--turbo', (l.turbo = turbo));
    const state = c.turbo.on ? 'on' : c.turbo.dry ? 'dry' : c.turbo.meter >= 0.995 ? 'full' : 'filling';
    if (state !== l.state) root.dataset.turbo = l.state = state;
    const g = c.gear < 0 ? 'R' : String(c.gear + 1);
    if (gear && g !== l.gear) gear.textContent = l.gear = g;
  });
  return null;
}
