/* buildingMaterials — the walls, flat roofs and pitched roofs of each style
   of building, in each look. One recipe for the campus's buildings
   (CampusScene.tsx) and the ones beyond it (OutskirtsScene.tsx); the facade
   textures behind them are made once and shared (facades.ts). */

import * as THREE from 'three';
import { STYLES, type BuildingStyle } from './world';
import { facadeMaps, facadePatch, roofMembrane } from './facades';
import { ROOF_COLOURS, roofTiles, snowPatch } from './materials';

export type BuildingMaterials = Record<BuildingStyle, { walls: THREE.MeshStandardMaterial; roofs: THREE.MeshStandardMaterial; tiles: THREE.MeshStandardMaterial }>;

/** `tinted`: for buildings that carry colours of their own (the worlds
    beyond the campus): each roof in the colour it is from the air, and
    stucco walls in a street's few shades. Their roofs are plain colour, with
    no covering drawn over it. */
export function makeBuildingMaterials(aniso: number, modern: boolean, detail: boolean, tinted = false): BuildingMaterials {
  // finer facades and roofs, and windows with depth, above balanced
  const size = detail ? 512 : 256;
  const membrane = roofMembrane(size, aniso);
  return Object.fromEntries(
    STYLES.map((s) => {
      const maps = facadeMaps(s, aniso, size);
      let walls: THREE.MeshStandardMaterial;
      if (modern) {
        walls = new THREE.MeshStandardMaterial({
          map: maps.map,
          roughnessMap: maps.orm,
          metalnessMap: maps.orm,
          roughness: 1,
          metalness: 1,
          emissiveMap: maps.glow,
          emissive: '#ffffff',
          emissiveIntensity: 0,
        });
        facadePatch(walls, s, detail);
      } else walls = new THREE.MeshStandardMaterial({ map: maps.map, roughness: 0.88 });
      const roofs = new THREE.MeshStandardMaterial({ color: ROOF_COLOURS[s], map: membrane, roughness: 0.9 });
      // pitched roofs: seen from below where they overhang the walls too
      const tiles = new THREE.MeshStandardMaterial({ map: roofTiles(s, aniso), roughness: 0.78, side: THREE.DoubleSide });
      if (tinted) {
        walls.vertexColors = true;
        for (const m of [roofs, tiles]) {
          m.vertexColors = true;
          m.map = null;
          m.color.set('#ffffff');
        }
      }
      snowPatch(roofs, tinted ? 'outskirts-roof-snow' : 'campus-roof-snow');
      snowPatch(tiles, tinted ? 'outskirts-tiles-snow' : 'campus-tiles-snow');
      return [s, { walls, roofs, tiles }];
    }),
  ) as BuildingMaterials;
}

export function disposeBuildingMaterials(materials: BuildingMaterials) {
  for (const m of Object.values(materials)) {
    m.walls.dispose();
    m.roofs.dispose();
    m.tiles.dispose();
  }
}
