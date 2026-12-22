/* The lawn games under abuse (volleyGame.ts, spikeballGame.ts): a player who
   joins, leaves, rematches mid-rally, mashes keys and wanders off, for long
   runs, with everyone's body drawn every frame (fieldPlay.ts sportPose for
   them, runner.ts poseArena for you) as the scene would. Nothing NaN, nobody
   teleports, no phase sticks, the camera glides unless told to cut, and no
   body pops from one frame to the next. */

import { afterEach, describe, expect, it } from 'vitest';
import '../venues';
import { initialPlayer, animateRunner, buildRunner, poseArena } from '../runner';
import { people, stepCrowd, type Person } from '../crowdSim';
import { balls } from '../ballPhysics';
import { groundAt } from '../world';
import { lawnCourts } from '../lawn';
import { arena } from '../arena';
import { setMove, sportPose } from '../fieldPlay';
import { endVolley, joinVolley, rematchVolley, startVolley, stepVolley, volley, volleyInside, volleyKeep, type LawnYou } from '../volleyGame';
import { endSpike, joinSpike, rematchSpike, spike, spikeKeep, spikeTesting, startSpike, stepSpike } from '../spikeballGame';

import { drawn } from './drawn';
import { mulberry, restoreRandom, seedRandom, seedsFor } from './seeded';

const DT = 1 / 60;
/* (more seeds, n of them, each its own test: LSTRESS=n [LSTRESS_BASE=first] npx vitest run lawnStress) */

// (every test seeds Math.random as it starts; put back after each)
afterEach(restoreRandom);

type Limb = { rx: number; rz: number; bend: number; end: number };
type Pose = { legL: Limb; legR: Limb; armL: Limb; armR: Limb; nod: number; turn: number; lean: number; lift: number };
const limb = (rx: number, rz: number, bend: number): Limb => ({ rx, rz, bend, end: 0 });
function standing(): Pose {
  return { legL: limb(0, 0.03, 0.06), legR: limb(0, -0.03, 0.06), armL: limb(0.04, 0.08, -0.15), armR: limb(0.04, -0.08, -0.15), nod: 0, turn: 0, lean: 0, lift: 0 };
}
const flat = (o: Pose) => [o.nod, o.turn, o.lean, o.lift, ...[o.legL, o.legR, o.armL, o.armR].flatMap((l) => [l.rx, l.rz, l.bend, l.end])];

/** What one run watches */
type Watch = {
  pos: Map<object, [number, number]>;
  pose: Map<object, number[]>;
  moves: Map<object, string>;
  cam: typeof arena.cam | null;
  phase: string;
  phaseT: number;
  worst: { npc: number; cam: number; lift: number; dive: number };
  cutDives: string[];
  seen: Record<string, number>;
};
const watch = (): Watch => ({ pos: new Map(), pose: new Map(), moves: new Map(), cam: null, phase: '', phaseT: 0, worst: { npc: 0, cam: 0, lift: 0, dive: 0 }, cutDives: [], seen: {} });

/** Everyone's body drawn, as Crowd.tsx draws them: no lift that pops, and a dive left to play out */
function drawBodies(W: Watch, who: (Person | null)[]) {
  for (const w of who) {
    if (!w?.play) continue;
    expect(Number.isFinite(w.x + w.z + w.y + w.hop), 'a player NaN').toBe(true);
    const p = W.pos.get(w);
    if (p) W.worst.npc = Math.max(W.worst.npc, Math.hypot(w.x - p[0], w.z - p[1]));
    W.pos.set(w, [w.x, w.z]);
    const was = W.moves.get(w);
    if (was === 'dive' && w.play.move !== 'dive') {
      // (how far into the dive it was when something else took over)
      W.cutDives.push(`${w.play.move}`);
    }
    if (was !== w.play.move) W.seen[w.play.move] = (W.seen[w.play.move] ?? 0) + 1;
    W.moves.set(w, w.play.move);
    const o = standing();
    sportPose(w, o);
    let now = flat(o);
    // (the volleyball's bodies are carried from one pose into the next as
    // they're drawn, lawnBody.ts: it's that that mustn't pop)
    if (w.play.flow) now = flat(drawn(w, 0, DT).pose);
    for (const v of now) expect(Number.isFinite(v), `pose NaN (${w.play.move})`).toBe(true);
    const prev = W.pose.get(w);
    if (prev) W.worst.lift = Math.max(W.worst.lift, Math.abs(now[3] - prev[3]));
    W.pose.set(w, now);
  }
}

function phaseCheck(W: Watch, phase: string, longest: Record<string, number>) {
  W.phaseT += DT;
  if (phase !== W.phase) {
    W.phase = phase;
    W.phaseT = 0;
  } else if (phase !== 'over' && W.phaseT > (longest[phase] ?? 120)) throw new Error(`stuck in ${phase} for ${W.phaseT.toFixed(1)} s`);
}

function camCheck(W: Watch, on: boolean, cut: boolean) {
  if (!on) {
    W.cam = null;
    return;
  }
  const c = arena.cam;
  expect(Number.isFinite(c.x + c.y + c.z + c.lx + c.ly + c.lz + c.fov), 'camera NaN').toBe(true);
  if (W.cam && !cut) W.worst.cam = Math.max(W.worst.cam, Math.hypot(c.x - W.cam.x, c.y - W.cam.y, c.z - W.cam.z));
  W.cam = { ...c };
}

/** Your figure as the scene draws it: arena.poseT kept by the scene, poseArena every frame */
function youBody(rig: ReturnType<typeof buildRunner>, anim: { phase: number; time: number; air: number; bank: number }, speed: number) {
  animateRunner(rig, anim, speed, false, 0, DT, () => 0);
  if (!arena.on) return;
  arena.poseT += DT;
  poseArena(rig, arena.pose, arena.poseT);
  for (const v of [rig.shoulder[0].rotation.x, rig.shoulder[1].rotation.z, rig.elbow[0].rotation.x, rig.body.position.y]) expect(Number.isFinite(v)).toBe(true);
}

describe('the lawn games under abuse', () => {
  for (const seed of seedsFor('LSTRESS', [11])) {
    it(`volleyball: joined, left, rematched mid-rally, mashed and wandered from, for a long while (seed ${seed})`, () => {
      const c = lawnCourts().volley!;
      const s = initialPlayer();
      const rig = buildRunner();
      const anim = { phase: 0, time: 0, air: 0, bank: 0 };
      seedRandom(seed);
      const r = mulberry(seed * 7 + 1);
      people.length = 0;
      balls.length = 0;
      joinVolley();
      const W = watch();
      let x = c.x + 30;
      let z = c.z;
      let vx = 0;
      let vz = 0;
      for (let t = 0; t < 240; t += DT) {
        // now and then: join (from anywhere near), leave, rematch whatever's happening, walk far off
        const roll = r();
        if (!volley.on && roll < 0.004) {
          // (back from a walk far off, put at the court at once: the crowd keeps bodies out of
          // each other only within 80 m of you, so any two standing in each other there are
          // shoved clear this frame, a cut you never watched, as for the camera)
          if (Math.hypot(x - c.x, z - c.z) > 80) W.pos.clear();
          x = c.x + (r() - 0.5) * 22;
          z = c.z + (r() - 0.5) * 22;
          startVolley(x, z);
          W.cam = null;
          W.phase = '';
        } else if (volley.on && roll < 0.0015) endVolley();
        else if (volley.on && roll < 0.004) {
          rematchVolley();
          W.phase = '';
        } else if (!volley.on && roll < 0.006) {
          x = c.x + 200;
          z = c.z;
        }
        if (volley.placeYou) {
          if (Math.hypot(volley.placeYou.x - x, volley.placeYou.z - z) > 1.5) arena.cut = true;
          x = volley.placeYou.x;
          z = volley.placeYou.z;
          volley.placeYou = null;
        }
        // mashing, wandering
        const tx = (r() - 0.5) * 8;
        const tz = (r() - 0.5) * 8;
        vx += (tx - vx) * 0.1 + volley.pull.vx * DT;
        vz += (tz - vz) * 0.1 + volley.pull.vz * DT;
        if (volley.on && (volley.lead.vx || volley.lead.vz)) {
          vx = volley.lead.vx;
          vz = volley.lead.vz;
        }
        x += vx * DT;
        z += vz * DT;
        if (volley.on) {
          const keep = volleyKeep(x, z);
          if (keep) [x, z] = keep;
        }
        const me: LawnYou = { x, y: groundAt(x, z), z, vx, vz, up: 0, airborne: false, facing: 0, hit: r() < 0.08, alt: r() < 0.04, hitHeld: r() < 0.2, aimX: r() * 2 - 1, aimY: r() * 2 - 1 };
        Object.assign(s, { x, z });
        stepVolley(DT, me);
        stepCrowd(DT, s, () => true);
        const cut = arena.cut;
        arena.cut = false;
        const b = volley.ball!;
        expect(Number.isFinite(b.x + b.y + b.z), 'ball NaN').toBe(true);
        drawBodies(W, [...volleyInside.players(), volleyInside.watcher()]);
        youBody(rig, anim, Math.hypot(vx, vz));
        camCheck(W, volley.on, cut);
        phaseCheck(W, volley.phase, { serve: 18, rally: 90, point: 14 });
      }
      if (volley.on) endVolley();
      expect(W.worst.npc, `seed ${seed}`).toBeLessThan(0.25);
      expect(W.worst.cam, `seed ${seed}`).toBeLessThan(0.3);
      expect(W.worst.lift, `seed ${seed}: a body jumps up or down in a frame`).toBeLessThan(0.15);
      console.log(`volley stress ${seed}: worst step ${W.worst.npc.toFixed(3)}, cam ${W.worst.cam.toFixed(3)}, lift ${W.worst.lift.toFixed(3)}; dives cut short by ${JSON.stringify(W.cutDives.reduce<Record<string, number>>((a, m) => ((a[m] = (a[m] ?? 0) + 1), a), {}))}; moves ${JSON.stringify(W.seen)}`);
      rig.dispose();
    }, 120000);
  }

  for (const seed of seedsFor('LSTRESS', [21])) {
    it(`spikeball: joined, left, rematched mid-rally, mashed and wandered from, for a long while (seed ${seed})`, () => {
      const c = lawnCourts().spike!;
      const s = initialPlayer();
      const rig = buildRunner();
      const anim = { phase: 0, time: 0, air: 0, bank: 0 };
      seedRandom(seed);
      const r = mulberry(seed * 7 + 1);
      people.length = 0;
      balls.length = 0;
      joinSpike();
      const W = watch();
      let x = c.x + 30;
      let z = c.z;
      let vx = 0;
      let vz = 0;
      for (let t = 0; t < 240; t += DT) {
        const roll = r();
        if (!spike.on && roll < 0.004) {
          // (back from a walk far off, put at the court at once: the crowd keeps bodies out of
          // each other only within 80 m of you, so any two standing in each other there are
          // shoved clear this frame, a cut you never watched, as for the camera)
          if (Math.hypot(x - c.x, z - c.z) > 80) W.pos.clear();
          x = c.x + (r() - 0.5) * 10;
          z = c.z + (r() - 0.5) * 10;
          startSpike(x, z);
          W.cam = null;
          W.phase = '';
        } else if (spike.on && roll < 0.0015) endSpike();
        else if (spike.on && roll < 0.004) {
          rematchSpike();
          W.phase = '';
        } else if (!spike.on && roll < 0.006) {
          x = c.x + 200;
          z = c.z;
        }
        if (spike.placeYou) {
          if (Math.hypot(spike.placeYou.x - x, spike.placeYou.z - z) > 1.5) arena.cut = true;
          x = spike.placeYou.x;
          z = spike.placeYou.z;
          spike.placeYou = null;
        }
        const tx = (r() - 0.5) * 8;
        const tz = (r() - 0.5) * 8;
        vx += (tx - vx) * 0.1;
        vz += (tz - vz) * 0.1;
        // (the pull: a velocity the stride eases to, as Ballgames.tsx has it)
        vx += spike.pull.vx * Math.min(1, DT * 11);
        vz += spike.pull.vz * Math.min(1, DT * 11);
        x += vx * DT;
        z += vz * DT;
        if (spike.on) {
          const keep = spikeKeep(x, z);
          if (keep) [x, z] = keep;
        }
        const me: LawnYou = { x, y: groundAt(x, z), z, vx, vz, up: 0, airborne: false, facing: 0, hit: r() < 0.08, alt: r() < 0.04, hitHeld: r() < 0.2, aimX: r() * 2 - 1, aimY: r() * 2 - 1 };
        Object.assign(s, { x, z });
        stepSpike(DT, me);
        stepCrowd(DT, s, () => true);
        const cut = arena.cut;
        arena.cut = false;
        const b = spike.ball!;
        expect(Number.isFinite(b.x + b.y + b.z), 'ball NaN').toBe(true);
        drawBodies(W, spikeTesting.state().npc);
        youBody(rig, anim, Math.hypot(vx, vz));
        camCheck(W, spike.on, cut);
        phaseCheck(W, spike.phase, { serve: 20, rally: 90, point: 14 });
      }
      if (spike.on) endSpike();
      expect(W.worst.npc, `seed ${seed}`).toBeLessThan(0.25);
      expect(W.worst.cam, `seed ${seed}`).toBeLessThan(0.3);
      expect(W.worst.lift, `seed ${seed}: a body jumps up or down in a frame`).toBeLessThan(0.15);
      console.log(`spike stress ${seed}: worst step ${W.worst.npc.toFixed(3)}, cam ${W.worst.cam.toFixed(3)}, lift ${W.worst.lift.toFixed(3)}; dives cut short by ${JSON.stringify(W.cutDives.reduce<Record<string, number>>((a, m) => ((a[m] = (a[m] ?? 0) + 1), a), {}))}; moves ${JSON.stringify(W.seen)}`);
      rig.dispose();
    }, 120000);
  }

  it('left to themselves, a dive plays out: dug at full stretch, back up onto the feet, not cut off by the touch', () => {
    const s = initialPlayer();
    const cut: string[] = [];
    let dives = 0;
    for (const game of ['volley', 'spike'] as const) {
      seedRandom(game === 'volley' ? 5 : 6);
      people.length = 0;
      balls.length = 0;
      if (game === 'volley') joinVolley();
      else joinSpike();
      const c = game === 'volley' ? lawnCourts().volley! : lawnCourts().spike!;
      const far: LawnYou = { x: c.x + 30, y: groundAt(c.x + 30, c.z), z: c.z, vx: 0, vz: 0, up: 0, airborne: false, facing: 0, hit: false, alt: false, hitHeld: false, aimX: 0, aimY: 0 };
      Object.assign(s, { x: far.x, z: far.z });
      const W = watch();
      for (let t = 0; t < 400; t += DT) {
        if (game === 'volley') stepVolley(DT, far);
        else stepSpike(DT, far);
        stepCrowd(DT, s, () => true);
        const who = game === 'volley' ? volleyInside.players() : spikeTesting.state().npc;
        for (const w of who) {
          if (!w?.play) continue;
          const was = W.moves.get(w);
          if (was !== 'dive' && w.play.move === 'dive') dives++;
          // (cut off before it's back on its feet: the dive's keys run to 0.9 s)
          if (was === 'dive' && w.play.move !== 'dive' && w.play.move !== 'ready' && w.play.move !== 'none') cut.push(`${game} ${w.play.move}`);
          W.moves.set(w, w.play.move);
        }
      }
    }
    console.log(`dives ${dives}, cut short ${cut.length}: ${cut.join(', ')}`);
    expect(dives).toBeGreaterThan(0);
    expect(cut).toEqual([]);
  }, 60000);

  it("an NPC's spikeball spike, struck at the top, rises into the jump rather than popping up", () => {
    seedRandom(9);
    people.length = 0;
    balls.length = 0;
    joinSpike();
    const g = spikeTesting.state();
    const c = lawnCourts().spike!;
    startSpike(c.x - 3, c.z);
    const w = g.npc[2];
    // drawn a while standing ready
    setMove(w, 'ready');
    let prev = flat(standing());
    for (let i = 0; i < 20; i++) {
      w.play!.t += DT;
      const o = standing();
      sportPose(w, o);
      prev = flat(o);
    }
    // their side's ball, high over them: a smash, struck from the top of a jump
    spike.phase = 'rally';
    g.side = 1;
    g.touches = 1;
    g.last = 3;
    g.fly = { x: w.x, y: g.gy + 2.3, z: w.z, vx: 0, vy: 0, vz: 0, spin: 0 };
    spikeTesting.touch(2, 'smash');
    expect(w.play!.move).toBe('spike');
    let worst = 0;
    for (let i = 0; i < 30; i++) {
      w.play!.t += DT;
      const o = standing();
      sportPose(w, o);
      const now = flat(o);
      worst = Math.max(worst, Math.abs(now[3] - prev[3]));
      prev = now;
    }
    endSpike();
    expect(worst).toBeLessThan(0.15);
  });

  it('hanging off the rim after a dunk, your hands are on it at once (the body hangs from them)', () => {
    const rig = buildRunner();
    const anim = { phase: 0, time: 0, air: 0, bank: 0 };
    let t = 0;
    for (let i = 0; i < 40; i++) {
      t += DT;
      animateRunner(rig, anim, 0, true, 0, DT, () => 0);
      poseArena(rig, 'dunk', t, { dunk: 'power', k: Math.min(1, t / 0.6) });
    }
    animateRunner(rig, anim, 0, true, 0, DT, () => 0);
    poseArena(rig, 'hang', 0);
    const got = [0, 1].flatMap((i) => [rig.shoulder[i].rotation.x, rig.shoulder[i].rotation.z, rig.elbow[i].rotation.x]);
    const ref = buildRunner();
    animateRunner(ref, { phase: 0, time: 0, air: 0, bank: 0 }, 0, true, 0, DT, () => 0);
    poseArena(ref, 'hang', 0);
    const want = [0, 1].flatMap((i) => [ref.shoulder[i].rotation.x, ref.shoulder[i].rotation.z, ref.elbow[i].rotation.x]);
    got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 3));
    rig.dispose();
    ref.dispose();
  });
});
