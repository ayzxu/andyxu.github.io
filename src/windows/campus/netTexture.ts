/* netTexture — one hole of a net, to repeat over a sheet of it (the courts'
   and the hoops' in Sports.tsx, the soccer goals' in GoalNets.tsx). */

import * as THREE from 'three';

export function meshTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const g = canvas.getContext('2d')!;
  g.strokeStyle = 'rgba(245,245,240,1)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
