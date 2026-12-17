/* Walking to the Sky — Jonathan Borofsky's sculpture by Warner Hall: the
   stainless steel pole and its ten painted people (skyStatue.ts says who
   and how they stand). They're the same MakeHuman figures as the crowd
   (humans.ts), posed once and left be: each frame only picks how detailed
   each one is, by how far off you are, and that only changes as you come
   or go. Until the figures arrive (or if they can't), jointed stand-ins
   in one mesh take their places. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HumanCrowd, Joint, loadHumans, type Skeleton } from './humans';
import { CLIMBERS, SIMPLE_SKELETON, SKY, SKY_LENGTH, WATCHERS, climberPose, skyDir, watcherPose, type Look, type Pose } from './skyStatue';
import { groundAt } from './world';

/** Full detail this close; the middle level to here; the lightest beyond */
const NEAR = 22;
const MID = 70;

type Placed = { look: Look; pose: (sk: Skeleton) => Pose };

function cast(x: number, z: number): Placed[] {
  const foot = new THREE.Vector3(x, groundAt(x, z), z);
  return [
    ...CLIMBERS.map((c) => ({ look: c, pose: (sk: Skeleton) => climberPose(c, sk, foot) })),
    ...WATCHERS.map((w) => ({ look: w, pose: (sk: Skeleton) => watcherPose(w, sk, foot, groundAt(x + w.dx, z + w.dz)) })),
  ];
}

const colour = (hex: string) => new THREE.Color(hex);

export function WalkingToTheSky({ x, z }: { x: number; z: number }) {
  const g = groundAt(x, z);
  const pole = useMemo(() => {
    // sunk half a metre into the lawn, so it meets the ground whatever the slope
    const sunk = 0.5;
    const dir = skyDir();
    const geo = new THREE.CylinderGeometry(SKY.radius, SKY.radius, SKY_LENGTH + sunk, 20, 1);
    const mat = new THREE.MeshStandardMaterial({ color: '#d3d6da', metalness: 0.92, roughness: 0.22 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, g, z).addScaledVector(dir, (SKY_LENGTH - sunk) / 2);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }, [x, z, g]);
  useEffect(
    () => () => {
      pole.geometry.dispose();
      (pole.material as THREE.Material).dispose();
    },
    [pole],
  );

  const people = useMemo(() => cast(x, z), [x, z]);

  // the stand-ins, until the real figures come
  const standIn = useMemo(() => standIns(people), [people]);
  useEffect(
    () => () => {
      standIn.geometry.dispose();
      (standIn.material as THREE.Material).dispose();
    },
    [standIn],
  );

  const lods = useRef<number[]>([]);
  const [figures, setFigures] = useState<{ human: HumanCrowd; model: number[]; at: THREE.Vector3[] } | null>(null);
  useEffect(() => {
    let live = true;
    let made: HumanCrowd | null = null;
    loadHumans().then((set) => {
      if (!live || !set) return;
      const human = new HumanCrowd(set, people.length);
      made = human;
      const model: number[] = [];
      const at: THREE.Vector3[] = [];
      people.forEach(({ look, pose }, row) => {
        let m = set.models.findIndex((s) => s.name === look.model && s.sex === look.sex);
        if (m < 0) m = Math.max(0, set.models.findIndex((s) => s.sex === look.sex));
        const p = pose(set.models[m].skeleton);
        for (const j of p.joints) human.joint(row, j.k, j.m, j.p[0], j.p[1], j.p[2]);
        human.colours(row, colour(look.skin), colour(look.hair), colour(look.top), colour(look.bottom), look.heavy);
        model.push(m);
        at.push(new THREE.Vector3().setFromMatrixPosition(p.body));
      });
      lods.current = [];
      setFigures({ human, model, at });
    });
    return () => {
      live = false;
      made?.dispose();
    };
  }, [people]);

  // pick each figure's level of detail; write it out only when one changes
  useFrame(({ camera }) => {
    if (!figures) return;
    const { human, model, at } = figures;
    let changed = lods.current.length !== at.length;
    const next = at.map((p, i) => {
      const d = camera.position.distanceTo(p);
      const lod = d < NEAR ? 0 : d < MID ? 1 : 2;
      if (lods.current[i] !== lod) changed = true;
      return lod;
    });
    if (!changed) return;
    lods.current = next;
    human.begin();
    next.forEach((lod, row) => human.draw(model[row], lod, row));
    human.end();
  });

  return (
    <>
      <primitive object={pole} />
      {figures ? figures.human.meshes.flat().map((m, i) => <primitive key={i} object={m} />) : <primitive object={standIn} />}
    </>
  );
}

/** Jointed figures in one mesh, coloured as the real ones: the same as
    Crowd.tsx's simple people */
function standIns(people: Placed[]): THREE.Mesh {
  const sk = SIMPLE_SKELETON;
  const part = (geo: THREE.BufferGeometry, m: THREE.Matrix4, c: THREE.Color) => {
    const g = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(m);
    g.deleteAttribute('uv');
    const n = g.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(cols, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return g;
  };
  const limb = (r: number, len: number) => new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 3, 8).translate(0, -len / 2, 0);
  const geos: THREE.BufferGeometry[] = [];
  for (const { look, pose } of people) {
    const p = pose(sk);
    const m = (k: number) => p.joints.find((j) => j.k === k)!.m;
    const skin = colour(look.skin);
    const top = colour(look.top);
    const bottom = colour(look.bottom);
    for (const side of [0, 1]) {
      geos.push(part(limb(0.074, sk.thigh), m(Joint.ThighL + side), bottom));
      geos.push(part(limb(0.056, sk.shin), m(Joint.ShinL + side), bottom));
      geos.push(part(new THREE.BoxGeometry(0.1, 0.075, 0.26).translate(0, -0.03, 0.05), m(Joint.FootL + side), colour('#2a2a2a')));
      geos.push(part(limb(0.05, sk.upper), m(Joint.UpperL + side), top));
      geos.push(part(limb(0.042, sk.fore), m(Joint.ForeL + side), skin));
      geos.push(part(new THREE.SphereGeometry(0.046, 8, 6).translate(0, -0.05, 0), m(Joint.HandL + side), skin));
    }
    geos.push(part(new THREE.CapsuleGeometry(0.155, 0.34, 4, 12).scale(1, 1, 0.64).translate(0, 1.19, 0), p.body, top));
    geos.push(part(new THREE.SphereGeometry(0.105, 14, 10).translate(0, 0.14, 0), m(Joint.Head), skin));
    geos.push(part(new THREE.SphereGeometry(0.113, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.53).translate(0, 0.148, -0.008), m(Joint.Head), colour(look.hair)));
  }
  const merged = mergeGeometries(geos);
  geos.forEach((g) => g.dispose());
  const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
