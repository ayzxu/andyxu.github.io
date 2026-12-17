/* Topple — Tartan Topple on the track (toppleGame.ts runs it): the runner,
   twelve stiff pieces laid along lane 4 as the physics has them, in a
   tartan singlet, grey shorts, a white sweatband and red flats; boards
   every ten metres, the start line, the tape at the finish, and a flag
   at your best. */

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { P, RACE } from './topple';
import { LANE_PATH, laneAt, topple, type Frame } from './toppleGame';
import { TRACK, groundAt } from './world';

/** Each piece's place across the runner, to their right (m) */
const LAT: number[] = [];
LAT[P.Torso] = 0;
LAT[P.Head] = 0;
LAT[P.ThighR] = LAT[P.CalfR] = LAT[P.FootR] = 0.1;
LAT[P.ThighL] = LAT[P.CalfL] = LAT[P.FootL] = -0.1;
LAT[P.ArmR] = LAT[P.ForeR] = 0.21;
LAT[P.ArmL] = LAT[P.ForeL] = -0.21;

/** An original sett: oxblood, crossed by bands of pine and charcoal, with
    a thin gold and a thin white line */
function tartan(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8e1a22';
  g.fillRect(0, 0, 128, 128);
  const bands: [string, number, number, number][] = [
    // colour, where, how wide, how strong
    ['#1f3d2b', 8, 22, 0.78],
    ['#22242a', 46, 12, 0.8],
    ['#1f3d2b', 72, 22, 0.78],
    ['#e9c25a', 104, 3, 0.9],
    ['#f6f1e6', 117, 2, 0.9],
  ];
  for (const [col, at, w, a] of bands) {
    g.globalAlpha = a * 0.62;
    g.fillStyle = col;
    g.fillRect(at, 0, w, 128);
    g.fillRect(0, at, 128, w);
  }
  // the twill: fine diagonal hatching
  g.globalAlpha = 0.09;
  g.strokeStyle = '#000';
  for (let i = -128; i < 128; i += 4) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 128, 128);
    g.stroke();
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A little board with a few words on it */
function board(text: string, w = 256, h = 96, bg = '#f6f1e6', fg = '#8e1a22'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 8;
  g.strokeRect(4, 4, w - 8, h - 8);
  g.fillStyle = fg;
  g.font = `700 ${Math.round(h * 0.52)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A capsule along +x, `h` from its middle to each end's centre */
const capsule = (r: number, h: number) => new THREE.CapsuleGeometry(r, Math.max(0.001, 2 * h), 6, 12).rotateZ(-Math.PI / 2);

export function Topple() {
  const parts = useMemo(() => {
    const group = new THREE.Group();
    group.visible = false;
    const dispose: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => {
      dispose.push(x);
      return x;
    };

    const plaid = keep(tartan());
    const singlet = keep(new THREE.MeshStandardMaterial({ map: plaid, roughness: 0.85 }));
    const skin = keep(new THREE.MeshStandardMaterial({ color: '#c99a74', roughness: 0.7 }));
    const shorts = keep(new THREE.MeshStandardMaterial({ color: '#3c3f46', roughness: 0.8 }));
    const shoe = keep(new THREE.MeshStandardMaterial({ color: '#c8202c', roughness: 0.5 }));
    const sole = keep(new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.6 }));
    const hair = keep(new THREE.MeshStandardMaterial({ color: '#2b1d14', roughness: 0.9 }));
    const band = keep(new THREE.MeshStandardMaterial({ color: '#f6f6f2', roughness: 0.7 }));

    // the pieces, sized as the physics has them (topple.ts SHAPE)
    const r = topple.runner;
    const pieces = r.bodies.map((b, i) => {
      const o = new THREE.Group();
      const mat = i === P.Torso ? singlet : i === P.FootR || i === P.FootL ? shoe : skin;
      const m = new THREE.Mesh(keep(capsule(b.r, b.h)), mat);
      m.castShadow = true;
      if (i === P.Torso) m.scale.set(1, 1, 0.8);
      o.add(m);
      if (i === P.ThighR || i === P.ThighL) {
        // shorts over the top of the thigh
        const s = new THREE.Mesh(keep(capsule(b.r + 0.018, 0.07)), shorts);
        s.position.x = -b.h + 0.05;
        s.castShadow = true;
        o.add(s);
      }
      if (i === P.Torso) {
        // the shorts' waist
        const w = new THREE.Mesh(keep(capsule(b.r + 0.012, 0.05)), shorts);
        w.position.x = -b.h + 0.02;
        w.scale.set(1, 1, 0.8);
        o.add(w);
      }
      if (i === P.FootR || i === P.FootL) {
        const s = new THREE.Mesh(keep(new THREE.BoxGeometry(2 * b.h + 0.06, 0.018, 0.075)), sole);
        s.position.y = -b.r + 0.008;
        o.add(s);
      }
      if (i === P.Head) {
        // the head's axis runs up the neck; forward is its −y
        const cap = new THREE.Mesh(keep(new THREE.SphereGeometry(b.r + 0.012, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42)), hair);
        cap.rotation.z = -Math.PI / 2;
        cap.rotation.order = 'ZYX';
        cap.rotateX(-0.5);
        o.add(cap);
        const bandM = new THREE.Mesh(keep(new THREE.TorusGeometry(b.r + 0.004, 0.022, 6, 20).rotateY(Math.PI / 2)), band);
        bandM.position.x = 0.04;
        bandM.rotation.z = 0.25;
        o.add(bandM);
        const nose = new THREE.Mesh(keep(new THREE.SphereGeometry(0.026, 8, 6)), skin);
        nose.position.set(0.0, -b.r - 0.006, 0);
        o.add(nose);
      }
      group.add(o);
      return o;
    });

    // the start line, boards every ten metres, the tape, your best
    const lineMat = keep(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    const startLine = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.08, 1.22).rotateX(-Math.PI / 2)), lineMat);
    group.add(startLine);
    const postGeo = keep(new THREE.CylinderGeometry(0.025, 0.025, 1, 8).translate(0, 0.5, 0));
    const postMat = keep(new THREE.MeshStandardMaterial({ color: '#e8e6e0', roughness: 0.6 }));
    const boardGeo = keep(new THREE.PlaneGeometry(0.62, 0.24));
    const boards: { d: number; group: THREE.Group }[] = [];
    for (let d = 10; d < RACE; d += 10) {
      const b = new THREE.Group();
      const post = new THREE.Mesh(postGeo, postMat);
      post.scale.y = 0.42;
      const face = new THREE.Mesh(boardGeo, keep(new THREE.MeshBasicMaterial({ map: keep(board(`${d} m`)), side: THREE.DoubleSide })));
      face.position.y = 0.52;
      b.add(post, face);
      group.add(b);
      boards.push({ d, group: b });
    }
    const finish = new THREE.Group();
    const finishPosts = [0, 1].map(() => {
      const p = new THREE.Mesh(postGeo, postMat);
      p.scale.y = 1.25;
      finish.add(p);
      return p;
    });
    const tape = new THREE.Mesh(keep(new THREE.BoxGeometry(0.03, 0.05, 1.22)), keep(new THREE.MeshStandardMaterial({ color: '#f2f2f2', emissive: '#555', roughness: 0.5 })));
    tape.position.y = 1.15;
    finish.add(tape);
    const finishFace = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.9, 0.3)), keep(new THREE.MeshBasicMaterial({ map: keep(board('FINISH', 256, 86, '#8e1a22', '#f6f1e6')), side: THREE.DoubleSide })));
    finish.add(finishFace);
    group.add(finish);

    const best = new THREE.Group();
    const bestPost = new THREE.Mesh(postGeo, postMat);
    bestPost.scale.y = 1.3;
    const pennantGeo = keep(new THREE.BufferGeometry());
    pennantGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.3, 0, 0, 1.04, 0, 0.36, 1.17, 0], 3));
    pennantGeo.computeVertexNormals();
    const pennant = new THREE.Mesh(pennantGeo, keep(new THREE.MeshStandardMaterial({ map: plaid, side: THREE.DoubleSide, roughness: 0.8 })));
    const bestFaceMat = keep(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const bestFace = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.8, 0.26)), bestFaceMat);
    bestFace.position.y = 0.72;
    best.add(bestPost, pennant, bestFace);
    group.add(best);

    return { group, pieces, startLine, boards, finish, finishPosts, tape, finishFace, best, pennant, bestFace, bestFaceMat, dispose };
  }, []);

  useEffect(
    () => () => {
      parts.dispose.forEach((d) => d.dispose());
      parts.bestFaceMat.map?.dispose();
    },
    [parts],
  );

  const scratch = useMemo(
    () => ({ f: { x: 0, z: 0, tx: 1, tz: 0, nx: 0, nz: 1 } as Frame, m: new THREE.Matrix4(), ax: new THREE.Vector3(), ay: new THREE.Vector3(), az: new THREE.Vector3(), seen: -1, bestShown: -1 }),
    [],
  );

  useFrame(() => {
    const { group } = parts;
    const on = topple.on && !!LANE_PATH && !!TRACK;
    group.visible = on;
    const lane = LANE_PATH;
    if (!on || !lane || !TRACK) return;
    const r = topple.runner;
    const f = laneAt(lane, r.bodies[P.Torso].x - r.x0, scratch.f);
    const g = groundAt(f.x, f.z);
    const d0 = r.bodies[P.Torso].x;
    // the runner's right, and the plane they run in
    const rx = -f.tz;
    const rz = f.tx;
    r.bodies.forEach((b, i) => {
      const o = parts.pieces[i];
      const along = b.x - d0;
      o.position.set(f.x + f.tx * along + rx * LAT[i], g + b.y, f.z + f.tz * along + rz * LAT[i]);
      const c = Math.cos(b.a);
      const s = Math.sin(b.a);
      scratch.ax.set(f.tx * c, s, f.tz * c);
      scratch.ay.set(-f.tx * s, c, -f.tz * s);
      scratch.az.set(rx, 0, rz);
      scratch.m.makeBasis(scratch.ax, scratch.ay, scratch.az);
      o.quaternion.setFromRotationMatrix(scratch.m);
    });

    // the props: placed again when the run (or the side) changes
    if (scratch.seen !== topple.version) {
      scratch.seen = topple.version;
      const far = -topple.side;
      const half = TRACK.lane / 2;
      const put = (o: THREE.Object3D, d: number, across: number) => {
        const p = laneAt(lane, d);
        const x = p.x + p.nx * across;
        const z = p.z + p.nz * across;
        o.position.set(x, groundAt(x, z), z);
        // facing the camera's side
        o.rotation.set(0, Math.atan2(p.nx * topple.side, p.nz * topple.side), 0);
        return p;
      };
      const s0 = put(parts.startLine, 0, 0);
      parts.startLine.position.y += 0.012;
      parts.startLine.rotation.set(0, Math.atan2(s0.tx, s0.tz) + Math.PI / 2, 0);
      for (const b of parts.boards) put(b.group, b.d, far * (half + 0.35));
      put(parts.finish, RACE, 0);
      parts.finishPosts[0].position.x = 0;
      parts.finishPosts[0].position.z = half;
      parts.finishPosts[1].position.x = 0;
      parts.finishPosts[1].position.z = -half;
      // the tape runs across the lane: the group faces the camera, so across is its z
      parts.tape.visible = r.phase !== 'won';
      parts.finishFace.position.set(0, 1.45, 0);
      const bestD = topple.record.best;
      parts.best.visible = bestD >= 1;
      if (bestD >= 1) {
        put(parts.best, Math.min(bestD, RACE), far * (half + 0.15));
        if (scratch.bestShown !== bestD) {
          scratch.bestShown = bestD;
          parts.bestFaceMat.map?.dispose();
          parts.bestFaceMat.map = board(`Best ${bestD.toFixed(1)} m`, 320, 104, '#1f3d2b', '#f6f1e6');
          parts.bestFaceMat.needsUpdate = true;
        }
      }
    }
  });

  return <primitive object={parts.group} />;
}
