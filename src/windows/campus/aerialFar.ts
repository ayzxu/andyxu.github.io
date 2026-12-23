/* aerialFar — the campus from a distance, as it is from the air.

   The campus is drawn by hand: its lawns striped by the mower, its roofs in
   their own membranes and tiles. Close to, that's better than any
   photograph. From across the Cut, or from the air, a photograph is the
   real thing: the paths worn across the grass, each roof's own plant and
   skylights, the car parks full. So the ground and the roofs take on the
   aerial photograph of the campus (public/campus-aerial.jpg, from
   tools/campus/fetch-aerial.mjs) as they recede, and are wholly it by 500 m.

   Not under snow, though: the photograph was taken in summer. */

import * as THREE from 'three';
import { SNOW } from './materials';
import { CORE } from './world';

let shared: THREE.Texture | null = null;

/** The photograph, loaded once and shared */
export function campusAerial(): THREE.Texture {
  if (shared) return shared;
  shared = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}campus-aerial.jpg`);
  shared.colorSpace = THREE.SRGBColorSpace;
  // (its first row is the map's north edge)
  shared.flipY = false;
  shared.anisotropy = 8;
  return shared;
}

/** How near the photograph starts to show, and where it's all there is (m) */
const FROM = 140;
const TO = 520;

/** Teach a material to become the photograph with distance. `after`: the
    line of its fragment shader the mix goes after (its colour is settled by
    then); it's added to whatever patch the material already has. */
export function aerialFarPatch(material: THREE.Material, key: string, after = '#include <color_fragment>') {
  const before = material.onBeforeCompile;
  const beforeKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uAerial = { value: campusAerial() };
    shader.uniforms.uAerialBox = { value: new THREE.Vector4(CORE.minX, CORE.minZ, CORE.maxX - CORE.minX, CORE.maxZ - CORE.minZ) };
    shader.uniforms.uAerialSnow = SNOW.amount;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAerialAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAerialAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAerialAt;\nuniform sampler2D uAerial;\nuniform vec4 uAerialBox;\nuniform float uAerialSnow;')
      .split(after)
      .join(
        `${after}
        {
          float aFar = smoothstep(${FROM.toFixed(1)}, ${TO.toFixed(1)}, length(vViewPosition)) * (1.0 - uAerialSnow);
          vec2 aUv = (vAerialAt.xz - uAerialBox.xy) / uAerialBox.zw;
          if (aFar > 0.0 && aUv.x > 0.0 && aUv.x < 1.0 && aUv.y > 0.0 && aUv.y < 1.0) {
            vec3 aPhoto = texture2D(uAerial, aUv).rgb;
            // (lifted as the city's is: cityGround.ts)
            float aLum = dot(aPhoto, vec3(0.2126, 0.7152, 0.0722));
            aPhoto = mix(vec3(aLum), aPhoto, 1.18) * mix(1.12, 0.66, smoothstep(0.22, 0.75, aLum));
            diffuseColor.rgb = mix(diffuseColor.rgb, aPhoto, aFar);
          }
        }`,
      );
  };
  material.customProgramCacheKey = () => `${beforeKey.call(material)}|${key}`;
  material.needsUpdate = true;
}
