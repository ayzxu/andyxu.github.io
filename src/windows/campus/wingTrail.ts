/* wingTrail — the long vapour trail off a gliding wingtip.

   Unlike the short `Contrail` (a point a frame), this lays a point each
   `step` metres flown, so its length is set in metres rather than by the
   frame rate: up to `(n - 1) × step` behind you (about 200 m), and each
   point fades out over `life` seconds as well, so the trail dissolves once
   you stop.

   Across, each point has three vertices (edge, centre, edge) with the light
   on the centre only, so the ribbon is soft to its edges; along, it fades
   to nothing towards its tail, widening as the vapour spreads. A slow pearl
   tint and a ripple of light travel along it, with the odd glint, so it
   shimmers. All of that is vertex colour on one additive mesh, so it costs
   one draw and one small upload a frame. */

import * as THREE from 'three';

/** a steady 0…1 value per spot along the trail */
const hash = (v: number) => {
  const s = Math.sin(v * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

export type WingTrailOptions = {
  /** points kept */
  n?: number;
  /** metres flown between points */
  step?: number;
  /** seconds a point takes to fade away */
  life?: number;
  colour?: THREE.ColorRepresentation;
  /** how bright the centre line is, at its brightest */
  peak?: number;
  /** how much wider it is by its end */
  spread?: number;
};

export class WingTrail {
  readonly mesh: THREE.Mesh;
  private readonly n: number;
  private readonly step: number;
  private readonly life: number;
  private readonly peak: number;
  private readonly spread: number;
  private readonly pts: Float32Array;
  /** how bright each point was laid, 0…1 */
  private readonly lit: Float32Array;
  /** when each point was laid (the caller's clock, seconds) */
  private readonly born: Float64Array;
  /** metres flown, all told, when each point was laid */
  private readonly odo: Float64Array;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private head = 0;
  private count = 0;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;

  constructor({ n = 320, step = 0.65, life = 10, colour = '#eef4ff', peak = 0.7, spread = 4.4 }: WingTrailOptions = {}) {
    this.spread = spread;
    this.n = n;
    this.step = step;
    this.life = life;
    this.peak = peak;
    this.pts = new Float32Array(n * 3);
    this.lit = new Float32Array(n);
    this.born = new Float64Array(n);
    this.odo = new Float64Array(n);
    this.pos = new Float32Array(n * 3 * 3);
    this.col = new Float32Array(n * 3 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    // each stretch between two points: the two halves (edge to centre) of a quad
    const index: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 3;
      const b = a + 3;
      index.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
    }
    g.setIndex(index);
    g.setDrawRange(0, 0);
    this.geometry = g;
    this.material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colour),
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.mesh.userData.noAO = true;
  }

  /** Where the tip is now, `bright` 0 (no vapour) … 1, at `now` seconds */
  push(x: number, y: number, z: number, bright: number, now: number) {
    const { n, pts, odo } = this;
    const last = (this.head - 1 + n) % n;
    if (this.count > 0) {
      const moved = Math.hypot(x - pts[last * 3], y - pts[last * 3 + 1], z - pts[last * 3 + 2]);
      // a jump (a respawn, a teleport): start afresh rather than draw across it
      if (moved > 40) this.count = 0;
    }
    let run = 0;
    if (this.count >= 2) {
      // the newest point follows the tip; once it's a step clear of the one
      // before, it stays there and a new one starts following
      const prev = (this.head - 2 + n) % n;
      const gap = Math.hypot(x - pts[prev * 3], y - pts[prev * 3 + 1], z - pts[prev * 3 + 2]);
      run = odo[prev] + gap;
      this.lay(last, x, y, z, bright, now, run);
      if (gap < this.step) return;
    } else if (this.count === 1) {
      run = odo[last] + Math.hypot(x - pts[last * 3], y - pts[last * 3 + 1], z - pts[last * 3 + 2]);
    }
    this.lay(this.head, x, y, z, bright, now, run);
    this.head = (this.head + 1) % n;
    this.count = Math.min(n, this.count + 1);
  }

  private lay(i: number, x: number, y: number, z: number, bright: number, now: number, run: number) {
    this.pts[i * 3] = x;
    this.pts[i * 3 + 1] = y;
    this.pts[i * 3 + 2] = z;
    this.lit[i] = bright;
    this.born[i] = now;
    this.odo[i] = run;
  }

  /** Rebuild the ribbon, `width` across at the tip, flat to the camera at `eye` */
  update(eye: THREE.Vector3, width: number, now: number) {
    const { n, pts, lit, born, odo, pos, col, life, peak } = this;
    const count = this.count;
    if (count < 2) {
      this.mesh.visible = false;
      this.geometry.setDrawRange(0, 0);
      return;
    }
    const tip = (this.head - 1 + n) % n;
    const span = (n - 1) * this.step;
    let any = false;
    let ax = 0;
    let ay = 0;
    let az = 0;
    for (let k = 0; k < count; k++) {
      // k = 0 is the newest
      const i = (this.head - 1 - k + n * 2) % n;
      const x = pts[i * 3];
      const y = pts[i * 3 + 1];
      const z = pts[i * 3 + 2];
      // along the trail (towards the older neighbour; the oldest keeps the last direction)
      if (k < count - 1) {
        const j = (i - 1 + n) % n;
        const dx = x - pts[j * 3];
        const dy = y - pts[j * 3 + 1];
        const dz = z - pts[j * 3 + 2];
        const dl = Math.hypot(dx, dy, dz);
        if (dl > 1e-4) {
          ax = dx / dl;
          ay = dy / dl;
          az = dz / dl;
        }
      }
      // across it, square to the view
      const vx = x - eye.x;
      const vy = y - eye.y;
      const vz = z - eye.z;
      let cx = ay * vz - az * vy;
      let cy = az * vx - ax * vz;
      let cz = ax * vy - ay * vx;
      const cl = Math.hypot(cx, cy, cz) || 1;
      // how far back from the tip, 0…1, and how old
      const run = odo[i];
      const back = Math.min(1, Math.max(0, (odo[tip] - run) / span));
      const age = Math.min(1, Math.max(0, (now - born[i]) / life));
      // spreading as it goes
      const w = (width * (0.6 + this.spread * back)) / 2 / cl;
      cx *= w;
      cy *= w;
      cz *= w;
      const o = k * 9;
      pos[o] = x + cx;
      pos[o + 1] = y + cy;
      pos[o + 2] = z + cz;
      pos[o + 3] = x;
      pos[o + 4] = y;
      pos[o + 5] = z;
      pos[o + 6] = x - cx;
      pos[o + 7] = y - cy;
      pos[o + 8] = z - cz;
      // fading into nothing along its length and with time, eased in off the wingtip
      const along = (1 - back) ** 1.3;
      const fresh = 1 - age * age * (3 - 2 * age);
      const lead = Math.min(1, (odo[tip] - run) / 0.8 + 0.35);
      let b = k >= count - 1 ? 0 : lit[i] * along * fresh * lead * peak;
      // the shimmer: a ripple of light running along it, a slower swell, and the odd glint
      const ripple = 0.78 + 0.22 * Math.sin(run * 1.9 - now * 11) * (0.55 + 0.45 * Math.sin(run * 0.53 + now * 3.1));
      const glint = Math.max(0, Math.sin(now * 7 + hash(Math.floor(run / this.step)) * 40)) ** 24 * 0.6 * (1 - back);
      b *= ripple + glint;
      if (b > 0.002) any = true;
      // a faint pearl tint drifting through it
      const hue = run * 0.35 - now * 1.4;
      const r = b * (1 + 0.14 * Math.sin(hue));
      const gr = b * (1 + 0.14 * Math.sin(hue + 2.094));
      const bl = b * (1 + 0.14 * Math.sin(hue + 4.189));
      // light on the centre line only: the edges stay dark, so it's soft across
      col[o] = col[o + 1] = col[o + 2] = 0;
      col[o + 3] = r;
      col[o + 4] = gr;
      col[o + 5] = bl;
      col[o + 6] = col[o + 7] = col[o + 8] = 0;
    }
    this.mesh.visible = any;
    // only the stretches between points laid so far
    this.geometry.setDrawRange(0, (count - 1) * 12);
    const p = this.geometry.attributes.position as THREE.BufferAttribute;
    const c = this.geometry.attributes.color as THREE.BufferAttribute;
    p.clearUpdateRanges();
    c.clearUpdateRanges();
    p.addUpdateRange(0, count * 9);
    c.addUpdateRange(0, count * 9);
    p.needsUpdate = true;
    c.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
