// What the client's road dressing (src/windows/campus/pathsTidy.ts) leaves of the
// defects audit.py counts in the raw chunks: run over every chunk of a world.
//   node tools/world/audit-roads.mjs ../world-data pittsburgh sanjose
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { clearRoadways, dressRoads } from '../../src/windows/campus/pathsTidy.ts';

const [root = '../world-data', ...worlds] = process.argv.slice(2);
const pts = (f) => f.reduce((o, v, k) => (k % 2 ? (o[o.length - 1].push(v / 10), o) : (o.push([v / 10]), o)), []);
const near = (q, x, z) => {
  let best = [1e9, 0, 0];
  for (let k = 1; k < q.length; k++) {
    const [ax, az] = q[k - 1];
    const [dx, dz] = [q[k][0] - ax, q[k][1] - az];
    const L = dx * dx + dz * dz;
    if (L < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < best[0]) best = [d, dx / Math.sqrt(L), dz / Math.sqrt(L)];
  }
  return best;
};
/** metres of each road that lie inside another running the same way */
const overlap = (roads) => {
  let hits = 0;
  roads.forEach((r, a) => {
    const q = pts(r.p);
    let over = 0;
    for (let k = 1; k < q.length; k++) {
      const seg = Math.hypot(q[k][0] - q[k - 1][0], q[k][1] - q[k - 1][1]);
      if (seg < 1e-6) continue;
      const [mx, mz, ux, uz] = [(q[k][0] + q[k - 1][0]) / 2, (q[k][1] + q[k - 1][1]) / 2, (q[k][0] - q[k - 1][0]) / seg, (q[k][1] - q[k - 1][1]) / seg];
      if (roads.some((o, b) => { if (b === a) return false; const [d, tx, tz] = near(pts(o.p), mx, mz); return d > 1.5 && d < (r.w + o.w) / 2 - 0.5 && Math.abs(ux * tx + uz * tz) > 0.94; })) over += seg;
    }
    if (over > 30) hits++;
  });
  return hits;
};
for (const w of worlds.length ? worlds : ['pittsburgh', 'sanjose']) {
  const dir = join(root, w, 'chunks');
  const n = { chunks: 0, twinsBefore: 0, twinsAfter: 0, twinsWideBefore: 0, twinsWideAfter: 0, squareEnds: 0, capped: 0, cut: 0, carriesOn: 0, crossings: 0, painted: 0, oneWay: 0 };
  for (const f of readdirSync(dir)) {
    const raw = JSON.parse(readFileSync(join(dir, f), 'utf8')).p ?? [];
    n.chunks++;
    const edge = (x, z) => x <= 0.15 || x >= 255.85 || z <= 0.15 || z >= 255.85;
    const dressed = dressRoads(clearRoadways(raw), edge);
    const [before, after] = [raw, dressed].map((l) => l.filter((p) => p.k === 'road' && !p.y));
    n.twinsBefore += overlap(before);
    n.twinsAfter += overlap(after);
    n.twinsWideBefore += overlap(before.filter((p) => p.w >= 10));
    n.twinsWideAfter += overlap(after.filter((p) => p.w >= 10));
    const legs = new Map();
    for (const p of dressed.filter((p) => p.k === 'road')) for (let k = 0; k + 1 < p.p.length; k += 2) { const key = `${p.p[k]},${p.p[k + 1]}`; legs.set(key, (legs.get(key) ?? 0) + (k === 0 || k === p.p.length - 2 ? 1 : 2)); }
    for (const p of after) {
      if (p.one) n.oneWay++;
      [[p.p[0], p.p[1], 0], [p.p[p.p.length - 2], p.p[p.p.length - 1], 1]].forEach(([x, z, e]) => {
        if (p.cap?.[e]) n.capped++;
        else if (edge(x / 10, z / 10)) n.cut++;
        else if (legs.get(`${x},${z}`) === 2) n.carriesOn++;
        else n.squareEnds++;
      });
      // every point three or more ways lead from must be in the road's list of crossings
      let run = 0;
      const q = pts(p.p);
      q.forEach(([x, z], k) => {
        if (k) run += Math.hypot(x - q[k - 1][0], z - q[k - 1][1]);
        if (legs.get(`${p.p[k * 2]},${p.p[k * 2 + 1]}`) < 3) return;
        n.crossings++;
        let found = false;
        for (let j = 0; j + 1 < (p.joins?.length ?? 0); j += 2) if (Math.abs(p.joins[j] - run) < 0.01) found = true;
        if (!found) n.painted++;
      });
    }
  }
  console.log(`\n== ${w}: ${n.chunks} chunks`);
  console.log(`roads drawn into the one beside them: ${n.twinsBefore} before, ${n.twinsAfter} after (10 m and wider: ${n.twinsWideBefore} before, ${n.twinsWideAfter} after); ${n.oneWay} marked one-way`);
  console.log(`road ends: ${n.capped} rounded, ${n.cut} cut by a chunk edge, ${n.carriesOn} carry on as another road, ${n.squareEnds} left square`);
  console.log(`crossings on roads: ${n.crossings}, of which paint still runs through ${n.painted}`);
}
