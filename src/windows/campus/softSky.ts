/* softSky — three's sky, with the glare taken off it.

   The sky shader adds up all the light scattered towards you with nothing to
   hold it back, so a good third of the sky round the sun comes out several
   times whiter than white. That whole patch then counted as a light in its
   own right: the bloom spread it over everything stood in front of it (a
   white veil over the roofs, the trees, your own back), and the reflections
   had a second sun in them, laid over the real one's shine.

   Here the light rolls off instead, as film does: the sky's just as it was up
   to SHOULDER, and above that it closes on TOP and never gets past it, so
   there's blue and cloud left right up to the sun. Only the sun itself is
   brighter, with a small soft glow about it. */

import { Sky } from 'three/examples/jsm/objects/Sky.js';

/** How bright the sky gets before it starts to roll off, and the most it ever is */
const SHOULDER = 0.9;
const TOP = 1.9;

const OUT = 'gl_FragColor = vec4( texColor, 1.0 );';

/** A sky `size` across; `sun`: whether the sun's own disc is drawn in it (not
    in what's reflected: the sunlight already makes its own highlights) */
export function softSky(size: number, sun = true): Sky {
  const sky = new Sky();
  sky.scale.setScalar(size);
  const m = sky.material;
  m.uniforms.showSunDisc.value = 0;
  m.uniforms.sunGlow = { value: sun ? 1 : 0 };
  if (m.fragmentShader.includes(OUT)) {
    m.fragmentShader = m.fragmentShader.replace('uniform float showSunDisc;', 'uniform float showSunDisc;\n\t\tuniform float sunGlow;').replace(
      OUT,
      /* glsl */ `
      float peak = max( texColor.r, max( texColor.g, texColor.b ) );
      if ( peak > ${SHOULDER.toFixed(3)} ) {
        float room = ${(TOP - SHOULDER).toFixed(3)};
        texColor *= ( ${SHOULDER.toFixed(3)} + room * ( 1.0 - exp( ( ${SHOULDER.toFixed(3)} - peak ) / room ) ) ) / peak;
      }
      // the sun (a degree across, soft-edged), and the glow round it, more of it when it's low
      float away = acos( clamp( cosTheta, -1.0, 1.0 ) );
      float up = smoothstep( -0.03, 0.02, vSunDirection.y ) * sunGlow;
      vec3 warm = mix( vec3( 1.0, 0.72, 0.42 ), vec3( 1.0, 0.96, 0.88 ), smoothstep( 0.02, 0.35, vSunDirection.y ) );
      texColor += warm * up * ( 7.0 * ( 1.0 - smoothstep( 0.0065, 0.0105, away ) ) + mix( 1.7, 1.0, smoothstep( 0.05, 0.3, vSunDirection.y ) ) * ( 0.7 * exp( away * -18.0 ) + 0.3 * exp( away * -5.0 ) ) );
      ${OUT}`,
    );
  }
  return sky;
}
