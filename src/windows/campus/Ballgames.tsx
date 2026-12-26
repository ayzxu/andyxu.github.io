/* Ballgames — the balls on the fields, and you with them. Run into the
   soccer ball and it's kicked (harder the faster you're going, lofted at a
   sprint); the ride sends it flying. Run into a basketball and you pick it
   up and dribble; F shoots it at the nearest hoop (or, away from one,
   throws it on ahead), in place of a snowball. Baskets go up on the Gesling
   scoreboard, with a swish and a "+2" over the rim. This also runs the
   pickup games (fieldPlay.ts) and the balls' physics (ballPhysics.ts), and
   draws every ball: it goes before Snowballs, so a throw asked for while
   you hold a ball is a shot, and before Crowd, so the players' spots are
   set before the crowd moves. */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { PITCHES, floorAt, groundAt } from './world';
import { pitchWorld } from './pitches';
import { HOOPS } from './venues';
import { balls, hoopNear, launch, makeBall, scored, shotAt, stepBalls, type Ball, type BallKind } from './ballPhysics';
import { stepGames } from './fieldPlay';
import { arena } from './arena';
import { placeHeldBall } from './dribble';
import { stepTennis, tennis, tennisCourtNear, tennisInput, tennisKeep } from './tennisGame';
import { lawnInput } from './lawn';
import { spike, spikeKeep, spikeNear, stepSpike, type LawnYou } from './spikeballGame';
import { stepVolley, volley, volleyInHand, volleyKeep, volleyNear } from './volleyGame';
import { courtNear, endMatch, hoopsBody, hoopsKeep, inApron, match, matchInput, shotCounts, shotPoints, stepMatch } from './hoopsGame';
import { clearedAt } from './keepOff';
import { penalty, penaltyNear } from './penalty';
import { stepNets } from './goal';
import type { PlayerState } from './runner';
import { yourBall } from './contact';
import { sfx } from './sfx';
import { sim, stepOf } from './sim';

/** By a court you could start a game on: which kind */
export type NearCourt = 'hoops' | 'tennis' | 'volley' | 'spike' | 'penalty' | null;

/** Shots go at a hoop this close; nearer than this, F reaches for a loose ball */
const SHOOT_RANGE = 11;
const GRAB = 2.6;

/** The balls left out for you: one on the soccer pitch, one at a hoop of
    each basketball court (the far one from the pickup game) */
function layOutBalls() {
  if (balls.some((b) => b.free)) return;
  const pitch = PITCHES.find((p) => p.kind === 'soccer');
  if (pitch) {
    const [x, z] = pitchWorld(pitch, pitch.len / 2 - 11, 0);
    balls.push(makeBall('soccer', x, floorAt(x, z).y + 0.11, z, true));
  }
  for (const h of HOOPS) {
    if (h.side !== -1) continue;
    const x = h.x + h.nx * 2.5 + h.nz * 1.2;
    const z = h.z + h.nz * 2.5 - h.nx * 1.2;
    balls.push(makeBall('basket', x, floorAt(x, z).y + 0.12, z, true));
  }
}

/* --- Textures ---------------------------------------------------------------------------- */

function ballTexture(kind: BallKind): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  const W = 256;
  const H = 128;
  if (kind === 'basket') {
    g.fillStyle = '#d0622a';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(90,30,10,0.18)' : 'rgba(255,170,120,0.12)';
      g.fillRect(Math.random() * W, Math.random() * H, 1.2, 1.2);
    }
    g.strokeStyle = '#1b1410';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, H / 2);
    g.lineTo(W, H / 2);
    for (const x of [W / 4, (3 * W) / 4]) {
      g.moveTo(x, 0);
      g.lineTo(x, H);
    }
    g.stroke();
    // the two curved seams
    for (const off of [0, W / 2]) {
      g.beginPath();
      for (let y = 0; y <= H; y += 2) {
        const x = off + W / 4 + Math.sin((y / H) * Math.PI) * (W / 7) * (off ? -1 : 1);
        if (y) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
  } else if (kind === 'soccer') {
    g.fillStyle = '#f4f4f0';
    g.fillRect(0, 0, W, H);
    // black patches where an icosahedron's corners are
    g.fillStyle = '#1c1c1e';
    const lat = Math.atan(0.5);
    const spots: [number, number][] = [
      [0, Math.PI / 2],
      [0, -Math.PI / 2],
    ];
    for (let k = 0; k < 5; k++) {
      spots.push([(k / 5) * Math.PI * 2, lat]);
      spots.push([((k + 0.5) / 5) * Math.PI * 2, -lat]);
    }
    for (const [lon, la] of spots) {
      const cy = H / 2 - (la / Math.PI) * H;
      const cx = (lon / (Math.PI * 2)) * W;
      const sx = 1 / Math.max(0.25, Math.cos(la));
      for (const wrapX of [-W, 0, W]) {
        g.beginPath();
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
          const x = cx + wrapX + Math.cos(a) * 13 * sx;
          const y = cy + Math.sin(a) * 13;
          if (k) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.closePath();
        g.fill();
      }
      if (Math.abs(la) > 1.4) g.fillRect(0, la > 0 ? 0 : H - 9, W, 9);
    }
  } else if (kind === 'volley') {
    // white, with bands of blue and yellow panels curving round it
    g.fillStyle = '#f7f6ef';
    g.fillRect(0, 0, W, H);
    const bands = ['#2d5bb8', '#f4c430', '#f7f6ef'];
    for (let b = 0; b < 6; b++) {
      g.fillStyle = bands[b % 3];
      g.beginPath();
      for (let x = 0; x <= W; x += 4) {
        const y = (b / 6) * H + Math.sin((x / W) * Math.PI * 2 + b) * 9;
        if (x) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      for (let x = W; x >= 0; x -= 4) g.lineTo(x, ((b + 1) / 6) * H + Math.sin((x / W) * Math.PI * 2 + b + 1) * 9);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = 'rgba(40,40,50,0.35)';
    g.lineWidth = 1.5;
    for (let b = 1; b < 6; b++) {
      g.beginPath();
      for (let x = 0; x <= W; x += 4) {
        const y = (b / 6) * H + Math.sin((x / W) * Math.PI * 2 + b) * 9;
        if (x) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
  } else if (kind === 'spike') {
    // bright yellow, soft, with little dimples
    g.fillStyle = '#ffd81f';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(160,120,0,0.25)' : 'rgba(255,255,200,0.3)';
      g.beginPath();
      g.arc(Math.random() * W, Math.random() * H, 1.6, 0, Math.PI * 2);
      g.fill();
    }
    // two black stripes round it, and a spot at either end: all yellow, you
    // couldn't tell it was turning
    g.fillStyle = '#1d1c18';
    for (const y of [H * 0.36, H * 0.64]) g.fillRect(0, y - 2.5, W, 5);
    g.fillRect(0, 0, W, 11);
    g.fillRect(0, H - 11, W, 11);
  } else {
    g.fillStyle = '#d4e33c';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,220,0.25)' : 'rgba(120,140,20,0.2)';
      g.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5);
    }
    g.strokeStyle = '#f6f8ee';
    g.lineWidth = 5;
    g.beginPath();
    for (let x = 0; x <= W; x += 2) {
      const y = H / 2 + Math.sin((x / W) * Math.PI * 4) * (H / 4.5);
      if (x) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function labelTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.font = 'bold 76px Helvetica, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(20,10,5,0.85)';
  g.strokeText(text, 128, 64);
  g.fillStyle = '#ffcf3a';
  g.fillText(text, 128, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* --- You and the balls ------------------------------------------------------------------- */

/** You, as the lawn games see you each frame (kept, not made anew), and you
    as the game you're not in sees you (no presses) */
const LAWN_YOU: LawnYou = { x: 0, y: 0, z: 0, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 };
const LAWN_BY: LawnYou = { ...LAWN_YOU };

const KINDS: BallKind[] = ['basket', 'soccer', 'tennis', 'volley', 'spike'];
/** how much bigger the spikeball's drawn than it is */
const SPIKE_SHOWN = 1.4;
const MAX = 16;

export function Ballgames({ player, onNearCourt }: { player: React.RefObject<PlayerState>; onNearCourt?: (near: NearCourt) => void }) {
  // (a phone's title bar is over the top of the picture: the games' cameras keep what matters out from behind it)
  const { gl, size } = useThree();
  useEffect(() => {
    const view = gl.domElement.getBoundingClientRect();
    const bar = gl.domElement.closest('.mac-window')?.querySelector('.title-bar')?.getBoundingClientRect();
    arena.covered = bar && view.height ? Math.min(0.25, Math.max(0, bar.bottom - view.top) / view.height) : 0;
  }, [gl, size]);
  const parts = useMemo(() => {
    layOutBalls();
    const geo = new THREE.SphereGeometry(1, 22, 14);
    const meshes = {} as Record<BallKind, THREE.InstancedMesh>;
    const disposables: { dispose(): void }[] = [geo];
    for (const k of KINDS) {
      const map = ballTexture(k);
      const mat = new THREE.MeshStandardMaterial({ map, roughness: k === 'basket' ? 0.75 : k === 'tennis' ? 0.95 : k === 'spike' ? 0.8 : 0.5 });
      const m = new THREE.InstancedMesh(geo, mat, MAX);
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      meshes[k] = m;
      disposables.push(map, mat);
    }
    const labels = (['+2', '+3'] as const).map((text) => {
      const map = labelTexture(text);
      const mat = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false });
      const s = new THREE.Sprite(mat);
      s.scale.set(1.6, 0.8, 1);
      s.visible = false;
      s.renderOrder = 5;
      disposables.push(map, mat);
      return { sprite: s, t: -1, x: 0, y: 0, z: 0 };
    });
    return { meshes, labels, dispose: () => disposables.forEach((d) => d.dispose()) };
  }, []);
  useEffect(
    () => () => {
      parts.dispose();
      yourBall.ball = null;
      endMatch();
    },
    [parts],
  );

  const nearCourt = useRef<NearCourt>(null);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), s: new THREE.Vector3(), n: { basket: 0, soccer: 0, tennis: 0, volley: 0, spike: 0 } as Record<BallKind, number> }), []);

  /* The lawn games: grass volleyball on the Cut and spikeball beside it play
     on without you; joined, F (a click, the Hit button) is the main touch,
     Q (a right click, Set or Smash) the second, and Space jumps as ever.
     They have their frame once you've moved and before you're posed for it
     (Runner, in CampusScene.tsx), so your hands go to where the ball is, not
     where it was, and a push toward it is on your legs the frame it's given. */
  useFrame((_, delta) => {
    const s = player.current;
    if (!s || sim.paused) return;
    const dt = stepOf(delta);
    const walking = s.mode === 'walk';
    const lawnOn = (volley.on || spike.on) && walking;
    if (lawnOn) arena.early = true;
    const st = volley.on ? volley : spike.on ? spike : null;
    if (st && lawnOn && st.placeYou) {
      const at = st.placeYou;
      st.placeYou = null;
      if (Math.hypot(at.x - s.x, at.z - s.z) > 1.5) arena.cut = true;
      Object.assign(s, { x: at.x, z: at.z, vx: 0, vz: 0, speed: 0 });
      s.y = floorAt(at.x, at.z, s.y + 1).y;
    }
    const k = (code: string) => (s.keys.has(code) ? 1 : 0);
    const floor = floorAt(s.x, s.z, s.y + 0.3).y;
    const you = LAWN_YOU;
    you.x = s.x;
    you.y = s.y;
    you.z = s.z;
    you.vx = s.vx;
    you.vz = s.vz;
    you.up = walking ? Math.max(0, s.y - floor) : 0;
    you.airborne = walking && s.airborne;
    you.facing = s.facing;
    you.hit = lawnOn && s.throwAsk;
    you.alt = lawnOn && lawnInput.alt;
    you.hitHeld = lawnOn && (s.keys.has('KeyF') || s.keys.has('Mouse0'));
    you.aimX = lawnOn ? Math.max(-1, Math.min(1, k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft') + s.joy.x)) : 0;
    you.aimY = lawnOn ? Math.max(-1, Math.min(1, k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') - s.joy.y)) : 0;
    // (the one you're in gets your presses; the other plays on by itself,
    // seeing you only as someone standing there)
    const by = Object.assign(LAWN_BY, you);
    by.hit = by.alt = by.hitHeld = false;
    stepVolley(dt, volley.on ? you : by);
    stepSpike(dt, spike.on ? you : by);
    lawnInput.alt = false;
    if (st && lawnOn) {
      s.throwAsk = false;
      // drawn gently toward the ring that's yours (spikeball's pull is a velocity
      // your stride eases to, so you're walked there, legs and all)
      if (st === spike) {
        s.vx += st.pull.vx * Math.min(1, dt * 11);
        s.vz += st.pull.vz * Math.min(1, dt * 11);
      } else {
        s.x += st.pull.vx * dt;
        s.z += st.pull.vz * dt;
      }
      // between volleyball points, keys left alone: jogged back to your place (on your own legs)
      if (volley.on && (volley.lead.vx || volley.lead.vz)) {
        s.vx = volley.lead.vx;
        s.vz = volley.lead.vz;
      }
      const keep = volley.on ? volleyKeep(s.x, s.z) : spikeKeep(s.x, s.z);
      if (keep) {
        const dx = keep[0] - s.x;
        const dz = keep[1] - s.z;
        const d = Math.hypot(dx, dz);
        const into = d > 1e-6 ? (s.vx * dx + s.vz * dz) / d : 0;
        if (into < 0) {
          s.vx -= (into * dx) / d;
          s.vz -= (into * dz) / d;
        }
        s.x = keep[0];
        s.z = keep[1];
      }
    }
  }, -0.5);

  useFrame((_, delta) => {
    const s = player.current;
    if (!s || sim.paused) return;
    const dt = stepOf(delta);
    const walking = s.mode === 'walk';
    const fwdX = -Math.sin(s.yaw);
    const fwdZ = -Math.cos(s.yaw);

    /* your ball: dropped if you get on the ride or fly off */
    let mine = yourBall.ball;
    if (mine && (!walking || mine.held !== 'you')) {
      if (mine.held === 'you') launch(mine, s.vx, 0, s.vz, 'you');
      mine = yourBall.ball = null;
    }

    /* a 2-on-2 on: it says when its ball's yours (any other's put down), and
       F and Q are the game's */
    const game = match.on ? match.ball : null;
    // (a dunk's slow motion never outlives the game; nor a hammered spike's, on the lawn)
    if (!match.on && !volley.on && !penalty.on && sim.rate !== 1) sim.rate = 1;
    if (game) {
      if (mine && mine !== game) {
        launch(mine, 0, 0, 0, 'you');
        mine = yourBall.ball = null;
      }
      if (game.held === 'you' && walking) mine = yourBall.ball = game;
      else if (mine === game) mine = yourBall.ball = null;
    }
    const press = !!game && s.throwAsk && walking;
    if (game) s.throwAsk = false;
    const near: NearCourt =
      !walking || match.on || tennis.on || volley.on || spike.on || penalty.on
        ? null
        : courtNear(s.x, s.z)
          ? 'hoops'
          : tennisCourtNear(s.x, s.z)
            ? 'tennis'
            : volleyNear(s.x, s.z)
              ? 'volley'
              : spikeNear(s.x, s.z)
                ? 'spike'
                : penaltyNear(s.x, s.z)
                  ? 'penalty'
                  : null;
    if (near !== nearCourt.current) onNearCourt?.((nearCourt.current = near));

    /* tennis: put where the next point starts, F and Q the shots, the keys the aim */
    if (tennis.on) {
      if (tennis.placeYou && walking) {
        const at = tennis.placeYou;
        tennis.placeYou = null;
        // put on your mark for the next point: the camera cuts there with you
        if (Math.hypot(at.x - s.x, at.z - s.z) > 1.5) arena.cut = true;
        Object.assign(s, { x: at.x, z: at.z, vx: 0, vz: 0, speed: 0 });
        s.y = floorAt(at.x, at.z, s.y + 1).y;
      }
      if (tennis.shoved) {
        s.vx += tennis.shoved.vx;
        s.vz += tennis.shoved.vz;
        tennis.shoved = null;
      }
      const k = (code: string) => (s.keys.has(code) ? 1 : 0);
      stepTennis(dt, {
        x: s.x,
        y: s.y,
        z: s.z,
        vx: s.vx,
        vz: s.vz,
        f: walking && s.throwAsk,
        q: walking && tennisInput.q,
        lob: walking && tennisInput.lob,
        cancel: walking && tennisInput.cancel,
        aimX: Math.max(-1, Math.min(1, k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft') + s.joy.x)),
        aimY: Math.max(-1, Math.min(1, k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') - s.joy.y)),
      });
      s.throwAsk = false;
      tennisInput.q = false;
      tennisInput.lob = false;
      tennisInput.cancel = false;
      // on your own half, and when you serve, on your mark: walked back there
      const keep = walking ? tennisKeep(s.x, s.z) : null;
      if (keep) {
        const dx = keep[0] - s.x;
        const dz = keep[1] - s.z;
        const d = Math.hypot(dx, dz);
        // (no further into it than you were)
        const into = d > 1e-6 ? (s.vx * dx + s.vz * dz) / d : 0;
        if (into < 0) {
          s.vx -= (into * dx) / d;
          s.vz -= (into * dz) / d;
        }
        s.x = keep[0];
        s.z = keep[1];
      }
    }

    /* F: a shot (or a throw on ahead) with a ball in hand, or near a hoop, grab
       the nearest loose basketball and shoot it */
    if (s.throwAsk && walking) {
      const hoop = hoopNear(s.x, s.z, SHOOT_RANGE);
      if (!mine && hoop) {
        let best: Ball | null = null;
        let bd = GRAB;
        for (const b of balls) {
          const d = Math.hypot(b.x - s.x, b.z - s.z);
          if (b.kind === 'basket' && !b.held && d < bd && b.y < s.y + 2.5) {
            bd = d;
            best = b;
          }
        }
        if (best) mine = best;
      }
      if (mine) {
        s.throwAsk = false;
        s.throwT = 0;
        const from = { x: s.x + fwdX * 0.3, y: s.y + 2.05, z: s.z + fwdZ * 0.3 };
        const target = mine.kind === 'basket' ? hoop : null;
        if (target) {
          const dist = Math.hypot(target.x - s.x, target.z - s.z);
          const [vx, vy, vz] = shotAt(from.x, from.y, from.z, target, 0.05 + dist * 0.018 + s.speed * 0.025);
          mine.x = from.x;
          mine.y = from.y;
          mine.z = from.z;
          launch(mine, vx, vy, vz, 'you');
          mine.shotFrom = dist;
        } else {
          mine.x = from.x;
          mine.y = s.y + 1.5;
          mine.z = from.z;
          const up = 3.5 + s.pitch * 9;
          launch(mine, fwdX * 11 + s.vx * 0.5, up, fwdZ * 11 + s.vz * 0.5, 'you');
        }
        sfx('throw', from.x, from.y, from.z);
        mine = yourBall.ball = null;
      }
    }

    /* running into a ball: a basketball's picked up, anything else kicked */
    const me = s.mode === 'ride' ? { x: s.ride.x, y: s.ride.y, z: s.ride.z, vx: -Math.sin(s.ride.heading) * s.ride.speed, vz: -Math.cos(s.ride.heading) * s.ride.speed, r: 0.9 } : { x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, r: 0.36 };
    if (s.mode !== 'fly' && !penalty.on) {
      for (const b of balls) {
        if (b.held || b === mine || b === game) continue;
        const dx = b.x - me.x;
        const dz = b.z - me.z;
        const d = Math.hypot(dx, dz);
        if (d > me.r + b.r || b.y - b.r > me.y + 0.9 || b.y + b.r < me.y - 0.1) continue;
        if (b.by === 'you' && sim.time - (lastTouch.get(b) ?? -10) < 0.3) continue;
        lastTouch.set(b, sim.time);
        if (walking && b.kind === 'basket' && !mine && !s.airborne) {
          b.held = 'you';
          b.by = 'you';
          mine = yourBall.ball = b;
          sfx('catch', b.x, b.y, b.z, 0.6);
          continue;
        }
        // a kick: along the way you're going, off the side you hit it
        const nx = d > 1e-4 ? dx / d : fwdX;
        const nz = d > 1e-4 ? dz / d : fwdZ;
        const v = Math.hypot(me.vx, me.vz);
        const along = v > 0.3 ? 0.65 : 0;
        const dirX = nx * (1 - along) + (me.vx / (v || 1)) * along;
        const dirZ = nz * (1 - along) + (me.vz / (v || 1)) * along;
        const dl = Math.hypot(dirX, dirZ) || 1;
        const power = Math.max(2.2, v * 1.25 + 1.8);
        const lift = v > 9 ? power * 0.32 : v > 5 ? 1.6 : 0.5;
        b.x = me.x + nx * (me.r + b.r + 0.02);
        b.z = me.z + nz * (me.r + b.r + 0.02);
        launch(b, (dirX / dl) * power, lift, (dirZ / dl) * power, 'you');
        sfx('kick', b.x, b.y, b.z, Math.min(1.5, power / 8));
      }
    }

    /* the ball in your hands: in a game, where your hands are (dribble.ts);
       otherwise over your head going up for a shot, dribbled as you go,
       held at the chest when you stop */
    if (mine && arena.on && mine === game) {
      placeHeldBall(mine, { x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, facing: s.facing, airborne: s.airborne }, dt);
    } else if (mine && (arena.pose === 'ballUp' || arena.pose === 'dunk')) {
      const fx = -Math.sin(s.facing);
      const fz = -Math.cos(s.facing);
      mine.x = s.x + fx * 0.12;
      mine.z = s.z + fz * 0.12;
      mine.y = s.y + 2.32;
      mine.vx = mine.vy = mine.vz = 0;
    } else if (mine) {
      const sp = Math.hypot(s.vx, s.vz);
      const fx = Math.sin(s.facing) * -1;
      const fz = Math.cos(s.facing) * -1;
      if (sp > 0.6 && !s.airborne) {
        const before = Math.sin(yourBall.phase);
        yourBall.phase += dt * (5 + sp * 0.45);
        const k = Math.abs(Math.sin(yourBall.phase));
        const x = s.x + fx * 0.55 - fz * 0.22;
        const z = s.z + fz * 0.55 + fx * 0.22;
        mine.x = x;
        mine.z = z;
        mine.y = floorAt(x, z, s.y + 0.5).y + mine.r + k * 0.85;
        if (Math.sign(before) !== Math.sign(Math.sin(yourBall.phase))) sfx('hoopsBounce', x, mine.y, z, 0.45);
      } else {
        mine.x = s.x + fx * 0.38;
        mine.z = s.z + fz * 0.38;
        mine.y = s.y + 1.12;
      }
      mine.vx = s.vx;
      mine.vz = s.vz;
      mine.vy = 0;
    }

    /* the 2-on-2: you as it sees you, and no faster than a hooper runs */
    if (game) {
      // starting from off the court, or up on something by it (a bench):
      // put at the top of the key
      if (match.placeYou && walking) {
        const [x, z] = match.placeYou;
        match.placeYou = null;
        if (!inApron(s.x, s.z) || (!s.airborne && s.y > groundAt(s.x, s.z) + 0.3)) {
          arena.cut = true;
          Object.assign(s, { x, z, vx: 0, vz: 0, speed: 0 });
          s.y = floorAt(x, z, s.y + 1).y;
        }
      }
      // in the apron round the half court, and no further
      const keep = walking && !arena.flight ? hoopsKeep(s.x, s.z) : null;
      if (keep) {
        const dx = keep[0] - s.x;
        const dz = keep[1] - s.z;
        const d = Math.hypot(dx, dz);
        const into = d > 1e-6 ? (s.vx * dx + s.vz * dz) / d : 0;
        if (into < 0) {
          s.vx -= (into * dx) / d;
          s.vz -= (into * dz) / d;
        }
        s.x = keep[0];
        s.z = keep[1];
      }
      // (and out of anyone you're standing in: bodies are solid)
      const body = walking ? hoopsBody(s.x, s.z, s.y - floorAt(s.x, s.z, s.y + 0.3).y) : null;
      if (body) {
        s.x += body[0];
        s.z += body[1];
      }
      const floor = floorAt(s.x, s.z, s.y + 0.3).y;
      // Space, just pressed, skips a scene (as F and Q do)
      const skipNow = s.keys.has('Space');
      const skipWas = skipHeld.on;
      skipHeld.on = skipNow;
      stepMatch(dt, {
        x: s.x,
        y: s.y,
        z: s.z,
        vx: s.vx,
        vy: s.vy,
        vz: s.vz,
        facing: s.facing,
        up: walking ? s.y - floor : 0,
        shoot: walking && (s.keys.has('KeyF') || s.keys.has('Mouse0')),
        press,
        pass: walking && matchInput.pass,
        dunk: walking && s.keys.has('KeyE'),
        dunkPress: walking && matchInput.dunk,
        turbo: s.keys.has('ShiftLeft') || s.keys.has('ShiftRight') || Math.hypot(s.joy.x, s.joy.y) > 0.94,
        skip: walking && skipNow && !skipWas,
      });
      matchInput.pass = false;
      matchInput.dunk = false;
      // a jump shot: up you go
      if (match.jumper && match.jumper.t === 0 && !s.airborne) s.jump = true;
      // shoved off the ball
      if (match.shoved) {
        s.vx += match.shoved.vx;
        s.vz += match.shoved.vz;
        match.shoved = null;
      }
    }

    volleyInHand();

    /* the games, then every loose ball */
    stepGames(dt, { x: me.x, z: me.z, holding: mine });
    stepBalls(dt, me.x, me.z);
    stepNets(dt);

    /* baskets: yours get a "+2" over the rim */
    while (scored.length) {
      const sc = scored.pop()!;
      const ours = !!game && Math.hypot(sc.x - match.hoop!.x, sc.z - match.hoop!.z) < 0.5;
      if (ours ? !shotCounts() : !sc.you) continue;
      const l = parts.labels[(ours ? shotPoints() : sc.points) === 3 ? 1 : 0];
      l.t = 0;
      l.x = sc.x;
      l.y = sc.y + 0.6;
      l.z = sc.z;
    }
    for (const l of parts.labels) {
      if (l.t < 0) continue;
      l.t += dt;
      const k = l.t / 1.6;
      l.sprite.visible = k < 1;
      l.sprite.position.set(l.x, l.y + k * 1.2, l.z);
      (l.sprite.material as THREE.SpriteMaterial).opacity = 1 - k * k;
      if (k >= 1) l.t = -1;
    }

    /* draw them */
    const n = tmp.n;
    n.basket = n.soccer = n.tennis = n.volley = n.spike = 0;
    for (const b of balls) {
      // (a kick-about's, on ground a shootout's cleared)
      if (penalty.on && b.held !== 'script' && clearedAt(b.x, b.z)) continue;
      const m = parts.meshes[b.kind];
      const i = n[b.kind]++;
      if (i >= MAX) continue;
      // (the little spikeball drawn a size up, so it can be followed in flight)
      tmp.p.set(b.x, b.y, b.z);
      if (b.shift) tmp.p.set(b.x + b.shift[0], b.y + b.shift[1], b.z + b.shift[2]);
      tmp.m.compose(tmp.p, b.q, tmp.s.setScalar(b.kind === 'spike' ? b.r * SPIKE_SHOWN : b.r));
      if (b.squash && Math.abs(b.squash.k) > 0.003) flatten(tmp.m, b.squash);
      m.setMatrixAt(i, tmp.m);
    }
    for (const k of KINDS) {
      const m = parts.meshes[k];
      m.count = Math.min(MAX, n[k]);
      m.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      {KINDS.map((k) => (
        <primitive key={k} object={parts.meshes[k]} />
      ))}
      {parts.labels.map((l, i) => (
        <primitive key={`l${i}`} object={l.sprite} />
      ))}
    </>
  );
}

/** A ball's matrix pressed flat along (x, y, z), and out as much the other
    ways as it takes to be as big as it was */
function flatten(m: THREE.Matrix4, { k, x, y, z }: { k: number; x: number; y: number; z: number }) {
  const a = 1 - k;
  const w = 1 / Math.sqrt(a);
  const d = a - w;
  const e = m.elements;
  for (let c = 0; c < 12; c += 4) {
    const on = d * (e[c] * x + e[c + 1] * y + e[c + 2] * z);
    e[c] = e[c] * w + x * on;
    e[c + 1] = e[c + 1] * w + y * on;
    e[c + 2] = e[c + 2] * w + z * on;
  }
}

/** Space held last frame (a skip is a fresh press) */
const skipHeld = { on: false };

/** When you last touched each ball (so one touch is one kick) */
const lastTouch = new Map<Ball, number>();
