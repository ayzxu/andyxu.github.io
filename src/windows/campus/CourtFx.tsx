/* CourtFx — what a game on a court draws over the world: a ring under each
   player in their team's colour and their name over their head, the
   3-point arc, a red-hot ball's fire; in tennis the ball's shadow and a
   trail in its shot's colour, where it's going to land, where your shot
   will go as you aim it (a soft patch the size of the likely miss, which
   tightens as the shot charges), a halo that keeps
   the ball a few pixels across however far off it is, and the opponent's
   racket. Reads hoopsGame.ts and tennisGame.ts each frame. */

import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { arcRadius, match, nameOf, players, sideOf, toWorld, type Who } from './hoopsGame';
import { tennis, tennisAim, tennisToWorld } from './tennisGame';
import { floorAt } from './world';
import { Contrail } from './contrail';
import type { PlayerState } from './runner';

const RED = '#e8253b';
const BLUE = '#3d7bd8';
/** A name tag's height in metres, at its smallest; it's four times as wide */
const TAG_TALL = 0.375;
const SHOT: Record<string, string> = { topspin: '#ff5a3c', slice: '#4aa8ff', flat: '#ffffff', lob: '#ffd23a', drop: '#c9a0ff', comet: '#ff8a00', smash: '#ff3df0', serve: '#ffffff' };

/** A soft round glow, white at the heart */
function haloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.22, 'rgba(255,255,255,0.95)');
  r.addColorStop(0.32, 'rgba(255,255,255,0.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft round glow that fades to nothing at its edge, so a sprite drawn
    with it is a round glow and not the square the sprite is cut from */
function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** How big something `px` tall on a 1000-pixel-high view is at `d` metres
    from a camera with this vertical field of view */
const onScreen = (px: number, d: number, fov: number) => (px / 1000) * 2 * d * Math.tan((fov * Math.PI) / 360);

function tagTexture(text: string, colour: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  // (a long one, a name with HOT or COLD on it, set smaller to fit)
  let size = 38;
  g.font = `bold ${size}px Helvetica, Arial, sans-serif`;
  while (size > 20 && g.measureText(text).width > 212) g.font = `bold ${--size}px Helvetica, Arial, sans-serif`;
  const w = Math.min(240, g.measureText(text).width + 28);
  g.fillStyle = colour;
  g.beginPath();
  g.roundRect((256 - w) / 2, 8, w, 48, 24);
  g.fill();
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function CourtFx({ player }: { player: React.RefObject<PlayerState> }) {
  const { camera } = useThree();
  const kit = useMemo(() => {
    const disposables: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
    // rings on the floor under the players
    const ringGeo = keep(new THREE.RingGeometry(0.42, 0.56, 40).rotateX(-Math.PI / 2));
    const ringMat = keep(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false }));
    const rings = new THREE.InstancedMesh(ringGeo, ringMat, 6);
    rings.frustumCulled = false;
    rings.count = 0;
    rings.renderOrder = 2;
    for (let i = 0; i < 6; i++) rings.setColorAt(i, new THREE.Color(1, 1, 1));
    // the arc
    const arcMat = keep(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }));
    const arc = new THREE.Mesh(new THREE.BufferGeometry(), arcMat);
    arc.frustumCulled = false;
    arc.visible = false;
    arc.renderOrder = 2;
    // names over heads (made as needed)
    const tags = new Map<string, THREE.Sprite>();
    const tagGroup = new THREE.Group();
    // the ball's fire (hot) or its shot's trail (tennis); a glow on it; its shadow; the landing mark
    const trail = new Contrail(40, '#ffffff');
    const glowMat = keep(new THREE.SpriteMaterial({ map: keep(glowTexture()), color: '#ff7a1a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(0.9);
    glow.renderOrder = 5;
    // the tennis ball's halo: yellow-green round a white heart, never too small to see
    const haloMat = keep(new THREE.SpriteMaterial({ map: keep(haloTexture()), color: '#e8ff4a', transparent: true, depthWrite: false, toneMapped: false }));
    const halo = new THREE.Sprite(haloMat);
    halo.renderOrder = 5;
    halo.visible = false;
    const shadowMat = keep(new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    const shadow = new THREE.Mesh(keep(new THREE.CircleGeometry(0.09, 16).rotateX(-Math.PI / 2)), shadowMat);
    shadow.visible = false;
    const markMat = keep(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, toneMapped: false }));
    const mark = new THREE.Mesh(keep(new THREE.RingGeometry(0.2, 0.34, 28).rotateX(-Math.PI / 2)), markMat);
    mark.visible = false;
    // where your shot's headed: a soft patch in its colour, ringed, with a
    // dot at its heart (unit radius, scaled to the likely miss)
    const aimMat = keep(new THREE.MeshBasicMaterial({ map: keep(glowTexture()), color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, toneMapped: false }));
    const aimRingMat = keep(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false }));
    const aim = new THREE.Group();
    aim.add(new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)), aimMat));
    aim.add(new THREE.Mesh(keep(new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2)), aimRingMat));
    const aimDot = new THREE.Mesh(keep(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2)), aimRingMat);
    aim.add(aimDot);
    aim.renderOrder = 3;
    aim.visible = false;
    // the opponent's racket
    const racket = new THREE.Group();
    const frame = keep(new THREE.MeshStandardMaterial({ color: '#2b2b2f', roughness: 0.4, metalness: 0.5 }));
    const strings = keep(new THREE.MeshStandardMaterial({ color: '#e6ec6a', transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
    const handle = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.015, 0.017, 0.22, 8)), frame);
    handle.position.y = -0.11;
    const head = new THREE.Mesh(keep(new THREE.TorusGeometry(0.13, 0.012, 6, 20).scale(0.85, 1.12, 1)), frame);
    head.position.y = -0.36;
    const face = new THREE.Mesh(keep(new THREE.CircleGeometry(0.125, 18).scale(0.85, 1.12, 1)), strings);
    face.position.y = -0.36;
    racket.add(handle, head, face);
    racket.visible = false;
    disposables.push(trail);
    return { rings, arc, tags, tagGroup, trail, glow, glowMat, halo, shadow, mark, markMat, aim, aimMat, aimRingMat, aimDot, aimAt: new THREE.Vector3(), aimR: 0, racket, disposables, arcFor: '' };
  }, []);
  useEffect(
    () => () => {
      kit.disposables.forEach((d) => d.dispose());
      kit.arc.geometry.dispose();
      for (const s of kit.tags.values()) {
        s.material.map?.dispose();
        s.material.dispose();
      }
    },
    [kit],
  );

  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), c: new THREE.Color(), p: new THREE.Vector3() }), []);

  useFrame((_, delta) => {
    const s = player.current;
    const k = kit;
    const fov = (camera as THREE.PerspectiveCamera).fov || 50;
    let n = 0;
    const seen = new Set<string>();
    const ring = (x: number, y: number, z: number, colour: string, scale = 1) => {
      if (n >= 6) return;
      tmp.m.makeScale(scale, 1, scale).setPosition(x, y + 0.03, z);
      k.rings.setMatrixAt(n, tmp.m);
      k.rings.setColorAt(n, tmp.c.set(colour));
      n++;
    };
    const tag = (key: string, text: string, colour: string, x: number, y: number, z: number) => {
      let sp = k.tags.get(key + text + colour);
      if (!sp) {
        const mat = new THREE.SpriteMaterial({ map: tagTexture(text, colour), transparent: true, depthTest: false, depthWrite: false });
        sp = new THREE.Sprite(mat);
        sp.renderOrder = 6;
        k.tags.set(key + text + colour, sp);
        k.tagGroup.add(sp);
      }
      sp.visible = true;
      sp.position.set(x, y, z);
      // never smaller on screen than about 22 px on a 1000 px view, so a
      // far player's name stays readable instead of shrinking to a blot
      const grow = Math.max(1, onScreen(22, camera.position.distanceTo(tmp.p.set(x, y, z)), fov) / TAG_TALL);
      sp.scale.set(TAG_TALL * 4 * grow, TAG_TALL * grow, 1);
      seen.add(key + text + colour);
    };
    let trailColour = '';
    let glow = 0;
    let wide = 0;
    k.shadow.visible = false;
    k.halo.visible = false;
    k.mark.visible = false;
    k.racket.visible = false;
    const aimWas = k.aim.visible;
    k.aim.visible = false;

    if (match.on && match.ball && s) {
      // rings and names
      const who: Who[] = ['you', ...players()];
      // (no names in a cutscene: up close, one fills the frame)
      const scene = match.phase === 'out' || !!match.celebrate?.cut;
      for (const w of who) {
        const us = sideOf(w) === 'us';
        const colour = us ? RED : BLUE;
        const [x, y, z, hop] = w === 'you' ? [s.x, s.y, s.z, 0] : [w.x, w.y, w.z, w.hop];
        // red hot: orange; ice cold: icy blue, with the name saying so
        const hot = match.hot === w;
        const cold = !hot && match.cold.has(w);
        const name = w === 'you' ? 'YOU' : nameOf(w);
        ring(x, floorAt(x, z, y + 0.5).y, z, hot ? '#ff8a00' : cold ? '#8fe3ff' : colour, w === match.holder ? 1.25 : 1);
        if (!scene) tag(String(who.indexOf(w)), hot ? `${name} · HOT` : cold ? `${name} · COLD` : name, hot ? '#ff6a00' : cold ? '#3fb6e8' : colour, x, y + hop + 2.35, z);
      }
      // the arc, built once for the court
      const key = `${match.hoop!.x},${match.hoop!.z}`;
      if (k.arcFor !== key) {
        k.arcFor = key;
        const r = arcRadius();
        const pos: number[] = [];
        const floorY = match.hoop!.y - 3.05 + 0.025;
        for (let i = 0; i <= 64; i++) {
          const a = -Math.PI / 2 + (i / 64) * Math.PI;
          for (const rr of [r - 0.05, r + 0.05]) {
            const [x, z] = toWorld(Math.cos(a) * rr, Math.sin(a) * rr);
            pos.push(x, floorY, z);
          }
        }
        const idx: number[] = [];
        for (let i = 0; i < 64; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
        k.arc.geometry.dispose();
        k.arc.geometry = new THREE.BufferGeometry();
        k.arc.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        k.arc.geometry.setIndex(idx);
      }
      k.arc.visible = true;
      // fire on the ball while it's a hot player's
      const b = match.ball;
      const hotBall = match.hot && (b.by === match.hot || match.holder === match.hot);
      // a spiked ball: an electric streak and a glow, bright, then fading
      const spike = match.spike ? 1 - match.spike.t / 1.6 : 0;
      if (spike > 0) {
        trailColour = '#7df9ff';
        glow = 1;
        wide = spike;
      } else if (hotBall) {
        trailColour = '#ff7a1a';
        glow = 1;
      }
      k.glowMat.color.set(spike > 0 ? '#9ffcff' : '#ff7a1a');
      k.trail.push(b.x, b.y, b.z, spike > 0 ? Math.max(0.4, spike) : hotBall ? 1 : 0);
      k.glow.position.set(b.x, b.y, b.z);
    } else k.arc.visible = false;

    if (tennis.on && tennis.ball && s) {
      const b = tennis.ball;
      const w = tennis.opp!;
      ring(s.x, floorAt(s.x, s.z, s.y + 0.5).y, s.z, RED);
      ring(w.x, w.y, w.z, BLUE);
      tag('t0', 'YOU', RED, s.x, s.y + 2.3, s.z);
      tag('t1', tennis.name, BLUE, w.x, w.y + w.hop + 2.3, w.z);
      // the ball kept big enough to follow (about 12 px on a 1000 px view,
      // never smaller than the ball), the shadow under it, and where it's headed
      const d = camera.position.distanceTo(tmp.p.set(b.x, b.y, b.z));
      k.halo.visible = true;
      k.halo.position.set(b.x, b.y, b.z);
      k.halo.scale.setScalar(Math.max(0.3, onScreen(30, d, fov)));
      const fy = floorAt(b.x, b.z, b.y).y;
      k.shadow.visible = true;
      k.shadow.position.set(b.x, fy + 0.02, b.z);
      const hgt = b.y - fy;
      k.shadow.scale.setScalar(Math.max(1 + hgt * 0.15, onScreen(9, d, fov) / 0.09));
      (k.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.2, 0.55 - hgt * 0.05);
      const f = tennis.flight;
      if (f && f.bounces === 0 && tennis.landing && tennis.phase === 'rally') {
        const [lx, lz] = tennisToWorld(tennis.landing.u, tennis.landing.v);
        k.mark.visible = true;
        k.mark.position.set(lx, fy + 0.025, lz);
        k.mark.scale.setScalar(Math.max(1, onScreen(22, camera.position.distanceTo(tmp.p.set(lx, fy, lz)), fov) / 0.34));
        k.markMat.color.set(SHOT[f.shot] ?? '#ffffff');
      }
      // where your shot's going as you aim it: eased there, so it glides
      // between the keys' few aims, and never too small to see
      const a = tennisAim();
      if (a) {
        const [ax, az] = tennisToWorld(a.u, a.v);
        const ay = floorAt(ax, az, fy + 0.5).y + 0.03;
        const ease = aimWas ? Math.min(1, delta * 12) : 1;
        k.aimAt.lerp(tmp.p.set(ax, ay, az), ease);
        k.aimR += (a.r - k.aimR) * ease;
        const minR = onScreen(26, camera.position.distanceTo(k.aimAt), fov);
        const r = Math.max(k.aimR, minR);
        k.aim.visible = true;
        k.aim.position.copy(k.aimAt);
        k.aim.scale.set(r, 1, r);
        k.aimDot.scale.setScalar(Math.max(0.09, onScreen(5, camera.position.distanceTo(k.aimAt), fov)) / r);
        const colour = SHOT[a.shot] ?? '#ffffff';
        k.aimMat.color.set(colour);
        k.aimRingMat.color.set(colour);
        k.aimMat.opacity += (0.42 - k.aimMat.opacity) * Math.min(1, delta * 10);
        k.aimRingMat.opacity += (0.9 - k.aimRingMat.opacity) * Math.min(1, delta * 10);
      } else k.aimMat.opacity = k.aimRingMat.opacity = 0;
      // the shot's colour streaming behind it
      const live = !!f && tennis.phase !== 'serve';
      trailColour = SHOT[f?.shot ?? 'flat'];
      glow = f && (f.shot === 'comet' || f.charge > 0.8) ? 1 : 0;
      k.trail.push(b.x, b.y, b.z, live ? (f!.charge > 0.5 || f!.shot === 'comet' ? 1 : 0.55) : 0);
      k.glow.position.set(b.x, b.y, b.z);
      if (f?.shot === 'comet') k.glowMat.color.set('#ff7a1a');
      else k.glowMat.color.set(trailColour);
      // their racket, in the right hand, swung through on a shot
      const p = w.play!;
      const swing = p.move === 'swing' ? Math.min(1, p.t / 0.35) : p.move === 'serve' ? Math.min(1, p.t / 0.6) : 0;
      const fx = Math.sin(w.yaw);
      const fz = Math.cos(w.yaw);
      const sz = w.look.size;
      // (their right hand is to the left of their facing, as the crowd draws them)
      k.racket.position.set(w.x + fx * 0.35 * sz - fz * 0.38 * sz, w.y + w.hop + 1.05 * sz, w.z + fz * 0.35 * sz + fx * 0.38 * sz);
      const along = p.move === 'serve' ? -2.6 + swing * 3.4 : -1.2 + swing * 2.2;
      k.racket.rotation.set(Math.PI / 2 + 0.3, w.yaw + along, 0, 'YXZ');
      k.racket.visible = true;
    }

    if (!match.on && !tennis.on) k.trail.push(0, -1000, 0, 0);
    k.rings.count = n;
    k.rings.instanceMatrix.needsUpdate = true;
    if (k.rings.instanceColor) k.rings.instanceColor.needsUpdate = true;
    for (const [key, sp] of k.tags) if (!seen.has(key)) sp.visible = false;
    (k.trail.mesh.material as THREE.MeshBasicMaterial).color.set(trailColour || '#ffffff');
    // (twice as wide, a spiked ball's)
    k.trail.update(camera.position, match.on ? 0.22 * (1 + wide) : 0.16);
    k.glowMat.opacity += (glow * 0.8 - k.glowMat.opacity) * 0.2;
    k.glow.visible = k.glowMat.opacity > 0.02;
  });

  return (
    <>
      <primitive object={kit.rings} />
      <primitive object={kit.arc} />
      <primitive object={kit.tagGroup} />
      <primitive object={kit.trail.mesh} />
      <primitive object={kit.glow} />
      <primitive object={kit.halo} />
      <primitive object={kit.shadow} />
      <primitive object={kit.mark} />
      <primitive object={kit.aim} />
      <primitive object={kit.racket} />
    </>
  );
}
