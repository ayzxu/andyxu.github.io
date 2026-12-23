/* landPatch — what everything drawn beyond the chunks shares (FarLand.tsx's
   whole-world picture, OutskirtsScene.tsx's middle distance): where the
   camera is and how far the chunks reach, and the shader that cuts the land
   away there. */

import * as THREE from 'three';
import { SNOW } from './materials';
import { CORE } from './world';

export type LandUniforms = { uEye: { value: THREE.Vector2 }; uHole: { value: number }; uCore: { value: THREE.Vector4 }; uDusk: { value: number }; uSea: { value: number } };

/** Where the camera is and how far the chunks reach, for everything drawn
    beyond them (FarLand keeps these up to date) */
export const LAND: LandUniforms = {
  uEye: { value: new THREE.Vector2() },
  uHole: { value: 0 },
  uCore: { value: new THREE.Vector4(CORE.minX + 8, CORE.minZ + 8, CORE.maxX - 8, CORE.maxZ - 8) },
  /** 0 by day, 1 from golden hour on: the haze the far land fades into is dimmer then (OutskirtsScene sets it) */
  uDusk: { value: 0 },
  /** land lower than this isn't drawn: the sea's own water is (baySea.ts) */
  uSea: { value: -1e4 },
};

/** Teach a material that wears a picture of the land to be cut away where
    the chunks are, and sunk `sink` m round the cut (out to `under` m from
    the camera, if that's further) */
export function landPatch(m: THREE.MeshStandardMaterial, key: string, sink: number, uniforms: LandUniforms = LAND, under = 0) {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.uLandSnow = SNOW.amount;
    shader.uniforms.uLandSnowColour = SNOW.colour;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uEye;\nuniform float uHole;\nvarying vec2 vFarAt;\nvarying float vFarUp;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFarAt = (modelMatrix * vec4(transformed, 1.0)).xz;
        vFarUp = transformed.y;
        // (down out of the way of the chunks' own ground, round the cut)
        // (and, for the land that lies under another's, as far out as that one goes: \`under\`)
        float fOut = max(uHole, ${under.toFixed(1)});
        transformed.y -= ${sink.toFixed(1)} * (1.0 - smoothstep(fOut, fOut + 520.0, distance(vFarAt, uEye)));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uEye;\nuniform float uHole;\nuniform vec4 uCore;\nuniform float uLandSnow;\nuniform vec3 uLandSnowColour;\nuniform float uDusk;\nuniform float uSea;\nvarying vec2 vFarAt;\nvarying float vFarUp;')
      .replace(
        '#include <map_fragment>',
        `if (distance(vFarAt, uEye) < uHole || vFarUp < uSea) discard;
        if (vFarAt.x > uCore.x && vFarAt.x < uCore.z && vFarAt.y > uCore.y && vFarAt.y < uCore.w) discard;
        #include <map_fragment>
        // (lifted as the near ground's picture is: cityGround.ts)
        float fLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = mix(vec3(fLum), diffuseColor.rgb, 1.18) * mix(1.12, 0.66, smoothstep(0.22, 0.75, fLum));
        // (the photographs are summer's: under snow the land is mostly white, the dark of roads and woods showing through)
        diffuseColor.rgb = mix(diffuseColor.rgb, uLandSnowColour * (0.72 + 0.4 * fLum), uLandSnow * 0.86);`,
      )
      .replace(
        '#include <fog_fragment>',
        // (the low sun's haze is bright only toward the sun: hills kilometres off, faded all the
        // way into it, would stand pale as dunes against the dark side of the sky. So it dims with
        // distance, from where the chunks stop, whose own haze it must match there)
        `#ifdef USE_FOG
          float fDim = uDusk * smoothstep(uHole + 150.0, uHole + 1100.0, distance(vFarAt, uEye));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * (1.0 - vec3(0.72, 0.7, 0.6) * fDim), smoothstep(fogNear, fogFar, vFogDepth));
        #endif`,
      );
  };
  m.customProgramCacheKey = () => key;
}

