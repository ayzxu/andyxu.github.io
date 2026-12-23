/* measure — what the laser saw: a location's surface as fetch-lidar.py and
   fetch-dem.py laid it out, and from it each building's real height, the
   tiers a tower steps up in, whether a house's roof is pitched and which way,
   the height of every bridge's deck, and where the trees are and how tall.

   Rasters are NumPy files (.npy: a short header, then the numbers), metres
   above sea level, in the location's own frame. */

import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** A .npy file's numbers (little-endian, C order), however big */
export function readNpy(file) {
  const fd = openSync(file, 'r');
  const head = Buffer.alloc(10);
  readSync(fd, head, 0, 10, 0);
  const headLen = head.readUInt16LE(8);
  const text = Buffer.alloc(headLen);
  readSync(fd, text, 0, headLen, 10);
  const dict = text.toString('latin1');
  const descr = /'descr': '([^']+)'/.exec(dict)[1];
  const [rows, cols] = /'shape': \((\d+), (\d+)\)/.exec(dict).slice(1).map(Number);
  if (/'fortran_order': True/.test(dict)) throw new Error(`${file}: Fortran order`);
  const T = { '<f4': Float32Array, '|u1': Uint8Array, '<i2': Int16Array }[descr];
  if (!T) throw new Error(`${file}: ${descr}`);
  const data = new T(rows * cols);
  const bytes = new Uint8Array(data.buffer);
  const start = 10 + headLen;
  if (statSync(file).size !== start + bytes.length) throw new Error(`${file}: cut short`);
  // (a read tops out at 2 GB: a piece at a time)
  for (let at = 0; at < bytes.length; ) at += readSync(fd, bytes, at, Math.min(1 << 28, bytes.length - at), start + at);
  closeSync(fd);
  return { data, rows, cols };
}

/** The bare ground (fetch-dem.py), as heights at a point: NaN where it doesn't reach */
export function openDem(cache) {
  if (!existsSync(join(cache, 'dem.npy'))) return null;
  const g = JSON.parse(readFileSync(join(cache, 'dem.json'), 'utf8'));
  const { data } = readNpy(join(cache, 'dem.npy'));
  return (x, z) => {
    const gx = (x - g.x0) / g.cell - 0.5;
    const gz = (z - g.z0) / g.cell - 0.5;
    const c = Math.floor(gx);
    const r = Math.floor(gz);
    if (c < 0 || r < 0 || c + 1 >= g.cols || r + 1 >= g.rows) return NaN;
    const i = r * g.cols + c;
    const h = [data[i], data[i + 1], data[i + g.cols], data[i + g.cols + 1]];
    const fx = gx - c;
    const fz = gz - r;
    let sum = 0;
    let w = 0;
    // (at the edge of what's known, what's known there)
    h.forEach((v, k) => {
      if (Number.isNaN(v)) return;
      const k2 = (k & 1 ? fx : 1 - fx) * (k & 2 ? fz : 1 - fz) + 1e-6;
      sum += v * k2;
      w += k2;
    });
    return w > 0.5 ? sum / w : NaN;
  };
}

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];

export function openLidar(cache) {
  const dir = join(cache, 'lidar');
  if (!existsSync(join(dir, 'top.npy'))) return null;
  const g = JSON.parse(readFileSync(join(dir, 'grid.json'), 'utf8'));
  const top = readNpy(join(dir, 'top.npy')).data;
  const { cols, rows, x0, z0 } = g;
  const at = (x, z) => {
    const c = Math.floor(x - x0);
    const r = Math.floor(z - z0);
    return c < 0 || r < 0 || c >= cols || r >= rows ? NaN : top[r * cols + c];
  };

  /** Every cell whose middle is inside a ring (and none of its holes): fn(x, z, height) */
  function over(rings, fn) {
    let zMin = Infinity;
    let zMax = -Infinity;
    for (const [, z] of rings[0]) {
      zMin = Math.min(zMin, z);
      zMax = Math.max(zMax, z);
    }
    for (let r = Math.max(0, Math.floor(zMin - z0)); r <= Math.min(rows - 1, Math.floor(zMax - z0)); r++) {
      const z = z0 + r + 0.5;
      const xs = [];
      for (const ring of rings)
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, zi] = ring[i];
          const [xj, zj] = ring[j];
          if (zi > z !== zj > z) xs.push(((xj - xi) * (z - zi)) / (zj - zi) + xi);
        }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let c = Math.max(0, Math.ceil(xs[k] - x0 - 0.5)); c <= Math.min(cols - 1, Math.floor(xs[k + 1] - x0 - 0.5)); c++) fn(x0 + c + 0.5, z, top[r * cols + c]);
    }
  }

  /** Every cell of the grid whose middle is inside some rings, by its index */
  const fill = (rings, fn) => over(rings, (x, z) => fn(Math.floor(z - z0) * cols + Math.floor(x - x0)));
  const indexOf = (x, z) => {
    const c = Math.floor(x - x0);
    const r = Math.floor(z - z0);
    return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c;
  };

  /** How high the roof stands over a ring (m above sea level), as the
      laser's cells have it: null where too few hit it */
  function roof(rings) {
    const h = [];
    over(rings, (_x, _z, v) => Number.isNaN(v) || h.push(v));
    if (h.length < 6) return null;
    h.sort((a, b) => a - b);
    // the roof itself is the height most of it is at: the busiest metre of
    // them, over the low half that a light well or the wall's own edge gives
    const bins = new Map();
    for (const v of h) bins.set(Math.round(v), (bins.get(Math.round(v)) ?? 0) + 1);
    let mode = 0;
    let most = -1;
    for (const [k, n] of bins) {
      const m = n + 0.6 * ((bins.get(k - 1) ?? 0) + (bins.get(k + 1) ?? 0));
      if (m > most) [mode, most] = [k, m];
    }
    const near = h.filter((v) => Math.abs(v - mode) <= 1);
    return { n: h.length, low: quantile(h, 0.1), mid: quantile(h, 0.5), high: quantile(h, 0.92), top: quantile(h, 0.985), main: near.reduce((a, v) => a + v, 0) / near.length, share: near.length / h.length };
  }

  /** Whether a small building's roof is pitched: a ridge down the middle of
      the rectangle round it, either way, with both sides falling evenly from
      it. Gives the way the ridge runs, its height and the eaves', or null. */
  function pitch(rings, box) {
    // `box`: middle, unit along its long side, half its sides
    const cells = [];
    over(rings, (x, z, v) => {
      if (Number.isNaN(v)) return;
      const u = (x - box.cx) * box.ux + (z - box.cz) * box.uz;
      const w = -(x - box.cx) * box.uz + (z - box.cz) * box.ux;
      cells.push([u / box.long, w / box.short, v]);
    });
    if (cells.length < 25) return null;
    let best = null;
    for (const cross of [false, true]) {
      // height against how far across the ridge: a straight line, if it's a
      // pitch. A chimney, a dormer or a tree over one corner isn't on it: what
      // lies well off the line is left out, and the line drawn again.
      const run = cross ? box.long : box.short;
      let on = cells.map(([u, w, v]) => [cross ? u : w, v]).filter(([a]) => Math.abs(a) <= 0.93);
      const all = on.length;
      let slope = 0;
      let ridge = 0;
      let r2 = 0;
      for (let pass = 0; pass < 4 && on.length >= 20; pass++) {
        let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
        const n = on.length;
        for (const [a, v] of on) {
          const s = Math.abs(a);
          sx += s; sy += v; sxx += s * s; sxy += s * v; syy += v * v;
        }
        const d = n * sxx - sx * sx;
        const dy = n * syy - sy * sy;
        if (d <= 0 || dy <= 0) break;
        slope = (n * sxy - sx * sy) / d;
        ridge = (sy - slope * sx) / n;
        r2 = (n * sxy - sx * sy) ** 2 / (d * dy);
        if (pass === 3) break;
        const off = on.map(([a, v]) => Math.abs(v - ridge - slope * Math.abs(a))).sort((p, q) => p - q);
        const lim = Math.max(0.45, 2.6 * off[Math.floor(off.length / 2)]);
        on = on.filter(([a, v]) => Math.abs(v - ridge - slope * Math.abs(a)) < lim);
      }
      if (on.length < 20 || on.length < all * 0.62) continue;
      const side = (sign) => on.filter(([a]) => a * sign > 0.3).map(([, v]) => v);
      const [l, r] = [side(-1), side(1)].map((h) => (h.length ? h.reduce((a, v) => a + v, 0) / h.length : NaN));
      const fall = -slope;
      if (!(fall >= 0.8) || fall / run < 0.15 || fall / run > 1.6 || r2 < 0.55 || !(Math.abs(l - r) < Math.max(0.5, fall * 0.4))) continue;
      if (!best || r2 > best.r2) best = { cross, r2, ridge, fall };
    }
    if (!best) return null;
    // hipped if the roof is well down at the ridge's ends too
    let ends = 0, en = 0, mid = 0, mn = 0;
    for (const [u, w, v] of cells) {
      const [along, across] = best.cross ? [w, u] : [u, w];
      if (Math.abs(across) > 0.25) continue;
      if (Math.abs(along) > 0.8 && Math.abs(along) < 0.95) { ends += v; en++; }
      if (Math.abs(along) < 0.4) { mid += v; mn++; }
    }
    const hipped = en > 2 && mn > 2 && mid / mn - ends / en > best.fall * 0.45;
    return { ...best, eave: best.ridge - best.fall, hipped };
  }

  /** The tiers a big building steps up in. Its heights gather at a few
      levels (a podium, a tower, a plant room); each level above the lowest is
      cut out of the footprint along the building's own walls. Gives the
      lowest level's height and the tiers above it, each with the level it
      stands on, or null if it's all one height. */
  function tiers(rings, box) {
    const nu = Math.ceil(box.long * 2) + 2;
    const nv = Math.ceil(box.short * 2) + 2;
    if (nu * nv > 250_000) return null;
    const h = new Float32Array(nu * nv).fill(NaN);
    const inside = new Uint8Array(nu * nv);
    const ring = rings[0];
    const holes = rings.slice(1);
    const within = (x, z, g) => {
      let hit = false;
      for (let i = 0, j = g.length - 1; i < g.length; j = i++) {
        const [xi, zi] = g[i];
        const [xj, zj] = g[j];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
      }
      return hit;
    };
    const place = (u, v) => [box.cx + box.ux * u - box.uz * v, box.cz + box.uz * u + box.ux * v];
    const all = [];
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const [x, z] = place(i - nu / 2 + 0.5, j - nv / 2 + 0.5);
        if (!within(x, z, ring) || holes.some((g) => within(x, z, g))) continue;
        inside[j * nu + i] = 1;
        const v = at(x, z);
        if (Number.isNaN(v)) continue;
        h[j * nu + i] = v;
        all.push(v);
      }
    if (all.length < 80) return null;
    all.sort((a, b) => a - b);
    // the levels: peaks in how much of the roof is at each height
    const lo = Math.floor(all[0]);
    const count = new Float32Array(Math.ceil(all[all.length - 1]) - lo + 3);
    for (const v of all) count[Math.round(v) - lo + 1]++;
    const smooth = count.map((c, k) => (count[k - 1] ?? 0) * 0.7 + c + (count[k + 1] ?? 0) * 0.7);
    let peaks = [];
    for (let k = 0; k < smooth.length; k++) {
      if (smooth[k] < Math.max(24, all.length * 0.07)) continue;
      if (smooth[k] < (smooth[k - 1] ?? 0) || smooth[k] <= (smooth[k + 1] ?? 0)) continue;
      peaks.push({ y: k - 1 + lo, n: smooth[k] });
    }
    peaks.sort((a, b) => b.n - a.n);
    const kept = [];
    for (const p of peaks) if (kept.every((q) => Math.abs(q.y - p.y) >= 4.5)) kept.push(p);
    peaks = kept.slice(0, 5).sort((a, b) => a.y - b.y);
    if (peaks.length < 2) return null;
    const cut = peaks.slice(1).map((p, k) => (p.y + peaks[k].y) / 2);
    // each level's own height: the middle of the cells at it
    const at2 = peaks.map((_, k) => {
      const mine = all.filter((v) => (k === 0 || v >= cut[k - 1]) && (k === peaks.length - 1 || v < cut[k]));
      return quantile(mine, 0.5);
    });
    const out = [];
    for (let k = 1; k < peaks.length; k++) {
      let mask = new Uint8Array(nu * nv);
      for (let q = 0; q < mask.length; q++) mask[q] = inside[q] && h[q] >= cut[k - 1] ? 1 : 0;
      // holes a cell or two across filled, slivers and masts taken off
      mask = step(step(mask, nu, nv, inside, true), nu, nv, inside, false);
      mask = step(step(mask, nu, nv, inside, false), nu, nv, inside, true);
      for (const piece of pieces(mask, nu, nv)) {
        if (piece.n < 45) continue;
        const outline = trace(piece.mask, nu, nv);
        if (!outline) continue;
        let poly = simplify(outline, 1.5).map(([i, j]) => place(i - nu / 2, j - nv / 2));
        poly = poly.map((p) => snap(p, ring));
        const area = Math.abs(areaOf(poly));
        if (poly.length < 4 || area < 40 || Math.abs(area - piece.n) > piece.n * 0.3 || crosses(poly)) continue;
        out.push({ ring: poly, from: at2[k - 1], to: at2[k] });
      }
    }
    if (!out.length) return null;
    return { low: at2[0], tiers: out };
  }

  /** A deck's height at a point: what most of the cells across it (`half` to
      either side, the way (nx, nz) runs) are at, or NaN where nothing was hit */
  function across(x, z, nx, nz, half) {
    const h = [];
    for (let o = -half; o <= half; o += 1)
      for (const e of [-1.5, -0.5, 0.5, 1.5]) {
        const v = at(x + nx * o - nz * e, z + nz * o + nx * e);
        if (!Number.isNaN(v)) h.push(v);
      }
    h.sort((a, b) => a - b);
    return h.length > 3 ? quantile(h, 0.35) : NaN;
  }

  /** The trees: tops of what stands up off the ground, isn't a building and
      lets light through. `ground`: the bare ground; `taken(x, z)`: whether a
      building or a deck is there. Gives [x, z, height, crown's radius] each. */
  function trees(ground, taken) {
    const first = readNpy(join(dir, 'first.npy')).data;
    const many = readNpy(join(dir, 'many.npy')).data;
    const tops = [];
    // a tile at a time, so a whole city's canopy is never held at once
    const T = 512;
    const canopy = new Float32Array((T + 16) * (T + 16));
    for (let R = 0; R < rows; R += T)
      for (let C = 0; C < cols; C += T) {
        canopy.fill(0);
        const W = T + 16;
        let any = false;
        for (let r = 0; r < W; r++)
          for (let c = 0; c < W; c++) {
            const rr = R + r - 8;
            const cc = C + c - 8;
            if (rr < 1 || cc < 1 || rr >= rows - 1 || cc >= cols - 1) continue;
            const q = rr * cols + cc;
            const v = top[q];
            if (Number.isNaN(v)) continue;
            // leaves break a pulse up; a wall, a pole or a lorry sends it back whole
            let f = 0;
            let m = 0;
            for (const dr of [-cols, 0, cols]) for (const dc of [-1, 0, 1]) {
              f += first[q + dr + dc];
              m += many[q + dr + dc];
            }
            if (f < 4 || m < f * 0.35) continue;
            const x = x0 + cc + 0.5;
            const z = z0 + rr + 0.5;
            const g = ground(x, z);
            if (!(v - g > 2.9) || v - g > 75 || taken(x, z)) continue;
            canopy[r * W + c] = v - g;
            any = true;
          }
        if (!any) continue;
        // the tallest first; each keeps a crown's room round it
        const cells = [];
        for (let r = 8; r < T + 8; r++)
          for (let c = 8; c < T + 8; c++) {
            const h = canopy[r * W + c];
            if (!h) continue;
            // (a lone cell is a wire or a bird)
            let near = 0;
            for (const d of [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1]) if (canopy[r * W + c + d] > h * 0.5) near++;
            if (near >= 4) cells.push([h, r, c]);
          }
        cells.sort((a, b) => b[0] - a[0]);
        const kept = new Uint8Array(W * W);
        for (const [h, r, c] of cells) {
          if (kept[r * W + c]) continue;
          const room = Math.min(8, Math.max(3, 1.9 + h * 0.28));
          const reach = Math.ceil(room);
          let covered = 0;
          for (let dr = -reach; dr <= reach; dr++)
            for (let dc = -reach; dc <= reach; dc++) {
              if (dr * dr + dc * dc > room * room) continue;
              const q = (r + dr) * W + c + dc;
              if (q < 0 || q >= kept.length) continue;
              if (canopy[q] > h * 0.4 && !kept[q]) covered++;
              kept[q] = 1;
            }
          if (covered < 8) continue;
          tops.push([x0 + C + c - 8 + 0.5, z0 + R + r - 8 + 0.5, h, Math.sqrt(covered / Math.PI)]);
        }
      }
    return tops;
  }

  return { at, over, fill, indexOf, cells: cols * rows, roof, pitch, tiers, across, trees };
}

/* --- Small shapes on a grid ----------------------------------------------------------- */

export function areaOf(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    a += ax * bz - bx * az;
  }
  return a / 2;
}

/** Grow a mask by a cell (inside the footprint), or shrink it by one */
function step(mask, w, h, inside, grow) {
  const out = new Uint8Array(mask.length);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const q = j * w + i;
      if (!inside[q]) continue;
      let v = mask[q];
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const [a, b] = [i + di, j + dj];
        // (the footprint's own edge doesn't eat into a tier that reaches it)
        if (a < 0 || b < 0 || a >= w || b >= h || !inside[b * w + a]) continue;
        if (grow ? mask[b * w + a] : !mask[b * w + a]) v = grow ? 1 : 0;
      }
      out[q] = v;
    }
  return out;
}

/** A mask's separate pieces */
function pieces(mask, w, h) {
  const seen = new Uint8Array(mask.length);
  const out = [];
  for (let q0 = 0; q0 < mask.length; q0++) {
    if (!mask[q0] || seen[q0]) continue;
    const own = new Uint8Array(mask.length);
    const queue = [q0];
    seen[q0] = 1;
    let n = 0;
    while (queue.length) {
      const q = queue.pop();
      own[q] = 1;
      n++;
      const i = q % w;
      for (const [d, ok] of [[1, i + 1 < w], [-1, i > 0], [w, true], [-w, true]]) {
        const p = q + d;
        if (!ok || p < 0 || p >= mask.length || !mask[p] || seen[p]) continue;
        seen[p] = 1;
        queue.push(p);
      }
    }
    out.push({ mask: own, n });
  }
  return out;
}

/** The outside edge of a mask, walked corner to corner */
function trace(mask, w, h) {
  const on = (i, j) => i >= 0 && j >= 0 && i < w && j < h && mask[j * w + i] === 1;
  let start = null;
  for (let q = 0; q < mask.length && !start; q++) if (mask[q]) start = [q % w, Math.floor(q / w)];
  if (!start) return null;
  // the mask is kept on the right hand
  let [x, y] = start;
  let dir = 0; // 0 east, 1 south, 2 west, 3 north
  const D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const pts = [];
  for (let n = 0; n < 8 * (w + h) + 4 * mask.length; n++) {
    pts.push([x, y]);
    x += D[dir][0];
    y += D[dir][1];
    // the four cells round this corner
    const ahead = { 0: [[x, y - 1], [x, y]], 1: [[x, y], [x - 1, y]], 2: [[x - 1, y], [x - 1, y - 1]], 3: [[x - 1, y - 1], [x, y - 1]] }[dir];
    const [left, right] = ahead.map(([i, j]) => on(i, j));
    if (left && right) dir = (dir + 3) % 4;
    else if (left && !right) dir = (dir + 1) % 4;
    else if (!right) dir = (dir + 1) % 4;
    if (x === start[0] && y === start[1]) break;
  }
  // only the corners
  const out = pts.filter((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length];
    const b = pts[(i + 1) % pts.length];
    return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]);
  });
  return out.length >= 4 ? out : null;
}

/** A closed line with every wobble under `tol` taken out (Douglas–Peucker) */
export function simplify(ring, tol) {
  // from its two furthest-apart corners, each half on its own
  let a = 0;
  let b = 0;
  let far = -1;
  for (let i = 0; i < ring.length; i++) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > far) [far, b] = [d, i];
  }
  const half = (from, to) => {
    const line = [];
    for (let i = from; ; i = (i + 1) % ring.length) {
      line.push(ring[i]);
      if (i === to) break;
    }
    const keep = new Uint8Array(line.length);
    keep[0] = keep[line.length - 1] = 1;
    const stack = [[0, line.length - 1]];
    while (stack.length) {
      const [s, e] = stack.pop();
      const [ax, ay] = line[s];
      const [bx, by] = line[e];
      const len = Math.hypot(bx - ax, by - ay) || 1e-9;
      let worst = tol;
      let at = -1;
      for (let i = s + 1; i < e; i++) {
        const d = Math.abs((line[i][0] - ax) * (by - ay) - (line[i][1] - ay) * (bx - ax)) / len;
        if (d > worst) [worst, at] = [d, i];
      }
      if (at < 0) continue;
      keep[at] = 1;
      stack.push([s, at], [at, e]);
    }
    return line.filter((_, i) => keep[i]);
  };
  return [...half(a, b).slice(0, -1), ...half(b, a).slice(0, -1)];
}

/** A tier's corner that all but touches the building's own wall is on it */
function snap([x, z], ring) {
  let best = null;
  for (const [a, b] of ring) {
    const d = Math.hypot(a - x, b - z);
    if (d < 2.1 && (!best || d < best.d)) best = { d, p: [a, b] };
  }
  if (best) return best.p;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
    if (l2 < 1) continue;
    const t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2;
    if (t < 0 || t > 1) continue;
    const p = [ax + (bx - ax) * t, az + (bz - az) * t];
    const d = Math.hypot(p[0] - x, p[1] - z);
    if (d < 1.6 && (!best || d < best.d)) best = { d, p };
  }
  return best ? best.p : [x, z];
}

/** Whether a ring crosses itself */
function crosses(ring) {
  const n = ring.length;
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n]];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  return false;
}
