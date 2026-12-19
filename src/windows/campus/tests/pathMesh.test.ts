import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { pathGeometry, type Strip } from '../world';

/** A road climbing a hill, a path across it, and a bridge */
const STRIPS: Strip[] = [
  { ax: 0, az: 0, bx: 5, bz: 0, half: 4, ya: 10, yb: 11, bridge: false, road: true, at: 0 },
  { ax: 2, az: -6, bx: 2, bz: 6, half: 1.5, ya: 10.4, yb: 10.4, bridge: false, road: false, at: 0 },
  { ax: 20, az: 0, bx: 23, bz: 4, half: 2, ya: 14, yb: 14.5, bridge: true, road: false, at: 30 },
];

const palette = { road: new THREE.Color(0.2, 0.2, 0.2), walk: new THREE.Color(0.6, 0.6, 0.5), deck: new THREE.Color(0.5, 0.5, 0.5) };

describe('the paths mesh', () => {
  test('shares each quad’s corners: 4 a top, 4 a kerb, 2 triangles each', () => {
    const g = pathGeometry(palette as never, STRIPS);
    const kerbed = STRIPS.filter((s) => !s.bridge).length;
    expect(g.getAttribute('position').count).toBe(STRIPS.length * 4 + kerbed * 8);
    expect(g.index!.count).toBe(STRIPS.length * 6 + kerbed * 12);
    for (const name of ['color', 'normal', 'aPath']) expect(g.getAttribute(name).count).toBe(g.getAttribute('position').count);
  });

  test('every top faces up and every triangle has area', () => {
    const g = pathGeometry(palette as never, STRIPS).toNonIndexed();
    const p = g.getAttribute('position');
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let i = 0; i < STRIPS.length * 6; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      c.fromBufferAttribute(p, i + 2);
      n.subVectors(c, b).cross(a.clone().sub(b));
      expect(n.length()).toBeGreaterThan(0);
      expect(n.y).toBeGreaterThan(0);
    }
  });
});
