/* Effects — how the campus is finished for the screen; each takes over
   rendering from the canvas while it's mounted.

   Modern: the scene is drawn in high dynamic range with multisampling, then
   ambient occlusion darkens the corners and creases light can't reach
   (GTAO), the brightest pixels are capped, bloom lets the sun, glints and
   lit windows glow, and the output pass tone-maps it for the screen. Last,
   in display space, contrast-adaptive sharpening (after AMD's CAS) and the
   vignette, as the view settings ask; and with HDR on, it's handed on to a
   canvas that can show it brighter than white (hdr.ts).

   Classic: the scene is drawn in colour off-screen, then every 2 × 2 block
   of pixels becomes black or white by a Bayer ordered dither (as in the
   Asteroids app), and ink lines are drawn where the depth jumps, so
   buildings read as drawn outlines the way MacPaint art would; the vignette
   darkens the dither toward the corners. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { Lighting, QualitySpec, TimeOfDay } from './graphics';
import { BayFogPass } from './bayAir';
import { worldAt } from './outskirts';
import { sim } from './sim';
import { gradeNow, photo } from './photo';
import { leftOutOfAO } from './aoMask';
import { GAIN, HdrScreen } from './hdr';

/** A photo asked for: the frame just drawn, read before the browser shows
    (and clears) it */
function develop(gl: THREE.WebGLRenderer) {
  const done = photo.shutter;
  if (!done) return;
  photo.shutter = null;
  gl.domElement.toBlob(done, 'image/png');
}

/** The view settings the finish reads */
export type Finish = { vignette: number; sharpness: number };

/* --- Modern --------------------------------------------------------------------- */

/** GTAO, minus whatever leftOutOfAO says has no solid surface to shade with */
class CampusAO extends GTAOPass {
  render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ) {
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.visible && leftOutOfAO(o)) {
        o.visible = false;
        hidden.push(o);
      }
    });
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    hidden.forEach((o) => (o.visible = true));
  }
}

/** Caps the brightest pixels before bloom: the sky shader's sun disc is
    thousands of times brighter than anything else and would flood the frame.
    It also turns any pixel that isn't a number (NaN, which some phone GPUs
    make where a desktop one doesn't) or is below zero into black first:
    bloom blurs each pixel over a block of its neighbours, so one such pixel
    would otherwise come out as a black square round it. */
const CLAMP = {
  uniforms: { tDiffuse: { value: null }, uMax: { value: 6 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uMax;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // a NaN fails every comparison, so it takes the 0.0 here
      vec3 k = vec3(c.r >= 0.0 ? c.r : 0.0, c.g >= 0.0 ? c.g : 0.0, c.b >= 0.0 ? c.b : 0.0);
      gl_FragColor = vec4(min(k, vec3(uMax)), c.a >= 0.0 ? c.a : 1.0);
    }
  `,
};

/** Sharpening, photo mode's grade and the vignette, in display space after
    the output pass */
const FINISH = {
  uniforms: {
    tDiffuse: { value: null },
    uTexel: { value: new THREE.Vector2(1, 1) },
    uSharp: { value: 0 },
    uVignette: { value: 0 },
    uAspect: { value: 1 },
    uSat: { value: 1 },
    uWarm: { value: 0 },
    uContrast: { value: 1 },
    uFade: { value: 0 },
    uGrain: { value: 0 },
    uSeed: { value: 0 },
    uHdr: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexel;
    uniform float uSharp;
    uniform float uVignette;
    uniform float uAspect;
    uniform float uSat;
    uniform float uWarm;
    uniform float uContrast;
    uniform float uFade;
    uniform float uGrain;
    uniform float uSeed;
    uniform float uHdr;
    varying vec2 vUv;
    void main() {
      vec4 here = texture2D(tDiffuse, vUv);
      vec3 c = here.rgb;
      if (uSharp > 0.001) {
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb;
        vec3 mn = min(c, min(min(n, s), min(e, w)));
        vec3 mx = max(c, max(max(n, s), max(e, w)));
        // sharpen less where the neighbourhood is already contrasty, so edges don't ring
        vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
        vec3 wt = -amp / mix(8.0, 4.5, uSharp);
        vec3 sharp = (c + (n + s + e + w) * wt) / (1.0 + 4.0 * wt);
        c = mix(c, clamp(sharp, 0.0, 1.0), smoothstep(0.0, 0.25, uSharp));
      }
      // the look: saturation, warmth, contrast, lifted blacks, grain
      if (uSat != 1.0 || uWarm != 0.0 || uContrast != 1.0 || uFade > 0.0 || uGrain > 0.0) {
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uSat);
        c *= vec3(1.0 + 0.13 * uWarm, 1.0 + 0.025 * uWarm, 1.0 - 0.15 * uWarm);
        c = clamp((c - 0.5) * uContrast + 0.5, 0.0, 1.0);
        c = uFade * vec3(1.0, 0.97, 0.92) + c * (1.0 - uFade);
        float n = fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        c += n * uGrain * 0.09;
      }
      vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
      float r = length(p) / length(vec2(uAspect, 1.0) * 0.5);
      c *= 1.0 - uVignette * 0.75 * smoothstep(0.35, 1.05, r);
      gl_FragColor = vec4(c, uHdr > 0.5 ? here.a : 1.0);
    }
  `,
};

/** The scene's own drawing, which remembers where its depth went */
class DepthRender extends RenderPass {
  depth: THREE.Texture | null = null;
  render(gl: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime: number, maskActive: boolean) {
    super.render(gl, writeBuffer, readBuffer, deltaTime, maskActive);
    this.depth = readBuffer.depthTexture;
  }
}

/** The passes in turn, with only the scene's own drawing multisampled: what
    comes after it reads that, resolved, and hands its picture on between two
    plain targets. (EffectComposer's two targets are both copies of the one
    it's given: handed a multisampled one, every pass after the scene drew
    its full-screen picture into a multisampled target and had that resolved,
    which on a big screen cost more than drawing the scene did.) */
class Chain extends EffectComposer {
  /** what the scene's drawn into, multisampled (with its depth, where the fog wants it) */
  readonly drawn: THREE.WebGLRenderTarget;
  constructor(gl: THREE.WebGLRenderer, drawn: THREE.WebGLRenderTarget) {
    super(gl, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.drawn = drawn;
  }
  setSize(width: number, height: number) {
    super.setSize(width, height);
    this.drawn.setSize(this.renderTarget1.width, this.renderTarget1.height);
  }
  render(deltaTime = 0) {
    const gl = this.renderer;
    const was = gl.getRenderTarget();
    let read = this.drawn;
    let write = this.renderTarget1;
    this.passes.forEach((pass, i) => {
      if (!pass.enabled) return;
      pass.renderToScreen = this.renderToScreen && this.isLastEnabledPass(i);
      pass.render(gl, write, read, deltaTime, false);
      if (!pass.needsSwap) return;
      // (the scene's own target is only ever read from: the two plain ones take turns)
      const next = read === this.drawn ? this.renderTarget2 : read;
      read = write;
      write = next;
    });
    gl.setRenderTarget(was);
  }
  dispose() {
    super.dispose();
    this.drawn.depthTexture?.dispose();
    this.drawn.dispose();
  }
}

type ModernProps = {
  quality: QualitySpec;
  light: React.RefObject<Lighting>;
  finish: Finish;
  hdr?: boolean;
  /** San Francisco's fog, and for what time of day (null: none) */
  fog?: TimeOfDay | null;
  still?: boolean;
};

export function ModernEffects({ quality, light, finish, hdr = false, fog = null, still = false }: ModernProps) {
  const { gl, scene, camera, size } = useThree();

  const foggy = fog !== null;
  const chain = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: quality.msaa });
    if (foggy) target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    const composer = new Chain(gl, target);
    const drawn = new DepthRender(scene, camera);
    composer.addPass(drawn);
    let ao: CampusAO | null = null;
    if (quality.ao > 0) {
      ao = new CampusAO(scene, camera, 1, 1);
      ao.updateGtaoMaterial({ radius: 1.4, distanceExponent: 1.6, thickness: 2.2, scale: 1.15, samples: 12, distanceFallOff: 1 });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      ao.blendIntensity = 0.95;
      // (what's far off is too small to have creases, and its depth's too rough to look for
      // them in: from San Francisco's hills it came out as stripes across the bay)
      ao.gtaoMaterial.fragmentShader = ao.gtaoMaterial.fragmentShader.replace(
        'ao = pow(ao, scale);',
        'ao = mix(pow(ao, scale), 1.0, smoothstep(250.0, 1100.0, -viewPos.z));',
      );
      composer.addPass(ao);
    }
    let bank: BayFogPass | null = null;
    if (foggy) {
      bank = new BayFogPass(camera as THREE.PerspectiveCamera, () => drawn.depth, quality.ao >= 1 ? 40 : quality.ao > 0 ? 28 : 16, quality.ao > 0 ? 0.5 : 0.4);
      composer.addPass(bank);
    }
    composer.addPass(new ShaderPass(CLAMP));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.15, 0.28, 4);
    composer.addPass(bloom);
    const gain = new ShaderPass(GAIN);
    gain.enabled = false;
    composer.addPass(gain);
    composer.addPass(new OutputPass());
    const last = new ShaderPass(FINISH);
    composer.addPass(last);
    return { composer, ao, bloom, bank, gain, last };
  }, [gl, scene, camera, quality, foggy]);

  useEffect(
    () => () => {
      chain.composer.passes.forEach((p) => p.dispose());
      chain.composer.dispose();
    },
    [chain],
  );

  useEffect(() => {
    const dpr = gl.getPixelRatio();
    chain.composer.setPixelRatio(dpr);
    chain.composer.setSize(size.width, size.height);
    chain.last.uniforms.uTexel.value.set(1 / (size.width * dpr), 1 / (size.height * dpr));
    chain.last.uniforms.uAspect.value = size.width / Math.max(1, size.height);
    // occlusion can run below full resolution; it's soft anyway. And never
    // finer than the page's own pixels: on a screen with two device pixels
    // to each, Ultra worked it out four times over for shading that comes
    // out the same but for a crease's edge, and it was the dearest thing in
    // the frame
    const ao = Math.min(quality.ao * dpr, 1);
    chain.ao?.setSize(Math.round(size.width * ao), Math.round(size.height * ao));
  }, [chain, size, gl, quality]);

  // the shadow map is drawn once a frame, for the main render, not again for
  // the occlusion pass's own pass over the scene
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl]);

  // with HDR on, the canvas that shows it, once it's there
  const screen = useRef<HdrScreen | null>(null);
  useEffect(() => {
    if (!hdr) return;
    let gone = false;
    let retry = 0;
    let mine: HdrScreen | null = null;
    const down = () => {
      if (screen.current === mine) screen.current = null;
      mine?.close();
      mine = null;
    };
    const up = () =>
      void HdrScreen.over(gl.domElement).then((s) => {
        mine = s;
        if (gone) return down();
        screen.current = s;
        s?.onLost((again) => {
          down();
          if (again && !gone) retry = window.setTimeout(up, 1000);
        });
      });
    up();
    return () => {
      gone = true;
      clearTimeout(retry);
      down();
    };
  }, [gl, hdr]);

  useFrame((_, delta) => {
    const l = light.current;
    // (a photo's an ordinary picture: no gain goes along with it)
    const on = photo.shutter ? null : screen.current;
    chain.gain.enabled = !!on;
    chain.gain.uniforms.uExposure.value = gl.toneMappingExposure;
    chain.last.uniforms.uHdr.value = on ? 1 : 0;
    if (l) {
      chain.bloom.strength = l.bloom;
      chain.bloom.threshold = l.bloomThreshold;
      if (fog) chain.bank?.now(still ? 0 : sim.time, l, fog, worldAt(camera.position.x, camera.position.z)?.def.dx ?? 0, Math.min(delta, 0.1));
    }
    const u = chain.last.uniforms;
    u.uSharp.value = finish.sharpness;
    u.uVignette.value = finish.vignette;
    const grade = gradeNow();
    u.uSat.value = grade.sat;
    u.uWarm.value = grade.warm;
    u.uContrast.value = grade.contrast;
    u.uFade.value = grade.fade;
    u.uGrain.value = grade.grain;
    u.uSeed.value = (u.uSeed.value + 17.13) % 1000;
    gl.shadowMap.needsUpdate = true;
    chain.composer.render(delta);
    on?.show();
    develop(gl);
  }, 1);

  return null;
}

/* --- Classic: one bit ---------------------------------------------------------------- */

const ONE_BIT = /* glsl */ `
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform vec2 uRes;
  uniform float uCell;
  uniform float uNear;
  uniform float uFar;
  uniform float uVignette;

  // 4 × 4 Bayer threshold from two 2 × 2 levels
  float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

  float viewDepth(vec2 uv) {
    float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
  }

  void main() {
    vec2 cell = floor(gl_FragCoord.xy / uCell);
    vec2 uv = (cell + 0.5) * uCell / uRes;
    // the off-screen frame is linear light; encode it as the eye sees it
    vec3 c = pow(clamp(texture2D(tColor, uv).rgb, 0.0, 1.0), vec3(1.0 / 2.2));
    // lift the mid-tones a little so lawns and walls stay apart
    float lum = clamp((dot(c, vec3(0.299, 0.587, 0.114)) - 0.45) * 1.35 + 0.52, 0.0, 1.0);
    vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
    float r = length(p) / length(vec2(uRes.x / uRes.y, 1.0) * 0.5);
    lum *= 1.0 - uVignette * 0.7 * smoothstep(0.35, 1.05, r);
    float ink = lum > bayer4(cell) + 0.02 ? 1.0 : 0.0;

    // outlines where the next cell over is much nearer or farther
    vec2 step = uCell / uRes;
    float d0 = viewDepth(uv);
    float jump = max(abs(viewDepth(uv + vec2(step.x, 0.0)) - d0), abs(viewDepth(uv + vec2(0.0, step.y)) - d0)) / max(d0, 0.001);
    if (jump > 0.09 && d0 < uFar * 0.55) ink = 0.0;

    gl_FragColor = vec4(vec3(ink), 1.0);
  }
`;

export function OneBitEffects({ finish }: { finish: Finish }) {
  const { gl, size, scene, camera } = useThree();
  const pass = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) });
    const material = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: ONE_BIT,
      uniforms: {
        tColor: { value: target.texture },
        tDepth: { value: target.depthTexture },
        uRes: { value: new THREE.Vector2(1, 1) },
        uCell: { value: 2 },
        uNear: { value: 0.5 },
        uFar: { value: 3000 },
        uVignette: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const screen = new THREE.Scene();
    screen.add(quad);
    return { target, material, quad, screen, screenCamera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }, []);
  useEffect(
    () => () => {
      pass.target.depthTexture?.dispose();
      pass.target.dispose();
      pass.material.dispose();
      pass.quad.geometry.dispose();
    },
    [pass],
  );
  useEffect(() => {
    const dpr = gl.getPixelRatio();
    const w = Math.round(size.width * dpr);
    const h = Math.round(size.height * dpr);
    pass.target.setSize(w, h);
    pass.material.uniforms.uRes.value.set(w, h);
    pass.material.uniforms.uCell.value = Math.max(2, Math.round(2 * dpr));
  }, [gl, size, pass]);

  useFrame(() => {
    const cam = camera as THREE.PerspectiveCamera;
    pass.material.uniforms.uNear.value = cam.near;
    pass.material.uniforms.uFar.value = cam.far;
    pass.material.uniforms.uVignette.value = finish.vignette;
    gl.setRenderTarget(pass.target);
    gl.render(scene, cam);
    gl.setRenderTarget(null);
    gl.render(pass.screen, pass.screenCamera);
    develop(gl);
  }, 1);
  return null;
}
