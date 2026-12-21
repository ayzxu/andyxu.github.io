/* Buskers — the things the campus buskers play on (busking.ts places them
   and crowdSim.ts moves them): a guitar in the guitarists' hands with its
   case open on the grass, the DJ's folding table with two decks and a
   speaker on a stand at each end, and a boombox on the Cut. Speaker cones
   pump and the decks turn while the music's on. It also runs the music
   (buskMusic.ts) from where the camera is, and puts the song you're
   hearing beside the place's name. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BEAT, GUITAR, SIMPLE_ARMS, buskSpots, caseAt, djTable, heldBy, performer, playing, type BuskSpot } from './busking';
import { BuskMusic } from './buskMusic';
import { sim } from './sim';
import type { HudEls } from './CampusScene';

type Props = {
  hud: React.RefObject<HudEls>;
  /** 0…1: the campus volume (0 when muted) times the music slider */
  volume: number;
};

/* --- The things ------------------------------------------------------------------- */

/** One colour on every vertex, so the parts of a thing merge into one mesh */
function paint(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const geo = g.index ? g.toNonIndexed() : g;
  if (geo !== g) g.dispose();
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** A disc facing +z */
const disc = (r: number, depth: number, x: number, y: number, z: number, seg = 20) => new THREE.CylinderGeometry(r, r, depth, seg).rotateX(Math.PI / 2).translate(x, y, z);

/** An acoustic guitar: the neck along +x, the top facing +z, the middle of
    its body at the origin */
function guitarGeometry() {
  const lower = -0.09;
  const upper = 0.13;
  return merge([
    paint(disc(0.19, 0.095, lower, 0, 0, 24), '#7a4422'),
    paint(disc(0.146, 0.095, upper, 0, 0, 22), '#7a4422'),
    paint(disc(0.182, 0.006, lower, 0, 0.048, 24), '#dcb07a'),
    paint(disc(0.138, 0.006, upper, 0, 0.048, 22), '#dcb07a'),
    paint(disc(0.046, 0.004, GUITAR.holeAt, 0, 0.052, 16), '#1a1410'),
    paint(box(0.04, 0.16, 0.012, -0.16, 0, 0.055), '#2a1a10'),
    paint(box(GUITAR.reach - 0.24, 0.052, 0.03, (GUITAR.reach + 0.24) / 2, 0, 0.03), '#4a2c18'),
    paint(box(GUITAR.reach - 0.24, 0.046, 0.004, (GUITAR.reach + 0.24) / 2, 0, 0.047), '#2b1a10'),
    paint(box(0.17, 0.085, 0.022, GUITAR.reach + 0.085, 0, 0.022), '#2b1a10'),
    paint(box(0.38 + GUITAR.reach, 0.03, 0.003, (GUITAR.reach - 0.16) / 2 + 0.02, 0, 0.06), '#c9c6bd'),
  ]);
}

/** Its case, open on the grass: the long way across, the lid up behind */
function caseGeometry() {
  const lid = new THREE.BoxGeometry(1.05, 0.03, 0.4).translate(0, 0, -0.2).rotateX(-1.9).translate(0, 0.1, -0.2);
  return merge([
    paint(box(1.05, 0.1, 0.4, 0, 0.05, 0), '#1c1c1f'),
    paint(box(0.98, 0.012, 0.34, 0, 0.096, 0), '#7d1e2a'),
    paint(lid, '#1c1c1f'),
    paint(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 10).translate(0.1, 0.104, 0.05), '#d8b23e'),
    paint(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 10).translate(0.18, 0.104, -0.04), '#d8b23e'),
    paint(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 10).translate(-0.05, 0.104, 0.08), '#c7c7c7'),
  ]);
}

/** The DJ's table, its front toward +z, the top 0.9 m up */
function tableGeometry() {
  const legs = [-0.68, 0.68].flatMap((x) => [-0.24, 0.24].map((z) => paint(box(0.04, 0.88, 0.04, x, 0.44, z), '#8a8a90')));
  return merge([
    paint(box(1.5, 0.04, 0.6, 0, 0.9, 0), '#2a2a2e'),
    paint(box(1.5, 0.5, 0.02, 0, 0.62, 0.31), '#151517'),
    ...legs,
    paint(box(0.38, 0.06, 0.36, -0.42, 0.95, -0.02), '#1b1b1e'),
    paint(box(0.38, 0.06, 0.36, 0.42, 0.95, -0.02), '#1b1b1e'),
    paint(box(0.26, 0.07, 0.32, 0, 0.955, -0.02), '#2c2c31'),
    paint(box(0.2, 0.01, 0.06, 0, 0.995, 0.06), '#6b6b72'),
  ]);
}

/** A speaker on a tripod, facing +z: the cabinet (the cone apart) */
function speakerGeometry() {
  const leg = (a: number) => paint(new THREE.CylinderGeometry(0.012, 0.012, 0.85, 6).translate(0, 0.42, 0).rotateX(0.45).rotateY(a), '#3a3a3e');
  return merge([
    leg(0),
    leg((Math.PI * 2) / 3),
    leg((Math.PI * 4) / 3),
    paint(new THREE.CylinderGeometry(0.018, 0.018, 1.2, 8).translate(0, 0.6, 0), '#3a3a3e'),
    paint(box(0.38, 0.56, 0.32, 0, 1.45, 0), '#151517'),
    paint(disc(0.05, 0.01, 0, 1.63, 0.162, 12), '#2e2e33'),
  ]);
}

/** A boombox on the ground, facing +z (the cones apart) */
function boomboxGeometry() {
  return merge([
    paint(box(0.56, 0.28, 0.16, 0, 0.14, 0), '#2b2b2f'),
    paint(box(0.18, 0.12, 0.01, 0, 0.15, 0.081), '#8a8a90'),
    paint(box(0.06, 0.06, 0.012, 0, 0.15, 0.084), '#3c3c40'),
    paint(box(0.4, 0.025, 0.025, 0, 0.36, 0), '#1b1b1e'),
    paint(box(0.025, 0.08, 0.025, -0.19, 0.31, 0), '#1b1b1e'),
    paint(box(0.025, 0.08, 0.025, 0.19, 0.31, 0), '#1b1b1e'),
  ]);
}

/** A speaker cone, facing +z, its rim at 0 */
const coneGeometry = (r: number) => merge([paint(disc(r, 0.01, 0, 0, 0, 20), '#4a4a50'), paint(disc(r * 0.35, 0.02, 0, 0, 0.01, 14), '#26262a')]);

/** A deck's platter, flat */
const platterGeometry = () =>
  merge([paint(new THREE.CylinderGeometry(0.15, 0.15, 0.012, 28).translate(0, 0.006, 0), '#b9b9bd'), paint(box(0.03, 0.002, 0.13, 0, 0.013, 0.05), '#26262a')]);

/** A thing at a place on the ground, turned to face `yaw` (crowd yaw) */
function setAt(o: THREE.Object3D, x: number, y: number, z: number, yaw: number) {
  o.position.set(x, y, z);
  o.rotation.set(0, yaw, 0);
}

type Shown = {
  spot: BuskSpot;
  i: number;
  guitar?: THREE.Mesh;
  cones: THREE.Mesh[];
  platters: THREE.Mesh[];
  glow?: THREE.Mesh;
};

/* --- The component ------------------------------------------------------------------ */

export function Buskers({ hud, volume }: Props) {
  const { camera, gl } = useThree();
  const music = useRef<BuskMusic | null>(null);
  const vol = useRef(volume);
  const said = useRef('');
  const held = useMemo(() => new THREE.Matrix4(), []);

  const kit = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05 });
    const glowMat = new THREE.MeshBasicMaterial({ color: '#ff3a8c', toneMapped: false });
    const geo = {
      guitar: guitarGeometry(),
      case: caseGeometry(),
      table: tableGeometry(),
      speaker: speakerGeometry(),
      boombox: boomboxGeometry(),
      bigCone: coneGeometry(0.13),
      smallCone: coneGeometry(0.075),
      platter: platterGeometry(),
      glow: new THREE.BoxGeometry(1.46, 0.035, 0.01),
    };
    const group = new THREE.Group();
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material = mat) => {
      const o = new THREE.Mesh(g, m);
      o.castShadow = true;
      o.receiveShadow = true;
      return o;
    };
    const shown: Shown[] = buskSpots().map((spot, i) => {
      const s: Shown = { spot, i, cones: [], platters: [] };
      if (spot.kind === 'guitar') {
        s.guitar = mesh(geo.guitar);
        s.guitar.matrixAutoUpdate = false;
        s.guitar.visible = false;
        group.add(s.guitar);
        const c = mesh(geo.case);
        const [cx, cz] = caseAt(spot);
        setAt(c, cx, spot.y, cz, spot.yaw);
        group.add(c);
      } else if (spot.kind === 'dj') {
        const t = djTable(spot);
        const table = mesh(geo.table);
        setAt(table, t.x, spot.y, t.z, spot.yaw);
        group.add(table);
        for (const dx of [-0.42, 0.42]) {
          const p = mesh(geo.platter);
          p.position.set(dx, 0.98, -0.02);
          table.add(p);
          s.platters.push(p);
        }
        s.glow = mesh(geo.glow, glowMat);
        s.glow.castShadow = false;
        s.glow.position.set(0, 0.42, 0.322);
        table.add(s.glow);
        for (const [x, z] of t.speakers) {
          const sp = mesh(geo.speaker);
          setAt(sp, x, spot.y, z, spot.yaw);
          group.add(sp);
          const cone = mesh(geo.bigCone);
          cone.position.set(0, 1.38, 0.161);
          sp.add(cone);
          s.cones.push(cone);
        }
      } else {
        const b = mesh(geo.boombox);
        setAt(b, spot.x, spot.y, spot.z, spot.yaw);
        group.add(b);
        for (const dx of [-0.18, 0.18]) {
          const cone = mesh(geo.smallCone);
          cone.position.set(dx, 0.14, 0.081);
          b.add(cone);
          s.cones.push(cone);
        }
      }
      return s;
    });
    return { group, shown, mat, glowMat, geo };
  }, []);

  useEffect(
    () => () => {
      Object.values(kit.geo).forEach((g) => g.dispose());
      kit.mat.dispose();
      kit.glowMat.dispose();
    },
    [kit],
  );

  /* the music starts on the first click or key in the campus window, as the
     rest of its sound does; hidden, it stops */
  useEffect(() => {
    const area = gl.domElement.closest('.campus-content') ?? gl.domElement;
    const start = () => {
      music.current ??= new BuskMusic();
      music.current.setVolume(vol.current);
      music.current.setHidden(document.hidden);
      music.current.unlock();
    };
    const onVisible = () => music.current?.setHidden(document.hidden);
    area.addEventListener('pointerdown', start);
    area.addEventListener('keydown', start);
    area.addEventListener('touchend', start);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      area.removeEventListener('pointerdown', start);
      area.removeEventListener('keydown', start);
      area.removeEventListener('touchend', start);
      document.removeEventListener('visibilitychange', onVisible);
      music.current?.close();
      music.current = null;
    };
  }, [gl]);

  useEffect(() => {
    vol.current = volume;
    music.current?.setVolume(volume);
  }, [volume]);

  useFrame((_, delta) => {
    const t = sim.time;
    for (const s of kit.shown) {
      const on = playing(s.i);
      const beat = on ? Math.max(0, Math.sin(t * BEAT * Math.PI * 2)) ** 3 : 0;
      if (s.guitar) {
        const w = performer(s.i);
        s.guitar.visible = !!w && w.busk!.seen >= 0;
        if (w && s.guitar.visible) s.guitar.matrix.multiplyMatrices(w.busk!.frame, heldBy(w.busk!.sk ?? SIMPLE_ARMS, held));
      }
      for (const c of s.cones) c.scale.z = 1 + 2.5 * beat;
      for (const p of s.platters) if (on && !sim.paused) p.rotation.y -= (33.3 / 60) * Math.PI * 2 * Math.min(delta, 0.1);
      if (s.glow) {
        (s.glow.material as THREE.MeshBasicMaterial).color.setHSL((t * 0.08) % 1, 0.85, on ? 0.45 + 0.2 * beat : 0.15);
      }
    }

    const m = music.current;
    if (m) m.frame(camera);
    // "♪ Shiver · John Summit, HAYLA", under the place's name
    const el = hud.current?.music;
    if (el) {
      const song = m?.heard();
      const text = song ? `♪ ${song}` : '';
      if (text !== said.current) {
        el.textContent = said.current = text;
        el.hidden = !text;
      }
    }
  });

  return <primitive object={kit.group} />;
}
