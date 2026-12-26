import { describe, expect, it } from 'vitest';
import { buildMesh, MESH_STRIDE, meshAtlas } from './orbitMeshes';

describe('what’s in orbit', () => {
  it('is built one thing at a time, and comes to the same whoever asks', () => {
    let steps = 1;
    while (!buildMesh()) steps++;
    expect(steps).toBe(8);
    // (done: asked again, there's nothing more to do)
    expect(buildMesh()).toBe(true);
    const { data, ranges } = meshAtlas();
    const all = Object.values(ranges).sort((a, b) => a.first - b.first);
    expect(all).toHaveLength(8);
    let next = 0;
    for (const { first, count } of all) {
      expect(first).toBe(next);
      expect(count).toBeGreaterThan(0);
      expect(count % 3).toBe(0);
      next += count;
    }
    expect(data.length).toBe(next * MESH_STRIDE);
    expect(data.every(Number.isFinite)).toBe(true);
    expect(meshAtlas().data).toBe(data);
  });
});
