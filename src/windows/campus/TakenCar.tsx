/* TakenCar — a sports car you've taken out of the traffic: while you're in
   it (and after, until you take another) it's drawn whole, doors and
   steering wheel and all, just as the garage's are, where the rest of the
   traffic is drawn many at a time (sportsTraffic.ts). It leaves rubber on
   the road and sparks off its tyres in a drift like your own ride. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { atWheel, buildSportsCar, driveRig, settleCar } from './sportsCarRig';
import { jack } from './carjack';
import { yourself } from './yourself';
import { CAR_TYPES, LOUD_PAINTS, sportsBody, type Car } from './trafficSim';
import { crumpleRig, uncrumple } from './crumple';
import { Particles } from './particles';
import { SkidMarks } from './skids';
import { RideTrail } from './Ride';
import { sim } from './sim';
import type { PlayerState } from './runner';
import type { Lighting } from './graphics';
import type { VehicleRig } from './vehicle';

/** Seconds after the campus opens at which a car's drawn once, too small to
    see, so the graphics card has it ready before you ever take one */
const WARM = 4;

export function TakenCar({ player, seat, light, modern }: { player: React.RefObject<PlayerState>; seat: React.RefObject<THREE.Object3D | null>; light: React.RefObject<Lighting>; modern: boolean }) {
  const group = useMemo(() => new THREE.Group(), []);
  const now = useRef<{ car: Car | null; rig: VehicleRig | null; age: number }>({ car: null, rig: null, age: 0 });
  const sparks = useMemo(() => new Particles(260, 0.09, 13), []);
  const skids = useMemo(() => new SkidMarks({ count: 1000 }), []);
  const trail = useMemo(() => new RideTrail(sparks, skids, null), [sparks, skids]);
  useEffect(
    () => () => {
      now.current.rig?.dispose();
      now.current = { car: null, rig: null, age: 0 };
      sparks.dispose();
      skids.dispose();
    },
    [sparks, skids],
  );

  useFrame((state, delta) => {
    const s = player.current;
    if (!s) return;
    const n = now.current;
    const dt = Math.min(delta, 0.05);
    const was = n.age;
    n.age += dt;
    skids.tick(n.age);
    sparks.update(dt);
    const car = jack.car ?? jack.left?.car ?? null;
    const id = car ? sportsBody(car.type) : null;
    if (car !== n.car) {
      n.car = car;
      if (n.rig) {
        uncrumple(n.rig);
        group.remove(n.rig.root);
        n.rig.dispose();
        n.rig = null;
      }
      if (car && id) {
        n.rig = buildSportsCar(id, 'standard', { colour: LOUD_PAINTS[car.paint % LOUD_PAINTS.length], metalness: 0.3, roughness: 0.3 });
        group.add(n.rig.root);
      }
    }
    if (!n.rig) {
      if (was < WARM && n.age >= WARM && !car) {
        n.rig = buildSportsCar('razorbill', 'standard', { colour: '#ffffff', metalness: 0.3, roughness: 0.3 });
        n.rig.root.scale.setScalar(1e-4);
        state.camera.getWorldDirection(n.rig.root.position).multiplyScalar(2).add(state.camera.position);
        n.rig.root.traverse((o) => (o.frustumCulled = false));
        group.add(n.rig.root);
        // (gone the next frame: no car goes with it)
        n.car = {} as Car;
      }
      return;
    }
    if (!car || !id) return;
    const driving = car === jack.car;
    const r = driving ? s.ride : jack.left!.ride;
    const spec = driving ? jack.spec! : jack.left!.spec;
    if (driving) {
      seat.current = n.rig.seat;
      atWheel.rig = n.rig;
      yourself.ride = n.rig;
    }
    if (sim.paused) return;
    driveRig(n.rig, r, spec, dt);
    crumpleRig(n.rig, car.harm, CAR_TYPES[car.type].len / 2, CAR_TYPES[car.type].wid / 2);
    settleCar(n.rig, r, s, driving, modern ? (light.current?.night ?? 0) : 0, driving, dt);
    trail.emit(n.rig, r, id, dt, modern ? 1 : 0.4, driving);
  }, -1);

  return (
    <>
      <primitive object={group} />
      <primitive object={sparks.points} />
      <primitive object={skids.mesh} />
    </>
  );
}
