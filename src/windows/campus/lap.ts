/* lap — a river's own small chop, and a lake's: as numbers for what floats on
   it (water.ts), and in the shader that draws it (baySea.ts). */

/** A river's own small chop: the wind on it, and what's gone by */
const LAP: [number, number, number, number][] = [
  [0.82, 0.57, 7.3, 0.022],
  [-0.35, 0.94, 4.6, 0.014],
  [0.97, -0.24, 12.5, 0.02],
];
const lapSpeed = (length: number) => Math.sqrt((9.8 * 2 * Math.PI) / length) * 0.7;
export function lapAt(x: number, z: number, t: number): number {
  let y = 0;
  for (const [ux, uz, length, high] of LAP) y += high * Math.sin(((ux * x + uz * z) * 2 * Math.PI) / length - lapSpeed(length) * t);
  return y;
}
const f = (v: number) => v.toFixed(5);
export const LAP_GLSL = `
  float lap(vec2 at, float t) {
    return ${LAP.map(([ux, uz, length, high]) => `${f(high)} * sin(dot(vec2(${f(ux)}, ${f(uz)}), at) * ${f((2 * Math.PI) / length)} - ${f(lapSpeed(length))} * t)`).join('\n      + ')};
  }`;
