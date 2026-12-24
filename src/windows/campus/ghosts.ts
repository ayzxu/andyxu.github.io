/* ghosts — how the real people on the campus are told from the crowd: each
   is a ghost, see-through and lit from inside in a colour of their own (one
   for each look the room hands out, onlineProtocol.ts), which is what
   they're called by, too. */

import * as THREE from 'three';
import { LOOKS } from './onlineProtocol';

export const GHOSTS: { name: string; glow: string }[] = [
  { name: 'Teal', glow: '#35e0cf' },
  { name: 'Amber', glow: '#ffb938' },
  { name: 'Green', glow: '#6fe87c' },
  { name: 'Violet', glow: '#b08cff' },
  { name: 'Coral', glow: '#ff7f66' },
  { name: 'Silver', glow: '#dbe9ff' },
  { name: 'Pink', glow: '#ff8fce' },
  { name: 'Blue', glow: '#5fb0ff' },
];
export const ghostOf = (look: number) => GHOSTS[((look % LOOKS) + LOOKS) % LOOKS];

/* --- What they're carrying (a backpack, the jetpack and its wings) ------------------ */

const carried = new Map<string, THREE.MeshStandardMaterial>();
/** Its material, for a ghost of this look (shared: there are only ever a few) */
export function ghostly(look: number): THREE.MeshStandardMaterial {
  const { glow } = ghostOf(look);
  let m = carried.get(glow);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 0.9, roughness: 0.6, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide });
    carried.set(glow, m);
  }
  return m;
}

/* --- A light over the ones a long way off --------------------------------------------- */

/** from here they start to be marked, and by here they fully are (m) */
const LIT_FROM = 14;
const LIT_BY = 38;
/** how big it is: this much of the view's height */
const LIGHT = 0.026;

let glowMap: THREE.CanvasTexture | null = null;
function softDot(): THREE.CanvasTexture {
  if (glowMap) return glowMap;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.22, 'rgba(255,255,255,0.95)');
  r.addColorStop(0.34, 'rgba(255,255,255,0.35)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  glowMap = new THREE.CanvasTexture(c);
  glowMap.colorSpace = THREE.SRGBColorSpace;
  return glowMap;
}
/** One of them: over someone's head, seen through whatever's in between */
export function makeLight(look: number): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: ghostOf(look).glow, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
  s.renderOrder = 8;
  s.visible = false;
  return s;
}
/* --- Nobody's looking at their page ----------------------------------------------------- */

let afkMap: THREE.CanvasTexture | null = null;
function afk(): THREE.CanvasTexture {
  if (afkMap) return afkMap;
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 88;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(14, 18, 24, 0.82)';
  g.beginPath();
  g.roundRect(4, 4, 184, 80, 40);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = '800 48px system-ui, "Helvetica Neue", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('AFK', 96, 46);
  afkMap = new THREE.CanvasTexture(c);
  afkMap.colorSpace = THREE.SRGBColorSpace;
  return afkMap;
}
/** For over the head of somebody who's here, but not looking: so that nobody thinks they're being ignored */
export function makeAfk(): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: afk(), transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  s.renderOrder = 8;
  s.visible = false;
  return s;
}
/** Put over (x, y, z): as big as it'd be there, but never too small to read, till they're a long way off */
export function placeAfk(s: THREE.Sprite, x: number, y: number, z: number, far: number, tall: number) {
  s.visible = far < 60;
  if (!s.visible) return;
  const h = Math.max(0.17, far * tall * 0.026);
  s.position.set(x, y + h / 2, z);
  s.scale.set((h * 192) / 88, h, 1);
}

/** How brightly it shows, that far off */
export const lightAt = (far: number) => THREE.MathUtils.smoothstep(far, LIT_FROM, LIT_BY);
/** The light put over (x, y, z), `far` from the camera, whose view's this tall at 1 m */
export function placeLight(s: THREE.Sprite, x: number, y: number, z: number, far: number, tall: number) {
  const k = lightAt(far);
  s.visible = k > 0.01;
  if (!s.visible) return;
  s.material.opacity = k * 0.95;
  s.position.set(x, y, z);
  const size = far * tall * LIGHT;
  s.scale.set(size, size, 1);
}
