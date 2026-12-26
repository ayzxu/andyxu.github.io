/* The dunk contest: how it's scored, how a go at one plays out, and a whole
   night of it, start to finish. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { arena } from '../arena';
import { againContest, choose, contest, HARD_GAP, sharp, contestButton, contestNow, contestStats, dunkerNow, endContest, GOES, jumpGrade, lane, needed, nudge, stage, startContest, stepContest, theirSize, TIMING, totalNow, type ContestYou } from '../contest';
import { attempt, atHall, ballAt, beatsOf, clearance, GAP, GOOD, goUp, inHall, landTime, lastChance, loose, momentAt, propAt, rateAt, REACH, realBetween, RIM, runAt, slamTime, type Attempt, type Hall } from '../contestDunk';
import { attempts, averaged, chooses, feedsFor, hardened, hardness, judged, JUDGES, merits, possible, PROPS, propsFor, propOf, RIVALS, starsOf, totalOf, type FeedId, type Performed, type Plan } from '../contestJudge';
import { setHard } from '../hardMode';
import { DUNKS, type DunkId } from '../dunks';
import { shotOn, type View } from '../contestShow';
import { sim } from '../sim';
import { slowing } from '../slowing';
import { stands } from '../stands';
import { HOOPS } from '../venues';
import { mulberry, restoreRandom } from './hoopsBot';

const HALL: Hall = { x: 10, y: 2, z: -20, nx: 0.6, nz: 0.8 };
const ALL = Object.keys(DUNKS) as DunkId[];
const FEED: FeedId[] = ['dribble', 'bounce', 'glass', 'drone'];
const plan = (dunk: DunkId, prop: Plan['prop'] = 'none', feed: FeedId = 'dribble'): Plan => ({ dunk, prop, feed });
/** one that all goes right */
function good(p: Plan, size = 1): Attempt {
  const a = attempt(p, HALL, size);
  goUp(a, a.due);
  return a;
}
const did = (p: Plan, clean: number, more: Partial<Performed> = {}): Performed => ({ ...p, clean, slam: clean, high: 1.75, go: 1, seen: { dunks: [], props: [] }, ...more });
const even = () => 0.5;

describe('the judges', () => {
  it('five of them, 40 to 50 each, and the average to a tenth', () => {
    expect(JUDGES.length).toBe(5);
    expect(new Set(JUDGES.map((j) => j.likes)).size).toBe(5);
    expect(averaged([47, 48, 48, 49, 50])).toBe(48.4);
    expect(totalOf([48.4, 46.2])).toBe(94.6);
    for (const dunk of ALL)
      for (const prop of propsFor(dunk))
        for (const clean of [0, 0.5, 1]) {
          const s = judged(did(plan(dunk, prop), clean));
          expect(s.length).toBe(5);
          for (const n of s) {
            expect(Number.isInteger(n)).toBe(true);
            expect(n).toBeGreaterThanOrEqual(40);
            expect(n).toBeLessThanOrEqual(50);
          }
        }
  });
  it('a plain one done well is a 42, a good eastbay a 46, and a fifty is something to see', () => {
    const s = (p: Plan, clean = 1) => averaged(judged(did(p, clean), even));
    expect(s(plan('power'))).toBeLessThan(43.5);
    expect(s(plan('betweenLegs'))).toBeGreaterThan(45);
    expect(s(plan('betweenLegs'))).toBeLessThan(47);
    // (nothing on its own's a fifty, however hard)
    for (const d of ALL) expect(s(plan(d)), d).toBeLessThan(49.5);
    expect(s(plan('spin720'))).toBeGreaterThan(47.5);
    // (it takes the hardest there is, over the hardest there is, dead on, right up in the lights)
    const top = averaged(judged(did(plan('scorpion360', 'sunroof'), 1, { high: 2.5 }), () => 1));
    expect(top).toBeGreaterThanOrEqual(49.8);
  });
  it('cleaner is better, harder is better, and another go or the same thing twice is worse', () => {
    const s = (p: Performed) => averaged(judged(p, even));
    for (const p of [plan('windmill'), plan('eastbay360'), plan('tomahawk', 'car')]) {
      expect(s(did(p, 1))).toBeGreaterThan(s(did(p, 0.6)));
      expect(s(did(p, 0.9))).toBeGreaterThanOrEqual(s(did(p, 0.9, { go: 3 })));
      expect(s(did(p, 0.9))).toBeGreaterThan(s(did(p, 0.9, { seen: { dunks: [p.dunk], props: [p.prop] } })));
    }
    expect(s(did(plan('windmill', 'car'), 0.9))).toBeGreaterThan(s(did(plan('windmill'), 0.9)));
    expect(hardness(plan('windmill', 'suv', 'drone'))).toBeGreaterThan(hardness(plan('windmill', 'suv')));
    expect(starsOf(plan('power'))).toBe(0.5);
    expect(starsOf(plan('spin720', 'car'))).toBe(5);
  });
  it('each likes what they like', () => {
    const power = did(plan('power', 'suv'), 1);
    const clever = did(plan('lostFound'), 0.6);
    const by = (p: Performed, likes: string) => judged(p, even)[JUDGES.findIndex((j) => j.likes === likes)];
    expect(merits(power).power).toBeGreaterThan(merits(clever).power);
    expect(by(power, 'power') - by(clever, 'power')).toBeGreaterThan(by(power, 'originality') - by(clever, 'originality'));
  });
});

describe('what can be done together', () => {
  it('anything asked for is put right', () => {
    for (const dunk of ALL) for (const prop of PROPS) for (const feed of FEED) {
      const p = possible(plan(dunk, prop.id, feed));
      expect(propsFor(p.dunk)).toContain(p.prop);
      expect(feedsFor(p.dunk, p.prop)).toContain(p.feed);
      expect(possible(p)).toEqual(p);
    }
    expect(possible(plan('twoBalls', 'sunroof', 'drone'))).toEqual(plan('twoBalls'));
    expect(possible(plan('freeThrow', 'car'))).toEqual(plan('freeThrow'));
  });
  it('the others choose what they’re known for, harder when they need it', () => {
    const rnd = mulberry(4);
    const seen = { dunks: [], props: [] };
    let [first, last] = [0, 0];
    for (const r of RIVALS) {
      const how = (o: Parameters<typeof chooses>[2]) => Array.from({ length: 60 }, () => hardness(chooses(r, seen, o, rnd))).reduce((a, b) => a + b, 0) / 60;
      expect(how({ final: true, need: 49.8, go: 1 }), r.name).toBeGreaterThan(how({ final: false, go: 1 }));
      last += how({ final: false, go: 3 });
      first += how({ final: false, go: 1 });
      for (let i = 0; i < 40; i++) {
        const p = chooses(r, seen, { final: false, go: 1 }, rnd);
        expect(r.dunks).toContain(p.dunk);
        expect(possible(p)).toEqual(p);
      }
      const made = Array.from({ length: 400 }, () => attempts(r, plan('spin540', 'car'), 5, 1, rnd).miss < 0).filter(Boolean).length / 400;
      expect(made, r.name).toBeGreaterThan(0.45);
      expect(made, r.name).toBeLessThan(0.9);
    }
    // (a third go's something they can do in their sleep, if they've anything like that)
    expect(last).toBeLessThan(first);
    restoreRandom();
  });

  it('and in hard mode they go for more, miss less and are nearer the beat', () => {
    const rnd = mulberry(9);
    const seen = { dunks: [], props: [] };
    const mean = (n: number, f: () => number) => Array.from({ length: n }, f).reduce((x, y) => x + y, 0) / n;
    for (const r of RIVALS) {
      const h = hardened(r);
      const go = (q: typeof r) => mean(300, () => hardness(chooses(q, seen, { final: false, go: 1 }, rnd)));
      const made = (q: typeof r) => mean(600, () => (attempts(q, plan('spin540', 'car'), 5, 1, rnd).miss < 0 ? 1 : 0));
      const late = (q: typeof r) => mean(300, () => Math.abs(attempts(q, plan('spin540', 'car'), 5, 1, rnd).off[0]));
      expect(go(h), r.name).toBeGreaterThan(go(r));
      expect(made(h), r.name).toBeGreaterThan(made(r) + 0.05);
      // (they can still miss)
      expect(made(h), r.name).toBeLessThan(0.97);
      expect(late(h), r.name).toBeLessThan(late(r));
      // (the same dunker, though)
      expect(h.dunks).toEqual(r.dunks);
    }
    // it's as it was when the contest began, till it's over; and practice is just practice
    setHard('hoops', true);
    startContest(HOOPS[0]);
    expect(contest.hard).toBe(true);
    for (const d of contest.dunkers.filter((q) => q.rival)) expect(d.rival!.nerve).toBeGreaterThan(RIVALS.find((q) => q.name === d.name)!.nerve);
    setHard('hoops', false);
    expect(contest.hard).toBe(true);
    endContest();
    startContest(HOOPS[0]);
    expect(contest.hard).toBe(false);
    endContest();
    setHard('hoops', true);
    startContest(HOOPS[0], true);
    expect(contest.hard).toBe(false);
    endContest();
    setHard('hoops', false);
  });
});

describe('a go at one', () => {
  it('runs in at a sprint, goes up at the mark, and it’s through the middle on time', () => {
    for (const dunk of ALL) {
      const a = good(plan(dunk));
      expect(runAt(a, a.due)[0]).toBeCloseTo(a.mark, 2);
      expect(runAt(a, a.due)[1]).toBeGreaterThan(6);
      expect(a.due).toBeGreaterThan(1);
      const p = ballAt(a, slamTime(a) - 0.002).at;
      expect(Math.hypot(p[0] - a.rim[0], p[2] - a.rim[2]), dunk).toBeLessThan(0.12);
      expect(p[1] - a.rim[1], dunk).toBeGreaterThan(-0.05);
      const after = ballAt(a, slamTime(a) + 0.12);
      expect(after.at[1], dunk).toBeLessThan(a.rim[1] - 0.2);
      expect(after.through, dunk).toBeCloseTo(0.12, 3);
    }
  });
  it('clears whatever’s in the way, whoever it is, and lands the other side of it', () => {
    for (const prop of PROPS) {
      if (!prop.half) continue;
      for (const dunk of ['power', 'betweenLegs', 'spin540', 'honeydip', 'underboth360', 'scorpion', 'flip'] as DunkId[])
        for (const size of [1, 0.9]) {
          const a = good(plan(dunk, prop.id), size);
          expect(clearance(a, a.flight!), `${dunk} over ${prop.id}`).toBeGreaterThan(0);
          expect(a.mark).toBeGreaterThan(propAt(prop) + prop.half + 0.8);
          expect(lastChance(a)).toBeLessThan(a.mark - 0.3);
          const m = momentAt(a, landTime(a) + 0.1);
          expect(m.y).toBeCloseTo(HALL.y, 3);
          const [, d] = inHall(HALL, m.x, m.z);
          expect(d).toBeLessThan(propAt(prop) - prop.half);
          // (and not up in the lights)
          expect(a.flight!.dunk!.high - HALL.y).toBeLessThan(3.2);
        }
    }
  });
  it('nothing jumps: not them, and not the ball, however it’s brought', () => {
    const kinds: Plan[] = [plan('power'), plan('windmill', 'none', 'bounce'), plan('betweenLegs', 'none', 'glass'), plan('underboth', 'car', 'drone'), plan('tomahawk', 'sunroof'), plan('lostFound'), plan('offGlass'), plan('twoBalls'), plan('superman'), plan('honeydip'), plan('scorpion', 'friend', 'bounce')];
    for (const p of kinds)
      // (nobody hangs off one they threw in)
      for (const hang of p.dunk === 'superman' ? [0] : [0, 1]) {
        const a = good(p);
        a.hang = hang;
        let was = momentAt(a, 0);
        let ball = ballAt(a, 0).at;
        for (let t = 0.004; t < landTime(a) + 2; t += 0.004) {
          const m = momentAt(a, t);
          expect(Math.hypot(m.x - was.x, m.y - was.y, m.z - was.z), `${p.dunk} them at ${t.toFixed(2)}`).toBeLessThan(0.2);
          expect(m.y).toBeGreaterThanOrEqual(HALL.y - 1e-6);
          const b = ballAt(a, t).at;
          expect(Math.hypot(b[0] - ball[0], b[1] - ball[1], b[2] - ball[2]), `${p.dunk} ${p.feed} ball at ${t.toFixed(3)} (up ${a.off!.toFixed(2)})`).toBeLessThan(0.2);
          expect(b[1]).toBeGreaterThan(HALL.y + 0.11);
          was = m;
          ball = b;
        }
      }
  });
  it('gone up early or late, one that’s been thrown up is still met', () => {
    for (const feed of ['bounce', 'glass', 'drone'] as FeedId[])
      for (const by of [-0.09, 0.07]) {
        const a = attempt(plan('windmill', 'none', feed), HALL);
        goUp(a, a.due + by);
        let ball = ballAt(a, 0.5).at;
        for (let t = 0.504; t < slamTime(a); t += 0.004) {
          const b = ballAt(a, t).at;
          expect(Math.hypot(b[0] - ball[0], b[1] - ball[1], b[2] - ball[2]), `${feed} ${by} at ${t.toFixed(3)} (up ${a.off!.toFixed(2)})`).toBeLessThan(0.22);
          ball = b;
        }
      }
  });
  it('hung on the rim, they’re at arm’s length from it; and by the elbows, closer', () => {
    for (const [dunk, below] of [['power', 2.12], ['honeydip', 1.42]] as const) {
      const a = good(plan(dunk));
      a.hang = 1;
      const m = momentAt(a, slamTime(a) + 0.6);
      expect(m.pose).toBe('hang');
      expect(HALL.y + RIM - m.y).toBeCloseTo(below, 2);
    }
  });
  it('the presses come in an even rhythm, no slower than it has to be, and it all but stops as it goes down', () => {
    for (const dunk of ALL) {
      const a = good(plan(dunk));
      const b = beatsOf(a);
      expect(b[0].kind).toBe('jump');
      expect(b[b.length - 1].kind).toBe('slam');
      for (let i = 1; i < b.length; i++) expect(realBetween(a, b[i - 1].at, b[i].at), `${dunk} ${i}`).toBeGreaterThan(0.33);
      const gaps = b.slice(2).map((x, i) => realBetween(a, b[i + 1].at, x.at));
      expect(Math.min(...gaps), dunk).toBeLessThan(0.56);
      expect(Math.max(...gaps) / Math.min(...gaps), dunk).toBeLessThan(1.45);
      // at full speed all the way in; one speed in the air
      for (let t = 0; t < a.due; t += 0.05) expect(rateAt(a, t)).toBe(1);
      const T = a.flight!.T;
      const air = rateAt(a, a.off! + 0.2 * T);
      expect(air).toBeGreaterThan(0.35);
      for (let k = 0.2; k < 0.79; k += 0.05) expect(rateAt(a, a.off! + k * T)).toBeCloseTo(air, 6);
      expect(rateAt(a, slamTime(a) + 0.004)).toBeLessThan(0.2);
      expect(rateAt(a, landTime(a))).toBeGreaterThan(0.6);
      // every trick's an arrow; the jump and the slam aren't
      b.forEach((x) => expect(!!x.dir, `${dunk} ${x.word}`).toBe(x.kind === 'trick'));
    }
  });
  it('a ball let go of bounces lower and lower, and stays on the floor', () => {
    let top = 9;
    let up = 0;
    let was = 0;
    for (let t = 0; t < 6; t += 0.005) {
      const y = loose([0, 3, 0], [1, 2, 0.5], 0, t)[1];
      expect(y).toBeGreaterThan(0.119);
      if (t > 0.6 && y < was && up > 0) {
        expect(was).toBeLessThan(top + 1e-6);
        top = was;
      }
      up = y - was;
      was = y;
    }
    expect(was).toBeCloseTo(0.12, 2);
  });
});

describe('the cameras', () => {
  it('every view’s somewhere sensible, in a wide window and a tall one', () => {
    const views: View[] = ['sweep', 'face', 'pick', 'go', 'down', 'after', 'judges', 'table', 'cup', 'again side', 'again floor', 'again glass', 'again front'];
    for (const view of views)
      for (const aspect of [0.46, 1.6, 2.2])
        for (const [d, y, run, up] of [[12, 0, 0, 0], [5, 0, 1, 0], [2, 1.6, 1, 0.6], [0.5, 1.4, 1, 1]]) {
          const s = shotOn({ view, t: 1, aspect, angle: 0.44, who: [d * 0.4, y, d], way: [0, 1], ball: [0, 2, d], run, up, broad: 2.3, high: 1.7, mark: 4.4, spot: [2.6, 0.5], out: [0.62, 0.78] });
          for (const n of [...s.at, ...s.look, s.fov]) expect(Number.isFinite(n)).toBe(true);
          expect(s.at[1], view).toBeGreaterThan(0.3);
          expect(s.fov).toBeGreaterThan(18);
          expect(s.fov).toBeLessThan(75);
          // (in the hall, and not in the seats)
          expect(Math.abs(s.at[0]), view).toBeLessThan(12.5);
        }
  });
});

/* --- A whole night of it ---------------------------------------------------------------------------- */

const DT = 1 / 60;
/** how you'd play it: `off` real seconds late with each press */
function play(off: number | null, until: () => boolean, most = 400) {
  let down = false;
  for (let t = 0; t < most && !until(); t += DT) {
    const you = dunkerNow()?.you;
    const inp: ContestYou = { press: false, hold: false };
    if (contest.phase === 'pick' && contest.t > 0.6) {
      // held down, and the jump's when it's let go of
      inp.press = true;
      inp.hold = down = true;
    } else if (contest.phase === 'run' && you) {
      const a = contestNow().at!;
      if (a.off === null) {
        const due = realBetween(a, contestNow().clock, a.due);
        if (due < (off ?? 0) * -1 + DT / 2) down = false;
        inp.hold = down;
      } else if (off !== null) {
        const n = lane().find((b) => !b.mark);
        if (n && n.in < -off + DT / 2) {
          if (n.beat.dir) inp.dir = n.beat.dir;
          else inp.press = true;
        }
      }
    } else if (contest.phase !== 'intro' && contest.phase !== 'faces' && contest.t > 1 && !you) inp.press = Math.random() < 0.05;
    stepContest(DT, inp);
  }
}

describe('the contest', () => {
  beforeEach(() => {
    globalThis.localStorage?.clear?.();
    Math.random = mulberry(11);
  });
  afterEach(() => {
    endContest();
    restoreRandom();
  });
  const court = () => HOOPS[0];

  it('four of you, a full house, and it’s given back after', () => {
    startContest(court());
    expect(contest.dunkers.length).toBe(4);
    expect(contest.dunkers.filter((d) => d.you).length).toBe(1);
    expect(contest.dunkers[0].you).toBe(false);
    expect(new Set(contest.dunkers.map((d) => d.name)).size).toBe(4);
    expect(arena.on && arena.indoors && stands.on).toBe(true);
    stepContest(DT, { press: false, hold: false });
    expect(arena.puppet).not.toBeNull();
    expect(stage.cast.filter((c) => c.kind === 'judge' && c.shown).length).toBe(5);
    endContest();
    expect(arena.on || arena.indoors || stands.on || arena.puppet).toBeFalsy();
    expect(sim.rate).toBe(1);
  });

  it('two dunks each, the best two on to a final, and somebody wins it', () => {
    for (const seed of [1, 2, 3]) {
      Math.random = mulberry(seed);
      startContest(court());
      play(0.02, () => contest.round > 1 || contest.phase === 'over');
      for (const d of contest.dunkers) {
        expect(d.scores[0].length).toBe(2);
        for (const s of d.scores[0]) expect(s >= 40 && s <= 50).toBe(true);
      }
      const order = [...contest.dunkers].sort((a, b) => totalNow(b, 1) - totalNow(a, 1));
      expect(contest.round).toBe(2);
      expect(contest.field.length).toBe(2);
      expect(totalNow(contest.dunkers[contest.field[0]], 1)).toBeLessThanOrEqual(totalNow(contest.dunkers[contest.field[1]], 1));
      expect(contest.field.map((i) => totalNow(contest.dunkers[i], 1)).sort()).toEqual([totalNow(order[0], 1), totalNow(order[1], 1)].sort());
      play(0.02, () => contest.phase === 'over');
      expect(contest.phase).toBe('over');
      const won = contest.dunkers[contest.winner!];
      const lost = contest.dunkers[contest.field.find((i) => i !== won.id)!];
      expect(won.scores[1].length).toBe(2);
      if (contest.round === 2) expect(totalNow(won, 2)).toBeGreaterThan(totalNow(lost, 2));
      stepContest(DT, { press: true, hold: false });
      expect(contest.phase).toBe('over');
      endContest();
    }
  });

  it('timed well, it goes down; and never pressed, the ball’s lost, three times, and it’s a forty', () => {
    startContest(court(), true);
    expect(contest.phase).toBe('pick');
    choose({ dunk: 'underboth360', prop: 'car' });
    play(0.01, () => contest.phase === 'after');
    expect(contest.made).toBe(true);
    expect(contest.marks.every((m) => m!.grade === 'perfect' || m!.grade === 'good')).toBe(true);
    play(0.01, () => contest.score !== null);
    expect(contest.score).toBeGreaterThan(48.5);
    expect(contestStats.book.underboth360).toBe(contest.score);
    endContest();

    startContest(court());
    play(null, () => dunkerNow().you && contest.phase === 'judges');
    expect(contest.made).toBe(false);
    expect(contest.go).toBe(GOES);
    expect(contest.cards).toEqual([40, 40, 40, 40, 40]);
  });

  it('presses that are out of time are worth less, and wildly early ones don’t count', () => {
    const worth = (off: number) => {
      startContest(court(), true);
      choose({ dunk: 'eastbay360' });
      play(off, () => contest.phase === 'after');
      expect(contest.made, String(off)).toBe(true);
      play(off, () => contest.score !== null);
      const s = contest.score!;
      endContest();
      return s;
    };
    const s = [0, 0.04].map(worth);
    expect(s[0]).toBeGreaterThan(s[1]);
    // nearly, and nearly, and nearly: it's out of your hands
    startContest(court(), true);
    choose({ dunk: 'eastbay360' });
    play(0.09, () => contest.phase === 'after');
    expect(contest.made).toBe(false);
    expect(contest.grip).toBe(0);
    endContest();
    startContest(court(), true);
    play(0, () => contest.phase === 'run' && contestNow().at!.off !== null);
    stepContest(DT, { press: true, hold: false });
    expect(contest.marks.filter(Boolean).length).toBe(1);
    expect(jumpGrade(0.1)).toBe('perfect');
    expect(jumpGrade(-GOOD + 0.01)).toBe('good');
    expect(jumpGrade(REACH - 0.01)).toBe('near');
    expect(TIMING.perfect).toBeLessThan(TIMING.good);
  });

  /** up at the mark, dead on, over whatever's asked for */
  const upWith = (p: Partial<Plan>, early = 0) => {
    startContest(court(), true);
    choose(p);
    const a = () => contestNow().at!;
    play(0, () => contest.phase === 'run');
    for (let i = 0; i < 600 && a().off === null && contest.phase === 'run'; i++) stepContest(DT, { press: false, hold: runAt(a(), contestNow().clock)[0] > a().mark + early });
  };
  const next = () => lane().find((b) => !b.mark)!;
  /** on to the next press, and do this */
  const at = (off: number, inp: Partial<ContestYou>) => {
    for (let i = 0; i < 300 && next().in > -off + DT / 2; i++) stepContest(DT, { press: false, hold: false });
    stepContest(DT, { press: false, hold: false, ...inp });
  };

  it('an arrow’s for the part it’s for: the wrong one, or just the button, and it’s slipping', () => {
    for (const wrong of [{ dir: 'left' }, { press: true }] as Partial<ContestYou>[]) {
      upWith({ dunk: 'windmill' });
      expect(contest.grip).toBeGreaterThan(0.85);
      expect(next().beat.dir).toBe('down');
      at(0, wrong);
      expect(contest.marks[1]!.grade).toBe('wrong');
      const left = contest.grip;
      expect(left).toBeLessThan(0.45);
      // a good one steadies it a little; another like that and it's gone
      at(0, wrong);
      expect(contest.grip).toBe(0);
      play(null, () => contest.phase === 'after');
      expect(contest.made).toBe(false);
      expect(contestNow().at!.lost!.how).toBe('slip');
      endContest();
    }
  });
  it('a press is judged by when it was made, however slow the page is to hear of it', () => {
    upWith({ dunk: 'windmill' });
    // two frames late in being heard of, at fifteen a second
    while (next().in > -0.05) stepContest(1 / 60, { press: false, hold: false });
    const late = -next().in;
    stepContest(1 / 60, { press: false, hold: false, dir: 'down', ago: late + 1 / 60 });
    expect(contest.marks[1]!.grade).toBe('perfect');
    expect(Math.abs(contest.marks[1]!.off)).toBeLessThan(0.012);
  });
  it('the button held down a moment too soon still runs them in; tapped too soon, or held since the last thing, it doesn’t', () => {
    startContest(court(), true);
    stepContest(DT, { press: true, hold: true });
    for (let i = 0; i < 40; i++) stepContest(DT, { press: false, hold: true });
    expect(contest.phase).toBe('run');
    endContest();
    startContest(court(), true);
    stepContest(DT, { press: true, hold: true });
    for (let i = 0; i < 60; i++) stepContest(DT, { press: false, hold: false });
    expect(contest.phase).toBe('pick');
    for (let i = 0; i < 60; i++) stepContest(DT, { press: false, hold: true });
    expect(contest.phase).toBe('pick');
  });
  it('an arrow pressed twice isn’t the slam gone wrong; and a slam that’s off is off the iron', () => {
    upWith({ dunk: 'tomahawk' });
    at(0, { dir: 'up' });
    expect(next().beat.kind).toBe('slam');
    at(-0.12, { dir: 'up' });
    expect(contest.marks[2]).toBeNull();
    at(0, { press: true });
    expect(contest.marks[2]!.grade).toBe('perfect');
    play(null, () => contest.phase === 'after');
    expect(contest.made).toBe(true);
    endContest();
    upWith({ dunk: 'tomahawk' });
    at(0, { dir: 'up' });
    at(-0.18, { press: true });
    expect(contest.marks[2]!.grade).toBe('off');
    play(null, () => contest.phase === 'after');
    expect(contest.made).toBe(false);
    expect(contestNow().at!.lost!.how).toBe('rim');
  });
  it('gone up from the wrong place, a car’s still in the way: it’s caught, and the ball’s gone', () => {
    upWith({ dunk: 'windmill', prop: 'car' }, -0.75);
    expect(contestNow().at!.lost!.how).toBe('clip');
    expect(stage.propHit).toBe(-1);
    play(null, () => contest.phase === 'after');
    expect(stage.propHit).toBeGreaterThan(0);
    expect(contest.made).toBe(false);
    expect(contest.banner!.text).toMatch(/sports car/i);
    endContest();
    upWith({ dunk: 'windmill', prop: 'car' });
    expect(contestNow().at!.lost).toBeNull();
  });
  it('the harder the dunk, the nearer it has to be; and hard mode’s nearer still, and quicker', () => {
    expect(sharp(plan('power'), false)).toBeGreaterThan(sharp(plan('spin720', 'car'), false) + 0.3);
    expect(sharp(plan('windmill'), true)).toBeLessThan(sharp(plan('windmill'), false));
    expect(HARD_GAP).toBeLessThan(GAP);
    setHard('hoops', true);
    startContest(court());
    play(0, () => contest.phase === 'run');
    expect(contestNow().at!.gap).toBe(HARD_GAP);
    setHard('hoops', false);
  });

  it('nobody’s anywhere but where they’d have got to, unless it’s a cut; and each new face is one', () => {
    startContest(court());
    let was: number[] | null = null;
    let cam: number[] | null = null;
    let leapt = arena.leapt;
    let shots = 0;
    let shot = '';
    play(0.02, () => {
      if (!arena.puppet) return false;
      const p = arena.puppet;
      const c = arena.cam;
      const cut = arena.cut;
      arena.cut = false;
      const now = [p.x, p.y, p.z];
      const see = [c.x, c.y, c.z];
      if (was && arena.leapt === leapt) expect(Math.hypot(now[0] - was[0], now[1] - was[1], now[2] - was[2]), `${contest.phase} ${contest.t.toFixed(2)}`).toBeLessThan(0.25);
      // (a camera moves as something on a dolly could, or it's another shot)
      if (cam && !cut) expect(Math.hypot(see[0] - cam[0], see[1] - cam[1], see[2] - cam[2]) / DT, `${contest.phase} ${contest.view} ${contest.t.toFixed(2)}`).toBeLessThan(20);
      const is = `${contest.phase} ${contest.phase === 'faces' ? Math.floor(contest.t / 1.7) : contest.turn}`;
      if ((contest.phase === 'faces' || contest.phase === 'ready') && is !== shot) {
        expect(cut, is).toBe(true);
        shots++;
      }
      shot = is;
      was = now;
      cam = see;
      leapt = arena.leapt;
      return contest.nth > 0;
    });
    expect(shots).toBeGreaterThan(5);
  });
  it('down again, they go round and off, not through what they’ve jumped, and a leap for joy leaves the floor', () => {
    let high = 0;
    for (let i = 0; i < 12; i++) {
      Math.random = mulberry(30 + i);
      startContest(court(), true);
      choose({ dunk: i % 2 ? 'windmill' : 'reverse', prop: i % 3 ? 'suv' : 'none' });
      play(0.005, () => contest.phase === 'after');
      expect(contest.made).toBe(true);
      const from = inHall(stage.hall!, arena.puppet!.x, arena.puppet!.z);
      play(0, () => {
        if (contest.phase !== 'after') return true;
        const [s, d] = inHall(stage.hall!, arena.puppet!.x, arena.puppet!.z);
        const p = propOf(contest.plan.prop);
        if (p.half && Math.abs(s) < p.broad) expect(d).toBeLessThan(propAt(p) - p.half - 0.2);
        high = Math.max(high, arena.puppet!.y - stage.hall!.y);
        return false;
      });
      const [s, d] = inHall(stage.hall!, contestNow().at!.rim[0], contestNow().at!.rim[2]);
      expect(Math.hypot(from[0] - s, from[1] - d)).toBeLessThan(1.2);
      endContest();
    }
    expect(high).toBeGreaterThan(0.2);
  });
  it('held behind the curtain, it’s all there and nothing’s begun', () => {
    startContest(court());
    contest.held = true;
    for (let i = 0; i < 120; i++) stepContest(DT, { press: true, hold: false });
    expect(contest.phase).toBe('intro');
    expect(contest.t).toBe(0);
    expect(arena.puppet).not.toBeNull();
    contest.held = false;
    stepContest(DT, { press: false, hold: false });
    expect(contest.t).toBeGreaterThan(0);
  });
  it('how fast the world goes is the contest’s to say, for as long as it’s on', () => {
    expect(slowing()).toBe(false);
    startContest(court());
    expect(slowing()).toBe(true);
    endContest();
    expect(slowing()).toBe(false);
  });

  it('never let go of, you pull out of it, and that’s not one of your goes', () => {
    startContest(court(), true);
    choose({ dunk: 'windmill', prop: 'car' });
    const hold = { press: true, hold: true };
    for (let i = 0; i < 40; i++) stepContest(DT, { press: false, hold: false });
    stepContest(DT, hold);
    expect(contest.phase).toBe('run');
    let near = 99;
    for (let i = 0; i < 400 && contest.phase === 'run'; i++) {
      stepContest(DT, { press: false, hold: true });
      const [, d] = inHall(stage.hall!, arena.puppet!.x, arena.puppet!.z);
      near = Math.min(near, d);
    }
    expect(contest.phase).toBe('pick');
    expect(contest.go).toBe(1);
    expect(near).toBeGreaterThan(propAt(propOf('car')) + propOf('car').half + 0.3);
  });

  it('jumped from far too far out, it’s short', () => {
    startContest(court(), true);
    for (let i = 0; i < 40; i++) stepContest(DT, { press: false, hold: false });
    stepContest(DT, { press: true, hold: true });
    for (let i = 0; i < 36; i++) stepContest(DT, { press: false, hold: true });
    stepContest(DT, { press: false, hold: false });
    expect(contestNow().at!.early).toBeGreaterThan(REACH);
    play(0, () => contest.phase === 'after');
    expect(contest.made).toBe(false);
  });

  it('the clock only runs for you in the contest, and running out is one last go', () => {
    startContest(court());
    play(0, () => contest.phase === 'pick');
    const t = contest.clock;
    for (let i = 0; i < 60; i++) stepContest(DT, { press: false, hold: false });
    expect(contest.clock).toBeCloseTo(t - 1, 1);
    for (let i = 0; i < 60 * 95 && contest.phase === 'pick'; i++) stepContest(DT, { press: false, hold: false });
    expect(contest.phase).toBe('run');
    expect(contest.clock).toBe(0);
    play(null, () => contest.phase === 'judges');
    expect(contest.go).toBe(1);
  });

  it('anybody else’s go can be skipped, and comes out as it would have', () => {
    startContest(court());
    play(0, () => contest.phase === 'run' && !dunkerNow().you && contest.t > 0.4);
    const who = dunkerNow();
    stepContest(DT, { press: true, hold: false });
    expect(contest.phase).toBe('after');
    expect(dunkerNow()).toBe(who);
    expect(contestNow().at!.off).not.toBeNull();
    expect(contest.made).toBe(!contestNow().at!.lost);
  });

  it('what you pick is what you get, and it goes round', () => {
    startContest(court(), true);
    const seen = new Set<string>();
    for (let i = 0; i < ALL.length; i++) {
      seen.add(contest.plan.dunk);
      nudge('dunk', 1);
    }
    expect(seen.size).toBe(ALL.length);
    choose({ dunk: 'windmill', prop: 'none' });
    for (const p of PROPS) {
      expect(contest.plan.prop).toBe(p.id);
      nudge('prop', 1);
    }
    choose({ dunk: 'windmill', prop: 'six' });
    stepContest(DT, { press: false, hold: false });
    expect(stage.cast.filter((c) => c.kind === 'friend' && c.shown).length).toBe(6);
    choose({ prop: 'sunroof', feed: 'drone' });
    expect(contest.plan.feed).toBe('dribble');
    stepContest(DT, { press: false, hold: false });
    expect(stage.cast.find((c) => c.kind === 'friend' && c.shown)!.holds).not.toBeNull();
    expect(contestButton()).toBe('Run in');
  });

  it('in the final, the last one up knows what they need', () => {
    startContest(court());
    let told = 0;
    play(0.03, () => {
      const n = needed();
      if (n !== null && contest.phase !== 'judges' && contest.phase !== 'table') {
        told++;
        const me = dunkerNow();
        const other = contest.dunkers[contest.field.find((f) => f !== me.id)!];
        expect(totalOf([totalNow(me), n])).toBeGreaterThan(totalNow(other));
      }
      return contest.phase === 'over';
    });
    expect(told).toBeGreaterThan(0);
  });

  it('again starts it over, and everyone’s the size they are', () => {
    startContest(court());
    const h = contest.hoop;
    play(0, () => contest.phase === 'pick');
    againContest();
    expect(contest.hoop).toBe(h);
    expect(contest.phase).toBe('intro');
    expect(contest.dunkers.every((d) => d.scores.flat().length === 0)).toBe(true);
    for (const r of RIVALS) expect(theirSize(r)).toBeGreaterThan(0.8);
    const [x, z] = atHall(HALL, 3, 5);
    const [s, d] = inHall(HALL, x, z);
    expect(s).toBeCloseTo(3, 6);
    expect(d).toBeCloseTo(5, 6);
  });
});
