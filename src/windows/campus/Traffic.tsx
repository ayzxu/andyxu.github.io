/* Traffic — draws the cars (trafficSim.ts drives them): one instanced mesh per
   part, filled each frame with just the cars in view. Each sort of car is one
   shape (bayProps.ts, the ones parked in San Francisco), on wheels whose rims
   roll and whose front pair steers; the same shape cut up fine is what it is
   once it's been in a crash (crumple.ts), and that one charred, burnt out.
   The body sits on its springs: it dips under braking and leans out of a
   turn. Head- and tail-lights glow after dark (and throw a pool of light on
   the road ahead), tail-lights brighten under braking, indicators blink
   before a turn, and a knocked car flashes its hazards. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { bendAt, bendable, bending, bends, bent, bentShadow, cutFine, type Bent } from './crumple';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { network, spotAround } from './routes';
import { BUS, CAR_TYPES, PAINTS, SPORTS, TOO_FAST, cars, driveCars, newCar, placeCar, recycleCar, type Hazard } from './trafficSim';
import { SportsFleet, makeAhead } from './sportsTraffic';
import { onCourse, trial } from './trialState';
import { hazardsFromPeople } from './crowdSim';
import type { PlayerState } from './runner';
import type { Lighting } from './graphics';
import { sim, stepOf } from './sim';
import { jack, syncJack } from './carjack';
import { bringToTown, cityCars, cityExtra, stepCityCars } from './cityTraffic';
import { SignalLamps } from './citySignals';
import { photo } from './photo';
import { PAINTED, drivenCars } from './bayProps';
import { groundAt } from './world';

/** Cars this far away aren't drawn; this far, they're brought back nearer */
const DRAW = 520;
const RECYCLE = 760;
/** A car you took and left is given back to the traffic once it's out of
    sight and this far off */
const ABANDONED = 60;
/** A city has this many times as many cars about as the campus */
const IN_TOWN = 2.1;
/** Headlight pools are drawn on the road this close */
const BEAMS = 160;

/** Give a geometry one flat vertex colour */
function tint(g: THREE.BufferGeometry, k: number): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(k), 3));
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  parts.forEach((p) => p.dispose());
  return g;
}

/** A pair of lamps at one end of a unit car (scaled by the car's size) */
function lampPair(front: boolean): THREE.BufferGeometry {
  return merge([-0.34, 0.34].map((x) => new THREE.BoxGeometry(0.14, 0.11, 0.012).translate(x, 0, front ? 0.502 : -0.502)));
}

/** A side's indicators (+x is the car's left), front and back corners */
function indicators(side: 1 | -1): THREE.BufferGeometry {
  return merge([0.503, -0.503].map((z) => new THREE.BoxGeometry(0.06, 0.07, 0.012).translate(side * 0.44, 0, z)));
}

/** A wheel's rim and hub, on the outside face of a unit tyre (radius 1,
    axle along x, 1 wide): five spokes over a dark disc */
function rimGeometry(): THREE.BufferGeometry {
  const parts = [
    tint(new THREE.CylinderGeometry(0.66, 0.66, 0.04, 20).rotateZ(Math.PI / 2).translate(0.51, 0, 0), 0.22),
    tint(new THREE.TorusGeometry(0.66, 0.05, 6, 24).rotateY(Math.PI / 2).translate(0.53, 0, 0), 0.85),
    tint(new THREE.CylinderGeometry(0.16, 0.18, 0.08, 10).rotateZ(Math.PI / 2).translate(0.55, 0, 0), 0.95),
  ];
  for (let k = 0; k < 5; k++) parts.push(tint(new THREE.BoxGeometry(0.04, 0.58, 0.13).translate(0.54, 0.33, 0).rotateX((k / 5) * Math.PI * 2), 0.8));
  return merge(parts);
}

/** The pool a headlight pair throws on the road: bright near, fading ahead and out */
function beamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 64; x++) {
      const ahead = 1 - y / 127; // 1 at the car
      const across = Math.abs(x - 31.5) / 31.5;
      const spread = 0.35 + 0.65 * (1 - ahead);
      const a = Math.max(0, 1 - across / spread) ** 1.5 * Math.min(1, (1 - ahead) * 6) * ahead ** 0.8;
      const i = (y * 64 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** What a car that drives itself has on its roof: a turret with a dark band round it that sees every way */
function domeGeometry(): THREE.BufferGeometry {
  return merge([tint(new THREE.CylinderGeometry(0.3, 0.42, 0.1, 16).translate(0, 0.03, 0), 0.92), tint(new THREE.CylinderGeometry(0.19, 0.21, 0.16, 16).translate(0, 0.15, 0), 0.08), tint(new THREE.CylinderGeometry(0.12, 0.2, 0.06, 16).translate(0, 0.26, 0), 0.92)]);
}

/** Keep a city's streets as busy as they should be round (x, z): bringing the ones that have gone too far back where nobody's looking, and more if there aren't enough */
function fillTown(x: number, z: number, max: number, unseen: (x: number, z: number) => boolean) {
  let here = 0;
  for (const c of cars) if (c.town && !c.town.lost && c.far <= cityCars.reach) here++;
  const short = here < cityCars.want * 0.7;
  let budget = cityCars.arriving ? 8 : short ? 3 : 1;
  let misses = budget;
  for (const c of cars) {
    if (budget <= 0 || misses <= 0) break;
    if (c.driven || c.held || c === jack.left?.car) continue;
    const gone = c.town ? c.far > cityCars.reach || (c.town.lost && unseen(c.x, c.z)) || !Number.isFinite(c.x) : c.far > RECYCLE;
    const left = c.parked && c.far > ABANDONED && unseen(c.x, c.z);
    if (!(gone || left)) continue;
    if (c.extra) {
      cars.splice(cars.indexOf(c), 1);
      break;
    }
    if (here >= cityCars.want) continue;
    if (bringToTown(c, x, z, short, unseen)) {
      here++;
      budget--;
    } else misses--;
  }
  while (here < cityCars.want && cars.length < max && budget > 0 && misses > 0) {
    const c = cityExtra();
    if (bringToTown(c, x, z, short, unseen)) {
      cars.push(c);
      here++;
      budget--;
    } else misses--;
  }
}

/** The most cars with dents in drawn at once, of each sort; and burnt out */
const DENTED = 16;
const LAMPS = ['head', 'tail', 'left', 'right'] as const;
const WHOLE = ['sedan', 'hatch', 'suv', 'van', 'bus'] as const;

type Props = { player: React.RefObject<PlayerState>; light: React.RefObject<Lighting>; count: number; modern: boolean };

export function Traffic({ player, light, count, modern }: Props) {
  const { camera } = useThree();
  const max = Math.round(count * IN_TOWN);
  const parts = useMemo(() => {
    const count = max;
    const beamMap = beamTexture();
    const painted = (shader: { vertexShader: string }) => {
      shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', PAINTED);
    };
    // the paint, on a car as it was made; and on one that's bent
    const gloss = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.35, envMapIntensity: 0.95 });
    const dented = bending(gloss());
    dented.onBeforeCompile = (shader) => {
      bends(shader);
      painted(shader);
    };
    dented.customProgramCacheKey = () => 'campus-dented';
    const mats = {
      gloss: gloss(),
      dented,
      // (and burnt out: nothing shines, glass and lamps and all)
      burnt: bending(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.1, envMapIntensity: 0.4 })),
      rubber: new THREE.MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.9 }),
      rim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.85, envMapIntensity: 1 }),
      lamp: bending(new THREE.MeshBasicMaterial({ color: '#ffffff' })),
      shadow: bentShadow(),
      livery: bending(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.2, envMapIntensity: 0.8 })),
      glow: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      beam: new THREE.MeshBasicMaterial({
        map: beamMap,
        color: '#fff1d6',
        transparent: true,
        opacity: 0,
        // (where two cars' pools meet it's no brighter than either: a queue of them would add up to a searchlight)
        premultipliedAlpha: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    };
    const driven = drivenCars(CAR_TYPES.slice(0, SPORTS).map((t) => ({ len: t.len, wid: t.wid, high: t.clear + t.bodyH + t.cabinH })));
    mats.gloss.onBeforeCompile = painted;
    const geos = {
      tyre: new THREE.CylinderGeometry(1, 1, 1, 16).rotateZ(Math.PI / 2),
      rim: rimGeometry(),
      head: lampPair(true),
      tail: lampPair(false),
      left: indicators(1),
      right: indicators(-1),
      beam: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5),
      plain: tint(new THREE.BoxGeometry(1, 1, 1), 1),
      dome: domeGeometry(),
      stripe: cutFine(tint(new THREE.BoxGeometry(1, 1, 1), 1), 1 / 40, 0),
    };
    const make = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, shadow: boolean, coloured: boolean) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.frustumCulled = false;
      m.castShadow = shadow;
      m.receiveShadow = shadow;
      m.count = 0;
      // instance colours: paint for the body and roof, brightness for lamps
      if (coloured) for (let i = 0; i < n; i++) m.setColorAt(i, new THREE.Color(1, 1, 1));
      return m;
    };
    const meshes = {
      tyres: make(geos.tyre, mats.rubber, count * 4, false, false),
      rims: make(geos.rim, mats.rim, count * 4, false, false),
      head: make(geos.head, mats.lamp, count, false, true),
      tail: make(geos.tail, mats.lamp, count, false, true),
      left: make(geos.left, mats.lamp, count, false, true),
      right: make(geos.right, mats.lamp, count, false, true),
      beams: make(geos.beam, mats.beam, count, false, true),
      // what some of them do for a living: a bus's stripe, a cab's sign, the eyes on the roof of one that drives itself
      stripes: make(geos.stripe, mats.livery, count * 2, false, true),
      signs: make(geos.plain, mats.glow, count, false, true),
      domes: make(geos.dome, mats.livery, count, true, true),
    };
    for (const m of [meshes.head, meshes.tail, meshes.left, meshes.right, meshes.beams, meshes.signs]) m.userData.noAO = true;
    // (after a city's street lamps have lit the road, which brightens whatever's there many times over: bayLamps.ts)
    meshes.beams.renderOrder = 3;
    // each sort of car as it was made; and, a few at a time, bent, and burnt out (both cut up fine, to show it)
    const bodies = driven.map((d) => {
      const [bentShape, burntShape] = [cutFine(d.shape, d.fine), cutFine(d.shape, d.fine)];
      return {
        whole: make(d.shape, mats.gloss, count, true, true),
        dent: make(bentShape, mats.dented, DENTED, true, true),
        burnt: make(burntShape, mats.burnt, DENTED, true, true),
        bends: { dent: bendable(bentShape, DENTED), burnt: bendable(burntShape, DENTED) },
      };
    });
    for (const b of bodies) b.dent.customDepthMaterial = b.burnt.customDepthMaterial = mats.shadow;
    // what's been in a crash is bent (crumple.ts): each says how much
    const creases = Object.fromEntries(([...LAMPS, 'stripes'] as const).map((k) => [k, bendable(meshes[k].geometry, meshes[k].instanceMatrix.count)])) as Record<(typeof LAMPS)[number] | 'stripes', Bent>;
    return { mats, geos, meshes, bodies, bends: creases, beamMap, driven };
  }, [max]);
  useEffect(
    () => () => {
      for (const g of Object.values(parts.geos)) g.dispose();
      for (const b of parts.bodies) for (const m of [b.whole, b.dent, b.burnt]) m.geometry.dispose();
      for (const m of Object.values(parts.mats)) m.dispose();
      parts.beamMap.dispose();
    },
    [parts],
  );

  const about = useRef<THREE.Group>(null);
  const signals = useMemo(() => new SignalLamps(), []);
  useEffect(() => () => signals.dispose(), [signals]);

  // the sports cars among them, drawn their own way
  const fleet = useMemo(() => new SportsFleet(), []);
  useEffect(() => {
    const stop = makeAhead(fleet);
    return () => {
      stop();
      fleet.dispose();
    };
  }, [fleet]);

  const paints = useMemo(
    () => ({
      list: PAINTS.map((c) => new THREE.Color(c)),
      bus: new THREE.Color('#f2f1ec'),
      cab: new THREE.Color('#f0b310'),
      robot: new THREE.Color('#f3f4f4'),
      muni: new THREE.Color('#b8232c'),
      amber: new THREE.Color(3, 1.35, 0.15),
      amberOff: new THREE.Color(0.32, 0.16, 0.04),
    }),
    [],
  );

  /* put the cars on the roads around where you start */
  const placed = useRef(false);
  useEffect(() => {
    const s = player.current;
    if (!s) return;
    const net = network(true);
    // (a car you're driving stays yours when the traffic starts over)
    const yours = jack.car;
    cars.length = 0;
    if (yours) cars.push(yours);
    for (let i = cars.length; i < count; i++) {
      const c = newCar();
      const spot = spotAround(net, s.x, s.z, 30, 650, (q) => !cars.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 16));
      if (!spot) continue;
      placeCar(c, net, spot.route, spot.d);
      cars.push(c);
    }
    placed.current = true;
    return () => {
      cars.length = 0;
    };
  }, [count, player]);

  const tmp = useMemo(
    () => ({
      base: new THREE.Matrix4(),
      body: new THREE.Matrix4(),
      part: new THREE.Matrix4(),
      wheel: new THREE.Matrix4(),
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      e: new THREE.Euler(0, 0, 0, 'YXZ'),
      v: new THREE.Vector3(),
      s: new THREE.Vector3(),
      one: new THREE.Vector3(1, 1, 1),
      c: new THREE.Color(),
      frustum: new THREE.Frustum(),
      pv: new THREE.Matrix4(),
      sphere: new THREE.Sphere(),
      fwd: new THREE.Vector3(),
      blockers: [] as Hazard[],
      burnt: new THREE.Color('#17130f'),
      origin: { x: 0, z: 0 },
      many: WHOLE.map(() => [0, 0, 0]),
    }),
    [],
  );

  useFrame((_, delta) => {
    const s = player.current;
    if (!s || !placed.current) return;
    const dt = stepOf(delta);
    const px = s.mode === 'ride' ? s.ride.x : s.x;
    const pz = s.mode === 'ride' ? s.ride.z : s.z;

    /* drive: stopping for the player and for people in the road (not while
       the world's stopped for a photo) */
    if (dt > 0) {
      const blockers = tmp.blockers;
      blockers.length = 0;
      const fast = s.mode === 'ride' && s.ride.speed > TOO_FAST ? s.ride.speed : 0;
      if (fast) blockers.push({ x: px, z: pz, you: true, vx: -Math.sin(s.ride.heading) * fast, vz: -Math.cos(s.ride.heading) * fast });
      else if (s.mode !== 'fly') blockers.push({ x: px, z: pz, you: true });
      // and the ride, if it's been left in the road
      if (s.mode !== 'ride') {
        if (!s.ride.gone) blockers.push({ x: s.ride.x, z: s.ride.z });
      }
      // (or parked while you drive a car you took)
      else if (jack.bike && !jack.bike.gone) blockers.push({ x: jack.bike.x, z: jack.bike.z });
      hazardsFromPeople(blockers);
      // (a photo's taken from wherever the camera is: that's who has to see them)
      const [ex, ez, high] = photo.on ? [photo.x, photo.z, photo.y - groundAt(photo.x, photo.z)] : [px, pz, s.y - groundAt(px, pz)];
      for (const c of cars) c.far = Math.hypot(c.x - ex, c.z - ez);
      stepCityCars(dt, ex, ez, photo.on ? 0 : s.mode === 'ride' ? s.ride.speed : Math.hypot(s.vx, s.vz), Math.max(0, high), (light.current?.night ?? 0) > 0.5, max);
      // the car you're driving (and the one you left) go where their rides are
      syncJack(s, dt);
      driveCars(dt, blockers);

      /* bring far-off cars back nearer, out of sight */
      camera.getWorldDirection(tmp.fwd);
      // in a buggy race the course's roads are closed: cars on it go elsewhere
      const racing = trial.phase !== 'off';
      const unseen = (x: number, z: number) => {
        const dx = x - camera.position.x;
        const dz = z - camera.position.z;
        return (dx * tmp.fwd.x + dz * tmp.fwd.z < 0 || Math.hypot(dx, dz) > 420) && !(racing && onCourse(x, z));
      };
      if (cityCars.here) fillTown(ex, ez, max, unseen);
      else if (s.mode !== 'fly') {
        // (home again: as many as belong here)
        if (cars.length > count) for (let k = cars.length - 1; k >= 0 && cars.length > count; k--) if (cars[k].town && !cars[k].driven && !cars[k].parked && cars[k].far > RECYCLE) cars.splice(k, 1);
        if (cars.length < count) cars.push(Object.assign(cityExtra(), { far: Infinity }));
        // a few far-off cars a frame; any on a closed road all at once, so
        // none is left parked in the buggy's way
        let budget = 2;
        // and a few tries that find no room (out past the campus there are
        // no roads in range, and every far car asked again every frame)
        let misses = 3;
        for (const c of cars) {
          if (c.driven) continue;
          const closed = racing && onCourse(c.x, c.z);
          // one you left, nobody at the wheel: back to the traffic once you're
          // well away and it's out of sight
          const left = c.parked && c.far > ABANDONED && unseen(c.x, c.z);
          if (!(closed || left || (budget > 0 && misses > 0 && !(c.far <= RECYCLE)))) continue;
          // (what's left of your own: that's the last of it)
          if (c.extra) {
            cars.splice(cars.indexOf(c), 1);
            break;
          }
          if (recycleCar(c, px, pz, unseen)) {
            if (!closed) budget--;
          } else if (!closed && !left) misses--;
        }
      }
    }

    /* draw the ones in view */
    tmp.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    tmp.frustum.setFromProjectionMatrix(tmp.pv);
    const M = parts.meshes;
    const night = modern ? (light.current?.night ?? 0) : 0;
    parts.mats.beam.opacity = night * 0.45;
    const blinkOn = sim.time % 0.75 < 0.4;
    const { amber, amberOff } = paints;
    const camX = camera.position.x;
    const camZ = camera.position.z;
    let n = 0;
    let nBeam = 0;
    let nStripe = 0;
    let nSign = 0;
    let nDome = 0;
    /** of each sort: whole, dented, burnt out */
    const many = tmp.many;
    for (const m of many) m.fill(0);
    // (placed from somewhere near you: far from the campus a graphics card can't tell places apart finely enough)
    const from = tmp.origin;
    const home = Math.abs(camX) < 4000 && Math.abs(camZ) < 4000;
    from.x = home ? 0 : Math.round(camX / 64) * 64;
    from.z = home ? 0 : Math.round(camZ / 64) * 64;
    about.current?.position.set(from.x, 0, from.z);
    signals.group.visible = cityCars.here;
    if (cityCars.here) signals.draw(camX, camZ, sim.time, from);
    const put = (mesh: THREE.InstancedMesh, i: number, frame: THREE.Matrix4, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
      tmp.part.makeScale(sx, sy, sz).setPosition(x, y, z);
      mesh.setMatrixAt(i, tmp.m.multiplyMatrices(frame, tmp.part));
    };
    fleet.begin();
    for (const c of cars) {
      const t = CAR_TYPES[c.type];
      const dist = Math.hypot(c.x - camX, c.z - camZ);
      if (!(dist <= DRAW)) continue;
      tmp.sphere.center.set(c.x, c.y + 1, c.z);
      tmp.sphere.radius = t.len / 2 + 1;
      if (!tmp.frustum.intersectsSphere(tmp.sphere)) continue;
      // the car on the road, and its body on its springs (turning about axle height)
      tmp.e.set(-c.pitch, c.yaw, 0, 'YXZ');
      tmp.q.setFromEuler(tmp.e);
      tmp.base.compose(tmp.v.set(c.x - from.x, c.y, c.z - from.z), tmp.q, tmp.one);
      tmp.e.set(c.dive, 0, c.lean, 'XYZ');
      tmp.part.makeRotationFromEuler(tmp.e);
      tmp.body.makeTranslation(0, t.wheelR, 0).multiply(tmp.part).multiply(tmp.m.makeTranslation(0, -t.wheelR, 0));
      tmp.body.premultiply(tmp.base);
      if (night > 0.05 && dist < BEAMS && !c.parked) {
        // (dipped, in town: there are street lamps)
        M.beams.setColorAt(nBeam, tmp.c.setScalar(c.town ? 0.5 : 1));
        put(M.beams, nBeam++, tmp.base, 0, 0.05, t.len / 2 - 0.3, t.wid * 2.3, 1, c.type >= SPORTS ? 22 : c.town ? 11 : 15);
      }
      if (c.type >= SPORTS) {
        // (yours, or the one you've just left, is drawn whole: TakenCar.tsx)
        if (c !== jack.car && c !== jack.left?.car) fleet.put(c, tmp.base, tmp.body, dist, night, blinkOn && (c.hazard > 0 || c.signal < 0), blinkOn && (c.hazard > 0 || c.signal > 0));
        continue;
      }

      const h = c.harm && c.harm.version > 0 ? c.harm : null;
      const dead = !!c.harm?.dead;
      const crush = h?.crush ?? null;
      const L = t.len / 2;
      const W = t.wid / 2;
      const B = parts.bends;
      const trade = c.town?.trade ?? null;
      const paint = dead ? tmp.burnt : c.type === BUS ? paints.bus : trade === 'taxi' ? paints.cab : trade === 'robot' ? paints.robot : paints.list[c.paint];
      // the same car whatever's happened to it: as it was made, or bent, or a burnt-out shell of itself
      const own = parts.driven[c.type];
      const body = parts.bodies[c.type];
      const tally = many[c.type];
      const state = dead && tally[2] < DENTED ? 2 : crush && !dead && tally[1] < DENTED ? 1 : 0;
      const mesh = state === 2 ? body.burnt : state === 1 ? body.dent : body.whole;
      const at = tally[state]++;
      mesh.setMatrixAt(at, tmp.body);
      mesh.setColorAt(at, paint);
      if (state) bendAt(state === 2 ? body.bends.burnt : body.bends.dent, at, crush, 0, 0, L, W);
      const cabinZ = -t.cabinBack;
      if (trade && !dead) {
        const top = t.clear + t.bodyH + t.cabinH;
        if (trade === 'muni') {
          for (const [y, h] of [[1.34, 0.2], [0.98, 0.07]]) {
            put(M.stripes, nStripe, tmp.body, 0, y, -0.1, 2.512, h, 11.71);
            bendAt(B.stripes, nStripe, crush, y, -0.1, L, W);
            M.stripes.setColorAt(nStripe++, paints.muni);
          }
        } else if (trade === 'taxi') {
          put(M.signs, nSign, tmp.body, 0, top + 0.1, cabinZ, 0.62, 0.15, 0.2);
          M.signs.setColorAt(nSign++, tmp.c.setRGB(0.85 + night * 1.3, 0.78 + night * 1.05, 0.5 + night * 0.4));
        } else {
          put(M.domes, nDome, tmp.body, 0, top, cabinZ + 0.1, 1, 1, 1);
          M.domes.setColorAt(nDome++, paints.robot);
        }
      }

      // wheels: rolling, the front pair steering; rims on the outside
      const spin = c.rolled / t.wheelR;
      for (let w = 0; w < 4; w++) {
        const side = w & 1 ? 1 : -1;
        const front = (w & 2) !== 0;
        tmp.e.set(0, front ? c.steer : 0, 0, 'YXZ');
        tmp.wheel.makeRotationFromEuler(tmp.e).setPosition(side * (t.wid / 2 - 0.13), t.wheelR, own.wheels[front ? 0 : 1]);
        tmp.wheel.premultiply(tmp.base);
        // the right-hand rims are the left-hand ones turned round, so roll them the other way
        tmp.e.set(side > 0 ? spin : -spin, side > 0 ? 0 : Math.PI, 0, 'YXZ');
        tmp.part.makeRotationFromEuler(tmp.e).scale(tmp.s.set(0.24, t.wheelR, t.wheelR));
        M.tyres.setMatrixAt(n * 4 + w, tmp.m.multiplyMatrices(tmp.wheel, tmp.part));
        M.rims.setMatrixAt(n * 4 + w, tmp.m);
      }

      const lampW = t.wid * own.lamps;
      for (const lamp of LAMPS) {
        const y = lamp === 'tail' ? own.tail : own.head;
        put(M[lamp], n, tmp.body, 0, y, 0, lampW, 1, t.len);
        bendAt(B[lamp], n, crush, y, 0, L, W);
      }
      // (a wreck has none, and one with nobody in it has them off)
      const head = dead ? 0.03 : 0.55 + (c.parked ? 0 : night * (c.town ? 1.7 : 3.5));
      M.head.setColorAt(n, tmp.c.setRGB(head, head * 0.96, head * 0.86));
      const tail = dead ? 0.03 : 0.5 + (c.parked ? 0 : night * 1.6 + (c.braking ? 2.2 : 0));
      M.tail.setColorAt(n, tmp.c.setRGB(tail, tail * 0.08, tail * 0.06));
      const hazard = c.hazard > 0;
      const off = dead ? tmp.burnt : amberOff;
      M.left.setColorAt(n, blinkOn && (hazard || c.signal < 0) ? amber : off);
      M.right.setColorAt(n, blinkOn && (hazard || c.signal > 0) ? amber : off);
      n++;
    }
    fleet.end();
    const done = (mesh: THREE.InstancedMesh, k: number) => {
      mesh.count = k;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    for (const mesh of [M.head, M.tail, M.left, M.right]) done(mesh, n);
    parts.bodies.forEach((b, i) =>
      [b.whole, b.dent, b.burnt].forEach((mesh, k) => {
        mesh.visible = many[i][k] > 0;
        if (mesh.visible) done(mesh, many[i][k]);
      }),
    );
    done(M.tyres, n * 4);
    done(M.rims, n * 4);
    done(M.beams, nBeam);
    done(M.stripes, nStripe);
    done(M.signs, nSign);
    done(M.domes, nDome);
    for (const mesh of [M.stripes, M.signs, M.domes]) mesh.visible = mesh.count > 0;
    for (const b of [...Object.values(parts.bends), ...parts.bodies.flatMap((q) => [q.bends.dent, q.bends.burnt])]) bent(b);
    M.beams.visible = nBeam > 0;
  });

  return (
    <group ref={about}>
      {[...Object.values(parts.meshes), ...parts.bodies.flatMap((b) => [b.whole, b.dent, b.burnt])].map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
      <primitive object={fleet.group} />
      <primitive object={signals.group} />
    </group>
  );
}
