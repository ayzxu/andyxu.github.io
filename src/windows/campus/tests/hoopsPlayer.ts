/* Somebody who can play, at the keys of the 2-on-2: for asking how hard it is.
   They see things a moment late, let a jumper go a bit off the top, get to the right idea
   more often or less, and have your legs, your turbo and your buttons, nothing else. */
import { arena, flightAt, flightOut } from '../arena';
import { stepBalls } from '../ballPhysics';
import { people, stepCrowd } from '../crowdSim';
import { joinGames, stepGames } from '../fieldPlay';
import { hoopsBody, hoopsInside, hoopsKeep, inApron, match, startMatch, stepMatch, toWorld, type YouInput } from '../hoopsGame';
import { initialPlayer } from '../runner';
import { sim } from '../sim';
import { HOOPS } from '../venues';
import { floorAt } from '../world';
import { mulberry } from './hoopsBot';

/** `react`: how long before they see a thing (s); `timing`: how far off a release or a jump is (s, either way); `sense`: how often they do the right thing about it (0 … 1) */
export type Player = { react: number; timing: number; sense: number };
export const CASUAL: Player = { react: 0.34, timing: 0.11, sense: 0.45 };
export const GOOD: Player = { react: 0.2, timing: 0.045, sense: 0.85 };

const DT = 1 / 60;

/** Your game to its end (or `secs` of it): the score */
export const tally: Record<string, [tried: number, made: number, points: number]> = {};
export function playHoops(seed: number, who: Player, secs = 900): { us: number; them: number; t: number } {
  const real = Math.random;
  const h = HOOPS.filter((o) => o.side === 1)[seed % 3];
  const s = initialPlayer();
  Math.random = mulberry(seed * 7919 + 13);
  const r = mulberry(seed + 5);
  const off = () => (r() + r() - 1) * who.timing;
  people.length = 0;
  joinGames();
  const [x0, z0] = [h.x + h.nx * 7.5, h.z + h.nz * 7.5];
  Object.assign(s, { x: x0, z: z0, y: floorAt(x0, z0).y, vx: 0, vz: 0, vy: 0 });
  startMatch(h);
  let think = 0;
  let plan: 'drive' | 'shoot' | 'pass' | 'move' = 'move';
  let spot: [number, number] = toWorld(6, 0);
  let holdTill = 0;
  let jumpIn = -1;
  let cool = 0;
  let held = 0;
  let t = 0;
  let shot: object | null = null;
  let last: [string, number] | null = null;
  let was = [0, 0];
  let dunked = false;
  let poss = match.poss;
  let swat: object | null = null;
  const D = (x: number, z: number) => Math.hypot(x - h.x, z - h.z);
  for (; t < secs && match.on && match.phase !== 'over'; t += DT) {
    const dt = DT * sim.rate;
    sim.time += dt;
    if (arena.puppet?.done) arena.puppet = null;
    const b = match.ball!;
    const floor = floorAt(s.x, s.z, s.y + 0.3).y;
    const down = s.y <= floor + 1e-3 && s.vy <= 0;
    let to: [number, number] | null = null;
    let turbo = false;
    let press = false;
    let shoot = false;
    let pass = false;
    let dunk = false;
    let jump = false;
    think -= dt;
    cool -= dt;
    if (match.phase === 'live' && !arena.flight && !match.replay) {
      if (match.holder === 'you') {
        held += dt;
        const d = D(s.x, s.z);
        const gap = Math.min(...match.opp.map((o) => Math.hypot(o.x - s.x, o.z - s.z)));
        const mate = match.mate!;
        const theirs = Math.min(...match.opp.map((o) => Math.hypot(o.x - mate.x, o.z - mate.z)));
        // anyone between you and the rim
        const ux = (h.x - s.x) / d;
        const uz = (h.z - s.z) / d;
        const inWay = match.opp.filter((o) => {
          const a = (o.x - s.x) * ux + (o.z - s.z) * uz;
          return a > 0.2 && a < d && Math.abs((o.x - s.x) * uz - (o.z - s.z) * ux) < 0.95;
        });
        if (match.clear) {
          const ax = s.x - h.x;
          const az = s.z - h.z;
          const l = Math.hypot(ax, az) || 1;
          to = [h.x + (ax / l) * 8.4, h.z + (az / l) * 8.4];
          turbo = who.sense > 0.7 && gap < 1.6;
          think = who.react;
        } else if (match.jumper) {
          // let go at the top, near enough
          shoot = match.jumper.t < holdTill;
        } else {
          if (think <= 0) {
            think = who.react + 0.1;
            const right = r() < who.sense;
            if (right) {
              // (one of them stood at the rim: not up into that. Whoever's been left, or a pull-up short of it)
              const home = Math.min(...match.opp.map((o) => D(o.x, o.z)));
              if (home < 2.3 && theirs > 2.2 && held > 0.4 && D(mate.x, mate.z) < 8) plan = 'pass';
              else if (home < 2.3 && d < 6 && d > 3 && gap > 1.05) plan = 'shoot';
              else if (d < 5.2 && !inWay.length && match.turbo > 0.15) plan = 'drive';
              else if (gap > 1.9 && d < 8.6) plan = 'shoot';
              else if (theirs > 2.4 && gap < 1.7 && held > 0.5) plan = 'pass';
              else if (held > 5) plan = d < 8 ? 'shoot' : 'drive';
              else plan = 'drive';
            } else plan = (['drive', 'shoot', 'move', 'pass'] as const)[Math.floor(r() * 4)];
            // round whoever's in the way
            const o = inWay[0];
            if (o) {
              const side = (o.x - s.x) * uz - (o.z - s.z) * ux > 0 ? -1 : 1;
              spot = [o.x + uz * side * 1.7 + ux * 0.8, o.z - ux * side * 1.7 + uz * 0.8];
            } else spot = [h.x + h.nx * 1.4, h.z + h.nz * 1.4];
            if (plan === 'move') spot = toWorld(4 + r() * 4, (r() - 0.5) * 8);
          }
          if (plan === 'pass') pass = held > 0.3;
          else if (plan === 'shoot' && down && held > 0.35) {
            press = shoot = true;
            holdTill = arena.jump / 20 + off();
          } else {
            to = spot;
            turbo = plan === 'drive' && match.turbo > 0.1;
            if (match.canDunk && r() < 0.35 * who.sense + 0.05) dunk = turbo = true;
          }
        }
      } else {
        held = 0;
        plan = 'move';
        if (!match.holder) {
          const f = match.flight;
          if (f?.kind === 'pass' && f.to === 'you') to = [b.x + b.vx * 0.2, b.z + b.vz * 0.2];
          else if (f?.kind === 'shot') {
            // to the rim, for the board
            const ax = s.x - h.x;
            const az = s.z - h.z;
            const l = Math.hypot(ax, az) || 1;
            to = [h.x + (ax / l) * 1.6, h.z + (az / l) * 1.6];
          } else {
            to = [b.x + b.vx * 0.25, b.z + b.vz * 0.25];
            turbo = match.turbo > 0.2;
            if (down && Math.hypot(b.x - s.x, b.z - s.z) < 1.1 && b.y - s.y > 2.3 && b.vy < 0 && r() < who.sense) jump = true;
          }
        } else if (match.holder === match.mate) {
          // somewhere open
          if (think <= 0) {
            think = 1.2;
            spot = toWorld(3 + r() * 5, (r() < 0.5 ? -1 : 1) * (1.5 + r() * 2.5));
          }
          to = spot;
          const gap = Math.min(...match.opp.map((o) => Math.hypot(o.x - s.x, o.z - s.z)));
          if (gap > 2.2 && r() < dt * 1.6 * who.sense) pass = true;
        } else {
          // between them and the rim; up as they go up; a poke at it now and then
          const w = match.holder;
          const lag = who.react;
          const [wx, wz] = [w.x - w.vx * lag, w.z - w.vz * lag];
          const d = D(wx, wz) || 1;
          const gap = Math.min(d * 0.5, 1.05);
          to = [wx + ((h.x - wx) / d) * gap, wz + ((h.z - wz) / d) * gap];
          const near = Math.hypot(w.x - s.x, w.z - s.z);
          turbo = near > 2.2 && match.turbo > 0.25;
          if (match.windup?.w === w || match.slam?.w === w) {
            if (jumpIn < 0 && match.windup && match.windup.t < 0.05 && r() < who.sense) jumpIn = Math.max(0.02, 0.12 + off());
          } else if (near < 1.45 && cool < 0 && r() < dt * 1.1) {
            press = true;
            cool = 1.2;
          }
        }
      }
    } else if (match.phase === 'check' || match.phase === 'intro') to = toWorld(match.poss === 'us' ? 8 : 5.6, match.poss === 'us' ? 0 : 1.2);
    if (jumpIn >= 0 && (jumpIn -= dt) < 0) jump = true;

    // your legs
    const f = arena.flight;
    arena.poseT += dt;
    if (f) {
      f.t += dt;
      const [x, y, z, k] = flightAt(f, f.t);
      Object.assign(s, { x, y, z, vx: 0, vz: 0, vy: 0 });
      if (k >= 1) {
        arena.flight = null;
        [s.vy, s.facing] = flightOut(f);
      }
    } else {
      const dx = to ? to[0] - s.x : 0;
      const dz = to ? to[1] - s.z : 0;
      const d = Math.hypot(dx, dz);
      const top = turbo && match.turbo > 0.02 ? arena.sprint : arena.run;
      const want = d > 0.25 ? Math.min(top, d * 5) : 0;
      const k = Math.min(1, dt * 10);
      s.vx += ((d ? (dx / d) * want : 0) - s.vx) * k;
      s.vz += ((d ? (dz / d) * want : 0) - s.vz) * k;
      if (d > 0.3) s.facing = Math.atan2(-dx, -dz);
      if (((match.jumper && match.jumper.t === 0) || jump) && down) s.vy = arena.jump;
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      s.vy -= 20 * dt;
      s.y += s.vy * dt;
      const fl = floorAt(s.x, s.z, s.y + 0.3).y;
      if (s.y < fl) {
        s.y = fl;
        s.vy = 0;
      }
    }
    if (match.shoved) {
      s.vx += match.shoved.vx;
      s.vz += match.shoved.vz;
      match.shoved = null;
    }
    if (match.placeYou) {
      if (!inApron(s.x, s.z)) [s.x, s.z] = match.placeYou;
      match.placeYou = null;
    }
    const keep = arena.flight ? null : hoopsKeep(s.x, s.z);
    if (keep) [s.x, s.z] = keep;
    const body = hoopsBody(s.x, s.z, s.y - floorAt(s.x, s.z, s.y + 0.3).y);
    if (body) {
      s.x += body[0];
      s.z += body[1];
    }
    const up = s.y - floorAt(s.x, s.z, s.y + 0.3).y;
    const you: YouInput = { x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, facing: s.facing, up, shoot, press: press || !!match.replay, pass, turbo, dunk, dunkPress: dunk };
    stepGames(dt, { x: s.x, z: s.z, holding: null });
    stepMatch(dt, you);
    if (match.shot && match.shot !== shot) {
      shot = match.shot;
      const w = match.shot.by;
      const k = `${w === 'you' ? 'you' : w === match.mate ? 'mate' : 'them'} ${match.shot.dunk ? 'dunk' : match.shot.dist < 2.4 ? 'layup' : match.shot.dist < 6.6 ? 'mid' : 'deep'}`;
      last = [k, 0];
      (tally[k] ??= [0, 0, 0])[0]++;
    }
    if (match.dunking && !dunked) {
      (tally['your dunks tried'] ??= [0, 0, 0])[0]++;
      const near = match.opp.map((o) => Math.hypot(o.x - h.x, o.z - h.z)).sort((p, q) => p - q);
      (tally[`  nearest to rim ${near[0] < 1.6 ? '<1.6' : near[0] < 3 ? '<3' : 'far'}`] ??= [0, 0, 0])[0]++;
    }
    dunked = !!match.dunking;
    if (match.swat?.dunk && !match.swat.hit && match.swat !== swat) (tally[`stuffed by ${match.swat.w === 'you' ? 'you' : match.swat.w === match.mate ? 'mate' : 'them'}`] ??= [0, 0, 0])[0]++;
    swat = match.swat;
    if (match.poss !== poss) {
      const why = match.phase === 'scored' ? 'scored' : (match.banner?.text ?? '').replace(new RegExp(Object.values(match.names).flat().join('|'), 'g'), 'X');
      (tally[`${poss} lost it: ${why}`] ??= [0, 0, 0])[0]++;
      poss = match.poss;
    }
    const now = [match.score.us, match.score.them];
    if (last && (now[0] !== was[0] || now[1] !== was[1])) {
      tally[last[0]][1]++;
      tally[last[0]][2] += now[0] - was[0] + now[1] - was[1];
    }
    was = now;
    stepBalls(dt, s.x, s.z);
    stepCrowd(dt, s, () => true);
  }
  const out = { us: match.score.us, them: match.score.them, t };
  Math.random = real;
  void hoopsInside;
  return out;
}
