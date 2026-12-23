/* bayAir — San Francisco's air: clear enough by day to see across the bay,
   and the fog that lies on the ocean and comes in through the Golden Gate,
   thick in the morning, a low tongue under the bridge by afternoon.

   The fog's a pass over the finished picture: along each line of sight, how
   much of the bank it goes through before it meets something solid. So from
   the hills it's a white floor with the bridge's towers standing out of it,
   and down in it the street fades out a few hundred metres off. It's worked
   out at half size, then laid over the picture so its edges keep to what's
   in front. */

import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { toward, type Climate, type Lighting, type TimeOfDay } from './graphics';

const c = (s: string) => new THREE.Color(s);

/** The light of a time of day as it is by the bay, in place: less haze, less cloud */
export function bayLight(l: Lighting, time: TimeOfDay): Lighting {
  const day = time !== 'night';
  l.fogNear = time === 'afternoon' ? 700 : 450;
  l.fogFar = time === 'afternoon' ? 16500 : time === 'night' ? 13000 : 12500;
  l.fog.lerp(c(day ? (time === 'golden' ? '#e6bd9c' : '#b4cce4') : '#101a30'), 0.75);
  l.clouds *= time === 'afternoon' ? 0.45 : 0.7;
  if (day && time !== 'golden') {
    l.turbidity = Math.min(l.turbidity, 2.8);
    l.rayleigh = Math.max(l.rayleigh, 1.45);
  }
  if (time === 'golden') {
    // (a little earlier in the evening than on the campus: with the sun any
    // lower the hills would have every street in shadow)
    l.light = toward(262, 15);
    l.skySun = toward(262, 6);
    l.hemiIntensity = 0.95;
    l.envIntensity = 0.5;
    l.exposure = 0.84;
  }
  return l;
}

/** Whether the haze is lit from one side (hazeToward), so nothing further off needs to dim it again */
export const hazeTurned = { on: false };
const AWAY = new THREE.Vector3(0.3, 0.34, 0.46);
const forward = new THREE.Vector3();
/** The haze at the end of the day, in place, for where the camera looks: gold toward the sun, a dim mauve with your back to it */
export function hazeToward(fog: THREE.Color, camera: THREE.Camera, sun: THREE.Vector3) {
  camera.getWorldDirection(forward);
  const [a, b] = [Math.hypot(forward.x, forward.z) || 1, Math.hypot(sun.x, sun.z) || 1];
  const away = smooth(0.1, 0.9, 0.5 - (0.5 * (forward.x * sun.x + forward.z * sun.z)) / (a * b));
  fog.setRGB(fog.r * (1 + (AWAY.x - 1) * away), fog.g * (1 + (AWAY.y - 1) * away), fog.b * (1 + (AWAY.z - 1) * away));
}

/** How far the haze may reach, and the camera's far plane, for a render
    distance: by the bay the slider's top is the horizon */
export const airReach = (distance: number, climate?: Climate) => (climate === 'bay' ? distance * (16500 / 3200) : distance);
export const farPlane = (distance: number, climate?: Climate) => (climate === 'bay' ? Math.max(distance * 1.06 + 40, distance * 17) : distance * 1.06 + 40);

/** How much fog there is at each time of day: how thick, how high its top
    stands in the Gate (m), how far in over the city it's come, and where on
    the ocean it starts (how far in from the beach, m: less than 0 is out at sea) */
export const FOG: Record<TimeOfDay, { thick: number; top: number; inland: number; shore: number }> = {
  morning: { thick: 0.95, top: 150, inland: 0.72, shore: 2160 },
  afternoon: { thick: 0.7, top: 62, inland: 0.1, shore: -2300 },
  golden: { thick: 0.85, top: 104, inland: 0.12, shore: -1200 },
  night: { thick: 0.8, top: 120, inland: 0.55, shore: 1200 },
};

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Where the bank lies (the city's own metres), 0…1: all over the ocean, a tongue in through the Gate, and over the Sunset as far as `shore` lets it */
const cover = (x: number, z: number, inland: number, shore: number) => {
  const ocean = smooth(-6900 + shore, -9400 + shore, x + Math.max(0, z - 3000) * 0.15);
  // (the strait's middle, running in from the west-south-west)
  const along = smooth(-1200 - 2200 * (1 - inland), -5600, x);
  const middle = -4480 - (x + 5200) * 0.17;
  const width = 900 + Math.max(0, -5200 - x) * 0.6;
  const strait = along * (1 - smooth(width * 0.55, width * 1.25, Math.abs(z - middle)));
  return Math.max(ocean, strait);
};

/** The same lumps the sheets are cut by, near enough */
const lump = (x: number, z: number, t: number) => 0.5 + 0.25 * Math.sin(x * 0.0021 + t * 0.004) + 0.25 * Math.sin(z * 0.0027 - x * 0.0011 + t * 0.003);

/** How much of the sun the fog takes at a place, in it or under it, 0…1 (x in the campus's frame, `dx` the city's shift) */
export function fogAt(x: number, y: number, z: number, t: number, time: TimeOfDay, dx: number): number {
  const f = FOG[time];
  const k = cover(x - dx, z, f.inland, f.shore);
  if (k <= 0.02) return 0;
  const top = f.top * (0.35 + 0.65 * k) * (0.72 + 0.5 * lump(x - dx, z, t));
  return k * f.thick * (1 - smooth(top - 30, top + 8, y));
}

function noise(): THREE.DataTexture {
  const n = 256;
  const data = new Uint8Array(n * n * 4);
  const hash = (i: number, j: number, k: number) => {
    let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 974711)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const octave = (x: number, y: number, per: number, k: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [smooth(0, 1, x - i), smooth(0, 1, y - j)];
    const at = (a: number, b: number) => hash(((a % per) + per) % per, ((b % per) + per) % per, k);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let [v, a, sum] = [0, 1, 0];
      for (let k = 0, per = 6; k < 5; k++, per *= 2, a *= 0.55) {
        v += a * octave((i / n) * per, (j / n) * per, per, k);
        sum += a;
      }
      const o = (j * n + i) * 4;
      data[o] = data[o + 1] = data[o + 2] = Math.round((v / sum) * 255);
      data[o + 3] = 255;
    }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const WHITE = new THREE.Color();
const f = (v: number) => v.toFixed(4);
const SCREEN = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** How far off something is (m), from the depth picture */
const FAR_OFF = `
  float farOff(vec2 uv) {
    float z = texture2D(tDepth, uv).x;
    return z >= 1.0 ? 1e6 : (uNear * uFar) / (uFar - z * (uFar - uNear));
  }`;

/** The bank, laid over a finished picture. `depth` is the picture's own depth, `steps` how closely it's looked through */
export class BayFogPass extends Pass {
  depth: () => THREE.Texture | null;
  private camera: THREE.PerspectiveCamera;
  private scale: number;
  private picture = noise();
  private low = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  private march: THREE.ShaderMaterial;
  private lay: THREE.ShaderMaterial;
  private quad = new FullScreenQuad();
  private fresh = true;

  constructor(camera: THREE.PerspectiveCamera, depth: () => THREE.Texture | null, steps: number, scale: number) {
    super();
    this.camera = camera;
    this.depth = depth;
    this.scale = scale;
    const shared = { tDepth: { value: null as THREE.Texture | null }, uNear: { value: 0.1 }, uFar: { value: 1000 } };
    this.march = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        ...shared,
        uNoise: { value: this.picture },
        uView: { value: new THREE.Matrix4() },
        uRay: { value: new THREE.Vector2() },
        uEyeAt: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uTop: { value: 0 },
        uThick: { value: 0 },
        uInland: { value: 0 },
        uShore: { value: 0 },
        uSun: { value: new THREE.Vector3() },
        uGlow: { value: new THREE.Color() },
        uShade: { value: new THREE.Color() },
        uLit: { value: new THREE.Color() },
        uHaze: { value: new THREE.Vector2() },
        uHazeColour: { value: new THREE.Color() },
      },
      vertexShader: SCREEN,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tDepth; uniform float uNear; uniform float uFar;
        uniform sampler2D uNoise; uniform mat4 uView; uniform vec2 uRay; uniform vec3 uEyeAt;
        uniform float uTime; uniform float uTop; uniform float uThick; uniform float uInland; uniform float uShore;
        uniform vec3 uSun; uniform vec3 uGlow; uniform vec3 uShade; uniform vec3 uLit; uniform vec2 uHaze; uniform vec3 uHazeColour;
        ${FAR_OFF}
        float cover(vec2 p) {
          float ocean = 1.0 - smoothstep(-9400.0 + uShore, -6900.0 + uShore, p.x + max(0.0, p.y - 3000.0) * 0.15);
          float along = 1.0 - smoothstep(-5600.0, -1200.0 - 2200.0 * (1.0 - uInland), p.x);
          float middle = -4480.0 - (p.x + 5200.0) * 0.17;
          float width = 900.0 + max(0.0, -5200.0 - p.x) * 0.6;
          return max(ocean, along * (1.0 - smoothstep(width * 0.55, width * 1.25, abs(p.y - middle))));
        }
        void main() {
          vec3 to = normalize((uView * vec4((vUv * 2.0 - 1.0) * uRay, -1.0, 0.0)).xyz);
          vec3 ahead = normalize((uView * vec4(0.0, 0.0, -1.0, 0.0)).xyz);
          float end = min(farOff(vUv) / max(0.05, dot(to, ahead)), 11000.0);
          // the part of the way that's between the water and the highest the bank gets
          float roof = uTop * 1.5;
          float a = 0.0;
          if (uEyeAt.y > roof) {
            if (to.y > -1e-4) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
            a = (roof - uEyeAt.y) / to.y;
          } else if (to.y > 1e-4) end = min(end, (roof - uEyeAt.y) / to.y);
          if (to.y < -1e-4) end = min(end, (-4.0 - uEyeAt.y) / to.y);
          // (and west of where it can reach)
          float east = -900.0;
          if (uEyeAt.x > east) {
            if (to.x > -1e-4) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
            a = max(a, (east - uEyeAt.x) / to.x);
          } else if (to.x > 1e-4) end = min(end, (east - uEyeAt.x) / to.x);
          if (end <= a) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 light = vec3(0.0);
          float clear = 1.0;
          float before = a;
          float toSun = max(0.0, dot(to, uSun));
          vec3 glow = uGlow * (0.34 * pow(toSun, 6.0) + 0.55 * pow(toSun, 48.0));
          for (int i = 0; i < ${Math.round(steps)}; i++) {
            float s = (float(i) + 1.0) / ${f(steps)};
            float next = a + (end - a) * s * mix(s, 1.0, 0.35);
            float t = mix(before, next, jitter);
            vec3 p = uEyeAt + to * t;
            float k = cover(p.xz);
            if (k > 0.01) {
              vec2 drift = vec2(uTime * 5.0, -uTime * 1.1);
              float big = texture2D(uNoise, (p.xz - drift * 0.6) / 5200.0).r;
              float mid = texture2D(uNoise, (p.xz - drift + p.y * 1.4) / 1500.0).r;
              float small = texture2D(uNoise, (p.xz - drift * 1.4 - p.y * 0.9) / 410.0).r;
              float lumps = big * 0.4 + mid * 0.36 + small * 0.24;
              float top = uTop * (0.35 + 0.65 * k) * clamp(2.9 * lumps - 0.42, 0.12, 1.5);
              float under = top - p.y;
              // (it's cloud more than fog: under it, on the ground, you can see down the street)
              float thick = smoothstep(-4.0, 34.0, under) * mix(0.16, 1.0, smoothstep(6.0, 58.0, p.y)) * smoothstep(0.0, 0.42, k + (mid - 0.5) * 0.3) * uThick * 0.0125;
              if (thick > 1e-5) {
                float gone = exp(-thick * (next - before));
                // the sun gets in from the top, and the sky from all round
                float lit = exp(-max(0.0, under) * 0.021);
                vec3 colour = mix(uShade, uLit, lit * (0.7 + 0.6 * (small - 0.2))) + glow * (0.35 + 0.65 * lit);
                colour = mix(colour, uHazeColour, smoothstep(uHaze.x, uHaze.y, t));
                light += clear * (1.0 - gone) * colour;
                clear *= gone;
                if (clear < 0.01) break;
              }
            }
            before = next;
          }
          gl_FragColor = vec4(light, clear);
        }`,
    });
    this.lay = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { ...shared, tDiffuse: { value: null }, tFog: { value: this.low.texture }, uLow: { value: new THREE.Vector2(4, 4) } },
      vertexShader: SCREEN,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tDiffuse; uniform sampler2D tFog; uniform sampler2D tDepth; uniform vec2 uLow; uniform float uNear; uniform float uFar;
        ${FAR_OFF}
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          // sixteen of the small picture's pixels round this one, those at about its own distance counting most
          float here = log(farOff(vUv));
          vec2 at = floor(vUv * uLow - 1.5) + 0.5;
          vec4 fog = vec4(0.0);
          float sum = 0.0;
          for (int j = 0; j < 4; j++)
            for (int i = 0; i < 4; i++) {
              vec2 uv = (at + vec2(float(i), float(j))) / uLow;
              vec2 off = (uv - vUv) * uLow;
              float w = exp(-dot(off, off) * 0.16) / (0.02 + abs(log(farOff(uv)) - here));
              fog += texture2D(tFog, uv) * w;
              sum += w;
            }
          fog /= sum;
          gl_FragColor = vec4(c.rgb * fog.a + fog.rgb, c.a);
        }`,
    });
  }

  setSize(w: number, h: number) {
    const [a, b] = [Math.max(4, Math.round(w * this.scale)), Math.max(4, Math.round(h * this.scale))];
    this.low.setSize(a, b);
    this.lay.uniforms.uLow.value.set(a, b);
  }

  /** The bank for this moment: `dx` the city's own shift */
  now(time: number, l: Lighting, when: TimeOfDay, dx: number, dt: number) {
    const u = this.march.uniforms;
    const want = FOG[when];
    const k = this.fresh ? 1 : 1 - Math.exp(-dt * 0.8);
    this.fresh = false;
    u.uTime.value = time;
    u.uTop.value += (want.top - u.uTop.value) * k;
    u.uThick.value += (want.thick - u.uThick.value) * k;
    u.uInland.value += (want.inland - u.uInland.value) * k;
    u.uShore.value += (want.shore - u.uShore.value) * k;
    const cam = this.camera;
    u.uEyeAt.value.set(cam.position.x - dx, cam.position.y, cam.position.z);
    // lit by the sun on top, by the sky beneath
    const high = Math.max(0.3, l.light.y);
    u.uShade.value.copy(l.hemiSky).multiplyScalar(0.72 + 0.4 * l.hemiIntensity).lerp(l.fog, 0.35);
    u.uLit.value.copy(l.lightColor).multiplyScalar(0.55 + 0.6 * l.lightIntensity * high).lerp(l.hemiSky, 0.3);
    u.uGlow.value.copy(l.lightColor).multiplyScalar(0.22 * l.lightIntensity);
    // (it's whiter than the light it's in)
    const grey = u.uShade.value.r * 0.3 + u.uShade.value.g * 0.5 + u.uShade.value.b * 0.2;
    u.uShade.value.lerp(WHITE.setRGB(grey * 1.02, grey, grey * 1.08), 0.55);
    // (by night, only the city's own light on it)
    const dark = l.night;
    u.uShade.value.multiplyScalar(1 - 0.9 * dark);
    u.uLit.value.multiplyScalar(1 - 0.82 * dark);
    u.uSun.value.copy(l.light);
    u.uHaze.value.set(l.fogNear, l.fogFar);
    u.uHazeColour.value.copy(l.fog);
    if (hazeTurned.on) hazeToward(u.uHazeColour.value, cam, l.skySun);
  }

  render(gl: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const cam = this.camera;
    const u = this.march.uniforms;
    // (one set of these is shared by both)
    u.tDepth.value = this.depth();
    u.uNear.value = cam.near;
    u.uFar.value = cam.far;
    u.uView.value.copy(cam.matrixWorld);
    const tall = Math.tan((cam.fov * Math.PI) / 360) / cam.zoom;
    u.uRay.value.set(tall * cam.aspect, tall);
    this.quad.material = this.march;
    gl.setRenderTarget(this.low);
    this.quad.render(gl);
    this.lay.uniforms.tDiffuse.value = readBuffer.texture;
    this.quad.material = this.lay;
    gl.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(gl);
  }

  dispose() {
    this.low.dispose();
    this.march.dispose();
    this.lay.dispose();
    this.picture.dispose();
    this.quad.dispose();
  }
}
