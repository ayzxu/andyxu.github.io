import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import '../venues';
import { arena } from '../arena';
import { balls } from '../ballPhysics';
import { clearTouches, strikeOf, touchOf } from '../contact';
import { people, stepCrowd } from '../crowdSim';
import { stepHoopers } from '../hoopers';
import { lawnCourts } from '../lawn';
import { initialPlayer } from '../runner';
import { sim } from '../sim';
import { endVolley, joinVolley, rematchVolley, startVolley, stepVolley, volley, volleyInside, volleyStats } from '../volleyGame';
import { groundAt } from '../world';
import { drawn, forearmGap, palmGap } from './drawn';
import { restoreRandom, seedRandom } from './seeded';
import { afterFrame, botFrame, makeBot } from './volleyBot';
import { yourFigure } from './yourFigure';

afterEach(() => {
  if (volley.on) endVolley();
  restoreRandom();
  clearTouches();
  people.length = 0;
  sim.rate = 1;
});

type Hit = { you: boolean; kind: string; pose: string; rel: number; dist: number; stretch: number; gaps: number[]; d: string };

const sm: { p: THREE.Vector3[]; dt: number; tag: string; rp: boolean }[] = [];
const jolts: [string, number, number, string][] = [];

function watch(seed: number, secs: number, DT = 1 / 60): Hit[] {
  seedRandom(seed);
  people.length = 0;
  balls.length = 0;
  clearTouches();
  joinVolley();
  const c = lawnCourts().volley!;
  const [x0, z0] = [c.x - c.ux * 6, c.z - c.uz * 6];
  const s = initialPlayer();
  Object.assign(s, { x: x0, z: z0, y: groundAt(x0, z0) });
  startVolley(x0, z0);
  arena.early = true;
  const bot = makeBot(x0, z0, seed);
  const fig = yourFigure();
  const hits: Hit[] = [];
  sm.length = 0;
  const open: { h: Hit; w: ReturnType<typeof volleyInside.players>[number]; left: number }[] = [];
  const b3 = new THREE.Vector3();
  const trace: string[] = [];
  const past = new Map<unknown, number[]>();
  for (let t = 0; t < secs; t += DT) {
    const dt = DT * sim.rate;
    sim.time += dt;
    const me = botFrame(bot, dt);
    arena.poseT += dt;
    if (arena.puppet?.done) arena.puppet = null;
    Object.assign(s, { x: bot.x, z: bot.z });
    const n0 = volleyStats.touches;
    stepVolley(dt, me);
    if (volley.phase === 'over') rematchVolley();
    afterFrame(bot, dt);
    stepCrowd(dt, s, () => true);
    stepHoopers(dt);
    const b = volley.ball!;
    b3.set(b.x, b.y, b.z);
    fig.draw({ ...me, x: bot.x, z: bot.z }, dt);
    if (process.env.SMOOTH) {
      const hip = fig.rig.body.getWorldPosition(new THREE.Vector3());
      sm.push({ p: [fig.palm[0].clone(), fig.palm[1].clone(), hip, b3.clone()], dt, tag: `${arena.pose} ${arena.poseT.toFixed(2)} ${volley.phase} air ${me.airborne ? 1 : 0} w ${arena.touch.w.toFixed(2)} ${arena.touch.how} rp ${volley.replay ? 1 : 0} t ${volleyStats.touches}`, rp: volley.replay });
      const n = sm.length;
      if (n > 2 && !sm[n - 1].rp && !sm[n - 3].rp) for (let k = 0; k < 4; k++) {
        const v1 = sm[n - 2].p[k].clone().sub(sm[n - 3].p[k]).divideScalar(sm[n - 2].dt);
        const v2 = sm[n - 1].p[k].clone().sub(sm[n - 2].p[k]).divideScalar(sm[n - 1].dt);
        jolts.push([['handL', 'handR', 'hips', 'ball'][k], v2.clone().sub(v1).length(), v2.length(), `${seed}@${t.toFixed(2)} was [${sm[n - 2].tag}] now [${sm[n - 1].tag}] dv ${v2.sub(v1).toArray().map((x) => x.toFixed(1)).join()}`]);
      }
    }
    const f = volleyInside.flight()!;
    const gapOf = (w: (typeof open)[number]['w'], kind: string, d: ReturnType<typeof drawn> | null) => {
      const flat = kind === 'pass' || kind === 'bump';
      if (!w) return flat ? fig.offArms(b3, b.r) : kind === 'fingers' ? Math.max(fig.offPalm(0, b3, b.r), fig.offPalm(1, b3, b.r)) : fig.offPalm(1, b3, b.r);
      if (kind === 'wall') return Math.min(palmGap(d!, 0, b3, b.r), palmGap(d!, 1, b3, b.r));
      return flat ? forearmGap(d!, b3, b.r) : kind === 'fingers' ? Math.max(palmGap(d!, 0, b3, b.r), palmGap(d!, 1, b3, b.r)) : palmGap(d!, 1, b3, b.r);
    };
    trace.push(`T elb ${fig.rig.elbow[0].rotation.x.toFixed(2)} sho ${fig.rig.shoulder[0].rotation.x.toFixed(2)} ${arena.pose} ${arena.poseT.toFixed(3)} w ${arena.touch.w.toFixed(2)} nudge ${arena.nudge.x.toFixed(2)},${arena.nudge.z.toFixed(2)} me ${bot.x.toFixed(2)},${bot.z.toFixed(2)} v ${bot.vx.toFixed(1)},${bot.vz.toFixed(1)} pull ${volley.pull.vx.toFixed(1)},${volley.pull.vz.toFixed(1)} touch ${arena.touch.x.toFixed(2)},${arena.touch.y.toFixed(2)},${arena.touch.z.toFixed(2)} ball ${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)} sh ${fig.shoulder.x.toFixed(2)},${fig.shoulder.y.toFixed(2)},${fig.shoulder.z.toFixed(2)} root ${fig.rig.root.position.x.toFixed(2)},${fig.rig.root.position.z.toFixed(2)}`);
    const ds = volleyInside.players().map((w) => (w ? drawn(w, sim.time, dt) : null));
    const hit = volleyStats.touches > n0 ? f.by : -1;
    volleyInside.players().forEach((w, i) => {
      for (const kind of ['bump', 'fingers', 'palm', 'wall']) {
        const k = `${i}${kind}`;
        const a = past.get(k) ?? [];
        a.push(w || kind !== 'wall' ? gapOf(w, kind, ds[i]) : Math.min(fig.offPalm(0, b3, b.r), fig.offPalm(1, b3, b.r)));
        if (a.length > 6) a.shift();
        past.set(k, a);
      }
      if (i === hit) {
        const a = w ? strikeOf(w) : null;
        const pose = w ? w.play!.move : arena.pose;
        const kind = f.kind === 'block' ? 'wall' : w ? (a ? ({ forearms: 'bump', fingers: 'fingers', palm: 'palm', wall: 'wall' } as Record<string, string>)[a.kind] ?? 'palm' : 'palm') : pose === 'bump' || pose === 'dive' ? 'bump' : pose === 'set' ? 'fingers' : pose === 'block' ? 'wall' : 'palm';
        const [x, y, z] = w ? [w.x, w.y + w.hop, w.z] : [bot.x, bot.y, bot.z];
        const h: Hit = { you: !w, kind, pose, rel: b.y - y, dist: Math.hypot(b.x - x, b.z - z), stretch: 0, gaps: [...past.get(`${i}${kind}`)!], d: w ? `size ${w.look.size.toFixed(2)}` : `elb ${fig.rig.elbow[0].rotation.x.toFixed(2)},${fig.rig.elbow[1].rotation.x.toFixed(2)} sho ${fig.rig.shoulder[0].rotation.x.toFixed(2)},${fig.rig.shoulder[1].rotation.x.toFixed(2)} ahead ${(-(b.x - bot.x) * Math.sin(bot.facing) - (b.z - bot.z) * Math.cos(bot.facing)).toFixed(2)} side ${((b.x - bot.x) * Math.cos(bot.facing) - (b.z - bot.z) * Math.sin(bot.facing)).toFixed(2)} v ${Math.hypot(bot.vx, bot.vz).toFixed(1)} tw ${fig.rig.spine.rotation.y.toFixed(2)} sh ${(fig.shoulder.y - y).toFixed(2)} nudge ${Math.hypot(arena.nudge.x, arena.nudge.z).toFixed(2)} stoop ${arena.stoop.toFixed(2)} ${volley.banner?.text ?? ''} w ${arena.touch.w.toFixed(2)}` };
        hits.push(h);
        if (w && kind === 'fingers' && process.env.TR) {
          const d = ds[i]!;
          const c = Math.cos(w.yaw), sn = Math.sin(w.yaw);
          const rel = (p: THREE.Vector3) => { const dx = p.x - b.x, dz = p.z - b.z; return `${(dx * c - dz * sn).toFixed(2)},${(p.y - b.y).toFixed(2)},${(dx * sn + dz * c).toFixed(2)}`; };
          const tc = touchOf(w)!;
          h.d += ` L ${rel(d.palm[0])} R ${rel(d.palm[1])} body ${rel(new THREE.Vector3(w.x, w.y, w.z))} tch ${tc.kind} w ${tc.w.toFixed(2)} dy ${(tc.y - b.y).toFixed(3)} dxz ${Math.hypot(tc.x - b.x, tc.z - b.z).toFixed(3)} lift ${d.pose.lift.toFixed(2)} lean ${d.pose.lean.toFixed(2)} bend ${(d.pose.bend ?? 0).toFixed(2)} mt ${w.play!.t.toFixed(3)}`;
        }
        open.push({ h, w, left: 8 });
        if (!w && process.env.TRACE && kind === 'bump') console.log('TRACE\n' + trace.slice(-10).join('\n'));
      }
    });
    if (process.env.TRACE) for (const o of open) if (!o.w && o.left < 8 && o.h.kind === 'bump') console.log(`+${8 - o.left} ${trace[trace.length - 1]}`);
    for (const o of open) {
      if (o.left < 8) o.h.gaps.push(past.get(`${o.w ? volleyInside.players().indexOf(o.w) : volleyInside.you()}${o.h.kind}`)!.slice(-1)[0]);
      o.left--;
    }
    for (let k = open.length - 1; k >= 0; k--) if (open[k].left <= 0) open.splice(k, 1);
  }
  fig.dispose();
  return hits;
}

describe('the ball and the hands', () => {
  it('measures', () => {
    const all: Hit[] = [];
    for (const seed of (process.env.SEEDS ?? '1,2,3').split(',').map(Number)) all.push(...watch(seed, Number(process.env.SECS ?? 60), 1 / Number(process.env.FPS ?? 60)));
    all.sort((a, b) => Number(b.you) - Number(a.you) || a.kind.localeCompare(b.kind) || a.pose.localeCompare(b.pose));
    const say = all.map((h) => `${h.you ? 'YOU' : 'npc'} ${h.kind.padEnd(7)} ${h.pose.padEnd(8)} rel ${h.rel.toFixed(2)} dist ${h.dist.toFixed(2)} | ${h.gaps.map((g, i) => (i === 5 ? `[${g.toFixed(2)}]` : g.toFixed(2))).join(' ')} | ${h.d}`);
    console.log(say.join('\n'));
    for (const k of ['handL', 'handR', 'hips', 'ball']) {
      const a = jolts.filter((x) => x[0] === k && !(process.env.NOSPIKE && /spike -?0\.[01]|serve/.test(x[3]))).sort((x, y) => y[1] - x[1]);
      if (a.length) console.log(`J ${k} p50 ${a[Math.floor(a.length / 2)][1].toFixed(2)} p95 ${a[Math.floor(a.length * 0.05)][1].toFixed(2)} p99 ${a[Math.floor(a.length * 0.01)][1].toFixed(2)}\n` + a.slice(0, Number(process.env.TOPN ?? 14)).map((x) => `J   ${x[1].toFixed(1)} v ${x[2].toFixed(1)} ${x[3]}`).join('\n'));
    }
    expect(all.length).toBeGreaterThan(10);
  }, 200000);
});
