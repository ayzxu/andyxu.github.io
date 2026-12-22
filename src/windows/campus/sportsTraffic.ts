/* sportsTraffic — the sports cars going by in the traffic (Traffic.tsx draws
   the ordinary ones): each model is a handful of instanced meshes, the paint
   and the lamps of each car on its instance. Close to, it's all there, with
   someone in a helmet at the wheel; from down the street, one mesh a tenth
   the size. Made the first time one comes near, since most of the time
   there's only one or two about.

   The one you're driving (or have just got out of) isn't drawn here: it's
   the whole car, doors and all (TakenCar.tsx). */

import * as THREE from 'three';
import { carMaterial, glassMaterial } from './carKit';
import { bendAt, bendable, bending, bent, bentShadow, type Bent } from './crumple';
import { wheelGeometry } from './carWheels';
import { roadCar } from './sportsCarModel';
import { CAR_BODIES, CAR_SIZE, type CarBody } from './sportsCars';
import { LAMP } from './sportsCarRig';
import { LOUD_PAINTS, sportsBody, type Car } from './trafficSim';

/** Metres off at which a car's drawn the plain way */
const NEAR = 48;
/** The most of one model drawn at once */
const MOST = 6;

type Model = {
  size: (typeof CAR_SIZE)[CarBody];
  near: THREE.InstancedMesh;
  glass: THREE.InstancedMesh;
  driver: THREE.InstancedMesh;
  far: THREE.InstancedMesh;
  wheels: [THREE.InstancedMesh, THREE.InstancedMesh];
  lamps: [THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute];
  /** how dented each is: near, far, its glass */
  bends: [Bent, Bent, Bent];
  /** the wheels' own say in it: only whether they're burnt */
  soot: [THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute];
  panes: number;
  n: number;
  crew: number;
  m: number;
};

const paints = LOUD_PAINTS.map((c) => new THREE.Color(c));
const BURNT = new THREE.Color('#100d0b');

export class SportsFleet {
  readonly group = new THREE.Group();
  private readonly models = new Map<CarBody, Model>();
  private readonly skin = carMaterial({ colour: '#ffffff', metalness: 0.3, roughness: 0.3 }, new THREE.Vector4());
  private readonly glass = bending(glassMaterial());
  private readonly shadow = bentShadow();
  private readonly wheel = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  private readonly e = new THREE.Euler();

  private model(id: CarBody): Model {
    let m = this.models.get(id);
    if (m) return m;
    const g = roadCar(id);
    const make = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, shadow = true) => {
      const o = new THREE.InstancedMesh(geo, mat, n);
      o.frustumCulled = false;
      o.castShadow = o.receiveShadow = shadow;
      o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      o.count = 0;
      o.visible = false;
      if (mat === this.skin) for (let i = 0; i < n; i++) o.setColorAt(i, paints[0]);
      this.group.add(o);
      return o;
    };
    // (lamps go on the geometry: a copy of it, sharing everything else)
    const lit = (geo: THREE.BufferGeometry, n: number) => {
      const own = new THREE.BufferGeometry();
      own.setIndex(geo.index);
      for (const [k, a] of Object.entries(geo.attributes)) own.setAttribute(k, a);
      const lamps = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
      own.setAttribute('lamps', lamps);
      return [own, lamps] as const;
    };
    const [near, nearLamps] = lit(g.near, MOST);
    const [far, farLamps] = lit(g.far, MOST);
    const pane = new THREE.BufferGeometry();
    pane.setIndex(g.glass.index);
    for (const [k, a] of Object.entries(g.glass.attributes)) pane.setAttribute(k, a);
    const bends: Model['bends'] = [bendable(near, MOST), bendable(far, MOST), bendable(pane, MOST)];
    const front = lit(wheelGeometry(id, 'standard', 0), MOST * 2);
    const back = lit(wheelGeometry(id, 'standard', 1), MOST * 2);
    m = {
      size: CAR_SIZE[id],
      near: make(near, this.skin, MOST),
      glass: make(pane, this.glass, MOST, false),
      driver: make(lit(g.driver, MOST)[0], this.skin, MOST),
      far: make(far, this.skin, MOST),
      wheels: [make(front[0], this.skin, MOST * 2), make(back[0], this.skin, MOST * 2)],
      soot: [front[1], back[1]],
      lamps: [nearLamps, farLamps],
      bends,
      panes: 0,
      n: 0,
      crew: 0,
      m: 0,
    };
    m.near.customDepthMaterial = m.far.customDepthMaterial = this.shadow;
    m.glass.renderOrder = 1;
    m.glass.userData.noAO = true;
    this.models.set(id, m);
    return m;
  }

  /** Have a model ready */
  warm(id: CarBody) {
    this.model(id);
  }

  begin() {
    for (const m of this.models.values()) m.n = m.crew = m.m = m.panes = 0;
  }

  /** A car in view: `base` puts it on the road, `body` its body on its springs */
  put(c: Car, base: THREE.Matrix4, body: THREE.Matrix4, dist: number, night: number, left: boolean, right: boolean) {
    const id = sportsBody(c.type)!;
    const m = this.model(id);
    const close = dist < NEAR;
    const i = close ? m.n : m.m;
    if (i >= MOST) return;
    const mesh = close ? m.near : m.far;
    mesh.setMatrixAt(i, body);
    const dead = !!c.harm?.dead;
    const crush = c.harm && c.harm.version > 0 ? c.harm.crush : null;
    mesh.setColorAt(i, dead ? BURNT : paints[c.paint % paints.length]);
    bendAt(m.bends[close ? 0 : 1], i, crush, 0, 0, m.size.len / 2, m.size.wid / 2);
    const on = c.parked ? 0 : 1;
    const head = dead ? -1 : on * (LAMP.head[0] + (LAMP.head[1] - LAMP.head[0]) * night);
    const tail = on * (LAMP.tail[0] + (LAMP.tail[1] - LAMP.tail[0]) * night + (c.braking ? LAMP.brake : 0));
    m.lamps[close ? 0 : 1].setXYZW(i, head, tail, left ? LAMP.flash : 0.1, right ? LAMP.flash : 0.1);
    if (!close) {
      m.m++;
      return;
    }
    m.n++;
    // (blown up, there's no glass left in it)
    if (!dead) {
      bendAt(m.bends[2], m.panes, crush, 0, 0, m.size.len / 2, m.size.wid / 2);
      m.glass.setMatrixAt(m.panes++, body);
    }
    if (!c.parked) m.driver.setMatrixAt(m.crew++, body);
    for (const end of [0, 1] as const) {
      const r = m.size.wheelR[end];
      for (let s = 0; s < 2; s++) {
        const side = s ? -1 : 1;
        // (the right-hand ones are the left's turned round, so they roll the other way)
        this.e.set(side * (c.rolled / r), 0, 0);
        this.turn.makeRotationFromEuler(this.e);
        this.e.set(0, (end ? 0 : c.steer) + (s ? Math.PI : 0), 0);
        this.wheel.makeRotationFromEuler(this.e).setPosition(side * m.size.track[end], r, ((end ? -1 : 1) * m.size.wheelbase) / 2);
        if (m.soot[end].getX(i * 2 + s) !== (dead ? -1 : 0)) {
          m.soot[end].setX(i * 2 + s, dead ? -1 : 0);
          m.soot[end].needsUpdate = true;
        }
        m.wheels[end].setMatrixAt(i * 2 + s, this.wheel.multiply(this.turn).premultiply(base));
      }
    }
  }

  end() {
    for (const m of this.models.values()) {
      const done = (o: THREE.InstancedMesh, n: number) => {
        o.visible = n > 0;
        o.count = n;
        if (!n) return;
        o.instanceMatrix.needsUpdate = true;
        if (o.instanceColor) o.instanceColor.needsUpdate = true;
      };
      done(m.near, m.n);
      done(m.glass, m.panes);
      m.bends.forEach(bent);
      done(m.driver, m.crew);
      done(m.far, m.m);
      done(m.wheels[0], m.n * 2);
      done(m.wheels[1], m.n * 2);
      if (m.n) m.lamps[0].needsUpdate = true;
      if (m.m) m.lamps[1].needsUpdate = true;
    }
  }

  dispose() {
    for (const m of this.models.values()) for (const o of [m.near, m.glass, m.driver, m.far, ...m.wheels]) o.dispose();
    this.skin.dispose();
    this.glass.dispose();
    this.shadow.dispose();
  }
}

/** Make every car's shapes ahead of time, one at a time, while there's
    nothing better to do: none of them holds up a frame when it first comes
    round the corner. Returns how to stop. */
export function makeAhead(fleet: SportsFleet): () => void {
  const left = [...CAR_BODIES];
  let id = 0;
  const later = typeof requestIdleCallback === 'function' ? (f: () => void) => requestIdleCallback(f, { timeout: 4000 }) : (f: () => void) => window.setTimeout(f, 500);
  const stop = typeof cancelIdleCallback === 'function' ? cancelIdleCallback : clearTimeout;
  const next = () => {
    const b = left.shift();
    if (!b) return;
    fleet.warm(b);
    id = later(next);
  };
  id = later(next);
  return () => stop(id);
}
