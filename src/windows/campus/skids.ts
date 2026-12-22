/* skids — black rubber laid on the ground by the back tyres when you brake
   hard or drift: a strip of short quads behind each tyre, kept in a ring
   (the oldest go first) and fading out over a minute. They lie a hair over
   the surface, drawn after it and pulled toward the eye so they never fight
   it, and take the fog like everything else.

   The same ring, lit and pale, makes the marks pressed into snow: the
   tracks a ride leaves across a snowy lawn, and your footprints. */

import * as THREE from 'three';

/** quads kept in all, and seconds each lasts */
const COUNT = 1600;
const LIFE = 60;
/** metres between the ends of a quad */
const STEP = 0.35;

export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly mark: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly markAttr: THREE.BufferAttribute;
  private readonly now = { value: 0 };
  private next = 0;
  /** where each tyre's strip last ended (and its side vector), or none */
  private readonly last: ({ x: number; y: number; z: number; sx: number; sz: number } | null)[] = [];

  private readonly count: number;

  /** `colour` of the marks; `lit` for marks that take the light (pressed
      into snow) rather than black rubber; how many quads to keep */
  constructor({ colour = '#0d0c0b', lit = false, count = COUNT }: { colour?: string; lit?: boolean; count?: number } = {}) {
    this.count = count;
    this.pos = new Float32Array(count * 6 * 3).fill(-1e5);
    // when it was laid, and how dark
    this.mark = new Float32Array(count * 6 * 2).fill(-1e4);
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.markAttr = new THREE.BufferAttribute(this.mark, 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('mark', this.markAttr);
    const Material = lit ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
    const mat = new Material({
      color: colour,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const now = this.now;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNow = now;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec2 mark;\nuniform float uNow;\nvarying float vMark;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvMark = mark.y * (1.0 - smoothstep(${(LIFE * 0.5).toFixed(1)}, ${LIFE.toFixed(1)}, uNow - mark.x));`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vMark;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vMark;');
    };
    mat.customProgramCacheKey = () => (lit ? 'campus-skids-lit' : 'campus-skids');
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.userData.noAO = true;
  }

  /** The clock the marks fade by (seconds) */
  tick(time: number) {
    this.now.value = time;
  }

  /** Tyre `k` is at (x, y, z) heading along (fx, fz): lay rubber this dark
      (0 … 1), or 0 to lift it */
  tyre(k: number, x: number, y: number, z: number, fx: number, fz: number, width: number, dark: number) {
    const prev = this.last[k];
    if (dark <= 0) {
      this.last[k] = null;
      return;
    }
    const len = Math.hypot(fx, fz) || 1;
    const sx = (-fz / len) * width * 0.5;
    const sz = (fx / len) * width * 0.5;
    if (!prev) {
      this.last[k] = { x, y, z, sx, sz };
      return;
    }
    const d = Math.hypot(x - prev.x, z - prev.z);
    if (d < STEP) return;
    // a jump (a teleport, a respawn) starts a new strip
    if (d > 5 || Math.abs(y - prev.y) > 0.6) {
      this.last[k] = { x, y, z, sx, sz };
      return;
    }
    this.quad(prev.x - prev.sx, prev.y, prev.z - prev.sz, prev.x + prev.sx, prev.z + prev.sz, x - sx, y, z - sz, x + sx, z + sz, dark);
    this.last[k] = { x, y, z, sx, sz };
  }

  /** One mark on its own (a footprint): `length` along (fx, fz) and
      `width` across, centred on (x, y, z) */
  stamp(x: number, y: number, z: number, fx: number, fz: number, length: number, width: number, dark: number) {
    const len = Math.hypot(fx, fz) || 1;
    const ux = (fx / len) * length * 0.5;
    const uz = (fz / len) * length * 0.5;
    const sx = (-fz / len) * width * 0.5;
    const sz = (fx / len) * width * 0.5;
    this.quad(x - ux - sx, y, z - uz - sz, x - ux + sx, z - uz + sz, x + ux - sx, y, z + uz - sz, x + ux + sx, z + uz + sz, dark);
  }

  private quad(ax: number, ay: number, az: number, bx: number, bz: number, cx: number, cy: number, cz: number, dx: number, dz: number, dark: number) {
    const i = this.next;
    this.next = (i + 1) % this.count;
    const p = this.pos;
    let o = i * 18;
    // a, b at the old end; c, d at the new
    const v = [ax, ay, az, bx, ay, bz, dx, cy, dz, ax, ay, az, dx, cy, dz, cx, cy, cz];
    for (let k = 0; k < 18; k++) p[o + k] = v[k];
    o = i * 12;
    for (let k = 0; k < 6; k++) {
      this.mark[o + k * 2] = this.now.value;
      this.mark[o + k * 2 + 1] = dark;
    }
    this.posAttr.clearUpdateRanges();
    this.posAttr.addUpdateRange(i * 18, 18);
    this.posAttr.needsUpdate = true;
    this.markAttr.clearUpdateRanges();
    this.markAttr.addUpdateRange(i * 12, 12);
    this.markAttr.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
