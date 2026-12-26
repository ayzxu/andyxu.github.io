/* Snowballs — when there's snow (without it, a click's a punch: brawl.ts),
   thrown from the right hand at whatever the middle of the view
   is on, in an arc; they burst in a puff where they land and leave a white
   splat on the ground, the wall or the tree trunk they hit, which melts
   after a while. They burst in a tree's leaves, and on people (who may throw
   one back) and cars. */

import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { solidAt, standAt, treeHit } from './world';
import { hitPerson, personAt, throwsBack, type Person } from './crowdSim';
import { carAt } from './trafficSim';
import { Particles } from './particles';
import { THROW_RELEASE, type PlayerState } from './runner';
import { sfx } from './sfx';
import { sim } from './sim';
import { arena } from './arena';
import { inPalm, othersThrows, yourHand } from './contact';
import { yourself } from './yourself';
import { snowOut } from './snowy';
import { askBlow } from './brawl';

const BALLS = 24;
/** A snowball still in your hand (its age till it's let go of) */
const HELD = -2;
/** How far into a throw (runner.ts poseThrow) it leaves the hand: the arm over the shoulder, coming through */
const RELEASE = THROW_RELEASE;
const SPLATS = 48;
const SPEED = 23;
const GRAVITY = 13;
const COOLDOWN = 0.26;
/** seconds a splat lasts, and how long it takes to melt at the end */
const MELT_AT = 9;
const MELT = 2.5;

const WHITE = new THREE.Color('#ffffff');

const palmAt = [0, 0, 0];

export function Snowballs({ player }: { player: React.RefObject<PlayerState> }) {
  const { camera } = useThree();
  const parts = useMemo(() => {
    const ballGeo = new THREE.SphereGeometry(0.1, 14, 10);
    const ballMat = new THREE.MeshStandardMaterial({ color: '#f7fbff', roughness: 0.8, emissive: '#dfe9f5', emissiveIntensity: 0.15 });
    const balls = new THREE.InstancedMesh(ballGeo, ballMat, BALLS);
    balls.castShadow = true;
    balls.frustumCulled = false;
    const splatGeo = new THREE.CircleGeometry(0.3, 18);
    const splatMat = new THREE.MeshStandardMaterial({
      color: '#f4f8fc',
      roughness: 0.95,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    });
    const splats = new THREE.InstancedMesh(splatGeo, splatMat, SPLATS);
    splats.receiveShadow = true;
    splats.frustumCulled = false;
    splats.renderOrder = 2;
    splats.userData.noAO = true;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < BALLS; i++) balls.setMatrixAt(i, zero);
    for (let i = 0; i < SPLATS; i++) splats.setMatrixAt(i, zero);
    return {
      ballGeo,
      ballMat,
      balls,
      splatGeo,
      splatMat,
      splats,
      puffs: new Particles(240, 0.12, 9),
      ball: Array.from({ length: BALLS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), age: -1, by: null as Person | null, theirs: false })),
      splat: Array.from({ length: SPLATS }, () => ({ p: new THREE.Vector3(), n: new THREE.Vector3(), size: 1, spin: 0, age: -1 })),
      nextBall: 0,
      nextSplat: 0,
    };
  }, []);
  useEffect(
    () => () => {
      parts.ballGeo.dispose();
      parts.ballMat.dispose();
      parts.splatGeo.dispose();
      parts.splatMat.dispose();
      parts.puffs.dispose();
    },
    [parts],
  );

  const tmp = useMemo(
    () => ({ dir: new THREE.Vector3(), hand: new THREE.Vector3(), aim: new THREE.Vector3(), o: new THREE.Object3D(), up: new THREE.Vector3(0, 1, 0) }),
    [],
  );

  useFrame((_, delta) => {
    const s = player.current;
    // stopped for a photo: snowballs hang in the air
    if (!s || sim.paused) return;
    const dt = Math.min(delta, 0.05);

    /* a throw, if one was asked for (only on foot; in a game, F is the game's) */
    if (s.throwAsk && !arena.on) {
      s.throwAsk = false;
      // (with no snow about, it's your fists)
      if (!snowOut()) askBlow();
      else if (s.mode === 'walk' && s.throwT > COOLDOWN) {
        s.throwT = 0;
        const b = parts.ball[parts.nextBall];
        parts.nextBall = (parts.nextBall + 1) % BALLS;
        // from the right hand, over the shoulder
        const right = { x: Math.cos(s.yaw), z: -Math.sin(s.yaw) };
        const fwd = { x: -Math.sin(s.yaw), z: -Math.cos(s.yaw) };
        tmp.hand.set(s.x + right.x * 0.26 + fwd.x * 0.3, s.y + 1.62, s.z + right.z * 0.26 + fwd.z * 0.3);
        // toward what's in the middle of the view, a way off
        camera.getWorldDirection(tmp.dir);
        tmp.aim.copy(camera.position).addScaledVector(tmp.dir, 34);
        b.v.copy(tmp.aim).sub(tmp.hand).normalize().multiplyScalar(SPEED);
        b.v.y += 2.6;
        b.v.x += s.vx * 0.6;
        b.v.z += s.vz * 0.6;
        b.v.y += Math.max(0, s.vy) * 0.4;
        b.p.copy(tmp.hand);
        // in your hand as the arm comes over, and let go of from it at the
        // release (poseThrow): not launched from beside you as the arm's
        // still back
        b.age = HELD;
        b.by = null;
        b.theirs = false;
        sfx('throw', tmp.hand.x, tmp.hand.y, tmp.hand.z);
      }
    }

    /* any of other people's: seen, but they've done all they do on their own page */
    yourself.threw.ago += dt;
    while (othersThrows.length) {
      const t = othersThrows.pop()!;
      const b = parts.ball[parts.nextBall];
      parts.nextBall = (parts.nextBall + 1) % BALLS;
      b.p.set(t.x, t.y, t.z);
      b.v.set(t.vx, t.vy, t.vz);
      b.age = 0;
      b.by = null;
      b.theirs = true;
      sfx('throw', t.x, t.y, t.z, 0.6);
    }

    /* and any thrown back at you */
    while (throwsBack.length) {
      const t = throwsBack.pop()!;
      const b = parts.ball[parts.nextBall];
      parts.nextBall = (parts.nextBall + 1) % BALLS;
      // (from their throwing hand as it was drawn, where it was)
      if (t.by && inPalm(t.by, -1, 0.1, palmAt)) b.p.set(palmAt[0], palmAt[1], palmAt[2]);
      else b.p.set(t.x, t.y, t.z);
      b.v.set(t.vx, t.vy, t.vz);
      b.age = 0;
      b.by = t.by;
      b.theirs = false;
    }
    const me = s.mode === 'ride' ? s.ride : s;

    /* the balls in flight */
    const o = tmp.o;
    const handNow = performance.now() - yourHand.at < 200;
    for (let i = 0; i < BALLS; i++) {
      const b = parts.ball[i];
      if (b.age === HELD) {
        if (handNow) b.p.set(yourHand.x, yourHand.y, yourHand.z);
        if (s.throwT >= RELEASE || !handNow) {
          // (thrown from where the hand is, the same speed and aim; and on everyone else's page: yourself.ts)
          b.age = 0;
          const t = yourself.threw;
          Object.assign(t, { n: (t.n + 1) & 255, x: b.p.x, y: b.p.y, z: b.p.z, vx: b.v.x, vy: b.v.y, vz: b.v.z, ago: 0 });
        } else {
          o.position.copy(b.p);
          o.scale.setScalar(1);
          o.updateMatrix();
          parts.balls.setMatrixAt(i, o.matrix);
          continue;
        }
      }
      if (b.age < 0) continue;
      b.age += dt;
      // a wall or a trunk takes a splat; leaves, people and cars just a puff
      let hit: 'ground' | 'wall' | 'puff' | null = null;
      let floorY = 0;
      let trunk: { x: number; z: number; nx: number; nz: number } | null = null;
      for (let k = 0; k < 3 && !hit; k++) {
        const h = dt / 3;
        b.v.y -= GRAVITY * h;
        b.p.addScaledVector(b.v, h);
        floorY = standAt(b.p.x, b.p.z, b.p.y + 0.4).y;
        if (b.p.y - 0.08 <= floorY) hit = 'ground';
        else if (solidAt(b.p.x, b.p.y, b.p.z)) hit = 'wall';
        else {
          const tree = treeHit(b.p.x, b.p.y, b.p.z);
          if (tree) {
            hit = tree.trunk ? 'wall' : 'puff';
            if (tree.trunk) trunk = tree;
            continue;
          }
          const who = personAt(b.p.x, b.p.y, b.p.z, 0.08, b.by ?? undefined);
          if (who) {
            if (!b.theirs) hitPerson(who, b.v.x, b.v.z);
            hit = 'puff';
          } else if (carAt(b.p.x, b.p.z, 0.08, b.p.y)) hit = 'puff';
          else if ((b.by || b.theirs) && s.mode !== 'fly' && Math.hypot(b.p.x - me.x, b.p.z - me.z) < 0.42 && b.p.y > me.y && b.p.y < me.y + 1.9) hit = 'puff';
        }
      }
      if (hit) sfx('snowHit', b.p.x, b.p.y, b.p.z, Math.min(1.5, b.v.length() / 18));
      if (hit === 'puff') {
        for (let k = 0; k < 14; k++) {
          const a = Math.random() * Math.PI * 2;
          const spread = 1 + Math.random() * 2;
          const vx = Math.cos(a) * spread - b.v.x * 0.08;
          const vz = Math.sin(a) * spread - b.v.z * 0.08;
          parts.puffs.emit(b.p.x, b.p.y, b.p.z, vx, Math.random() * 2, vz, WHITE, 0.9, 0.3 + Math.random() * 0.3);
        }
        b.age = -1;
        parts.balls.setMatrixAt(i, o.matrix.makeScale(0, 0, 0));
        continue;
      }
      if (hit || b.age > 6) {
        if (hit) {
          const sp = parts.splat[parts.nextSplat];
          parts.nextSplat = (parts.nextSplat + 1) % SPLATS;
          if (hit === 'ground') {
            sp.n.set(0, 1, 0);
            sp.p.set(b.p.x, floorY + 0.02, b.p.z);
          } else if (trunk) {
            // round the trunk, facing out from it
            sp.n.set(trunk.nx, 0, trunk.nz);
            sp.p.set(trunk.x, b.p.y, trunk.z).addScaledVector(sp.n, 0.03);
          } else {
            // the wall faces back the way the ball came
            sp.n.set(-b.v.x, 0, -b.v.z).normalize();
            sp.p.copy(b.p).addScaledVector(b.v.clone().normalize(), -0.14);
          }
          sp.size = trunk ? 0.38 + Math.random() * 0.14 : 0.75 + Math.random() * 0.6;
          sp.spin = Math.random() * Math.PI * 2;
          sp.age = 0;
          for (let k = 0; k < 16; k++) {
            const a = Math.random() * Math.PI * 2;
            const spread = 1 + Math.random() * 2.2;
            parts.puffs.emit(
              sp.p.x,
              sp.p.y + 0.05,
              sp.p.z,
              sp.n.x * 2 + Math.cos(a) * spread,
              sp.n.y * 2.2 + Math.random() * 1.6,
              sp.n.z * 2 + Math.sin(a) * spread,
              WHITE,
              0.9,
              0.35 + Math.random() * 0.35,
            );
          }
        }
        b.age = -1;
        parts.balls.setMatrixAt(i, o.matrix.makeScale(0, 0, 0));
        continue;
      }
      o.position.copy(b.p);
      o.rotation.set(b.age * 9, b.age * 5, 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      parts.balls.setMatrixAt(i, o.matrix);
    }
    parts.balls.instanceMatrix.needsUpdate = true;

    /* the splats, melting */
    for (let i = 0; i < SPLATS; i++) {
      const sp = parts.splat[i];
      if (sp.age < 0) continue;
      sp.age += dt;
      const melt = sp.age < MELT_AT ? 1 : Math.max(0, 1 - (sp.age - MELT_AT) / MELT);
      if (melt <= 0) {
        sp.age = -1;
        parts.splats.setMatrixAt(i, o.matrix.makeScale(0, 0, 0));
        continue;
      }
      // a quick spread as it lands
      const grow = Math.min(1, sp.age / 0.08);
      o.position.copy(sp.p);
      o.lookAt(tmp.aim.copy(sp.p).add(sp.n));
      o.rotateZ(sp.spin);
      o.scale.set(sp.size * grow * melt, sp.size * grow * melt * 0.85, 1);
      o.updateMatrix();
      parts.splats.setMatrixAt(i, o.matrix);
    }
    parts.splats.instanceMatrix.needsUpdate = true;
    parts.puffs.update(dt);
  });

  return (
    <>
      <primitive object={parts.balls} />
      <primitive object={parts.splats} />
      <primitive object={parts.puffs.points} />
    </>
  );
}
