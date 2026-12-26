/* snowy — whether the ground at a point holds snow deep enough to take a
   mark: snow lying (winter), and bare ground under it, not a path, a car
   park, a bridge deck or a roof (those are cleared, or too thin). */

import { SNOW } from './materials';
import { floorAt, groundAt } from './world';

/** The colour of a mark pressed into snow: its shadowed hollow */
export const SNOW_MARK = '#7d8aa0';

/** It's snowy out: snow lying, where you are (what there is to throw, or not: brawl.ts) */
export const snowOut = () => SNOW.amount.value >= 0.3;

export function onSnow(x: number, z: number, y: number): boolean {
  if (!snowOut()) return false;
  const ground = groundAt(x, z);
  return y - ground < 0.3 && floorAt(x, z).y - ground < 0.03;
}
