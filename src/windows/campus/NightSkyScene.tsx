/* NightSky — the sky over campus after dark, as it is over Pittsburgh at
   this moment: the stars turned by the sidereal time, the Milky Way and the
   galaxies, the planets and the Moon (with its real phase) where they are
   tonight, and the near-Earth asteroids the Asteroids app tracks, each with
   its name, its distance and its path across the stars over the day. See
   nightSky.ts for what each layer is made of. */

import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET_NAMES, altAz, moonTopocentric, mul, planetApparent, planetColour, skyFrame, sunEquatorial, type Mat3, type SkyFrame } from '../../lib/astro';
import type { Vec3 } from '../../lib/kepler';
import type { Lighting } from './graphics';
import { DOME, MOON_DISC, labelSprite, milkyWayMaterial, moonMaterial, pointsGeometry, pointsMaterial, starGeometry } from './nightSky';
import { SKY_ASTEROIDS, asteroidApparent, asteroidMagnitude, loadSkyAsteroids, type SkyAsteroid } from './skyAsteroids';
import { SKY_NOW } from './skyNow';

/** The Moon's disc on screen, degrees across (about three and a half times the real half degree, so its phase reads) */
const MOON_DEGREES = 1.8;
/** Each asteroid's path: hours either side of now, and points along it */
const TRACK_HOURS = 12;
const TRACK_POINTS = 49;

const toMatrix4 = (m: Mat3, out: THREE.Matrix4) => out.set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
const setFromVec = (out: THREE.Vector3, v: Vec3) => out.set(v.x, v.y, v.z);

type Props = {
  /** reduced motion: no twinkling or pulsing */
  still: boolean;
  light: React.RefObject<Lighting>;
  /** noise octaves for the Milky Way: fewer on slower settings */
  detail: number;
};

export function NightSky({ still, light, detail }: Props) {
  const { camera, gl } = useThree();

  const parts = useMemo(() => {
    // fixed to the stars (J2000), and fixed to the equator of date
    const stars = new THREE.Group();
    const date = new THREE.Group();
    for (const g of [stars, date]) {
      g.matrixAutoUpdate = false;
      g.userData.noAO = true;
    }

    const dome = new THREE.Mesh(new THREE.SphereGeometry(DOME.milkyWay, 96, 48), milkyWayMaterial());
    dome.renderOrder = -4;
    dome.frustumCulled = false;
    const field = new THREE.Points(starGeometry(), pointsMaterial());
    field.renderOrder = -3;
    field.frustumCulled = false;
    stars.add(dome, field);

    // the planets: magnitudes and positions refreshed as they move
    const planets = new THREE.Points(pointsGeometry(PLANET_NAMES.length), pointsMaterial());
    planets.renderOrder = -2;
    planets.frustumCulled = false;
    const pc = planets.geometry.getAttribute('aColour') as THREE.BufferAttribute;
    const seeds = planets.geometry.getAttribute('aSeed') as THREE.BufferAttribute;
    const c = new THREE.Color();
    PLANET_NAMES.forEach((p, i) => {
      c.set(planetColour(p));
      pc.setXYZ(i, c.r, c.g, c.b);
      seeds.setX(i, i * 0.17);
    });
    // planets shine steadily: they barely twinkle
    (planets.material as THREE.ShaderMaterial).uniforms.uTwinkle.value = 0.15;

    // the asteroids: a pulsing dot each, their paths, their names
    const rocks = new THREE.Points(pointsGeometry(SKY_ASTEROIDS), pointsMaterial());
    rocks.renderOrder = -2;
    rocks.frustumCulled = false;
    rocks.geometry.setDrawRange(0, 0);
    const trackGeometry = new THREE.BufferGeometry();
    trackGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SKY_ASTEROIDS * (TRACK_POINTS - 1) * 2 * 3), 3));
    trackGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SKY_ASTEROIDS * (TRACK_POINTS - 1) * 2 * 3), 3));
    trackGeometry.setDrawRange(0, 0);
    const tracks = new THREE.LineSegments(
      trackGeometry,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 }),
    );
    tracks.renderOrder = -2;
    tracks.frustumCulled = false;
    const labels = new THREE.Group();
    date.add(planets, tracks, rocks, labels);

    const moon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), moonMaterial());
    moon.renderOrder = -1;
    moon.frustumCulled = false;
    moon.userData.noAO = true;

    return { stars, date, dome, field, planets, rocks, tracks, labels, moon };
  }, []);

  useEffect(
    () => () => {
      const { dome, field, planets, rocks, tracks, labels, moon } = parts;
      for (const o of [dome, field, planets, rocks, tracks, moon]) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
      for (const s of labels.children as THREE.Sprite[]) {
        s.material.map?.dispose();
        s.material.dispose();
      }
    },
    [parts],
  );

  useEffect(() => {
    (parts.dome.material as THREE.ShaderMaterial).uniforms.uOctaves.value = detail;
  }, [parts, detail]);

  // the moving things, recomputed now and then rather than every frame
  const state = useMemo(
    () => ({
      asteroids: [] as SkyAsteroid[],
      asked: false,
      nextBodies: 0,
      nextTracks: 0,
      moonDir: new THREE.Vector3(0, -1, 0),
      sunDir: new THREE.Vector3(0, -1, 0),
      moonLit: 0,
    }),
    [],
  );

  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const place = useMemo(() => new THREE.Matrix4(), []);
  const inv = useMemo(() => new THREE.Quaternion(), []);
  const sunLocal = useMemo(() => new THREE.Vector3(), []);
  const colour = useMemo(() => new THREE.Color(), []);
  const probe = useMemo(() => new THREE.Vector3(), []);

  /** The planets', the Moon's and the asteroids' places and the Sun's direction */
  const bodies = (f: SkyFrame) => {
    const pos = parts.planets.geometry.getAttribute('position') as THREE.BufferAttribute;
    const mag = parts.planets.geometry.getAttribute('aMag') as THREE.BufferAttribute;
    PLANET_NAMES.forEach((p, i) => {
      const { dir, mag: m } = planetApparent(p, f);
      pos.setXYZ(i, dir.x * DOME.planets, dir.y * DOME.planets, dir.z * DOME.planets);
      mag.setX(i, m);
    });
    pos.needsUpdate = true;
    mag.needsUpdate = true;

    const moon = moonTopocentric(f);
    setFromVec(state.moonDir, mul(f.horizon, moon.dir));
    setFromVec(state.sunDir, mul(f.horizon, sunEquatorial(f.jd)));
    state.moonLit = moon.illuminated;
    const { alt, az } = altAz(state.moonDir);
    SKY_NOW.moonUp = alt > 3 * (Math.PI / 180) && moon.illuminated > 0.15;
    // the moonlight: from the Moon's bearing, never so low the shadows stretch across campus
    const e = Math.max(alt, 22 * (Math.PI / 180));
    SKY_NOW.moonlight.set(Math.sin(az) * Math.cos(e), Math.sin(e), -Math.cos(az) * Math.cos(e));

    const rp = parts.rocks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const rm = parts.rocks.geometry.getAttribute('aMag') as THREE.BufferAttribute;
    state.asteroids.forEach((a, i) => {
      const { dir, ld } = asteroidApparent(a, f);
      rp.setXYZ(i, dir.x * DOME.planets, dir.y * DOME.planets, dir.z * DOME.planets);
      // far too faint to see by eye: drawn as if a few magnitudes brighter, the nearer the brighter
      rm.setX(i, Math.min(3.2, 1.2 + (asteroidMagnitude(a.diameterM, ld) - 12) * 0.12));
      const label = parts.labels.children[i];
      if (label) label.position.set(dir.x * DOME.planets, dir.y * DOME.planets, dir.z * DOME.planets);
    });
    rp.needsUpdate = true;
    rm.needsUpdate = true;
  };

  /** Each asteroid's path over the day either side of now */
  const paths = (ms: number) => {
    const pos = parts.tracks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = parts.tracks.geometry.getAttribute('color') as THREE.BufferAttribute;
    let v = 0;
    state.asteroids.forEach((a) => {
      let prev: Vec3 | null = null;
      for (let k = 0; k < TRACK_POINTS; k++) {
        const t = (k / (TRACK_POINTS - 1)) * 2 - 1; // −1 … 1
        const f = skyFrame(ms + t * TRACK_HOURS * 3600_000);
        const dir = asteroidApparent(a, f).dir;
        if (prev) {
          for (const [p, tt] of [
            [prev, t - 2 / (TRACK_POINTS - 1)],
            [dir, t],
          ] as const) {
            pos.setXYZ(v, p.x * DOME.planets, p.y * DOME.planets, p.z * DOME.planets);
            // brightest at now, fading to either end; the way ahead a little brighter than the way behind
            const k2 = (1 - Math.abs(tt)) * (tt > 0 ? 0.7 : 0.45);
            colour.set(a.hazardous ? '#ff8a6a' : '#ffc979').multiplyScalar(k2);
            col.setXYZ(v, colour.r, colour.g, colour.b);
            v++;
          }
        }
        prev = dir;
      }
    });
    pos.needsUpdate = true;
    col.needsUpdate = true;
    parts.tracks.geometry.setDrawRange(0, v);
  };

  /** The day's asteroids have arrived: give each a colour, a seed and a name */
  const adopt = (list: SkyAsteroid[]) => {
    state.asteroids = list;
    const col = parts.rocks.geometry.getAttribute('aColour') as THREE.BufferAttribute;
    const seed = parts.rocks.geometry.getAttribute('aSeed') as THREE.BufferAttribute;
    list.forEach((a, i) => {
      colour.set(a.hazardous ? '#ff9a7a' : '#ffd08a');
      col.setXYZ(i, colour.r, colour.g, colour.b);
      seed.setX(i, i * 0.37);
    });
    col.needsUpdate = true;
    seed.needsUpdate = true;
    parts.rocks.geometry.setDrawRange(0, list.length);
    const f = skyFrame(Date.now());
    for (const a of list) {
      const { ld } = asteroidApparent(a, f);
      const far = ld < 10 ? ld.toFixed(1) : ld.toFixed(0);
      parts.labels.add(labelSprite(`${a.name} · ${far}× the Moon's distance`, a.hazardous));
    }
    state.nextBodies = 0;
    state.nextTracks = 0;
  };

  useFrame(({ clock }) => {
    const l = light.current;
    if (!l) return;
    const night = l.night;
    const show = night > 0.5;
    parts.stars.visible = parts.date.visible = show;
    parts.moon.visible = night > 0.6;

    const now = Date.now();
    const f = skyFrame(now);
    if (now >= state.nextBodies) {
      bodies(f);
      state.nextBodies = now + 10_000;
    }
    if (!show && !parts.moon.visible) return;

    if (!state.asked) {
      state.asked = true;
      void loadSkyAsteroids().then((list) => {
        if (list.length) adopt(list);
      });
    }
    if (state.asteroids.length && now >= state.nextTracks) {
      paths(now);
      state.nextTracks = now + 5 * 60_000;
    }

    // the dome sits around the camera, just inside the far plane, turned to the sky of this moment
    const dome = Math.min(1, ((camera as THREE.PerspectiveCamera).far * 0.92) / DOME.milkyWay);
    place.makeScale(dome, dome, dome).setPosition(camera.position);
    parts.stars.matrix.multiplyMatrices(place, toMatrix4(f.j2000ToHorizon, m4));
    parts.date.matrix.multiplyMatrices(place, toMatrix4(f.horizon, m4));
    parts.stars.matrixWorldNeedsUpdate = true;
    parts.date.matrixWorldNeedsUpdate = true;

    const fade = THREE.MathUtils.smoothstep(night, 0.5, 1);
    const ratio = gl.getPixelRatio();
    const time = still ? 0 : clock.elapsedTime;
    for (const p of [parts.field, parts.planets, parts.rocks]) {
      const u = (p.material as THREE.ShaderMaterial).uniforms;
      u.uOpacity.value = fade;
      u.uPixelRatio.value = ratio;
      u.uTime.value = time;
      if (p === parts.field) u.uTwinkle.value = still ? 0 : 1;
    }
    (parts.rocks.material as THREE.ShaderMaterial).uniforms.uPulse.value = still ? 0 : 1;
    (parts.dome.material as THREE.ShaderMaterial).uniforms.uOpacity.value = fade;
    (parts.tracks.material as THREE.LineBasicMaterial).opacity = fade;
    toMatrix4(f.horizon, m4);
    for (const s of parts.labels.children as THREE.Sprite[]) {
      // a name only while its asteroid is above the horizon
      const up = show && probe.copy(s.position).applyMatrix4(m4).y > DOME.planets * 0.03;
      s.material.opacity = up ? fade : 0;
      s.visible = up;
    }

    // the Moon: a lit sphere drawn on a quad facing the camera
    const mm = parts.moon.material as THREE.ShaderMaterial;
    mm.uniforms.uOpacity.value = THREE.MathUtils.smoothstep(night, 0.6, 1) * (state.moonDir.y > -0.02 ? 1 : 0);
    mm.uniforms.uLit.value = state.moonLit;
    const r = DOME.moon * dome;
    parts.moon.position.copy(camera.position).addScaledVector(state.moonDir, r);
    parts.moon.scale.setScalar((Math.tan((MOON_DEGREES / 2) * (Math.PI / 180)) * r * 2) / MOON_DISC);
    parts.moon.lookAt(camera.position);
    parts.moon.updateMatrixWorld();
    inv.copy(parts.moon.quaternion).invert();
    sunLocal.copy(state.sunDir).applyQuaternion(inv);
    mm.uniforms.uSun.value.copy(sunLocal);
  }, -1);

  return (
    <>
      <primitive object={parts.stars} />
      <primitive object={parts.date} />
      <primitive object={parts.moon} />
    </>
  );
}
