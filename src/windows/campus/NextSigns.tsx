/* NextSigns — over each court somebody's waiting at, a sign you can see from
   across campus: which game, and how many are here out of how many it takes
   (gotNext.ts). On the maps too, as a gold mark. */

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { hoopsCourt, tennisCourt } from './activities';
import { arena } from './arena';
import { mapBlips } from './campusMap';
import { goals } from './goal';
import { COURT_LABEL, lines, nextVersion, subscribeNext, yourCourt } from './gotNext';
import { lawnCourts } from './lawn';
import type { Court } from './onlineProtocol';
import { CHESS_TABLE, groundAt } from './world';

/** Where a court's sign goes: over the middle of it */
function courtAt(court: Court): { x: number; z: number } | null {
  switch (court) {
    case 'penalty':
      return goals()[0] ?? null;
    case 'volley':
      return lawnCourts().volley ?? null;
    case 'spike':
      return lawnCourts().spike ?? null;
    case 'hoops':
      return hoopsCourt();
    case 'tennis':
      return tennisCourt();
    case 'chess':
      return CHESS_TABLE;
  }
}

const W = 512;
const H = 168;
/** how high over the ground it is, and how big it's drawn: this much of the view's height, but never bigger than this (m) */
const HIGH = 8;
const SIZE = 0.1;
const BIGGEST = 11;

function draw(g: CanvasRenderingContext2D, title: string, under: string) {
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(14, 18, 24, 0.86)';
  g.beginPath();
  g.roundRect(4, 4, W - 8, H - 8, 26);
  g.fill();
  g.fillStyle = '#ffc72c';
  g.fillRect(4, 40, 10, H - 80);
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.font = '800 58px system-ui, "Helvetica Neue", Arial, sans-serif';
  g.fillText(title, 38, 60, W - 70);
  g.fillStyle = '#ffffff';
  g.font = '600 42px system-ui, "Helvetica Neue", Arial, sans-serif';
  g.fillText(under, 38, 116, W - 70);
}

export function NextSigns() {
  const seen = useSyncExternalStore(subscribeNext, nextVersion);
  const { camera } = useThree();
  const group = useMemo(() => new THREE.Group(), []);
  const signs = useMemo(() => new Map<Court, { sprite: THREE.Sprite; g: CanvasRenderingContext2D; map: THREE.CanvasTexture; said: string }>(), []);
  useEffect(() => {
    const on = lines().filter((l) => l.waiting);
    mapBlips.next.length = 0;
    for (const s of signs.values()) s.sprite.visible = false;
    for (const l of on) {
      const at = courtAt(l.court);
      if (!at) continue;
      mapBlips.next.push({ x: at.x, z: at.z });
      let s = signs.get(l.court);
      if (!s) {
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const map = new THREE.CanvasTexture(c);
        map.colorSpace = THREE.SRGBColorSpace;
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false, fog: false, toneMapped: false }));
        sprite.renderOrder = 9;
        sprite.position.set(at.x, groundAt(at.x, at.z) + HIGH, at.z);
        group.add(sprite);
        s = { sprite, g: c.getContext('2d')!, map, said: '' };
        signs.set(l.court, s);
      }
      const label = COURT_LABEL[l.court];
      const title = yourCourt() === l.court ? 'You’ve got next' : 'Got next';
      const under = `${label[0].toUpperCase()}${label.slice(1)} · ${l.waiting} of ${l.places}`;
      if (s.said !== title + under) {
        s.said = title + under;
        draw(s.g, title, under);
        s.map.needsUpdate = true;
      }
      s.sprite.visible = true;
    }
  }, [seen, group, signs]);
  useEffect(
    () => () => {
      for (const s of signs.values()) {
        s.map.dispose();
        s.sprite.material.dispose();
      }
      signs.clear();
      mapBlips.next.length = 0;
    },
    [signs],
  );
  useFrame(() => {
    // (not over a game you're in)
    group.visible = !arena.on;
    if (!group.visible) return;
    const tall = 2 * Math.tan((((camera as THREE.PerspectiveCamera).fov / 2) * Math.PI) / 180);
    for (const { sprite } of signs.values()) {
      if (!sprite.visible) continue;
      const h = Math.min(BIGGEST, camera.position.distanceTo(sprite.position) * tall * SIZE);
      sprite.scale.set((h * W) / H, h, 1);
    }
  });
  return <primitive object={group} />;
}
