/* The dunk contest on the figure itself, frame by frame as the scene draws it:
   the body where the dunk is and not trailing after it, the ball in the hands
   that have it, the foot they go up off not sliding, and nothing on them
   going from one place to another quicker than a body does. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { arena } from '../arena';
import { choose, contest, contestNow, endContest, lane, stage, startContest, stepContest } from '../contest';
import { realBetween } from '../contestDunk';
import type { Plan } from '../contestJudge';
import { CONTACT, LIFT } from '../dunks';
import { gripsAt, holdAt, moveOf } from '../dunkMoves';
import { sim } from '../sim';
import { HOOPS } from '../venues';
import { mulberry, restoreRandom } from './hoopsBot';
import { yourDunker } from './yourFigure';

const DT = 1 / 60;

describe('the contest, on somebody', () => {
  beforeEach(() => void (Math.random = mulberry(5)));
  afterEach(() => {
    endContest();
    restoreRandom();
  });
  const PLANS: Partial<Plan>[] = [{ dunk: 'windmill' }, { dunk: 'eastbay360', prop: 'car' }, { dunk: 'tomahawk', feed: 'bounce' }, { dunk: 'reverse', prop: 'suv' }, { dunk: 'behindBack' }, { dunk: 'spin720' }, { dunk: 'honeydip' }, { dunk: 'power', prop: 'six', feed: 'glass' }];
  for (const plan of PLANS)
    it(`${plan.dunk}${plan.prop ? ` over ${plan.prop}` : ''}: they're where the dunk is, and so's the ball`, () => {
      startContest(HOOPS[0], true);
      arena.size = 0.985;
      const you = yourDunker();
      stepContest(DT, { press: false, hold: false });
      choose({ prop: 'none', feed: 'dribble', ...plan });
      type Joints = ReturnType<typeof you.joints>;
      const flat = (j: Joints) => [j.hips, j.chest, ...j.hands, ...j.elbows, ...j.knees, ...j.feet];
      let was: THREE.Vector3[] | null = null;
      let vel: THREE.Vector3[] | null = null;
      let foot: THREE.Vector3 | null = null;
      let down = false;
      const seen = { air: 0, held: 0, planted: 0, off: 0, gap: 0, slid: 0, jolt: 0, at: '' };
      for (let i = 0; i < 60 * 14 && contest.phase !== 'judges'; i++) {
        const a = contestNow().at;
        const inp = { press: false, hold: false, dir: null as ReturnType<typeof lane>[number]['beat']['dir'] };
        if (contest.phase === 'pick' && contest.t > 0.5) inp.press = inp.hold = down = true;
        else if (contest.phase === 'run' && a) {
          if (a.off === null) inp.hold = down = down && realBetween(a, contestNow().clock, a.due) > DT / 2;
          else {
            const l = lane().find((x) => !x.mark);
            if (l && l.in < DT / 2) {
              if (l.beat.dir) inp.dir = l.beat.dir;
              else inp.press = true;
            }
          }
        }
        stepContest(DT, inp);
        if (!arena.puppet) break;
        const cut = you.draw(DT * sim.rate);
        const p = arena.puppet;
        const j = you.joints();
        const all = flat(j);
        // the hips over the feet they're given, and never far from it
        const k = a?.off != null && a.flight ? (contestNow().clock - a.off) / a.flight.T : -1;
        if (contest.phase === 'run' && k >= 0 && k < CONTACT) {
          seen.air++;
          seen.off = Math.max(seen.off, Math.hypot(j.hips.x - p.x, j.hips.z - p.z));
          // the ball against the palm of whoever's got it, for as long as they've had it a moment
          const m = moveOf(contest.plan.dunk);
          const [l, r] = gripsAt(m.ball, k);
          const hold = holdAt(m.ball, k);
          if (k > 0.24 && k < CONTACT - 0.02 && hold !== 'air' && Math.max(l, r) > 0.97) {
            const b = stage.balls[0];
            const at = new THREE.Vector3(b.x, b.y, b.z);
            const gap = Math.min(...j.hands.map((h) => h.distanceTo(at))) - 0.12;
            seen.held++;
            seen.gap = Math.max(seen.gap, gap);
          }
          if (p.plant && p.plant.w > 0.98 && k < LIFT * 0.45) {
            if (foot) seen.slid = Math.max(seen.slid, foot.distanceTo(j.feet[0]));
            foot = j.feet[0];
            seen.planted++;
          }
        }
        // nothing flicked from place to place (as it's seen: metres a second, between one frame and the next)
        const v: THREE.Vector3[] | null = was && !cut ? all.map((q, n) => q.clone().sub(was![n]).divideScalar(DT)) : null;
        if (v && vel)
          v.forEach((q, n) => {
            const jolt = q.distanceTo(vel![n]);
            if (jolt > seen.jolt) Object.assign(seen, { jolt, at: `joint ${n}, ${contest.phase} ${arena.pose} k ${k.toFixed(2)}` });
          });
        vel = v;
        was = all;
      }
      you.dispose();
      expect(contest.made).toBe(true);
      expect(seen.air).toBeGreaterThan(40);
      expect(seen.held).toBeGreaterThan(8);
      expect(seen.off, 'the body from where the dunk has it').toBeLessThan(0.3);
      expect(seen.gap, 'the ball from the nearer palm').toBeLessThan(0.06);
      expect(seen.planted).toBeGreaterThan(1);
      expect(seen.slid, 'the planted foot').toBeLessThan(0.02);
      expect(seen.jolt, seen.at).toBeLessThan(24);
    });
});
