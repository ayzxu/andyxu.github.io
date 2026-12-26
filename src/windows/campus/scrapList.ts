/* scrapList — who's got anything of a fight about them (scrap.ts). On its own,
   with nothing it needs, so that the crowd can ask without the whole of a
   fight being there before the crowd is. */

import type { Person } from './crowdSim';

/** Everyone who's been hit, till they're over it */
export const scraps: Person[] = [];
/** How many of them have their hands up */
export const fighting = () => scraps.reduce((n, w) => n + (w.scrap?.angry ? 1 : 0), 0);
