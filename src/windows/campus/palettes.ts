/* palettes — the flat colours of the ground, the paths and the car parks, in
   each look. Shared by the campus (CampusScene.tsx) and what lies round it
   (OutskirtsScene.tsx), so the two meet in the same colours. */

import * as THREE from 'three';

export function palettes(modern: boolean) {
  const c = (s: string) => new THREE.Color(s);
  return modern
    ? {
        // (the shaders score, mottle and wear these: from the reference's
        // lawn #5e8a3a, concrete #b8b4ab and asphalt #4a4b4d)
        ground: { pavement: c('#aea99d'), lawn: c('#5a8538'), lawnDry: c('#78893f'), woods: c('#3d5a2a') },
        paths: { road: c('#4c4d50'), walk: c('#c6c1b6'), deck: c('#bdb7ab') },
        lots: { parking: c('#5d5e61'), plaza: c('#c4beb2') },
        concrete: '#a9a49b',
      }
    : {
        // greys chosen so each surface dithers to its own density
        ground: { pavement: c('#dcdcdc'), lawn: c('#9c9c9c'), lawnDry: c('#a9a9a9'), woods: c('#5c5c5c') },
        paths: { road: c('#474747'), walk: c('#f4f4f4'), deck: c('#ececec') },
        lots: { parking: c('#8a8a8a'), plaza: c('#e6e6e6') },
        concrete: '#c4c4c4',
      };
}
