/* Waters — the water round you, a frame at a time: the ripples whatever's in
   it has made (ripples.ts), the finer sheet laid over a river where you are,
   splashes and spray (splash.ts), and what it looks like from under it
   (underwater.ts). It comes after everything that moves, so all of it's in. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RIPPLED, RIVER, noRipples, riverMaterial } from './baySea';
import type { Lighting, WaterSetting } from './graphics';
import { Ripples } from './ripples';
import type { PlayerState } from './runner';
import { sim } from './sim';
import { Spray, spray as thrown, sprayed, stepSplashes } from './splash';
import { breakersAt, anyWater, levelAt, water, wetAt } from './water';
import { WAVE } from './surf';
import { Underwater } from './underwater';

/** The ripples each setting has: how many cells a side, and how big each is (m) */
const GRID: Record<WaterSetting, [number, number] | null> = { simple: null, waves: [128, 0.75], reflections: [128, 0.75], physics: [320, 0.4] };
/** how far off water can be for its ripples to be worth working out (m) */
const NEAR = 70;

class Sheet {
  readonly ripples: Ripples;
  private readonly picture: THREE.DataTexture;
  private readonly wet: THREE.DataTexture;
  private seen = -1;
  private shore = -1;

  constructor(n: number, cell: number, smooth: boolean) {
    this.ripples = new Ripples(n, cell);
    this.picture = new THREE.DataTexture(this.ripples.data, n, n, THREE.RGBAFormat, THREE.FloatType);
    // (a card that can't smooth between floats shows the cells: they're small)
    this.picture.magFilter = this.picture.minFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
    this.wet = new THREE.DataTexture(this.ripples.wet, n, n, THREE.RedFormat, THREE.UnsignedByteType);
    this.wet.magFilter = this.wet.minFilter = THREE.LinearFilter;
    this.wet.unpackAlignment = 1;
  }

  show(strength: number) {
    const r = this.ripples;
    if (r.version !== this.seen) {
      this.picture.needsUpdate = true;
      this.seen = r.version;
    }
    if (r.shores !== this.shore) {
      this.wet.needsUpdate = true;
      this.shore = r.shores;
    }
    RIPPLED.uRip.value = this.picture;
    RIPPLED.uRipWet.value = this.wet;
    // (a cell's middle is half of one in from the picture's corner)
    RIPPLED.uRipAt.value.set(r.x0 - r.cell / 2, r.z0 - r.cell / 2, 1 / (r.n * r.cell), strength);
  }

  dispose() {
    this.picture.dispose();
    this.wet.dispose();
  }
}

/** The finer sheet over a river: a square of it, `SIDE` metres across */
const SIDE = 108;
const PATCH = 180;

export function Waters({ player, setting, modern, still, light }: { player: React.RefObject<PlayerState>; setting: WaterSetting; modern: boolean; still: boolean; light: React.RefObject<Lighting> }) {
  const { gl, scene, size } = useThree();
  const group = useRef<THREE.Group>(null);
  const spray = useMemo(() => new Spray(setting === 'physics' ? 3600 : setting === 'simple' ? 700 : 1600), [setting]);
  const under = useMemo(() => new Underwater(), []);
  const on = modern && !still;
  const grid = on ? GRID[setting] : null;
  const sheet = useMemo(() => (grid ? new Sheet(grid[0], grid[1], gl.extensions.has('OES_texture_float_linear')) : null), [grid, gl]);
  const patch = useMemo(() => {
    if (!on || setting !== 'physics') return null;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SIDE, SIDE, PATCH, PATCH).rotateX(-Math.PI / 2), riverMaterial(setting, 'patch'));
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    mesh.visible = false;
    return mesh;
  }, [on, setting]);
  // what you see down into: the deep, a dark sheet under the clear water near you (where it's shallow the bed's over it)
  const deep = useMemo(() => {
    if (!on || setting === 'simple') return null;
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(46, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#0c2f36', roughness: 1, envMapIntensity: 0.3 }));
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.userData.noAO = mesh.userData.noMirror = true;
    return mesh;
  }, [on, setting]);
  useEffect(
    () => () => {
      deep?.geometry.dispose();
      deep?.material.dispose();
    },
    [deep],
  );
  const seek = useRef({ t: 0, near: null as { x: number; z: number } | null });

  useEffect(() => {
    sprayed.to = spray;
    return () => {
      if (sprayed.to === spray) sprayed.to = null;
      sprayed.due.length = 0;
      spray.dispose();
    };
  }, [spray]);
  useEffect(() => () => under.dispose(), [under]);
  useEffect(() => {
    water.moves = on && setting !== 'simple' ? 1 : 0;
    water.real = on && setting === 'physics';
    return () => {
      water.moves = 1;
      water.real = false;
    };
  }, [on, setting]);
  useEffect(
    () => () => {
      water.ripples = null;
      noRipples();
      sheet?.dispose();
    },
    [sheet],
  );
  useEffect(
    () => () => {
      patch?.geometry.dispose();
      (patch?.material as THREE.Material | undefined)?.dispose();
    },
    [patch],
  );

  useFrame(({ camera }, delta) => {
    const s = player.current;
    const dt = sim.paused ? 0 : Math.min(delta, 0.05) * sim.rate;
    if (!still) water.time = sim.time;
    RIVER.uTime.value = water.time;
    RIVER.uBright.value = Math.min(9, 0.86 / Math.max(0.05, light.current?.envIntensity ?? 0.2));
    const [x, z] = [camera.position.x, camera.position.z];
    // any water about? (it's only looked for now and then)
    const look = seek.current;
    look.t -= delta;
    if (look.t <= 0) {
      look.t = 0.5;
      look.near = anyWater(s?.x ?? x, s?.z ?? z, NEAR) ?? (Math.hypot((s?.x ?? x) - x, (s?.z ?? z) - z) > NEAR ? anyWater(x, z, NEAR) : null);
    }
    const low = camera.position.y < (levelAt(x, z) ?? (look.near ? levelAt(look.near.x, look.near.z) : null) ?? -1e4) + 160;
    if (sheet && look.near && low) {
      const r = sheet.ripples;
      // (round you, and a little ahead of you: that's where the wake isn't yet)
      const mine = s && Math.hypot(s.x - x, s.z - z) < 60;
      r.follow(mine ? s.x : x, mine ? s.z : z, wetAt);
      for (const f of water.floats) r.float(f);
      r.step(dt);
      water.ripples = r;
      sheet.show(setting === 'physics' ? 1 : 0.8);
    } else if (water.ripples) {
      water.ripples = null;
      noRipples();
    }
    water.floats.length = 0;
    if (patch) {
      const near = look.near && water.ripples ? look.near : null;
      const level = near ? (levelAt(s?.x ?? x, s?.z ?? z) ?? levelAt(near.x, near.z)) : null;
      // (the sea's own sheet is fine enough round you as it is)
      const river = near && level !== null && !under.seaAt(near.x, near.z, level);
      patch.visible = !!river;
      if (river && level !== null) {
        const step = SIDE / PATCH;
        patch.position.set(Math.round((s?.x ?? x) / step) * step, level, Math.round((s?.z ?? z) / step) * step);
        RIPPLED.uPatch.value.set(patch.position.x, patch.position.z, SIDE / 2 - 0.3, level);
      } else RIPPLED.uPatch.value.set(0, 0, -1, 0);
    }
    if (deep) {
      const level = look.near ? (levelAt(x, z) ?? levelAt(look.near.x, look.near.z)) : null;
      deep.visible = level !== null && camera.position.y > level && camera.position.y < level + 60;
      if (level !== null) {
        deep.position.set(x, level - 2.7, z);
        deep.material.color.set(under.seaAt(look.near!.x, look.near!.z, level) ? '#0c2f36' : '#1b2a20');
      }
    }
    if (dt > 0 && setting !== 'simple') breakers(x, z, dt);
    stepSplashes();
    spray.update(dt);
    const l = light.current;
    if (l) {
      const day = 1 - l.night;
      // (as bright as snow with the sun on it: it's all edges)
      spray.light.value.copy(l.lightColor).lerp(WHITE, 0.75).multiplyScalar(0.07 + 1.75 * day * Math.min(1, 0.3 + l.lightIntensity * 0.2));
    }
    spray.scale.value = (size.height * gl.getPixelRatio()) / (2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360));
    under.update(camera as THREE.PerspectiveCamera, scene, l, modern, water.time);
  });

  return (
    <group ref={group}>
      <primitive object={spray.points} />
      {patch && <primitive object={patch} />}
      {deep && <primitive object={deep} />}
      <primitive object={under.group} />
    </group>
  );
}
const WHITE = new THREE.Color(1, 1, 1);

/** The spray off the surf near you: blown back off the lip as it goes over, and boiling up out of the white water */
function breakers(x: number, z: number, dt: number) {
  for (let i = 0, n = Math.max(4, Math.round(dt * 1500)); i < n; i++) {
    const [px, pz] = [x + (Math.random() - 0.5) * 130, z + (Math.random() - 0.5) * 130];
    const s = breakersAt(px, pz);
    if (!s || s.height < 0.7 || s.broken < 0.05) continue;
    const y = (levelAt(px, pz) ?? 0) + s.y;
    const lip = s.broken < 0.85 && Math.abs(s.ahead) < 0.9;
    const front = s.broken >= 0.5 && s.ahead > -1 && s.ahead < 3;
    if (lip) blow(px, y, pz, WAVE.speed * 0.45 - 2.2, 1.6 + s.height, 0.35);
    else if (front) blow(px, y, pz, WAVE.speed * 0.8, 0.8 + s.height * 1.2 * Math.random(), 0.5);
  }
}
const blow = (x: number, y: number, z: number, vx: number, vy: number, size: number) => {
  thrown(x, y + 0.05, z, vx, vy, -0.1 * vx, 0.6, 0.5, size);
};
