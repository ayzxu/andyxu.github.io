import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CORNHOLE, LIFE_ROOM, LIFE_SLEEP, THING_MAX, boardFrame, groups, joinLife, lifeFixtures, lifeSpots, step, stepLife, things, type LifeKind, type LifeSpot } from '../campusLife';
import { Act, blank, knockPerson, people, stepCrowd } from '../crowdSim';
import { LANDMARKS, PITCHES, floorAt, groundAt, isFree, onGrass, postAt } from '../world';
import { onMidway } from '../carnival';
import { pitchLocal, pitchWorld } from '../pitches';
import { buskSpots } from '../busking';
import { inPatch, lawnCourts } from '../lawn';
import { LIFE_T, free, poseBack, setMove, sportPose, type Move } from '../fieldPlay';
import { initialPlayer } from '../runner';
import { restoreRandom, seedRandom } from './seeded';

const DT = 1 / 60;

/* The groups roll real dice (a footbag's missed about one kick in eight, a
   bag's thrown well or badly), and about once in 2,500 goes they're unlucky
   enough to look broken. So each test has the same dice every time. */
beforeEach(() => seedRandom(1));
afterEach(restoreRandom);

/** Points over a patch and its margin, every metre or so */
function over(s: LifeSpot, margin: number, f: (x: number, z: number) => void) {
  const fu = s.hu + margin;
  const fv = s.hv + margin;
  const nu = Math.max(2, Math.ceil(2 * fu));
  const nv = Math.max(2, Math.ceil(2 * fv));
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) f(...pitchWorld(s, -fu + (2 * fu * i) / nu, -fv + (2 * fv * j) / nv));
}

const lawnAt = (x: number, z: number) => floorAt(x, z).y - groundAt(x, z);

/** Everyone awake, wherever you are: every group a frame on */
function run(secs: number, each?: () => void) {
  for (let t = 0; t < secs; t += DT) {
    for (const g of groups) step(g, DT);
    each?.();
  }
}

function fresh() {
  people.length = 0;
  joinLife();
}

const byKind = (k: LifeKind) => groups.filter((g) => g.kind === k);

describe('where the groups are', () => {
  const spots = lifeSpots();
  const courts = lawnCourts();
  const busk = buskSpots();

  it('finds a group of each kind, spread over campus near the landmarks', () => {
    expect(spots.length).toBeGreaterThanOrEqual(7);
    expect(spots.length).toBeLessThanOrEqual(9);
    const kinds = new Set(spots.map((s) => s.kind));
    for (const k of ['frisbee', 'football', 'picnic', 'yoga', 'footbag', 'cornhole', 'laptops'] as const) expect(kinds.has(k), k).toBe(true);
    for (const s of spots) {
      const l = LANDMARKS.find((m) => m.n === s.near)!;
      expect(Math.hypot(l.x - s.x, l.z - s.z), `${s.kind} by ${s.near}`).toBeLessThan(70);
    }
    // at least five different landmarks
    expect(new Set(spots.map((s) => s.near)).size).toBeGreaterThanOrEqual(5);
  });

  it('puts each on level open lawn, out of buildings, off the paths, pitches and midway', () => {
    for (const s of spots) {
      over(s, s.pad * 0.8, (x, z) => {
        expect(lawnAt(x, z), `${s.kind} on lawn`).toBeLessThan(0.02);
        expect(onGrass(x, z), `${s.kind} on grass, not paving`).toBe(true);
        expect(Math.abs(groundAt(x, z) - s.y), `${s.kind} level`).toBeLessThan(0.45);
        expect(isFree(x, z, 0.5, groundAt(x, z), -1), `${s.kind} out of buildings`).toBe(true);
        expect(onMidway(x, z, 2), `${s.kind} off the midway`).toBe(false);
        for (const p of PITCHES) {
          const [u, v] = pitchLocal(p, x, z);
          expect(Math.abs(u) < p.len / 2 + p.run[0] && Math.abs(v) < p.wid / 2 + p.run[1], `${s.kind} off the ${p.kind} pitch`).toBe(false);
        }
      });
    }
  });

  it('keeps clear of the buskers, the lawn games and each other', () => {
    for (const s of spots) {
      for (const b of busk) expect(Math.hypot(b.x - s.x, b.z - s.z), `${s.kind} from a busker`).toBeGreaterThan(Math.hypot(s.hu, s.hv) + 4);
      for (const c of [courts.volley, courts.spike]) {
        if (!c) continue;
        over(s, s.pad, (x, z) => expect(inPatch(c, x, z, c.pad), `${s.kind} off the ${c.kind} court`).toBe(false));
      }
      for (const o of spots) {
        if (o === s) continue;
        over(s, s.pad, (x, z) => expect(inPatch(o, x, z, o.pad), `${s.kind} clear of ${o.kind}`).toBe(false));
      }
    }
  });

  it('has the props on the grass where the groups are', () => {
    const fx = lifeFixtures();
    expect(fx.filter((f) => f.kind === 'board').length).toBe(2 * spots.filter((s) => s.kind === 'cornhole').length);
    expect(fx.filter((f) => f.kind === 'blanket').length).toBe(spots.filter((s) => s.kind === 'picnic').length);
    expect(fx.filter((f) => f.kind === 'mat').length).toBe(spots.filter((s) => s.kind === 'yoga').reduce((a, s) => a + s.n, 0));
    for (const f of fx) {
      expect(spots.some((s) => inPatch(s, f.x, f.z, 0.5))).toBe(true);
      expect(Math.abs(f.y - groundAt(f.x, f.z))).toBeLessThan(0.01);
    }
  });

  it('makes the cornhole boards solid, the players still free to stand beside them', () => {
    fresh();
    const g = byKind('cornhole')[0];
    for (const b of [0, 1] as const) {
      const f = boardFrame(g.spot, b);
      expect(postAt(f.x, f.z, 0.2, f.y)).not.toBeNull();
    }
    for (const m of g.mates) expect(postAt(m.w.x, m.w.z, 0.2, m.w.y), 'a player inside a board').toBeNull();
  });
});

describe('the people', () => {
  it('puts everyone on their patch, on the lawn, with room for them in the crowd', () => {
    fresh();
    const mine = groups.flatMap((g) => g.mates.map((m) => m.w));
    expect(mine.length).toBeGreaterThan(18);
    expect(mine.length).toBeLessThanOrEqual(LIFE_ROOM);
    expect(people.length).toBe(mine.length);
    for (const g of groups)
      for (const m of g.mates) {
        expect(inPatch(g.spot, m.w.x, m.w.z, 0.2), g.kind).toBe(true);
        expect(lawnAt(m.w.x, m.w.z)).toBeLessThan(0.02);
        expect(isFree(m.w.x, m.w.z, 0.3, m.w.y, -1)).toBe(true);
        expect(m.w.play).toBeDefined();
      }
    // the sitters sit
    for (const g of [...byKind('picnic'), ...byKind('laptops')]) for (const m of g.mates) expect(m.w.kind).toBe('sit');
    // and the things are where they start, not at the origin
    for (const t of things) expect(Math.hypot(t.x, t.z), t.kind).toBeGreaterThan(5);
    const n: Record<string, number> = {};
    for (const t of things) n[t.kind] = (n[t.kind] ?? 0) + 1;
    for (const [k, c] of Object.entries(n)) expect(c, k).toBeLessThanOrEqual(THING_MAX[k as keyof typeof THING_MAX]);
  });

  it('poses every move without anything coming out bent out of shape', () => {
    fresh();
    const moves: Move[] = ['throwDisc', 'spiral', 'catch', 'pickup', 'footbagL', 'footbagR', 'bagToss', 'yogaUp', 'yogaFold', 'yogaWarrior', 'yogaTree', 'yogaSeat', 'sit', 'type', 'read'];
    const w = groups[0].mates[0].w;
    const limb = () => ({ rx: 0, rz: 0, bend: 0, end: 0 });
    for (const move of moves) {
      for (const kind of ['stand', 'sit'] as const) {
        w.kind = kind;
        setMove(w, move);
        for (let t = 0; t < 9; t += 0.05) {
          w.play!.t = t;
          // as Crowd.tsx sits someone before their move
          const out = { legL: limb(), legR: limb(), armL: limb(), armR: limb(), nod: 0, turn: 0, lean: kind === 'sit' ? 0.1 : 0, lift: kind === 'sit' ? 0.15 - 0.9 * Math.cos(0.1) : 0 };
          sportPose(w, out);
          for (const v of [out.nod, out.turn, out.lean, out.lift, ...[out.legL, out.legR, out.armL, out.armR].flatMap((l) => [l.rx, l.rz, l.bend, l.end])]) expect(Number.isFinite(v), move).toBe(true);
          expect(Math.abs(out.lean)).toBeLessThan(2.2);
          expect(out.lift).toBeGreaterThan(-0.9);
          // (a forward fold lifts the body back up as it tips about the feet)
          expect(out.lift).toBeLessThan(1.45);
          expect(poseBack(w)).toBeGreaterThanOrEqual(0);
          expect(poseBack(w)).toBeLessThan(1.4);
        }
      }
    }
    w.kind = 'stand';
  });
});

/* --- Forward kinematics: Crowd.tsx's simple figure, posed through the same joints ---------- */

const HIP = [0.09, 0.935];
const LEG = [0.44, 0.43];
const SHOULDER = [0.2, 1.42];
const ARM = [0.28, 0.26];
type Limb = { rx: number; rz: number; bend: number; end: number };
const limb = (rx = 0, rz = 0, bend = 0, end = 0): Limb => ({ rx, rz, bend, end });
const eul = new THREE.Euler();
const joint = (x: number, y: number, z: number, rx: number, rz: number) => new THREE.Matrix4().makeRotationFromEuler(eul.set(rx, 0, rz, 'XYZ')).setPosition(x, y, z);

/** Where the joints are (body frame: +x left, +z ahead, feet at 0) for a
    move at `t`, sat or stood as Crowd.tsx would have them before the move;
    stood back by poseBack as campusLife.ts does */
function body(move: Move, t: number, kind: 'stand' | 'sit') {
  const w = blank(kind);
  w.play = { pace: 0, move, t, tx: 0, tz: 0, speed: 0, face: 0 };
  const sit = kind === 'sit';
  const out = {
    legL: sit ? limb(-2.42, 0.1, 2.05) : limb(0, 0.03, 0.06),
    legR: sit ? limb(-2.38, -0.1, 2.0) : limb(0, -0.03, 0.06),
    armL: limb(0.04, 0.08, -0.15),
    armR: limb(0.04, -0.08, -0.15),
    nod: 0,
    turn: 0,
    lean: sit ? 0.1 : 0,
    lift: sit ? 0.15 - HIP[1] * Math.cos(0.1) : 0,
  };
  for (const l of [out.legL, out.legR]) l.end = -(l.rx + l.bend + out.lean);
  sportPose(w, out);
  const base = new THREE.Matrix4().compose(new THREE.Vector3(0, out.lift, -poseBack(w)), new THREE.Quaternion().setFromEuler(new THREE.Euler(out.lean, 0, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
  const at = (m: THREE.Matrix4) => new THREE.Vector3().setFromMatrixPosition(m);
  const leg = (l: Limb, s: number) => {
    const a = base.clone().multiply(joint(s * HIP[0], HIP[1], 0, l.rx, l.rz));
    const b = a.clone().multiply(joint(0, -LEG[0], 0, l.bend, 0));
    return at(b.clone().multiply(joint(0, -LEG[1], 0, 0, 0)));
  };
  const arm = (l: Limb, s: number) => {
    const a = base.clone().multiply(joint(s * SHOULDER[0], SHOULDER[1], 0, l.rx, l.rz));
    const b = a.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(eul.set(l.bend, 0, l.end, 'XYZ')).setPosition(0, -ARM[0], 0));
    return at(b.clone().multiply(joint(0, -ARM[1] - 0.06, 0, 0, 0)));
  };
  return { ankleL: leg(out.legL, 1), ankleR: leg(out.legR, -1), handL: arm(out.armL, 1), handR: arm(out.armR, -1), hip: at(base.clone().multiply(joint(0, HIP[1], 0, 0, 0))) };
}
/** The ankle's height standing on the ground */
const ANKLE = HIP[1] - LEG[0] - LEG[1];
const grounded = (v: THREE.Vector3) => Math.abs(v.y - ANKLE) < 0.06;

describe('the moves', () => {
  it('keep the feet on the ground and the hands where the things are', () => {
    people.length = 0;
    // standing, every pose: both feet down, but the kicking foot and the raised knee
    for (const [move, t] of [
      ['throwDisc', 0.34],
      ['spiral', 0.44],
      ['catch', 0.5],
      ['pickup', 0.45],
      ['yogaUp', 4],
      ['yogaFold', 4],
      ['yogaWarrior', 4],
    ] as [Move, number][]) {
      const b = body(move, t, 'stand');
      expect(grounded(b.ankleL) && grounded(b.ankleR), move).toBe(true);
      // the feet stay where they stood
      expect(Math.abs((b.ankleL.z + b.ankleR.z) / 2), move).toBeLessThan(0.12);
    }
    // a hand down to the grass, and to the toes
    expect(body('pickup', LIFE_T.grab, 'stand').handR.y).toBeLessThan(0.25);
    expect(body('yogaFold', 4, 'stand').handR.y).toBeLessThan(0.3);
    // the backhand drawn across to the left hip, released out to the right
    const wind = body('throwDisc', 0.28, 'stand').handR;
    expect(wind.x).toBeGreaterThan(0);
    expect(wind.y).toBeLessThan(1.15);
    const out = body('throwDisc', LIFE_T.disc + 0.06, 'stand').handR;
    expect(out.x).toBeLessThan(-0.4);
    // the spiral cocked by the ear, then let go up in front
    const cock = body('spiral', 0.36, 'stand').handR;
    expect(cock.y).toBeGreaterThan(1.55);
    expect(cock.z).toBeLessThan(0.05);
    expect(body('spiral', 0.48, 'stand').handR.z).toBeGreaterThan(0.4);
    // the footbag: one foot up about where the bag's met
    const kick = body('footbagR', LIFE_T.footbag, 'stand');
    expect(grounded(kick.ankleL)).toBe(true);
    expect(kick.ankleR.y).toBeGreaterThan(0.2);
    expect(kick.ankleR.y).toBeLessThan(0.45);
    // the bag's swung back, then let go in front
    expect(body('bagToss', 0.35, 'stand').handR.z).toBeLessThan(-0.2);
    expect(body('bagToss', LIFE_T.toss, 'stand').handR.z).toBeGreaterThan(0.3);
    // a knee up for the balance, the other foot down
    const tree = body('yogaTree', 4, 'stand');
    expect(grounded(tree.ankleL)).toBe(true);
    expect(tree.ankleR.y).toBeGreaterThan(0.3);
    // sat: hips on the ground, heels on the grass, hands on the laptop, the
    // book and the toes
    for (const move of ['type', 'read', 'yogaSeat'] as Move[]) {
      const b = body(move, move === 'yogaSeat' ? 4 : 5, 'sit');
      expect(b.hip.y, move).toBeGreaterThan(0.1);
      expect(b.hip.y, move).toBeLessThan(0.2);
      for (const a of [b.ankleL, b.ankleR]) expect(a.y, move).toBeGreaterThan(0);
      for (const a of [b.ankleL, b.ankleR]) expect(a.y, move).toBeLessThan(0.16);
    }
    const typing = body('type', 5, 'sit');
    expect(typing.handR.distanceTo(new THREE.Vector3(-0.15, 0.27, 0.55))).toBeLessThan(0.12);
    const reading = body('read', 5, 'sit');
    expect(reading.handR.distanceTo(new THREE.Vector3(0, 0.57, 0.52))).toBeLessThan(0.15);
    const stretch = body('yogaSeat', 4, 'sit');
    expect(stretch.handR.distanceTo(stretch.ankleR)).toBeLessThan(0.15);
    // and sitting down: the feet never far through the grass on the way
    for (const move of ['sit', 'type', 'read'] as Move[])
      for (let t = 0; t <= 1; t += 0.05) {
        const b = body(move, t, 'sit');
        expect(Math.min(b.ankleL.y, b.ankleR.y), `${move} at ${t}`).toBeGreaterThan(-0.1);
      }
  });
});

describe('two minutes out on the grass', () => {
  it('keeps every game going, and keeps everything on its patch', () => {
    fresh();
    let worst = 0;
    let low = 0;
    run(120, () => {
      for (const g of groups) {
        for (const m of g.mates) {
          const d = Math.max(0, Math.abs(pitchLocal(g.spot, m.w.x, m.w.z)[0]) - g.spot.hu - g.spot.pad, Math.abs(pitchLocal(g.spot, m.w.x, m.w.z)[1]) - g.spot.hv - g.spot.pad);
          worst = Math.max(worst, d);
        }
      }
      for (const t of things) {
        expect(Number.isFinite(t.x + t.y + t.z + t.yaw + t.pitch + t.roll)).toBe(true);
        low = Math.min(low, t.y - groundAt(t.x, t.z));
      }
    });
    // nobody wanders off their patch, nothing sinks into the ground
    expect(worst).toBeLessThan(0.5);
    expect(low).toBeGreaterThan(-0.05);
    for (const t of things) {
      const g = groups.find((g) => inPatch(g.spot, t.x, t.z, g.spot.pad + 1.5));
      expect(g, `${t.kind} out of its patch`).toBeDefined();
    }
    for (const g of [...byKind('frisbee'), ...byKind('football')]) {
      const n = g.tally;
      expect(n.throws, g.kind).toBeGreaterThan(g.kind === 'football' ? 18 : 14);
      expect(n.catches, g.kind).toBeGreaterThan(n.drops);
      expect(n.catches + n.drops).toBeGreaterThanOrEqual(n.throws - 1);
    }
    for (const g of byKind('footbag')) {
      expect(g.tally.kicks).toBeGreaterThan(40);
      expect(g.tally.kicks).toBeGreaterThan(3 * g.tally.drops);
      expect(g.tally.drops).toBeGreaterThan(0);
    }
    for (const g of byKind('yoga')) expect(g.tally.poses).toBeGreaterThanOrEqual(13);
    for (const g of byKind('picnic')) expect(g.tally.pages).toBeGreaterThanOrEqual(7);
    for (const g of byKind('cornhole')) {
      expect(g.tally.throws).toBeGreaterThanOrEqual(16);
      expect(g.tally.boards + g.tally.holes).toBeGreaterThan(3);
    }
  });

  it('plays cornhole both ways: eight bags from one end, then back from the other', () => {
    fresh();
    const g = byKind('cornhole')[0];
    if (g.kind !== 'cornhole') throw new Error();
    const ends = new Set<number>();
    let landed = 0;
    run(100, () => {
      ends.add(g.end);
      for (const b of g.bags) {
        if (b.at !== 'down') continue;
        // a bag down on a board is on its top, sloping up toward the back
        const f = boardFrame(g.spot, b.board);
        const [a, c] = [(b.th.x - f.x) * f.dx + (b.th.z - f.z) * f.dz, -(b.th.x - f.x) * f.dz + (b.th.z - f.z) * f.dx];
        if (Math.abs(a) < CORNHOLE.len / 2 && Math.abs(c) < CORNHOLE.wid / 2 && b.th.y > f.y + 0.05) {
          expect(b.th.y - f.y).toBeGreaterThan(0.09);
          expect(b.th.y - f.y).toBeLessThan(0.34);
          landed++;
        }
      }
    });
    expect(ends.size).toBe(2);
    expect(landed).toBeGreaterThan(0);
    // eight bags, no more, no fewer
    expect(g.bags.length).toBe(8);
  });

  it('lets the far-off groups sleep', () => {
    fresh();
    const before = groups.map((g) => g.t);
    stepLife(DT, { x: 1e5, z: 1e5 });
    groups.forEach((g, i) => {
      expect(g.asleep).toBe(true);
      expect(g.t).toBe(before[i]);
    });
    const s = lifeSpots()[0];
    stepLife(DT, { x: s.x + LIFE_SLEEP - 10, z: s.z });
    expect(groups[0].asleep).toBe(false);
  });
});

describe('knocked about', () => {
  /** Step the crowd (which plays out the knock) and the groups together */
  function play(secs: number, at: { x: number; z: number }) {
    const s = initialPlayer();
    s.x = at.x + 20;
    s.z = at.z;
    s.y = groundAt(s.x, s.z);
    for (let t = 0; t < secs; t += DT) {
      stepCrowd(DT, s, () => true);
      stepLife(DT, at);
    }
  }

  for (const kind of ['frisbee', 'yoga', 'picnic', 'footbag', 'cornhole'] as const) {
    it(`${kind}: someone knocked over stops, gets up, comes back and carries on`, () => {
      fresh();
      const g = byKind(kind)[0];
      play(3, g.spot);
      const m = g.mates[0];
      const w = m.w;
      const before = { ...g.tally };
      knockPerson(w, 6, 2, true);
      expect(free(w)).toBe(false);
      let moved = false;
      let sat = false;
      const s = initialPlayer();
      s.x = g.spot.x + 20;
      s.z = g.spot.z;
      for (let t = 0; t < 4; t += DT) {
        stepCrowd(DT, s, () => true);
        const hx = w.home[0];
        const hz = w.home[1];
        stepLife(DT, g.spot);
        // while knocked about, the game leaves them be
        if (!free(w) && (w.home[0] !== hx || w.home[1] !== hz)) moved = true;
        if (!free(w) && w.kind === 'sit') sat = true;
      }
      expect(moved).toBe(false);
      expect(sat).toBe(false);
      expect(w.react === Act.None && w.fall === 0).toBe(false);
      play(25, g.spot);
      expect(free(w)).toBe(true);
      expect(Math.hypot(w.x - m.hx, w.z - m.hz), 'back at their place').toBeLessThan(kind === 'frisbee' ? 3 : 0.5);
      if (kind === 'picnic') expect(w.kind).toBe('sit');
      // and it's still going
      const after = g.tally;
      const sum = (n: typeof before) => n.throws + n.kicks + n.poses + n.pages;
      expect(sum(after)).toBeGreaterThan(sum(before));
    });
  }
});

describe('time', () => {
  it('takes well under a tenth of a millisecond a frame, every group awake', () => {
    fresh();
    run(10);
    const n = 6000;
    const t0 = performance.now();
    run(n * DT);
    const ms = (performance.now() - t0) / n;
    expect(ms).toBeLessThan(0.05);
    // and asleep, next to nothing
    const t1 = performance.now();
    for (let i = 0; i < n; i++) stepLife(DT, { x: 1e5, z: 1e5 });
    expect((performance.now() - t1) / n).toBeLessThan(0.005);
  });
});
