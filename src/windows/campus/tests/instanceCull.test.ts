import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CulledInstances, SHADOW_ONLY_LAYER, shadowFrustum, viewFrustum } from '../instanceCull';

const geo = new THREE.SphereGeometry(1);
geo.computeBoundingSphere();

/** n unit spheres in a row along x, 10 m apart, each its own colour */
function row(n: number) {
  const set = new CulledInstances(n);
  const m = new THREE.Matrix4();
  for (let j = 0; j < n; j++) {
    m.makeTranslation(j * 10, 0, 0);
    set.setMatrix(j, m, { sphere: geo.boundingSphere!, matrix: m });
    set.setColour(j, new THREE.Color(j / n, 0, 0));
  }
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), n);
  mesh.setColorAt(0, new THREE.Color());
  return { set, mesh };
}

/** A box around x in [x0, x1] */
function box(x0: number, x1: number) {
  const cam = new THREE.OrthographicCamera(x0, x1, 5, -5, 0, 20);
  cam.position.set(0, 0, 10);
  cam.updateMatrixWorld();
  return viewFrustum(cam, new THREE.Frustum());
}

const xOf = (mesh: THREE.InstancedMesh, k: number) => mesh.instanceMatrix.array[k * 16 + 12];

describe('drawing only the instances in view', () => {
  test('with no frustum every instance is drawn, in order', () => {
    const { set, mesh } = row(5);
    expect(set.fill(mesh, null)).toBe(true);
    expect(mesh.count).toBe(5);
    expect([0, 1, 2, 3, 4].map((k) => xOf(mesh, k))).toEqual([0, 10, 20, 30, 40]);
  });

  test('only the ones inside the frustum, with their own colours', () => {
    const { set, mesh } = row(10);
    set.fill(mesh, box(15, 45));
    // centres 20, 30, 40 inside; 10 and 50 are 5 m off, more than radius + margin
    expect(mesh.count).toBe(3);
    expect([0, 1, 2].map((k) => xOf(mesh, k))).toEqual([20, 30, 40]);
    expect(mesh.instanceColor!.array[0]).toBeCloseTo(0.2);
  });

  test('one just outside but within its radius still counts', () => {
    const { set, mesh } = row(10);
    set.fill(mesh, box(21.5, 28.5)); // 20 and 30 overlap the edges by 0.5 m
    expect(mesh.count).toBe(2);
  });

  test('the mesh is written only when something changed', () => {
    const { set, mesh } = row(10);
    const view = box(15, 45);
    expect(set.fill(mesh, view)).toBe(true);
    expect(set.fill(mesh, view)).toBe(false);
    expect(set.fill(mesh, box(5, 45))).toBe(true);
    expect(mesh.count).toBe(4);
    set.setMatrix(3, new THREE.Matrix4().makeTranslation(30, 2, 0));
    expect(set.fill(mesh, box(5, 45))).toBe(true);
    expect(mesh.instanceMatrix.array[2 * 16 + 13]).toBe(2);
  });

  test('two meshes fed from one set keep their own lists', () => {
    const { set, mesh } = row(10);
    const other = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), 10);
    set.fill(mesh, box(15, 25));
    set.fill(other, box(55, 95));
    expect(mesh.count).toBe(1);
    expect(other.count).toBe(4);
    expect(set.fill(mesh, box(15, 25))).toBe(false);
  });

  test("the sun's shadow camera sees the shadow-only layer", () => {
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    sun.position.set(10, 50, 10);
    sun.updateMatrixWorld();
    const f = shadowFrustum(sun);
    const layers = new THREE.Layers();
    layers.set(SHADOW_ONLY_LAYER);
    expect(sun.shadow.camera.layers.test(layers)).toBe(true);
    expect(f.containsPoint(new THREE.Vector3(0, 0, 0))).toBe(true);
  });
});
