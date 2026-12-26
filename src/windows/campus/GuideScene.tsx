/* Guide — Kit and the ghost, in the world (guide.ts has the rest).

   Kit is a student in a gold top with a marker over her head, stood a few
   steps ahead of you: she waves hello, points at the ghost while it plays,
   and throws her arms up when you get it. The ghost is a see-through,
   glowing copy of you doing the move once, quick, with the key it takes
   floating over its head as it presses it. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { animateRunner, buildRunner, fitRig, poseArena, poseFigure, poseGlider, poseRider, poseThrow, type FigureRest, type PlayerState, type RunnerAnim, type Rig } from './runner';
import { buildVehicle, type Garage } from './vehicle';
import { HumanCrowd, loadHumans } from './humans';
import { groundAt, standAt } from './world';
import { RigFight, during } from './brawlPose';
import { CHEER, DEMO_LENGTH, demoAt, guide, stepGuide, stepAt, type GhostPose } from './guide';

/* --- The ghost's look: a glowing edge, nearly clear in the middle --------------- */

function ghostMaterial(colour: string, strength = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { colour: { value: new THREE.Color(colour) }, opacity: { value: 0 }, strength: { value: strength }, ink: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 colour;
      uniform float opacity;
      uniform float strength;
      uniform float ink;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
        rim = pow(rim, 1.6);
        vec3 c = colour * (0.75 + 1.1 * rim * strength);
        float a = 0.46 + 0.54 * rim;
        // (in black and white: an inked outline, see-through in the middle)
        c = mix(c, vec3(0.04), ink);
        a = mix(a, 0.4 + 0.6 * rim, ink);
        gl_FragColor = vec4(c, opacity * a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}

const GHOST = '#3fd8ff';
const FLAME = '#ffb347';
const KIT_TOP = '#f2b134';

/** Swap every material under an object for the ghost's, and keep it out of shadows */
function ghostly(root: THREE.Object3D, body: THREE.Material, flames: Set<THREE.Object3D>, flame: THREE.Material) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = flames.has(m) ? flame : body;
    m.castShadow = false;
    m.receiveShadow = false;
    m.renderOrder = 5;
  });
}

/* --- The key over the ghost's head ------------------------------------------------- */

function keyTexture(label: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  const font = '600 76px system-ui, -apple-system, "Segoe UI", sans-serif';
  const probe = c.getContext('2d');
  if (!probe) return null;
  probe.font = font;
  const parts = label.split('+');
  const widths = parts.map((p) => Math.max(110, probe.measureText(p).width + 64));
  const gap = 46;
  const total = widths.reduce((a, b) => a + b, 0) + gap * (parts.length - 1);
  // (just wide enough for the caps, so the sprite's shape is theirs)
  c.width = Math.ceil(total) + 16;
  c.height = 160;
  const g = c.getContext('2d');
  if (!g) return null;
  g.font = font;
  let x = 8;
  parts.forEach((p, i) => {
    const w = widths[i];
    // a keycap: a shadow, the cap, the label
    g.fillStyle = 'rgba(0, 40, 60, 0.55)';
    g.beginPath();
    g.roundRect(x, 22, w, 124, 26);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.roundRect(x, 12, w, 120, 26);
    g.fill();
    g.strokeStyle = GHOST;
    g.lineWidth = 8;
    g.stroke();
    g.fillStyle = '#0b2b3a';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(p, x + w / 2, 75);
    x += w;
    if (i < parts.length - 1) {
      g.fillStyle = '#ffffff';
      g.fillText('+', x + gap / 2, 75);
      x += gap;
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* --- Kit's own poses: the wave, the point, the cheer --------------------------------- */

function wave(rig: Rig, t: number) {
  const k = Math.min(1, t / 0.25);
  rig.shoulder[1].rotation.set(-2.7 * k, 0, -0.35 * k);
  rig.elbow[1].rotation.x = -0.5 + 0.45 * Math.sin(t * 9);
}

/** The right arm out toward the ghost, `side` radians to her right */
function point(rig: Rig, side: number) {
  rig.shoulder[1].rotation.set(-1.35, THREE.MathUtils.clamp(-side, -1.1, 1.1) * 0.5, -0.35);
  rig.elbow[1].rotation.x = -0.12;
}

const at = new THREE.Vector3();
const seatAt = new THREE.Vector3();
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A ghost's pose in its spot's frame, into the world */
function place(spot: { x: number; y: number; z: number; facing: number }, u: number, v: number) {
  const fx = -Math.sin(spot.facing);
  const fz = -Math.cos(spot.facing);
  const rx = Math.cos(spot.facing);
  const rz = -Math.sin(spot.facing);
  return { x: spot.x + fx * u + rx * v, z: spot.z + fz * u + rz * v };
}

export function Guide({ player, garage, touch, modern }: { player: React.RefObject<PlayerState>; garage: Garage; touch: boolean; modern: boolean }) {
  /* the ghost, its ride, its snowball, and the key over it */
  const ghostMat = useMemo(() => ghostMaterial(GHOST), []);
  const flameMat = useMemo(() => ghostMaterial(FLAME, 1.4), []);
  useEffect(() => {
    ghostMat.uniforms.ink.value = modern ? 0 : 1;
    flameMat.uniforms.ink.value = modern ? 0 : 1;
  }, [modern, ghostMat, flameMat]);
  const ghost = useMemo(() => {
    const rig = buildRunner();
    rig.racket.visible = false;
    ghostly(rig.root, ghostMat, new Set(rig.flames), flameMat);
    return rig;
  }, [ghostMat, flameMat]);
  const ride = useMemo(() => {
    const r = buildVehicle(garage);
    ghostly(r.root, ghostMat, new Set(), flameMat);
    r.root.visible = false;
    return r;
  }, [garage, ghostMat, flameMat]);
  const ball = useMemo(() => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), ghostMat);
    m.renderOrder = 5;
    m.visible = false;
    return m;
  }, [ghostMat]);
  const key = useMemo(() => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    s.renderOrder = 10;
    s.visible = false;
    return s;
  }, []);
  const keys = useRef(new Map<string, THREE.CanvasTexture | null>());
  const ghostAnim = useRef<RunnerAnim>({ phase: 0, time: 0, air: 0, bank: 0 });
  const fight = useMemo(() => new RigFight(), []);
  useEffect(
    () => () => {
      ghost.dispose();
      ghostMat.dispose();
      flameMat.dispose();
      ball.geometry.dispose();
      key.material.dispose();
      keys.current.forEach((t) => t?.dispose());
    },
    [ghost, ghostMat, flameMat, ball, key],
  );
  useEffect(() => () => ride.dispose(), [ride]);

  /* Kit: the runner's rig in a gold top, as one of the people once they're here */
  const kit = useMemo(() => {
    const rig = buildRunner();
    rig.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      // (her own copy of the hoodie's colours: gold, not your red)
      if (mat.color && (mat.color.getHexString() === 'a01b2e' || mat.color.getHexString() === '7d1424')) {
        const own = mat.clone();
        own.color.set(mat.color.getHexString() === 'a01b2e' ? KIT_TOP : '#c98a1a');
        if ('sheenColor' in own) (own as THREE.MeshPhysicalMaterial).sheenColor.set('#ffe39a');
        m.material = own;
      }
    });
    rig.jet.visible = false;
    rig.racket.visible = false;
    return rig;
  }, []);
  const kitAnim = useRef<RunnerAnim>({ phase: 0, time: 0, air: 0, bank: 0 });
  const kitFacing = useRef(0);
  const kitPop = useRef(0);
  const kitSeen = useRef<{ x: number; z: number } | null>(null);
  useEffect(() => () => kit.dispose(), [kit]);
  const [figure, setFigure] = useState<{ human: HumanCrowd; model: number; rest: FigureRest } | null>(null);
  useEffect(() => {
    let live = true;
    let made: HumanCrowd | null = null;
    loadHumans().then((set) => {
      if (!live || !set) return;
      made = new HumanCrowd(set, 1);
      let model = set.models.findIndex((m) => m.name === 'tee-jeans' && m.sex === 'female');
      if (model < 0) model = Math.max(0, set.models.findIndex((m) => m.sex === 'female'));
      const rest = fitRig(kit, set.models[model].skeleton);
      made.colours(0, new THREE.Color('#9a6646'), new THREE.Color('#1a1210'), new THREE.Color(KIT_TOP), new THREE.Color('#2b2f3a'), 0.1);
      setFigure({ human: made, model, rest });
    });
    return () => {
      live = false;
      made?.dispose();
    };
  }, [kit]);
  /* the marker over her head: a gold diamond, turning */
  const marker = useMemo(() => {
    const m = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.17, 0),
      new THREE.MeshStandardMaterial({ color: KIT_TOP, emissive: '#ff9d00', emissiveIntensity: 1.6, roughness: 0.35, metalness: 0.2 }),
    );
    m.scale.set(0.75, 1.25, 0.75);
    return m;
  }, []);
  useEffect(
    () => () => {
      marker.geometry.dispose();
      (marker.material as THREE.Material).dispose();
    },
    [marker],
  );

  const clock = useRef(0);
  const ghostPose = useRef<GhostPose | null>(null);

  // after the player has moved this frame (the walker runs at priority -2…)
  useFrame(({ camera }, delta) => {
    const s = player.current;
    const dt = Math.min(delta, 0.05);
    clock.current += dt;
    if (s) {
      const under = groundAt(s.x, s.z);
      stepGuide(s, s.y - under, dt);
    }
    const showing = guide.on && !guide.paused && !!s;
    const step = stepAt(guide.at);

    /* --- the ghost --- */
    const spot = guide.ghost;
    const len = DEMO_LENGTH[step.id];
    const pose = showing && spot && len > 0 ? demoAt(step.id, guide.demoT) : null;
    // (done it: the ghost fades away while Kit cheers)
    const fade = pose ? pose.fade * (guide.cheer > 0 ? Math.max(0, (guide.cheer - 0.55) / 0.4) : 1) : 0;
    ghostPose.current = pose;
    ghostMat.uniforms.opacity.value = 0.9 * fade;
    flameMat.uniforms.opacity.value = 0.9 * fade;
    ghost.root.visible = fade > 0.01;
    ride.root.visible = fade > 0.01 && !!pose?.ride;
    ball.visible = fade > 0.01 && !!pose?.ball;
    key.visible = false;
    if (pose && spot && fade > 0.01) {
      const p = place(spot, pose.u, pose.v);
      const facing = spot.facing - pose.turn;
      const floor = (x: number, z: number) => standAt(x, z, spot.y + 1).y;
      const ground = step.id === 'glide' ? spot.y : floor(p.x, p.z);
      const y = ground + pose.h;
      if (pose.ride) {
        const rp = place(spot, pose.ride.u, pose.ride.v);
        const ry = floor(rp.x, rp.z);
        ride.root.position.set(rp.x, ry, rp.z);
        ride.root.rotation.set(0, spot.facing - pose.ride.turn + Math.PI, 0, 'YXZ');
        for (const w of ride.wheels) w.group.rotation.x = pose.ride.rolled / w.r;
      }
      ghost.jet.visible = pose.jet;
      for (const o of ghost.pack) o.visible = !pose.jet;
      for (let i = 0; i < ghost.flames.length; i++) {
        const f = ghost.flames[i];
        f.visible = pose.thrust > 0.02;
        const flicker = 0.8 + 0.35 * Math.random();
        f.scale.set(0.75 + 0.35 * pose.thrust, pose.thrust * flicker * (i % 2 ? 1.1 : 1), 0.75 + 0.35 * pose.thrust);
      }
      if (pose.ride?.on) {
        ride.root.updateMatrixWorld(true);
        ride.seat.getWorldPosition(seatAt);
        ride.seat.getWorldQuaternion(ghost.root.quaternion);
        ghost.root.position.copy(seatAt);
        poseRider(ghost, ghostAnim.current, garage.body, 0, 0, pose.ride.speed, dt);
      } else {
        ghost.root.position.set(p.x, y, p.z);
        ghost.root.rotation.set(0, facing + Math.PI, 0);
        ghost.body.position.z = 0;
        animateRunner(ghost, ghostAnim.current, pose.speed, pose.airborne, 0, dt, (x, z) => (pose.airborne ? floor(x, z) : y));
        poseThrow(ghost, pose.throwT);
        ghost.fist[0] = ghost.fist[1] = 0;
        const turned = fight.step(ghost, pose.blow ? during(pose.blow.blow, pose.blow.t) : null, p.x, y, p.z, facing + Math.PI, 0, 0, pose.speed > 0.1 || pose.airborne, dt);
        if (turned) ghost.root.rotation.set(turned.tip, facing + Math.PI + turned.turn, turned.roll, 'YXZ');
        poseGlider(ghost, pose.open, 0, ghostAnim.current.time);
        if (pose.open > 0.001) {
          // laid out flat along the flight, turned about the hips
          ghost.root.rotation.set(pose.open * (Math.PI / 2 - 0.25), facing + Math.PI, 0, 'YZX');
          at.set(0, 0.95, 0).applyEuler(ghost.root.rotation);
          ghost.root.position.set(p.x - at.x, y + 0.95 - at.y, p.z - at.z);
        }
      }
      if (pose.ball) {
        const b = place(spot, pose.ball.u, pose.ball.v);
        ball.position.set(b.x, (step.id === 'glide' ? spot.y : floor(b.x, b.z)) + pose.ball.h, b.z);
      }
      // the key, over its head while it's down
      if (pose.pressed.length && !touch) {
        const label = pose.pressed.join('+');
        if (!keys.current.has(label)) keys.current.set(label, keyTexture(label));
        const tex = keys.current.get(label);
        if (tex) {
          key.material.map = tex;
          key.material.needsUpdate = key.userData.label !== label;
          key.userData.label = label;
          key.material.opacity = fade;
          ghost.root.updateMatrixWorld(true);
          ghost.head.getWorldPosition(at);
          // about half a metre tall, and no smaller on screen than it'd look from 8 m
          const tall = 0.5 * Math.max(1, at.distanceTo(camera.position) / 8);
          const img = tex.image as HTMLCanvasElement;
          key.scale.set((tall * img.width) / img.height, tall, 1);
          key.position.set(at.x, at.y + 0.45 + tall * 0.6, at.z);
          key.visible = true;
        }
      }
    }

    /* --- Kit --- */
    const k = guide.kit;
    kitPop.current = THREE.MathUtils.clamp(kitPop.current + (showing && k ? dt / 0.28 : -dt / 0.2), 0, 1);
    const pop = kitPop.current;
    kit.root.visible = pop > 0.01 && !!k;
    marker.visible = kit.root.visible;
    if (k && s && pop > 0.01) {
      // she pops in again wherever she's been put
      if (!kitSeen.current || kitSeen.current.x !== k.x || kitSeen.current.z !== k.z) {
        if (kitSeen.current) kitPop.current = 0;
        kitSeen.current = { x: k.x, z: k.z };
        kitFacing.current = k.facing;
      }
      // face you; while the ghost plays, turn halfway to it and point
      const toYou = Math.atan2(-(s.x - k.x), -(s.z - k.z));
      let want = toYou;
      let side = 0;
      if (pose && spot && fade > 0.2 && guide.cheer <= 0) {
        at.copy(ghost.root.position);
        const toGhost = Math.atan2(-(at.x - k.x), -(at.z - k.z));
        side = wrap(toYou - toGhost);
        want = toYou - THREE.MathUtils.clamp(side, -1.2, 1.2) * 0.5;
      }
      kitFacing.current += wrap(want - kitFacing.current) * Math.min(1, dt * 6);
      // (easing out, with a little overshoot)
      const e = 1 + 2.2 * Math.pow(pop - 1, 3) + 1.2 * Math.pow(pop - 1, 2);
      kit.root.scale.setScalar(Math.max(0.01, e));
      kit.root.position.set(k.x, k.y, k.z);
      kit.root.rotation.set(0, kitFacing.current + Math.PI, 0);
      kit.body.position.z = 0;
      animateRunner(kit, kitAnim.current, 0, false, 0, dt, (x, z) => standAt(x, z, k.y + 1).y);
      if (guide.cheer > 0) poseArena(kit, 'cheer', CHEER - guide.cheer);
      else if (step.id === 'hello' || step.id === 'bye') wave(kit, guide.t);
      else if (pose && fade > 0.2) point(kit, side);
      kit.root.updateMatrixWorld(true);
      kit.head.getWorldPosition(at);
      marker.position.set(at.x, at.y + 0.55 + 0.06 * Math.sin(clock.current * 3), at.z);
      marker.rotation.y = clock.current * 2.2;
      marker.scale.set(0.75 * e, 1.25 * e, 0.75 * e);
    }
  });

  // after the pose: her figure follows the rig's joints
  useFrame(() => {
    if (!figure) return;
    const { human, model, rest } = figure;
    human.begin();
    if (kit.root.visible) {
      kit.root.updateMatrixWorld(true);
      poseFigure(kit, rest, human, 0);
      human.draw(model, 0, 0);
    }
    human.end();
  });

  return (
    <>
      <primitive object={ghost.root} />
      <primitive object={ride.root} />
      <primitive object={ball} />
      <primitive object={key} />
      <primitive object={kit.root} />
      <primitive object={marker} />
      {figure && <primitive object={figure.human.meshes[figure.model][0]} />}
    </>
  );
}
