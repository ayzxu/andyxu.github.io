/* LawnProps — what the lawn games stand on: the grass volleyball court's
   net between its two poles, the guy ropes and the rope lines pegged round
   it, the spikeball set (a yellow rim on its legs, the black net in it), and,
   while you play, the ring on the grass where the ball's coming down: in
   your colour when it's yours, your partner's or theirs when it isn't, and
   tightening as the ball drops; and a hammered spike's fire (the ball
   alight, a streak behind it, a ring bursting out over the grass where it
   hits: volleyGame.ts `fx`). lawn.ts says where; volleyGame.ts and
   spikeballGame.ts say where the ball's going. A few plain meshes, set out
   once; only the two rings move. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SPIKE, VOLLEY, lawnCourts, volleyNetAt, type LawnCourt } from './lawn';
import { pitchWorld } from './pitches';
import { spike } from './spikeballGame';
import { volley } from './volleyGame';
import { Contrail } from './contrail';
import { VolleyFx } from './VolleyFx';
import { groundAt } from './world';

/** The ring's colour by who's to play it */
const WHO = { you: '#ffd23a', mate: '#3d7bd8', them: '#e8253b' } as const;

/** A net's mesh, drawn on a small canvas: dark cord in squares and the gaps
    nearly clear, so from across the court (where the squares blur together)
    it reads as a dark see-through band */
function netTexture(cells: number, cord: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(20, 22, 26, 0.12)';
  g.fillRect(0, 0, 32, 32);
  g.strokeStyle = cord;
  g.lineWidth = 5;
  g.strokeRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(cells, cells);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A thin strip lying on the grass from a to b (in the patch's frame),
    following the ground in steps of about a metre */
function strip(p: LawnCourt, a: [number, number], b: [number, number], width: number, lift = 0.025): THREE.BufferGeometry {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(len));
  // across the strip, in the patch's frame
  const au = -(b[1] - a[1]) / len;
  const av = (b[0] - a[0]) / len;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const u = a[0] + (b[0] - a[0]) * k;
    const v = a[1] + (b[1] - a[1]) * k;
    for (const s of [-1, 1]) {
      const [x, z] = pitchWorld(p, u + (au * width * s) / 2, v + (av * width * s) / 2);
      pos.push(x, groundAt(x, z) + lift, z);
    }
    if (i > 0) {
      const o = (i - 1) * 2;
      // (wound to face up)
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A line in the air from one world point to another: a thin cylinder */
function rope(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 5, 1, true);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // (all non-indexed with just positions and normals, so they join)
  const flat = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    return n;
  });
  let count = 0;
  for (const g of flat) count += g.getAttribute('position').count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of flat) {
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    o += g.getAttribute('position').count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

/** A soft round glow that fades to nothing at its edge */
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

/** The volleyball court: its poles, the net between them, the ropes holding
    them up, and the lines round the court */
function volleyKit(c: LawnCourt) {
  const span = VOLLEY.hv + VOLLEY.poleOut;
  const poles: THREE.BufferGeometry[] = [];
  const ropes: THREE.BufferGeometry[] = [];
  const top = (v: number) => {
    const [x, z] = pitchWorld(c, 0, v);
    return new THREE.Vector3(x, groundAt(x, z), z);
  };
  for (const s of [-1, 1]) {
    const foot = top(s * span);
    const pole = new THREE.CylinderGeometry(0.045, 0.05, VOLLEY.net + 0.12, 10);
    pole.translate(foot.x, foot.y + (VOLLEY.net + 0.12) / 2, foot.z);
    poles.push(pole);
    // a guy rope out to a peg, either side of the net's line
    for (const u of [-1.2, 1.2]) {
      const [px, pz] = pitchWorld(c, u, s * (span + 1.6));
      const peg = new THREE.Vector3(px, groundAt(px, pz) + 0.05, pz);
      ropes.push(rope(peg, foot.clone().setY(foot.y + VOLLEY.net + 0.05), 0.008));
      const pegGeo = new THREE.ConeGeometry(0.03, 0.12, 6);
      pegGeo.rotateX(Math.PI);
      pegGeo.translate(px, peg.y + 0.02, pz);
      poles.push(pegGeo);
    }
  }
  // the net: a sheet from the tape down a metre, sagging a touch in the middle
  // (in squares small enough to shake when it's hit: VolleyFx.tsx)
  const steps = 36;
  const rows = 6;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const v = -span + (2 * span * i) / steps;
    const [x, z] = pitchWorld(c, 0, v);
    const y = groundAt(x, z);
    const h = volleyNetAt(v);
    for (let j = 0; j <= rows; j++) {
      pos.push(x, y + h - (VOLLEY.netDepth * j) / rows, z);
      uv.push(i / steps, 1 - j / rows);
      if (i > 0 && j > 0) {
        const b = i * (rows + 1) + j;
        const a = b - (rows + 1);
        idx.push(a - 1, a, b - 1, a, b, b - 1);
      }
    }
  }
  const net = new THREE.BufferGeometry();
  net.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  net.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  net.setIndex(idx);
  net.computeVertexNormals();
  // the white tape along the top
  const tape: THREE.BufferGeometry[] = [];
  for (let i = 0; i < steps; i++) {
    const v0 = -span + (2 * span * i) / steps;
    const v1 = -span + (2 * span * (i + 1)) / steps;
    const [x0, z0] = pitchWorld(c, 0, v0);
    const [x1, z1] = pitchWorld(c, 0, v1);
    tape.push(rope(new THREE.Vector3(x0, groundAt(x0, z0) + volleyNetAt(v0) - 0.03, z0), new THREE.Vector3(x1, groundAt(x1, z1) + volleyNetAt(v1) - 0.03, z1), 0.03));
    // and a cord along the bottom
    tape.push(rope(new THREE.Vector3(x0, groundAt(x0, z0) + volleyNetAt(v0) - VOLLEY.netDepth, z0), new THREE.Vector3(x1, groundAt(x1, z1) + volleyNetAt(v1) - VOLLEY.netDepth, z1), 0.008));
  }
  // the lines: rope pegged round the court (and the centre line under the net)
  const { hu, hv } = VOLLEY;
  const lines = [
    strip(c, [-hu, -hv], [hu, -hv], 0.05),
    strip(c, [-hu, hv], [hu, hv], 0.05),
    strip(c, [-hu, -hv], [-hu, hv], 0.05),
    strip(c, [hu, -hv], [hu, hv], 0.05),
  ];
  const corners: THREE.BufferGeometry[] = [];
  for (const [u, v] of [[-hu, -hv], [hu, -hv], [-hu, hv], [hu, hv]] as [number, number][]) {
    const [x, z] = pitchWorld(c, u, v);
    const peg = new THREE.CylinderGeometry(0.06, 0.06, 0.03, 10);
    peg.translate(x, groundAt(x, z) + 0.03, z);
    corners.push(peg);
  }
  return { poles: merge(poles), ropes: merge([...ropes]), tape: merge(tape), net, lines: merge([...lines, ...corners]) };
}

/** The spikeball set: the rim on five legs and the round net in it */
function spikeKit(c: LawnCourt) {
  const y = groundAt(c.x, c.z);
  const rim = new THREE.TorusGeometry(SPIKE.rim, 0.025, 8, 40);
  rim.rotateX(Math.PI / 2);
  rim.translate(c.x, y + SPIKE.high, c.z);
  const legs: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const lx = c.x + Math.cos(a) * (SPIKE.rim - 0.04);
    const lz = c.z + Math.sin(a) * (SPIKE.rim - 0.04);
    const ly = groundAt(lx, lz);
    const leg = new THREE.CylinderGeometry(0.018, 0.022, y + SPIKE.high - ly, 6);
    leg.translate(lx, (y + SPIKE.high + ly) / 2, lz);
    legs.push(leg);
  }
  const net = new THREE.CircleGeometry(SPIKE.rim - 0.01, 32);
  net.rotateX(-Math.PI / 2);
  net.translate(c.x, y + SPIKE.high - 0.01, c.z);
  // the no-serve circle round it: a faint ring on the grass
  const zone = new THREE.RingGeometry(SPIKE.noServe - 0.03, SPIKE.noServe + 0.03, 64);
  zone.rotateX(-Math.PI / 2);
  zone.translate(c.x, 0, c.z);
  // (each point on the ground under it, so a slope doesn't bury half of it)
  const zp = zone.getAttribute('position');
  for (let i = 0; i < zp.count; i++) zp.setY(i, groundAt(zp.getX(i), zp.getZ(i)) + 0.03);
  return { rim: merge([rim, ...legs]), net, zone };
}

export function LawnProps() {
  const courts = useMemo(() => lawnCourts(), []);
  const kit = useMemo(() => {
    const v = courts.volley ? volleyKit(courts.volley) : null;
    const s = courts.spike ? spikeKit(courts.spike) : null;
    const mats = {
      pole: new THREE.MeshStandardMaterial({ color: '#d8dade', roughness: 0.4, metalness: 0.6 }),
      rope: new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.9 }),
      tape: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }),
      net: new THREE.MeshStandardMaterial({ map: netTexture(Math.round(VOLLEY.netDepth * 10), '#1d1f24'), color: '#ffffff', roughness: 0.9, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      line: new THREE.MeshStandardMaterial({ color: '#ffd84a', roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      rim: new THREE.MeshStandardMaterial({ color: '#f5d10a', roughness: 0.5 }),
      tramp: new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.7 }),
      zone: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    };
    // (the net's texture repeats along its length, a square every 10 cm)
    if (v) {
      const span = 2 * (VOLLEY.hv + VOLLEY.poleOut);
      mats.net.map!.repeat.set(Math.round(span * 10), Math.round(VOLLEY.netDepth * 10));
    }
    return { v, s, mats };
  }, [courts]);
  useEffect(
    () => () => {
      for (const g of [kit.v && Object.values(kit.v), kit.s && Object.values(kit.s)].flat()) if (g) (g as THREE.BufferGeometry).dispose();
      for (const m of Object.values(kit.mats)) {
        (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      }
    },
    [kit],
  );

  // the two landing rings (volleyball's, spikeball's), flat on the grass
  const ringGeo = useMemo(() => {
    const g = new THREE.RingGeometry(0.86, 1, 48);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const ringMats = useMemo(
    () => [0, 1].map(() => new THREE.MeshBasicMaterial({ color: WHO.you, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })),
    [],
  );
  useEffect(
    () => () => {
      ringGeo.dispose();
      for (const m of ringMats) m.dispose();
    },
    [ringGeo, ringMats],
  );
  // a hammered spike: the ball alight (a glow on it, a streak behind it), and
  // two rings bursting out over the grass where it hits
  const slam = useMemo(() => {
    const trail = new Contrail(36, '#ff8a1a');
    const glowMap = glowTexture();
    const glowMat = new THREE.SpriteMaterial({ map: glowMap, color: '#ff9a2a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const glow = new THREE.Sprite(glowMat);
    glow.renderOrder = 5;
    glow.visible = false;
    const boomGeo = new THREE.RingGeometry(0.8, 1, 48);
    boomGeo.rotateX(-Math.PI / 2);
    const boomMats = [0, 1].map(() => new THREE.MeshBasicMaterial({ color: '#ffe9b0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    const booms = boomMats.map((m) => {
      const mesh = new THREE.Mesh(boomGeo, m);
      mesh.visible = false;
      mesh.renderOrder = 3;
      mesh.userData.noAO = true;
      return mesh;
    });
    return { trail, glowMap, glowMat, glow, boomGeo, boomMats, booms };
  }, []);
  useEffect(
    () => () => {
      slam.trail.dispose();
      slam.glowMap.dispose();
      slam.glowMat.dispose();
      slam.boomGeo.dispose();
      for (const m of slam.boomMats) m.dispose();
    },
    [slam],
  );
  const rings = useRef<(THREE.Mesh | null)[]>([null, null]);
  // the spikeball net gives under the ball, and springs back
  const tramp = useRef<THREE.Mesh | null>(null);
  useFrame(({ camera }) => {
    if (tramp.current) tramp.current.position.y = -spike.dip;
    // the hammered ball's fire, and the burst where it lands
    const vb = volley.ball;
    const hot = volley.on && vb ? volley.fx.hot : 0;
    if (vb) slam.trail.push(vb.x, vb.y, vb.z, hot);
    slam.trail.update(camera.position, 0.3);
    slam.glow.visible = hot > 0.02 && !!vb;
    if (vb && slam.glow.visible) {
      slam.glow.position.set(vb.x, vb.y, vb.z);
      slam.glow.scale.setScalar(0.7 + 0.9 * hot);
      slam.glowMat.opacity = 0.85 * hot;
    }
    const boom = volley.on ? volley.fx.boom : null;
    for (let i = 0; i < 2; i++) {
      const m = slam.booms[i];
      // (the second ring a beat behind the first, and smaller)
      const k = boom ? (boom.t - i * 0.09) / 0.55 : -1;
      m.visible = k > 0 && k < 1;
      if (!m.visible || !boom) continue;
      const out = 1 - (1 - k) * (1 - k);
      const r = (i === 0 ? 2.6 : 1.7) * out + 0.25;
      // (flat, so lifted to the highest ground under its edge: the lawn's not level)
      const e = r * 0.9;
      const top = Math.max(boom.y, groundAt(boom.x + e, boom.z), groundAt(boom.x - e, boom.z), groundAt(boom.x, boom.z + e), groundAt(boom.x, boom.z - e));
      m.position.set(boom.x, top + 0.05, boom.z);
      m.scale.set(r, 1, r);
      slam.boomMats[i].opacity = 0.9 * (1 - k) * (1 - k);
    }
    const games = [volley, spike];
    for (let i = 0; i < 2; i++) {
      const m = rings.current[i];
      if (!m) continue;
      const g = games[i];
      const cue = g.on ? g.cue : null;
      m.visible = !!cue;
      if (!cue) continue;
      // a wide ring when the ball's just gone up, closing to its size as it lands
      const k = Math.min(1, cue.T > 0 ? cue.t / cue.T : 1);
      const r = (i === 0 ? 0.55 : 0.4) * (1 + 1.4 * (1 - k));
      // (flat, so lifted to the highest ground under its edge)
      const e = r * 0.95;
      const top = Math.max(cue.y, groundAt(cue.x + e, cue.z), groundAt(cue.x - e, cue.z), groundAt(cue.x, cue.z + e), groundAt(cue.x, cue.z - e));
      m.position.set(cue.x, top + 0.04, cue.z);
      // (volleyball: yours, and now's the moment to jump or press: it flashes white)
      const go = 'go' in cue && cue.go;
      m.scale.set(r * (go ? 1.1 : 1), 1, r * (go ? 1.1 : 1));
      ringMats[i].color.set(go ? '#ffffff' : WHO[cue.who]);
      ringMats[i].opacity = go ? 1 : cue.who === 'you' ? 0.9 : 0.5;
    }
  });

  return (
    <>
      {kit.v && (
        <group>
          <mesh geometry={kit.v.poles} material={kit.mats.pole} castShadow />
          <mesh geometry={kit.v.ropes} material={kit.mats.rope} />
          <mesh geometry={kit.v.tape} material={kit.mats.tape} castShadow />
          <mesh geometry={kit.v.net} material={kit.mats.net} />
          <mesh geometry={kit.v.lines} material={kit.mats.line} receiveShadow />
          {courts.volley && <VolleyFx court={courts.volley} net={kit.v.net} tape={kit.v.tape} />}
        </group>
      )}
      {kit.s && (
        <group>
          <mesh geometry={kit.s.rim} material={kit.mats.rim} castShadow />
          <mesh ref={tramp} geometry={kit.s.net} material={kit.mats.tramp} receiveShadow />
          <mesh geometry={kit.s.zone} material={kit.mats.zone} />
        </group>
      )}
      <primitive object={slam.trail.mesh} />
      <primitive object={slam.glow} />
      {slam.booms.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
      {[0, 1].map((i) => (
        <mesh
          key={i}
          ref={(m) => {
            rings.current[i] = m;
          }}
          geometry={ringGeo}
          material={ringMats[i]}
          visible={false}
          renderOrder={2}
        />
      ))}
    </>
  );
}
