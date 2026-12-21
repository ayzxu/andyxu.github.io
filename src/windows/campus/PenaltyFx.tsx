/* PenaltyFx — where your penalty's aimed (penalty.ts): a ring on the goal's
   mouth that the arrow keys move, filled in as the power's stopped, and a
   little glow of it on the grass under the bar so it's easy to find. */

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { goalWorld } from './goal';
import { SWEET, penalty } from './penalty';

export function PenaltyFx() {
  const parts = useMemo(() => {
    const group = new THREE.Group();
    group.visible = false;
    const ringGeo = new THREE.RingGeometry(0.21, 0.27, 40);
    const dotGeo = new THREE.CircleGeometry(0.055, 20);
    const tickGeo = new THREE.PlaneGeometry(0.035, 0.13);
    // (seen through the net, the posts and the keeper: it's yours to see, not theirs)
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const dark = new THREE.MeshBasicMaterial({ color: '#101010', transparent: true, opacity: 0.45, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const backGeo = new THREE.RingGeometry(0.185, 0.295, 40);
    const back = new THREE.Mesh(backGeo, dark);
    const ring = new THREE.Mesh(ringGeo, mat);
    const dot = new THREE.Mesh(dotGeo, mat);
    back.renderOrder = 6;
    ring.renderOrder = dot.renderOrder = 7;
    group.add(back, ring, dot);
    for (let i = 0; i < 4; i++) {
      const t = new THREE.Mesh(tickGeo, mat);
      const a = (i / 4) * Math.PI * 2;
      t.position.set(Math.sin(a) * 0.33, Math.cos(a) * 0.33, 0);
      t.rotation.z = -a;
      t.renderOrder = 7;
      group.add(t);
    }
    return { group, mat, dispose: () => [ringGeo, dotGeo, tickGeo, backGeo, mat, dark].forEach((d) => d.dispose()) };
  }, []);
  useEffect(() => () => parts.dispose(), [parts]);

  useFrame(() => {
    const { group, mat } = parts;
    const g = penalty.goal;
    const on = penalty.on && !!g && penalty.turn === 'you' && (penalty.phase === 'set' || penalty.phase === 'run');
    group.visible = on;
    if (!on || !g) return;
    const { s, y } = penalty.aim;
    const [x, z] = goalWorld(g, s, 0.02);
    group.position.set(x, g.y + y, z);
    group.rotation.set(0, Math.atan2(g.ox, g.oz), 0);
    // closing up as the power comes to the green, and the colour of it then
    const run = penalty.phase === 'run';
    const m = penalty.power ?? penalty.meter;
    const right = run && m >= SWEET[0] && m <= SWEET[1];
    group.scale.setScalar(run ? 1.35 - 0.55 * Math.min(1, m / SWEET[0]) : 1);
    mat.color.set(right ? '#4ade80' : run && m > SWEET[1] ? '#ff5a4d' : '#ffffff');
  });

  return <primitive object={parts.group} />;
}
