/* Ride — the motorcycle (or scooter, or kart) in the scene: put where its
   physics says, turned, pitched and banked, wheels rolling and the front
   steering (against the turn, in a drift), the brake light on when you
   brake, sparks off the back tyres in a drift in the colour of the
   mini-turbo it's charged, flames from the exhaust in a boost, and black
   rubber left on the ground behind a hard stop or a drift (and, in snow,
   tracks pressed wherever it rolls). */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { buildVehicle, specFor, type Garage, type Spec, type VehicleRig } from './vehicle';
import { along, popScale, type Boarding, type RideState } from './drive';
import { Particles } from './particles';
import { SkidMarks } from './skids';
import { onSnow, SNOW_MARK } from './snowy';
import type { PlayerState } from './runner';
import { sim } from './sim';
import { jack } from './carjack';
import { yourself } from './yourself';
import { skateYaw } from './skate';
import { bodyTurn, deckPose, newDeck } from './skatePose';
import { EDGES } from './skatepark';
import { topple } from './toppleGame';
import { rideShown } from './keepOff';
import { crumpleRig, uncrumple } from './crumple';
import { CAR_SIZE } from './sportsCars';
import { atWheel, lock, settleCar } from './sportsCarRig';
import { settleCraft } from './craftRig';
import type { Lighting } from './graphics';

/** How wide each body's back tyres lay rubber (metres) */
const TYRE = { jetski: 0, foil: 0, surf: 0, canoe: 0, sport: 0.15, scooter: 0.11, kart: 0.2, skate: 0.05, buggy: 0.07, car: 0.22, bessemer: 0.32, tanuki: 0.3, razorbill: 0.32, peregrine: 0.34 } as const;



/** Spark colours for each mini-turbo: none yet, blue, orange, purple */
const TIER = ['#ffe6b0', '#3fa9ff', '#ff8a1f', '#c74bff'].map((c) => new THREE.Color(c));

export function Ride({
  player,
  garage,
  seat,
  modern,
  light,
}: {
  player: React.RefObject<PlayerState>;
  garage: Garage;
  seat: React.RefObject<THREE.Object3D | null>;
  modern: boolean;
  light: React.RefObject<Lighting>;
}) {
  const rig = useMemo(() => buildVehicle(garage), [garage]);
  const spec = useMemo(() => specFor(garage), [garage]);
  useEffect(
    () => () => {
      uncrumple(rig);
      rig.dispose();
    },
    [rig],
  );
  const sparks = useMemo(() => new Particles(320, 0.09, 13), []);
  useEffect(() => () => sparks.dispose(), [sparks]);
  const skids = useMemo(() => new SkidMarks(), []);
  useEffect(() => () => skids.dispose(), [skids]);
  // and the tracks pressed into snow, wherever it rolls
  const tracks = useMemo(() => new SkidMarks({ colour: SNOW_MARK, lit: true, count: 4000 }), []);
  useEffect(() => () => tracks.dispose(), [tracks]);
  const trail = useMemo(() => new RideTrail(sparks, skids, tracks), [sparks, skids, tracks]);
  const clock = useRef(0);
  const deckY = useMemo(() => rig.deck?.position.y ?? 0, [rig]);
  const popped = useRef<Boarding | null>(null);
  const deckAt = useRef(newDeck());
  const shift = useRef(new THREE.Vector3());

  useFrame((_, delta) => {
    const s = player.current;
    if (!s) return;
    // (while you drive a car you took, the ride waits where you left it)
    const r = jack.bike ?? s.ride;
    const dt = Math.min(delta, 0.05);
    seat.current = rig.seat;
    // (a sports car's flames and smoke: CarFx.tsx)
    atWheel.rig = s.mode === 'ride' && rig.car ? rig : null;
    // (and for everyone else's page: yourself.ts)
    rig.root.userData.body = garage.body;
    yourself.ride = s.mode === 'ride' && !jack.bike ? rig : null;
    // (parked by the track, it would stand between the sprint and its camera;
    // left on a court or a pitch, it isn't stood in the middle of the game)
    rig.root.visible = !r.gone && rideShown(topple.on, s.mode !== 'ride' || !!jack.bike, r.x, r.z);
    if (rig.car) crumpleRig(rig, r.harm, CAR_SIZE[rig.car.body].len / 2, CAR_SIZE[rig.car.body].wid / 2);
    if (sim.paused) return;

    rig.root.position.set(r.x, r.y, r.z);
    // called up under you as you get on: it pops into being, in a ring of sparks
    const b = s.mode === 'ride' && !jack.bike && s.boarding?.spawned ? s.boarding : null;
    rig.root.scale.setScalar(b ? Math.max(0.001, popScale(b.t)) : 1);
    if (b && popped.current !== b) {
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const v = 2.2 + Math.random() * 1.6;
        sparks.emit(r.x, r.y + 0.25, r.z, Math.sin(a) * v, 0.6 + Math.random() * 1.8, Math.cos(a) * v, TIER[0], modern ? 5 : 2, 0.22 + Math.random() * 0.2);
      }
    }
    popped.current = b;
    rig.root.rotation.set(-r.pitch, r.heading + r.slide + Math.PI + r.skate.spin, -r.lean, 'YXZ');
    if (rig.deck) {
      // (its own way round: up walls, and upside down for all it knows)
      bodyTurn(r, rig.root.quaternion, shift.current);
      rig.root.position.add(shift.current);
      // a skateboard: whoever's on it stands side-on (less so, pushing),
      // and it flips and turns under their feet
      rig.seat.rotation.y = skateYaw(r.skate);
      const d = deckPose(r.skate, deckAt.current);
      rig.deck.rotation.set(-d.pitch, d.yaw, d.roll);
      rig.deck.position.set(d.x, deckY + d.y, d.z);
      // (along an edge, sparks off the trucks: steel on steel, or a scrape of dust off a ledge)
      const rail = r.skate.board?.rail;
      if (rail && s.mode === 'ride' && EDGES[rail.edge].kind !== 'ledge') {
        const way = along(r.heading);
        const up = 0.6 + Math.random() * 1.6;
        for (let i = 0; i < 2; i++) {
          const j = () => (Math.random() - 0.5) * 1.4;
          const at = rail.style === 'slide' ? 0 : i ? 0.2 : -0.2;
          sparks.emit(r.x + way.x * at, r.y + 0.01, r.z + way.z * at, -way.x * r.speed * 0.25 + j(), up, -way.z * r.speed * 0.25 + j(), TIER[2], modern ? 5 : 2, 0.12 + Math.random() * 0.2);
        }
      }
      const g = r.skate.grind;
      if (g && s.mode === 'ride') {
        const nx = -Math.cos(r.heading) * g.side;
        const nz = Math.sin(r.heading) * g.side;
        const back = along(r.heading);
        for (let i = 0; i < 3; i++) {
          const j = () => Math.random() - 0.5;
          const at = (i - 1) * 0.2;
          sparks.emit(r.x + nx * 0.13 + back.x * at, r.y + 0.06, r.z + nz * 0.13 + back.z * at, -back.x * r.speed * 0.3 - nx * 1.5 + j(), 0.8 + Math.random() * 2, -back.z * r.speed * 0.3 - nz * 1.5 + j(), TIER[2], modern ? 6 : 2, 0.14 + Math.random() * 0.2);
        }
      }
    }
    // in a drift the front points back along the way you're going
    const angle = r.drift ? -r.drift * spec.steerAngle * 0.65 + r.steer * 0.12 : r.steer * spec.steerAngle * (rig.car ? lock(r.speed) : 1);
    for (const g of rig.steer) g.rotation.y += (angle - g.rotation.y) * Math.min(1, dt * 14);
    if (rig.steeringWheel) rig.steeringWheel.rotation.y = rig.steer[0].rotation.y * 2.6;
    for (const w of rig.wheels) w.group.rotation.x = r.rolled / w.r;
    rig.tail.emissiveIntensity = r.braking ? 7 : 1.4;
    if (rig.craft) settleCraft(rig, r);
    if (rig.car) settleCar(rig, r, s, s.mode === 'ride' && !jack.bike, modern ? (light.current?.night ?? 0) : 0, s.mode === 'ride' || s.showroom, dt);

    clock.current += dt;
    skids.tick(clock.current);
    tracks.tick(clock.current);
    trail.emit(rig, r, garage.body, dt, modern ? 1 : 0.4, s.mode === 'ride' && !jack.bike);
    sparks.update(dt);
  }, -1);

  return (
    <>
      <primitive object={rig.root} />
      <primitive object={sparks.points} />
      <primitive object={skids.mesh} />
      <primitive object={tracks.mesh} />
    </>
  );
}

/**
 * What a ride leaves behind it: rubber on the ground (or tracks in snow)
 * from its back tyres, sparks off them in a drift in the colour of the
 * mini-turbo charged, and flames from the exhaust in a boost. The sparks
 * and marks can be shared by several rides (the derby's karts): each
 * trail's tyres are numbered from `tyreBase`. Whoever owns them ticks
 * them (`skids.tick`, `sparks.update`) once a frame.
 */
export class RideTrail {
  private owed = 0;
  private readonly at = new THREE.Vector3();
  readonly sparks: Particles;
  readonly skids: SkidMarks;
  readonly tracks: SkidMarks | null;
  private readonly tyreBase: number;

  constructor(sparks: Particles, skids: SkidMarks, tracks: SkidMarks | null, tyreBase = 0) {
    this.sparks = sparks;
    this.skids = skids;
    this.tracks = tracks;
    this.tyreBase = tyreBase;
  }

  /** One frame: `glow` scales how bright the sparks are; `riding` is
      false for a ride left standing (it lays no rubber) */
  emit(rig: Pick<VehicleRig, 'root' | 'rear' | 'exhaust'>, r: RideState, body: Spec['body'], dt: number, glow: number, riding: boolean) {
    const { at, sparks, skids, tracks } = this;
    // rubber: a hard stop from speed, or any drift, on the ground; in snow,
    // a track pressed by every turn of the wheels instead
    const v = Math.abs(r.speed);
    const snowy = !!tracks && !r.airborne && v > 0.3 && onSnow(r.x, r.z, r.y);
    const dark = r.airborne || !riding || snowy ? 0 : r.drift ? 0.34 + 0.08 * r.tier : r.braking && v > 4 && (body !== 'skate' || Math.abs(r.skate.slide) > 0.3) ? 0.55 * Math.min(1, (v - 3) / 7) : r.car ? 0.6 * Math.max(r.car.spin, Math.min(1, Math.abs(r.slide) * 4 - 0.2)) : 0;
    const press = snowy ? (r.drift ? 0.75 : 0.55) : 0;
    if (dark > 0 || press > 0) rig.root.updateMatrixWorld(true);
    const ahead = along(r.heading + r.slide);
    rig.rear.forEach((p, k) => {
      if (dark > 0 || press > 0) p.getWorldPosition(at);
      skids.tyre(this.tyreBase + k, at.x, at.y - 0.01, at.z, ahead.x, ahead.z, TYRE[body], dark);
      tracks?.tyre(this.tyreBase + k, at.x, at.y - 0.01, at.z, ahead.x, ahead.z, TYRE[body] * 1.4, press);
    });

    // sparks and flames
    const drifting = r.drift !== 0 && !r.airborne;
    // (nothing comes out of the back of a skateboard)
    const boosting = r.boost > 0 && body !== 'skate';
    if (drifting || boosting) {
      rig.root.updateMatrixWorld(true);
      const fwd = along(r.heading);
      this.owed += dt * (drifting ? (r.tier ? 110 : 40) : 0);
      while (this.owed >= 1) {
        this.owed -= 1;
        const p = rig.rear[(Math.random() * rig.rear.length) | 0];
        p.getWorldPosition(at);
        const out = (1.4 + Math.random() * 2.2) * r.drift;
        const lag = r.speed * 0.25 + Math.random() * 2;
        // thrown back, out from the turn (to the right in a left drift), and up
        sparks.emit(
          at.x,
          at.y + 0.02,
          at.z,
          -fwd.x * lag - fwd.z * out + (Math.random() - 0.5),
          1.2 + Math.random() * 2.6,
          -fwd.z * lag + fwd.x * out + (Math.random() - 0.5),
          TIER[r.tier],
          (r.tier ? 6 : 2) * glow,
          0.16 + Math.random() * 0.22,
        );
      }
      if (boosting) {
        for (const e of rig.exhaust) {
          e.getWorldPosition(at);
          for (let i = 0; i < 3; i++) {
            const j = () => (Math.random() - 0.5) * 0.8;
            sparks.emit(at.x, at.y, at.z, -fwd.x * 5 + j(), 0.4 + j(), -fwd.z * 5 + j(), TIER[r.boostTier] ?? TIER[2], 7 * glow, 0.1 + Math.random() * 0.12);
          }
        }
      }
    }
  }
}
