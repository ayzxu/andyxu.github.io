/* citySignals — the lights on the corners' signals (bayProps.ts puts up the
   posts): the red, the amber or the green that's on, and the walk signal
   beside it, showing what the traffic goes by (cityRoads.ts, lightAt). */

import * as THREE from 'three';
import { laid, type Stand } from './bayProps';
import { cityRoads, junctionOf, lightAt, placesNear, type Junction } from './cityRoads';

/** Seen this far (m), and at most so many */
const SEEN = 190;
const MOST = 90;
// (bright enough to glow, and no brighter: past that they'd all be white)
const RED = new THREE.Color(1.5, 0.05, 0.03);
const AMBER = new THREE.Color(1.5, 0.6, 0.02);
const GREEN = new THREE.Color(0.03, 1.2, 0.5);
const WALK = new THREE.Color(1.05, 1.1, 1.15);
const HAND = new THREE.Color(1.3, 0.36, 0.02);

type Known = { s: Stand; j: Junction | null; /** the way whoever's reading it is going */ ux: number; uz: number };

export class SignalLamps {
  readonly group = new THREE.Group();
  private readonly discs: THREE.InstancedMesh;
  private readonly signs: THREE.InstancedMesh;
  private readonly material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  private known = new Map<string, { list: Stand[]; at: Known[] }>();
  private version = -1;

  constructor() {
    const make = (g: THREE.BufferGeometry) => {
      const m = new THREE.InstancedMesh(g, this.material, MOST);
      m.setColorAt(0, RED);
      m.frustumCulled = false;
      m.userData.noAO = true;
      m.count = 0;
      m.visible = false;
      this.group.add(m);
      return m;
    };
    // (each just proud of the dark one that's part of the post; they face +x)
    this.discs = make(new THREE.CircleGeometry(0.108, 12).rotateY(Math.PI / 2).translate(0.212, 0, 0));
    this.signs = make(new THREE.PlaneGeometry(0.2, 0.2).rotateY(Math.PI / 2).translate(0.127, 2.6, 0.26));
  }

  draw(x: number, z: number, time: number, origin: { x: number; z: number }) {
    if (this.version !== cityRoads.version) {
      this.version = cityRoads.version;
      this.known.clear();
    }
    let n = 0;
    for (const [key, things] of laid) {
      if (!things.signal.length || n >= MOST) continue;
      let k = this.known.get(key);
      if (!k || k.list !== things.signal) {
        const at = things.signal.map((s): Known => {
          // its junction's the nearest that has lights
          let j: Junction | null = null;
          let near = 26;
          for (const p of placesNear(s.x, s.z, 26)) {
            const d = Math.hypot(p.x - s.x, p.z - s.z);
            const o = d < near ? junctionOf(p) : null;
            if (o?.lights) [j, near] = [o, d];
          }
          return { s, j, ux: -Math.cos(s.yaw), uz: Math.sin(s.yaw) };
        });
        this.known.set(key, (k = { list: things.signal, at }));
      }
      for (const { s, j, ux, uz } of k.at) {
        if (n >= MOST || Math.hypot(s.x - x, s.z - z) > SEEN) continue;
        const { light, left } = j ? lightAt(j, ux, uz, time) : { light: 'red' as const, left: 0 };
        m4.makeRotationY(s.yaw).setPosition(s.x - origin.x, s.y, s.z - origin.z);
        this.signs.setMatrixAt(n, m4);
        // (counting down, the hand flashes)
        const go = light === 'green' && left > 5;
        this.signs.setColorAt(n, go ? WALK : light === 'green' && time % 1 < 0.45 ? OFF : HAND);
        m4.multiply(up.makeTranslation(0, light === 'red' ? 3.84 : light === 'amber' ? 3.5 : 3.16, 0));
        this.discs.setMatrixAt(n, m4);
        this.discs.setColorAt(n, light === 'red' ? RED : light === 'amber' ? AMBER : GREEN);
        n++;
      }
    }
    for (const m of [this.discs, this.signs]) {
      m.count = n;
      m.visible = n > 0;
      if (!n) continue;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }
  }

  dispose() {
    for (const m of [this.discs, this.signs]) {
      m.geometry.dispose();
      m.dispose();
    }
    this.material.dispose();
  }
}
const m4 = new THREE.Matrix4();
const up = new THREE.Matrix4();
const OFF = new THREE.Color(0.06, 0.05, 0.05);
