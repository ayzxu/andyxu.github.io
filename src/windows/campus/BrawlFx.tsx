/* BrawlFx — what you see of a punch landing (brawl.ts): a streak behind the
   fist or the foot; where it lands, a star of light, there and gone, and
   sparks off the far side; for the kick, a ring out from it as well, and
   puffs left hanging in the air behind whoever's just gone. */

import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { BLOWS, brawl, lastOf, type Hit } from './brawl';
import { getCampusGraphics } from './graphics';
import { Particles } from './particles';
import type { PlayerState } from './runner';
import { sim } from './sim';
import { WingTrail } from './wingTrail';
import { yourself } from './yourself';

const STARS = 6;
/** How long a star's there, and the ring (s) */
const STAR = 0.17;
const RING = 0.34;

const HOT = new THREE.Color('#ffd27a');
const WHITE = new THREE.Color('#ffffff');
const DUST = new THREE.Color('#cfd6dd');

/** A star with uneven points round a hot middle */
function starTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.translate(size / 2, size / 2);
  const spikes = 11;
  const drawn = (long: number, wide: number, fill: string) => {
    g.fillStyle = fill;
    g.beginPath();
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * Math.PI * 2 + 0.35 * Math.sin(i * 5.3);
      const l = long * (0.55 + 0.45 * Math.abs(Math.sin(i * 2.7 + 1)));
      g.lineTo(Math.cos(a - 0.2) * wide, Math.sin(a - 0.2) * wide);
      g.lineTo(Math.cos(a) * l, Math.sin(a) * l);
      g.lineTo(Math.cos(a + 0.2) * wide, Math.sin(a + 0.2) * wide);
    }
    g.closePath();
    g.fill();
  };
  drawn(size * 0.49, size * 0.12, 'rgba(255,150,40,0.85)');
  drawn(size * 0.4, size * 0.1, 'rgba(255,226,140,1)');
  drawn(size * 0.26, size * 0.085, 'rgba(255,255,255,1)');
  return new THREE.CanvasTexture(canvas);
}
function ringTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, size * 0.3, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.62, 'rgba(255,240,210,0.25)');
  grad.addColorStop(0.84, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

type Star = { star: THREE.Sprite; ring: THREE.Mesh; age: number; hit: Hit | null };

export function BrawlFx({ player }: { player: React.RefObject<PlayerState> }) {
  const { camera } = useThree();
  const fx = useMemo(() => {
    const starMap = starTexture();
    const ringMap = ringTexture();
    const ringGeo = new THREE.PlaneGeometry(1, 1);
    const root = new THREE.Group();
    root.userData.noAO = true;
    const stars: Star[] = Array.from({ length: STARS }, () => {
      const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: starMap, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ map: ringMap, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }),
      );
      star.visible = ring.visible = false;
      star.renderOrder = ring.renderOrder = 5;
      star.userData.noAO = ring.userData.noAO = true;
      root.add(star, ring);
      return { star, ring, age: 9, hit: null };
    });
    const trails = [0, 1].map(() => new WingTrail({ n: 90, step: 0.02, life: 0.15, colour: '#fff1da', peak: 0.45, spread: 0.9 }));
    // where each has been, the last few frames: the streak's a curve through them, not a line from one to the next
    const been = [0, 1].map(() => ({ n: 0, p: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }));
    return { starMap, ringMap, ringGeo, root, stars, trails, been, sparks: new Particles(160, 0.09, 7), puffs: new Particles(200, 0.26, -0.6), next: 0, clock: 0 };
  }, []);
  useEffect(
    () => () => {
      fx.starMap.dispose();
      fx.ringMap.dispose();
      fx.ringGeo.dispose();
      for (const s of fx.stars) {
        s.star.material.dispose();
        (s.ring.material as THREE.Material).dispose();
      }
      fx.trails.forEach((t) => t.dispose());
      fx.sparks.dispose();
      fx.puffs.dispose();
    },
    [fx],
  );
  const tmp = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    if (sim.paused || !player.current) return;
    const dt = Math.min(delta, 0.05) * sim.rate;
    fx.clock += dt;
    for (const h of brawl.hits.splice(0)) {
      const s = fx.stars[fx.next];
      fx.next = (fx.next + 1) % STARS;
      s.hit = h;
      s.age = 0;
      s.star.material.rotation = Math.random() * Math.PI * 2;
      const n = Math.round(h.dull ? 8 : 10 + 26 * h.power);
      for (let i = 0; i < n; i++) {
        // off the far side, in a cone
        const a = Math.random() * Math.PI * 2;
        const wide = Math.random() * (1.6 + 2.6 * h.power);
        const on = 1.5 + Math.random() * (2.5 + 7 * h.power);
        fx.sparks.emit(h.x, h.y, h.z, h.dx * on - h.dz * Math.cos(a) * wide, Math.sin(a) * wide + 1, h.dz * on + h.dx * Math.cos(a) * wide, i % 3 ? HOT : WHITE, 1.5, 0.14 + Math.random() * 0.28);
      }
    }
    for (const s of fx.stars) {
      const h = s.hit;
      if (!h) continue;
      // (it's held there while everything's stopped, and gone as they are)
      s.age += dt;
      const k = s.age / STAR;
      // (right in your face, in your own eyes: no bigger than it need be)
      const near = Math.min(1, camera.position.distanceTo(s.star.position.set(h.x, h.y, h.z)) / 2.6);
      const size = near * (h.first ? 1 : 0.65) * (h.dull ? 0.35 : 0.55 + 1.25 * h.power) * (0.6 + 0.4 * Math.min(1, s.age / 0.03));
      s.star.visible = k < 1;
      s.star.scale.setScalar(size * (1 - 0.35 * k * k));
      s.star.material.opacity = k < 0.55 ? 1 : Math.max(0, 1 - (k - 0.55) / 0.45);
      const r = s.age / RING;
      s.ring.visible = h.power >= 0.9 && !h.dull && h.first && r < 1;
      if (s.ring.visible) {
        // across the way they went, and turned enough toward you that it's never edge on
        s.ring.position.set(h.x, h.y, h.z);
        tmp.copy(camera.position).sub(s.ring.position).normalize();
        const side = tmp.x * h.dx + tmp.z * h.dz < 0 ? -1 : 1;
        s.ring.lookAt(tmp.multiplyScalar(1.1).add(s.ring.position).add({ x: h.dx * side, y: 0, z: h.dz * side } as THREE.Vector3));
        s.ring.scale.setScalar(0.5 + 3.6 * (1 - (1 - r) ** 3));
        (s.ring.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - r) ** 1.4;
      }
      if (k >= 1 && r >= 1) s.hit = null;
    }
    // behind anyone on their way
    for (const f of brawl.flying) {
      if (!f.w.limp || f.w.hop < 0.25 || f.t > 0.85) continue;
      const { x, y, z } = f.w.limp.now;
      // (as thick as they're going fast; and not in your face)
      const b = f.w.limp.doll.bodies[0];
      const near = Math.min(1, Math.max(0, (camera.position.distanceTo(tmp.set(x, y, z)) - 1.8) / 3.5));
      const thick = Math.min(1, Math.hypot(b.vx, b.vy, b.vz) / 11);
      const some = near && Math.random() < thick * dt * 80 ? 1 + +(Math.random() < thick) : 0;
      for (let i = 0; i < some; i++) fx.puffs.emit(x + (Math.random() - 0.5) * 0.35, y + (Math.random() - 0.5) * 0.35, z + (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.5, 0.1, (Math.random() - 0.5) * 0.5, DUST, 0.3 * near, 0.45 + Math.random() * 0.3);
    }
    // the streak: behind a fist (left, then right), or the foot
    const rig = yourself.rig;
    const { on, blow, t } = brawl;
    const m = BLOWS[blow];
    const foot = !['jab', 'cross', 'rise'].includes(blow);
    // (not off the end of your own arm, in your own eyes)
    const swinging = on && !!rig && getCampusGraphics().view !== 'eyes' && t > m.hit[0] - 0.07 && t < lastOf(blow) + (foot ? 0.1 : 0.02);
    for (let i = 0; i < 2; i++) {
      const tr = fx.trails[i];
      const mine = swinging && (blow === 'jab' ? i === 0 : i === 1);
      const { been } = fx;
      if (mine) {
        const { p } = been[i];
        (foot ? rig!.soles[3] : rig!.hands[i]).getWorldPosition(tmp);
        const from = been[i].n++;
        if (!from) p.forEach((q) => q.copy(tmp));
        p.push(p.shift()!.copy(tmp));
        // (Catmull and Rom's, through the middle two: a frame behind the hand)
        const [a, b, c, d] = p;
        const fade = Math.min(1, from / 3);
        if (from > 1) {
          for (let k = 1; k <= 8; k++) {
            const u = k / 8;
            const at = (q: 'x' | 'y' | 'z') => 0.5 * (2 * b[q] + (c[q] - a[q]) * u + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u * u + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * u * u * u);
            tr.push(at('x'), at('y'), at('z'), fade, fx.clock - dt * (2 - u));
          }
        }
      } else been[i].n = 0;
      tr.update(camera.position, foot ? 0.1 : 0.06, fx.clock);
    }
    fx.sparks.update(dt);
    fx.puffs.update(dt);
  });

  return (
    <>
      <primitive object={fx.root} />
      <primitive object={fx.trails[0].mesh} />
      <primitive object={fx.trails[1].mesh} />
      <primitive object={fx.sparks.points} />
      <primitive object={fx.puffs.points} />
    </>
  );
}
