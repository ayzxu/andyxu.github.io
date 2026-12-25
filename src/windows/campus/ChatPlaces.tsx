/* ChatPlaces — keeps what everyone's saying (chat.ts) over their heads: each
   frame, where on the screen that is, once the camera's where it's going to be. */

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { heads, overHeads, YOU } from './chat';
import { placeSaid, spread, type Box, type Put } from './chatPlace';
import type { PlayerState } from './runner';
import { yourself } from './yourself';

/** how high it is stood up, and that much over your neck (m) */
const HEAD = 2.02;
const OVER = 0.52;
/** the camera nearer your head than this, it's your own eyes you're looking out of (m) */
const EYES = 1.1;

const v = new THREE.Vector3();

type Placed = Box & Put & { el: HTMLElement; far: number };

export function ChatPlaces({ player, touch }: { player: React.RefObject<PlayerState>; touch: boolean }) {
  const all = useRef<Placed[]>([]);
  useFrame(({ camera, size }) => {
    const s = player.current;
    const you = heads.get(YOU) ?? { x: 0, y: 0, z: 0 };
    // (wherever your head's got to: up at a rim, down on the grass, over a board)
    if (yourself.rig) yourself.rig.neck.getWorldPosition(v);
    else v.set(s.x, s.y + HEAD - OVER, s.z);
    you.x = v.x;
    you.y = v.y + OVER;
    you.z = v.z;
    heads.set(YOU, you);
    if (!overHeads.size) return;
    camera.updateMatrixWorld();
    const lens = camera as THREE.PerspectiveCamera;
    const tan = Math.tan((lens.fov * Math.PI) / 360) / lens.zoom;
    const list = all.current;
    list.length = 0;
    for (const [id, el] of overHeads) {
      const at = heads.get(id);
      el.hidden = !at;
      if (!at) continue;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const far = camera.position.distanceTo(v.set(at.x, at.y, at.z));
      v.applyMatrix4(camera.matrixWorldInverse);
      const p: Placed = { x: 0, y: 0, w, h, k: 1, edge: false, el, far };
      placeSaid(v.x, v.y, -v.z, tan, size.width, size.height, w, h, p);
      if (id === YOU) {
        const writing = el.querySelector('input');
        if (far < EYES || p.edge) {
          // (looking out of your own eyes: low in the middle of the picture)
          p.x = size.width / 2;
          p.y = size.height * 0.7;
          p.k = 1;
          p.edge = false;
        }
        // (at the chess table: over your head, between the board and what's along the bottom)
        if (s.seat) Object.assign(p, { x: size.width / 2, y: size.height - 20 - (document.querySelector<HTMLElement>('.campus-table-bar')?.offsetHeight ?? 0), k: 1, edge: false });
        // (a phone's keyboard comes up over the bottom half)
        if (writing && touch) p.y = Math.min(p.y, Math.max(130, size.height * 0.36));
        if (writing) p.k = 1;
        // (yours stays put, whoever else is talking)
        p.far = 0;
      }
      p.w = w * p.k;
      p.h = h * p.k;
      list.push(p);
    }
    list.sort((a, b) => a.far - b.far);
    const foot = list.map((p) => p.y);
    spread(list);
    list.forEach((p, i) => {
      const { el, far } = p;
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%) scale(${p.k.toFixed(3)})`;
      // (not pointing down at whoever said it, if that's not where they are)
      const loose = String(p.edge || foot[i] - p.y > 6);
      if (el.dataset.edge !== loose) el.dataset.edge = loose;
      const off = p.edge || far > 45 ? `${far < 1000 ? `${Math.max(5, Math.round(far / 5) * 5)} m` : `${(far / 1000).toFixed(1)} km`} away` : '';
      const how = el.querySelector<HTMLElement>('.campus-say-far');
      if (how && how.textContent !== off) how.textContent = off;
    });
  });
  return null;
}
