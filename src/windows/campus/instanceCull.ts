/* instanceCull — drawing only the instances that can be seen. The campus's
   trees are a few big instanced meshes, one per kind of crown, spread over
   the whole map, and three.js can only skip a mesh whole: every tree was
   drawn every frame, the ones behind you included, and again into the sun's
   shadow map even outside the box the shadows cover. Here each kind keeps
   all its instances (matrix, colour, a bounding sphere) to one side, and
   before each render the mesh that's drawn is filled with just the ones
   inside the camera's view; a second mesh, seen only by the sun's shadow
   camera, gets just the ones inside the shadow box. Same draw calls as
   before, the same pictures, far fewer triangles. The mesh is written again
   only when the set in view, or an instance, has changed. */

import * as THREE from 'three';

/** Kept apart from the camera's layer (0): seen only by the sun's shadow
    camera (`shadowFrustum` switches it on there) */
export const SHADOW_ONLY_LAYER = 7;

/** Metres added to every bounding sphere, for anything moved since */
const MARGIN = 1;

export class CulledInstances {
  readonly count: number;
  readonly matrices: Float32Array;
  readonly colours: Float32Array;
  /** x, y, z, radius for each instance */
  readonly spheres: Float32Array;
  /** which instances each mesh shows now, and whether they need writing */
  private shown = new Map<THREE.InstancedMesh, { list: Int32Array; n: number; dirty: boolean }>();

  constructor(count: number) {
    this.count = count;
    this.matrices = new Float32Array(count * 16);
    this.colours = new Float32Array(count * 3);
    this.spheres = new Float32Array(count * 4);
  }

  /** Instance j's matrix, and its bounds given the geometry's own bounding
      sphere (pass `bounds` for the whole-grown size, so one still growing
      back from a stump is never left out) */
  setMatrix(j: number, m: THREE.Matrix4, bounds?: { sphere: THREE.Sphere; matrix: THREE.Matrix4 }) {
    m.toArray(this.matrices, j * 16);
    if (bounds) {
      _sphere.copy(bounds.sphere).applyMatrix4(bounds.matrix);
      this.spheres[j * 4] = _sphere.center.x;
      this.spheres[j * 4 + 1] = _sphere.center.y;
      this.spheres[j * 4 + 2] = _sphere.center.z;
      this.spheres[j * 4 + 3] = _sphere.radius + MARGIN;
    }
    this.touch();
  }

  setColour(j: number, c: THREE.Color) {
    c.toArray(this.colours, j * 3);
    this.touch();
  }

  /** Every mesh shows this again from scratch at its next fill */
  touch() {
    for (const s of this.shown.values()) s.dirty = true;
  }

  /** Fill `mesh` with the instances whose bounds meet `frustum` (all of them
      when it's null); true when the mesh was written */
  fill(mesh: THREE.InstancedMesh, frustum: THREE.Frustum | null): boolean {
    let s = this.shown.get(mesh);
    if (!s) this.shown.set(mesh, (s = { list: new Int32Array(this.count), n: -1, dirty: true }));
    const planes = frustum?.planes;
    const sp = this.spheres;
    let n = 0;
    let same = !s.dirty;
    for (let j = 0; j < this.count; j++) {
      if (planes) {
        const x = sp[j * 4];
        const y = sp[j * 4 + 1];
        const z = sp[j * 4 + 2];
        const r = sp[j * 4 + 3];
        let inside = true;
        for (let p = 0; p < 6; p++) {
          const { normal, constant } = planes[p];
          if (normal.x * x + normal.y * y + normal.z * z + constant < -r) {
            inside = false;
            break;
          }
        }
        if (!inside) continue;
      }
      if (same && (n >= s.n || s.list[n] !== j)) same = false;
      s.list[n++] = j;
    }
    if (same && n === s.n) return false;
    const mats = mesh.instanceMatrix.array as Float32Array;
    const cols = mesh.instanceColor?.array as Float32Array | undefined;
    for (let k = 0; k < n; k++) {
      const j = s.list[k];
      mats.set(this.matrices.subarray(j * 16, j * 16 + 16), k * 16);
      if (cols) cols.set(this.colours.subarray(j * 3, j * 3 + 3), k * 3);
    }
    s.n = n;
    s.dirty = false;
    mesh.count = n;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, n * 16);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(0, n * 3);
      mesh.instanceColor.needsUpdate = true;
    }
    return true;
  }

  forget(mesh: THREE.InstancedMesh) {
    this.shown.delete(mesh);
  }
}

const _sphere = new THREE.Sphere();
const _m = new THREE.Matrix4();

/** The camera's view, as three.js itself culls with */
export function viewFrustum(camera: THREE.Camera, out: THREE.Frustum): THREE.Frustum {
  _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return out.setFromProjectionMatrix(_m, camera.coordinateSystem, (camera as THREE.PerspectiveCamera).reversedDepth);
}

/** The scene's shadow-casting directional light (the sun), if any */
export function shadowLight(scene: THREE.Scene, cached: THREE.DirectionalLight | null): THREE.DirectionalLight | null {
  if (cached && cached.parent && cached.castShadow) return cached;
  let found: THREE.DirectionalLight | null = null;
  scene.traverse((o) => {
    if (!found && (o as THREE.DirectionalLight).isDirectionalLight && o.castShadow) found = o as THREE.DirectionalLight;
  });
  return found;
}

/** The box the sun's shadows cover this frame, as the shadow map will use it */
export function shadowFrustum(light: THREE.DirectionalLight): THREE.Frustum {
  light.shadow.camera.layers.enable(SHADOW_ONLY_LAYER);
  light.shadow.updateMatrices(light);
  return light.shadow.getFrustum();
}
