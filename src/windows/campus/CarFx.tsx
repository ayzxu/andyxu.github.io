/* CarFx — the show a sports car puts on around you while you're driving
   one, your own or one you took: flames, smoke off the tyres, two lines of
   red light drawn on the air behind the tail lamps, sparks when it hits
   something, and streaks rushing by at speed (none of those with reduced
   motion, or with the field of view effect turned right down: `effects`).
   The shapes are carFlames.ts's; the numbers, carDrive.ts's. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Flames, Streaks, TyreSmoke } from './carFlames';
import { WingTrail } from './wingTrail';
import { Particles } from './particles';
import { atWheel } from './sportsCarRig';
import { CAR_SIZE, type CarBody } from './sportsCars';
import { rush } from './carCamera';
import { onSnow } from './snowy';
import { sim } from './sim';
import type { PlayerState } from './runner';
import type { Lighting } from './graphics';

type Show = {
  /** its flames: as the turbo blows, and as it pops */
  flame: string;
  long: number;
  wide: number;
  /** its tail lamps' outer ends: out from the middle, and up */
  lamp: [number, number];
};
const SHOW: Record<CarBody, Show> = {
  bessemer: { flame: '#ff7a1f', long: 0.5, wide: 0.075, lamp: [0.72, 0.74] },
  tanuki: { flame: '#4d7bff', long: 0.85, wide: 0.085, lamp: [0.7, 0.72] },
  razorbill: { flame: '#ff9a2e', long: 0.62, wide: 0.07, lamp: [0.78, 0.7] },
  peregrine: { flame: '#8d5bff', long: 0.72, wide: 0.075, lamp: [0.8, 0.68] },
};
const POP = new THREE.Color('#ff9440');
const SPARK = new THREE.Color('#ffc766');
/** The colours a drift's mini-turbo burns (as Ride.tsx's sparks) */
const TIER = ['#ff8a1f', '#3fa9ff', '#ff8a1f', '#c74bff'].map((c) => new THREE.Color(c));
/** Seconds a pop lasts */
const POP_LASTS = 0.13;

export function CarFx({ player, light, modern, effects, inside }: { player: React.RefObject<PlayerState>; light: React.RefObject<Lighting>; modern: boolean; effects: number; inside: boolean }) {
  const { gl } = useThree();
  const fx = useMemo(
    () => ({
      flames: new Flames(),
      smoke: new TyreSmoke(),
      streaks: new Streaks(),
      sparks: new Particles(140, 0.07, 12),
      trails: [0, 1].map(() => new WingTrail({ n: 90, step: 0.7, life: 0.75, colour: '#ff2414', peak: 1.5 })),
      colours: Object.fromEntries(Object.entries(SHOW).map(([k, v]) => [k, new THREE.Color(v.flame)])) as Record<CarBody, THREE.Color>,
      at: new THREE.Vector3(),
      m: new THREE.Matrix4(),
    }),
    [],
  );
  useEffect(
    () => () => {
      fx.flames.dispose();
      fx.smoke.dispose();
      fx.streaks.dispose();
      fx.sparks.dispose();
      for (const t of fx.trails) t.dispose();
    },
    [fx],
  );
  const now = useRef({ t: 0, pops: 0, pop: 9, owed: 0, bump: 0, glow: 0, rig: null as object | null });

  useFrame(({ camera }, delta) => {
    const s = player.current;
    const n = now.current;
    const { flames, smoke, streaks, sparks, trails, at } = fx;
    if (!s || sim.paused) return;
    const dt = Math.min(delta, 0.05);
    n.t += dt;
    const night = modern ? (light.current?.night ?? 0) : 0;
    const rig = s.mode === 'ride' ? atWheel.rig : null;
    const r = s.ride;
    const c = r.car;
    const going = !!rig && !!c && !!rig.car;
    flames.begin();
    if (going) {
      const id = rig.car!.body;
      const show = SHOW[id];
      const v = Math.abs(r.speed);
      const fwdX = -Math.sin(r.heading);
      const fwdZ = -Math.cos(r.heading);
      if (n.rig !== rig) {
        n.rig = rig;
        n.pops = c.pops;
        n.pop = 9;
      }
      rig.root.updateMatrixWorld(true);

      /* flames */
      if (c.pops !== n.pops) {
        n.pops = c.pops;
        n.pop = 0;
      }
      n.pop += dt;
      const pop = Math.max(0, 1 - n.pop / POP_LASTS);
      const blow = c.turbo.on ? c.turbo.spool : 0;
      const mini = r.boost > 0 ? 0.8 : 0;
      for (const [i, pipe] of rig.exhaust.entries()) {
        const flick = 0.8 + 0.2 * Math.sin(n.t * 71 + i * 2.1) + 0.14 * Math.sin(n.t * 127 + i * 4.7);
        const long = show.long * Math.max(blow * flick, mini * flick, pop * 0.85);
        const colour = mini > blow ? TIER[r.boostTier] ?? TIER[0] : blow > 0.05 ? fx.colours[id] : POP;
        if (long > 0.02) flames.put(pipe.matrixWorld, long, show.wide * (0.85 + 0.25 * Math.max(blow, pop)), colour, (modern ? 3.4 : 1.6) * Math.max(blow, mini, pop) * (0.85 + 0.15 * flick));
      }

      /* smoke: tyres spinning up, sliding, or locked */
      const slip = r.airborne ? 0 : Math.max(c.spin, r.drift ? 0.75 : 0, Math.min(1, Math.abs(r.slide) * 4 - 0.35), r.braking && v > 22 ? 0.35 : 0);
      if (slip > 0.12 && !onSnow(r.x, r.z, r.y)) {
        n.owed += dt * 46 * slip;
        while (n.owed >= 1) {
          n.owed -= 1;
          const tyre = rig.rear[(Math.random() * rig.rear.length) | 0];
          tyre.getWorldPosition(at);
          // (thrown up behind the tyre, and carried along a little with the car)
          const j = () => (Math.random() - 0.5) * 1.4;
          smoke.emit(n.t, at.x + j() * 0.12, at.y + 0.12, at.z + j() * 0.12, fwdX * (v * 0.3 - 2.5 * c.spin) + j(), 0.3 + Math.random() * 0.6, fwdZ * (v * 0.3 - 2.5 * c.spin) + j(), 0.9 + Math.random() * 0.9, 1.3 + Math.random() * 1.3, 0.2 + 0.2 * slip);
        }
      }

      /* a crash: sparks off the corner that hit */
      if (r.bump > n.bump + 0.3 && r.bump > 0.5) {
        const h = r.heading + r.slide;
        const nose = CAR_SIZE[id].len / 2;
        for (let i = 0; i < 30; i++) {
          const side = (Math.random() - 0.5) * 1.7;
          const x = r.x - Math.sin(h) * nose - Math.cos(h) * side;
          const z = r.z - Math.cos(h) * nose + Math.sin(h) * side;
          const a = Math.random() * Math.PI * 2;
          const w = 2 + Math.random() * 5;
          sparks.emit(x, r.y + 0.3 + Math.random() * 0.4, z, Math.sin(a) * w - Math.sin(h) * 2, 1 + Math.random() * 4, Math.cos(a) * w - Math.cos(h) * 2, SPARK, modern ? 6 : 2, 0.25 + Math.random() * 0.4);
        }
      }

      /* two lines of light off the tail lamps: when the turbo's on, or
         going fast in the dark */
      const want = Math.min(1, Math.max(blow, r.boost > 0 ? 0.7 : 0, THREE.MathUtils.smoothstep(v, 22, 45) * night));
      n.glow += (want - n.glow) * Math.min(1, dt * 8);
      const len = CAR_SIZE[id].len / 2;
      for (const [i, t] of trails.entries()) {
        at.set(show.lamp[0] * (i ? -1 : 1), show.lamp[1], -len + 0.05).applyMatrix4(rig.root.matrixWorld);
        t.push(at.x, at.y, at.z, n.glow, n.t);
      }
    } else {
      n.rig = null;
      n.glow = 0;
    }
    n.bump = r.bump;
    flames.end();
    for (const t of trails) t.update(camera.position, 0.085, n.t);
    smoke.frame(n.t, 0.86 - 0.7 * night, gl.domElement.height);
    sparks.update(dt);
    // (not from the driver's seat: they'd rush through the cabin)
    streaks.frame(camera, going && !inside ? rush(r, s.ride.car!) * Math.min(1, effects) : 0, Math.abs(r.speed), night, dt);
  });

  return (
    <>
      <primitive object={fx.flames.mesh} />
      <primitive object={fx.smoke.points} />
      <primitive object={fx.streaks.mesh} />
      <primitive object={fx.sparks.points} />
      {fx.trails.map((t, i) => (
        <primitive key={i} object={t.mesh} />
      ))}
    </>
  );
}
