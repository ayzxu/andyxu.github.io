import * as THREE from 'three';

/** Looking at a shape from outside, all round: the most of what's seen from
    any one side that's the inside of it (a face turned away, with nothing
    nearer), 0…1. A closed shape, wound the right way, has none. */
export function seenInto(g: THREE.BufferGeometry, { across = 140, from = ROUND, thin = 0.03 }: { across?: number; from?: readonly (readonly [number, number, number])[]; /** a front this close behind a back is its other side (m) */ thin?: number } = {}): number {
  const pos = g.getAttribute('position');
  const index = g.index;
  const n = index ? index.count : pos.count;
  g.computeBoundingSphere();
  const { center, radius } = g.boundingSphere!;
  const k = across / (2 * radius);
  const v = new THREE.Vector3();
  let worst = 0;
  for (const way of from) {
    const ahead = new THREE.Vector3(...way).normalize();
    const right = new THREE.Vector3().crossVectors(ahead, Math.abs(ahead.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, ahead);
    const depth = new Float32Array(across * across).fill(Infinity);
    const back = new Uint8Array(across * across);
    const at = (i: number): [number, number, number] => {
      v.fromBufferAttribute(pos, index ? index.getX(i) : i).sub(center);
      return [(v.dot(right) + radius) * k, (v.dot(up) + radius) * k, v.dot(ahead)];
    };
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(area) < 1e-6) continue;
      const away = area < 0;
      for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(across - 1, Math.ceil(Math.max(a[1], b[1], c[1]))); y++)
        for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(across - 1, Math.ceil(Math.max(a[0], b[0], c[0]))); x++) {
          const [px, py] = [x + 0.5, y + 0.5];
          const w0 = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
          const w1 = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const d = w0 * a[2] + w1 * b[2] + w2 * c[2];
          const o = y * across + x;
          if (d < depth[o] - (away ? thin : -thin)) {
            depth[o] = d;
            back[o] = away ? 1 : 0;
          }
        }
    }
    let [seen, inside] = [0, 0];
    for (let o = 0; o < depth.length; o++)
      if (depth[o] < Infinity) {
        seen++;
        inside += back[o];
      }
    if (seen) worst = Math.max(worst, inside / seen);
  }
  return worst;
}

/** From every side, a bit above */
export const ROUND = [[-1, -0.15, 0], [1, -0.15, 0], [0, -0.15, -1], [0, -0.15, 1], [0.01, -1, 0], [-1, -0.35, -1], [1, -0.35, 1]] as const;
/** …and from the pavement, looking up */
export const BELOW = [[-1, 0.2, -0.6], [1, 0.2, 0.6], [0.6, 0.35, -1], [-0.6, 0.35, 1]] as const;
