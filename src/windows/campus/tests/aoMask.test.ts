import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { leftOutOfAO } from '../aoMask';

const box = new THREE.BoxGeometry();

describe('what the ambient occlusion pass leaves out', () => {
  it('leaves out sprites, which it would draw as solid squares', () => {
    expect(leftOutOfAO(new THREE.Sprite(new THREE.SpriteMaterial()))).toBe(true);
  });
  it('leaves out see-through things that write no depth (fences, glows, decals)', () => {
    const fence = new THREE.MeshStandardMaterial({ transparent: true, alphaTest: 0.02, depthWrite: false });
    expect(leftOutOfAO(new THREE.Mesh(box, fence))).toBe(true);
    expect(leftOutOfAO(new THREE.Mesh(box, [fence, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })]))).toBe(true);
  });
  it('leaves out whatever is marked noAO', () => {
    const m = new THREE.Mesh(box, new THREE.MeshStandardMaterial());
    m.userData.noAO = true;
    expect(leftOutOfAO(m)).toBe(true);
  });
  it('keeps solid things, and see-through ones that still write depth (car glass)', () => {
    expect(leftOutOfAO(new THREE.Mesh(box, new THREE.MeshStandardMaterial()))).toBe(false);
    expect(leftOutOfAO(new THREE.Mesh(box, new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.45 })))).toBe(false);
    expect(leftOutOfAO(new THREE.Mesh(box, [new THREE.MeshStandardMaterial(), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })]))).toBe(false);
    expect(leftOutOfAO(new THREE.Group())).toBe(false);
  });
});
