import { describe, expect, it } from 'vitest';
import { softSky } from '../softSky';

describe("the sky's glare", () => {
  it("is taken off in the shader itself (which a new version of three's sky could quietly undo)", () => {
    const s = softSky(100).material;
    expect(s.fragmentShader).toContain('uniform float sunGlow;');
    expect(s.fragmentShader).toContain('float peak = max(');
    // just before it's written out, once the clouds are in
    expect(s.fragmentShader.indexOf('float peak')).toBeGreaterThan(s.fragmentShader.indexOf('cloudAerial'));
    expect(s.fragmentShader.indexOf('float peak')).toBeLessThan(s.fragmentShader.indexOf('gl_FragColor'));
  });
  it('has the sun in it, but not in what is reflected', () => {
    expect(softSky(100).material.uniforms.sunGlow.value).toBe(1);
    expect(softSky(100, false).material.uniforms.sunGlow.value).toBe(0);
    expect(softSky(100, false).material.uniforms.showSunDisc.value).toBe(0);
  });
});
