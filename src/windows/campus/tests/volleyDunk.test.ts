/* Volleyball: one hammered down at somebody's feet puts them on their back (dunkOn), and they're up again for the next point. */
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { arena } from '../arena';
import { Act, people, stepCrowd } from '../crowdSim';
import { makeYourBody, yourLegsTo } from '../lawnBody';
import { lawnCourts } from '../lawn';
import { buildRunner, initialPlayer } from '../runner';
import { sim } from '../sim';
import { FLOORED } from '../sprawl';
import { balls } from '../ballPhysics';
import { endVolley, joinVolley, startVolley, stepVolley, volley, volleyInside, volleyStats, type LawnYou } from '../volleyGame';
import { groundAt } from '../world';
import { replays } from '../replay';
import { restoreRandom, seedRandom } from './seeded';

const DT = 1 / 60;
const s = initialPlayer();
/** Everyone's reactions, on a frame */
const settleWorld = (dt: number) => stepCrowd(dt, s, () => false);
afterEach(() => {
  endVolley();
  replays.on = true;
  sim.rate = 1;
  restoreRandom();
});
const you = (x: number, z: number, over: Partial<LawnYou> = {}): LawnYou => ({ x, z, y: groundAt(x, z), vx: 0, vz: 0, facing: 0, up: 0, airborne: false, hit: false, alt: false, aimX: 0, aimY: 0, ...over }) as LawnYou;

/** On court, everyone where they start */
function onCourt(seed: number) {
  seedRandom(seed);
  replays.on = false;
  const c = lawnCourts().volley!;
  people.length = balls.length = 0;
  joinVolley();
  startVolley(c.x - c.ux * 6, c.z - c.uz * 6);
  arena.cut = false;
  Object.assign(s, { x: c.x - c.ux * 6, z: c.z - c.uz * 6 });
  s.y = groundAt(s.x, s.z);
  return c;
}

describe('dunked on', () => {
  it('a hammered spike that comes up past one of them puts them on their back, and they’re back up for the next point', () => {
    let floored = 0;
    let n = 0;
    for (let seed = 1; seed <= 8; seed++) {
      onCourt(seed);
      const [x, z] = volleyInside.world(-1.2, 0);
      const me = you(x, z, { up: 1.25, airborne: true });
      me.y += 1.25;
      // (one of them where they'd be digging it from)
      const ps = volleyInside.players();
      const [vx, vz] = volleyInside.world(4.4, 0.3);
      const w = ps[2]!;
      Object.assign(w, { home: [vx, vz, 0], ox: 0, oz: 0, x: vx, z: vz });
      volleyInside.place(-1, 0.1, me.y - volleyInside.groundY() + 2.3, 0, 0, -0.5, 1 - volleyInside.you());
      const d0 = volleyStats.dunks;
      stepVolley(DT, { ...me, hit: true });
      for (let k = 0; k < 3; k++) stepVolley(DT, me);
      for (let k = 0; k < 200 && (volley.phase === 'rally' || k < 40); k++) {
        stepVolley(DT, you(x, z));
        settleWorld(DT);
      }
      if (process.env.SHOW) console.log(`T seed ${seed} phase ${volley.phase} slams ${volleyStats.slams} kind ${volleyInside.flight()!.kind} dunks ${volleyStats.dunks - d0} ${volley.banner?.text}`);
      if (volley.phase !== 'point' || !volleyInside.flight()!) continue;
      n++;
      if (volleyStats.dunks === d0) continue;
      floored++;
      const down = ps.slice(2).filter((p) => p!.react === Act.Knocked || p!.react === Act.Down);
      expect(down.length, `seed ${seed}`).toBe(1);
      let flat = 0;
      let t = 0;
      for (; t < 9 && (down[0]!.react !== Act.None || down[0]!.fall > 0); t += DT) {
        stepVolley(DT, you(x, z));
        settleWorld(DT);
        flat = Math.max(flat, down[0]!.fall);
      }
      expect(flat).toBe(1);
      // (on their back: it came from in front)
      expect(t).toBeLessThan(5);
    }
    expect(n).toBeGreaterThan(4);
    expect(floored / n).toBeGreaterThan(0.6);
  });

  it('one put down at your feet puts you on yours: nothing you press counts, and you’re up again', () => {
    onCourt(3);
    const [x, z] = volleyInside.world(-4.6, 0);
    const me = you(x, z);
    for (let k = 0; k < 30; k++) stepVolley(DT, me);
    // hard, down, just in front of you, and nobody there in time
    volleyInside.place(-2.6, 0, 1.1, -13, 0, -11, 2);
    Object.assign(volleyInside.flight()!, { kind: 'spike', speed: 20 });
    let t = 0;
    for (; t < 1 && arena.pose !== 'floored'; t += DT) stepVolley(DT, me);
    expect(arena.pose).toBe('floored');
    stepVolley(DT, me);
    expect(volley.down).toBe(true);
    let was = false;
    for (t = 0; t < 3 && (volley.down || !was); t += DT) {
      was ||= volley.down;
      stepVolley(DT, { ...me, hit: true });
      if (volley.down) {
        expect(arena.pose).toBe('floored');
        expect(arena.run).toBe(0);
      }
    }
    expect(t).toBeGreaterThan(FLOORED - 0.1);
    expect(t).toBeLessThan(FLOORED + 0.2);
    expect(arena.pose).not.toBe('floored');
  });

  it('goes over backwards, flat on the grass and never through it, and up', () => {
    const rig = buildRunner();
    const body = makeYourBody();
    const v = new THREE.Vector3();
    let low = Infinity;
    let head = Infinity;
    let behind = 0;
    for (let k = 0; k < 170; k++) {
      const t = k * DT;
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.set(0, Math.PI, 0);
      rig.body.position.set(0, 0.95, 0);
      yourLegsTo(rig, body, 0, 0, 0, false, 0.3, null, t < FLOORED ? t : null, null, DT, () => 0, 0, 0, t < FLOORED);
      rig.root.updateMatrixWorld(true);
      const parts = { head: rig.head, handL: rig.hands[0], handR: rig.hands[1], heelL: rig.soles[0], toeL: rig.soles[1], heelR: rig.soles[2], toeR: rig.soles[3], kneeL: rig.knee[0], elbowL: rig.elbow[0], hips: rig.pelvis };
      if (k % 6 === 0 && process.env.SHOW) console.log(`T ${t.toFixed(2)} ` + Object.entries(parts).map(([n, o]) => `${n} ${o.getWorldPosition(v).y.toFixed(2)}`).join(' '));
      for (const o of Object.values(parts)) low = Math.min(low, o.getWorldPosition(v).y);
      const h = rig.head.getWorldPosition(v);
      if (h.y < head) {
        head = h.y;
        behind = h.z;
      }
    }
    // (facing −z: the head goes down behind, which is +z)
    expect(head).toBeLessThan(0.35);
    expect(behind).toBeGreaterThan(0.4);
    expect(low).toBeGreaterThan(-0.12);
    expect(rig.head.getWorldPosition(v).y).toBeGreaterThan(1.3);
    rig.dispose();
  });
});
