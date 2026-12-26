/* orbitMeshes — the things that orbit the Macintosh, built from primitives at
   load instead of shipped as model files. Every mesh is roughly one unit in
   radius, y up, facing +z. Triangles only, as position + normal + albedo.

   Winding is never relied on: the renderer draws both faces and turns each
   normal toward the viewer, so only a normal's axis matters, not its sign. */

export type MeshId =
  | 'knight'
  | 'floppy'
  | 'page'
  | 'note'
  | 'volleyball'
  | 'barbell'
  | 'shoe'
  | 'asteroid';

/** Floats per vertex: x, y, z, nx, ny, nz, albedo */
export const MESH_STRIDE = 7;

type V3 = [number, number, number];
type V2 = [number, number];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

class Mesh {
  readonly data: number[] = [];

  vertex(p: V3, n: V3, albedo: number) {
    this.data.push(p[0], p[1], p[2], n[0], n[1], n[2], albedo);
  }

  /** A flat-shaded triangle */
  tri(a: V3, b: V3, c: V3, albedo: number) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    this.vertex(a, n, albedo);
    this.vertex(b, n, albedo);
    this.vertex(c, n, albedo);
  }

  quad(a: V3, b: V3, c: V3, d: V3, albedo: number) {
    this.tri(a, b, c, albedo);
    this.tri(a, c, d, albedo);
  }

  box(c: V3, h: V3, albedo: number) {
    const p = (x: number, y: number, z: number): V3 => [
      c[0] + x * h[0],
      c[1] + y * h[1],
      c[2] + z * h[2],
    ];
    for (const s of [-1, 1]) {
      this.quad(p(s, -1, -1), p(s, 1, -1), p(s, 1, 1), p(s, -1, 1), albedo);
      this.quad(p(-1, s, -1), p(1, s, -1), p(1, s, 1), p(-1, s, 1), albedo);
      this.quad(p(-1, -1, s), p(1, -1, s), p(1, 1, s), p(-1, 1, s), albedo);
    }
  }

  /** A grid of points joined into a smooth skin; `closed` wraps each row */
  skin(rows: V3[][], closed: boolean, albedo: (p: V3, row: number, col: number) => number) {
    const cols = rows[0].length;
    const acc = rows.map((r) => r.map((): V3 => [0, 0, 0]));
    const faces: [number, number][][] = [];
    const lastCol = closed ? cols : cols - 1;
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let j = 0; j < lastCol; j++) {
        const k = (j + 1) % cols;
        for (const f of [
          [[i, j], [i, k], [i + 1, k]],
          [[i, j], [i + 1, k], [i + 1, j]],
        ] as [number, number][][]) {
          const [a, b, c] = f.map(([r, q]) => rows[r][q]);
          const n = cross(sub(b, a), sub(c, a));
          for (const [r, q] of f) {
            const t = acc[r][q];
            t[0] += n[0];
            t[1] += n[1];
            t[2] += n[2];
          }
          faces.push(f);
        }
      }
    }
    for (const f of faces) {
      for (const [r, q] of f) this.vertex(rows[r][q], norm(acc[r][q]), albedo(rows[r][q], r, q));
    }
  }

  /** A solid of revolution about y. Smooth around, faceted along the profile. */
  lathe(profile: V2[], albedo: number, segments = 28) {
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r0, y0] = profile[i];
      const [r1, y1] = profile[i + 1];
      const nr = y0 - y1;
      const ny = r1 - r0;
      const ring = (a: number): [V3, V3, V3] => {
        const c = Math.cos(a);
        const s = Math.sin(a);
        return [[r0 * c, y0, r0 * s], [r1 * c, y1, r1 * s], norm([nr * c, ny, nr * s])];
      };
      for (let j = 0; j < segments; j++) {
        const [a0, a1, na] = ring((j / segments) * 2 * Math.PI);
        const [b0, b1, nb] = ring(((j + 1) / segments) * 2 * Math.PI);
        this.vertex(a0, na, albedo);
        this.vertex(a1, na, albedo);
        this.vertex(b1, nb, albedo);
        this.vertex(a0, na, albedo);
        this.vertex(b1, nb, albedo);
        this.vertex(b0, nb, albedo);
      }
    }
  }

  /** A polygon given thickness: `layers` are [w, shrink] pairs, so shrinking
      the outermost layers bevels the edge. `place` maps (u, v, w) to space. */
  extrude(
    poly: V2[],
    layers: V2[],
    place: (u: number, v: number, w: number) => V3,
    albedo: number,
    side = albedo,
  ) {
    const cu = poly.reduce((s, p) => s + p[0], 0) / poly.length;
    const cv = poly.reduce((s, p) => s + p[1], 0) / poly.length;
    const ring = ([w, k]: V2) =>
      poly.map(([u, v]) => place(cu + (u - cu) * k, cv + (v - cv) * k, w));
    const rings = layers.map(ring);
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let j = 0; j < poly.length; j++) {
        const k = (j + 1) % poly.length;
        this.quad(rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j], side);
      }
    }
    for (const cap of [rings[0], rings[rings.length - 1]]) {
      for (const [a, b, c] of triangulate(poly)) this.tri(cap[a], cap[b], cap[c], albedo);
    }
  }
}

/** Ear clipping — enough for the small simple outlines here */
function triangulate(poly: V2[]): [number, number, number][] {
  const area = poly.reduce((s, p, i) => {
    const q = poly[(i + 1) % poly.length];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0);
  const idx = poly.map((_, i) => i);
  if (area < 0) idx.reverse();
  const turn = (a: V2, b: V2, c: V2) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const out: [number, number, number][] = [];
  let guard = 400;
  while (idx.length > 3 && guard-- > 0) {
    const n = idx.length;
    for (let i = 0; i < n; i++) {
      const [ia, ib, ic] = [idx[(i + n - 1) % n], idx[i], idx[(i + 1) % n]];
      const [a, b, c] = [poly[ia], poly[ib], poly[ic]];
      if (turn(a, b, c) <= 1e-9) continue;
      const blocked = idx.some((k) => {
        if (k === ia || k === ib || k === ic) return false;
        const p = poly[k];
        return turn(a, b, p) > 0 && turn(b, c, p) > 0 && turn(c, a, p) > 0;
      });
      if (blocked) continue;
      out.push([ia, ib, ic]);
      idx.splice(i, 1);
      break;
    }
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

/** Rows of an ellipsoid, placed by `place` */
function ball(m: Mesh, place: (p: V3) => V3, albedo: number, rows = 20, cols = 28) {
  const grid: V3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const a = (i / rows) * Math.PI;
    grid.push(
      Array.from({ length: cols }, (_, j) => {
        const b = (j / cols) * 2 * Math.PI;
        return place([Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]);
      }),
    );
  }
  m.skin(grid, true, () => albedo);
}

/* --- The things ------------------------------------------------------------ */

function knight(m: Mesh) {
  // Turned base and collar
  m.lathe(
    [
      [0, -0.96], [0.56, -0.96], [0.58, -0.82], [0.5, -0.74], [0.4, -0.7],
      [0.42, -0.62], [0.3, -0.56], [0.27, -0.46], [0, -0.46],
    ],
    0.95,
  );
  // Head in profile: chest, up the mane to the ears, down the face and jaw
  const head: V2[] = [
    [-0.3, -0.52], [0.36, -0.52], [0.43, -0.2], [0.42, 0.12], [0.33, 0.46],
    [0.16, 0.72], [0.1, 0.95], [-0.02, 0.76], [-0.1, 0.88], [-0.16, 0.66],
    [-0.36, 0.44], [-0.5, 0.2], [-0.64, 0.02], [-0.6, -0.12], [-0.46, -0.18],
    [-0.34, -0.06], [-0.2, -0.02], [-0.08, 0.02], [-0.16, -0.16], [-0.3, -0.34],
  ];
  m.extrude(
    head,
    [[-0.25, 0.84], [-0.17, 1], [0.17, 1], [0.25, 0.84]],
    (u, v, w) => [u, v, w],
    0.95,
  );
  for (const s of [-1, 1]) {
    m.box([-0.2, 0.42, s * 0.25], [0.05, 0.05, 0.015], 0);
    m.box([-0.5, 0.06, s * 0.22], [0.03, 0.03, 0.03], 0);
    // Mane, cut as steps down the back of the neck
    for (let i = 0; i < 4; i++) {
      m.box([0.27 - i * 0.005, 0.36 - i * 0.2, s * 0.245], [0.1, 0.02, 0.012], 0.05);
    }
  }
}

function floppy(m: Mesh) {
  const shell: V2[] = [[-0.82, -0.86], [0.82, -0.86], [0.82, 0.7], [0.66, 0.86], [-0.82, 0.86]];
  m.extrude(shell, [[-0.07, 0.97], [-0.05, 1], [0.05, 1], [0.07, 0.97]], (u, v, w) => [u, v, w], 0.4);
  // Shutter and its window, on both faces
  m.box([0.02, 0.56, 0], [0.42, 0.29, 0.085], 1);
  m.box([0.2, 0.56, 0], [0.11, 0.2, 0.09], 0);
  // Label, ruled like one you'd write on
  m.box([0, -0.32, 0.066], [0.62, 0.48, 0.012], 1);
  for (let i = 0; i < 4; i++) m.box([0, -0.06 - i * 0.18, 0.08], [0.5, 0.016, 0.004], 0);
  // Hub on the back
  m.lathe([[0, 0.001], [0.24, 0.001]], 0.9, 20);
  const hub = new Mesh();
  hub.extrude(
    Array.from({ length: 20 }, (_, i): V2 => {
      const a = (i / 20) * 2 * Math.PI;
      return [0.24 * Math.cos(a), 0.24 * Math.sin(a) - 0.08];
    }),
    [[-0.09, 1], [-0.06, 1]],
    (u, v, w) => [u, v, w],
    0.9,
  );
  m.data.push(...hub.data);
}

function page(m: Mesh) {
  const sheet: V2[] = [[-0.66, -0.9], [0.66, -0.9], [0.66, 0.54], [0.32, 0.9], [-0.66, 0.9]];
  m.extrude(sheet, [[-0.03, 1], [0.03, 1]], (u, v, w) => [u, v, w], 1);
  for (const s of [-1, 1]) {
    const z = s * 0.045;
    m.tri([0.32, 0.9, z], [0.32, 0.54, z * 1.6], [0.66, 0.54, z], 0.28);
    m.box([-0.22, 0.62, z], [0.28, 0.06, 0.006], 0);
    const widths = [0.5, 0.44, 0.5, 0.36, 0.5, 0.46, 0.3];
    widths.forEach((w, i) => m.box([-0.5 + w, 0.36 - i * 0.175, z], [w, 0.028, 0.006], 0));
  }
}

function note(m: Mesh) {
  for (const [x, y] of [[-0.52, -0.56], [0.42, -0.4]] as V2[]) {
    const tilt = 0.42;
    ball(
      m,
      ([a, b, c]) => {
        const u = a * 0.34;
        const v = b * 0.25;
        return [
          x + u * Math.cos(tilt) - v * Math.sin(tilt),
          y + u * Math.sin(tilt) + v * Math.cos(tilt),
          c * 0.2,
        ];
      },
      1,
      14,
      20,
    );
  }
  m.box([-0.23, 0.08, 0], [0.06, 0.64, 0.06], 1);
  m.box([0.71, 0.24, 0], [0.06, 0.64, 0.06], 1);
  for (const dy of [0, -0.3]) {
    m.extrude(
      [[-0.29, 0.5 + dy], [0.77, 0.66 + dy], [0.77, 0.88 + dy], [-0.29, 0.72 + dy]],
      [[-0.09, 1], [0.09, 1]],
      (u, v, w) => [u, v, w],
      1,
    );
  }
}

function volleyball(m: Mesh) {
  // Seams are drawn by the shader, from the point on the sphere
  ball(m, ([a, b, c]) => [a * 0.86, b * 0.86, c * 0.86], 1, 28, 40);
}

function barbell(m: Mesh) {
  const disc = (x0: number, x1: number, r: number, albedo: number) => {
    const part = new Mesh();
    part.lathe([[0, x0], [r * 0.9, x0], [r, x0 + 0.02], [r, x1 - 0.02], [r * 0.9, x1], [0, x1]], albedo, 30);
    // Turn the lathe's y axis onto x
    for (let i = 0; i < part.data.length; i += MESH_STRIDE) {
      const d = part.data;
      [d[i], d[i + 1]] = [d[i + 1], -d[i]];
      [d[i + 3], d[i + 4]] = [d[i + 4], -d[i + 3]];
    }
    m.data.push(...part.data);
  };
  disc(-1.25, 1.25, 0.055, 1);
  for (const s of [-1, 1]) {
    const at = (a: number, b: number, r: number, albedo: number) =>
      disc(Math.min(s * a, s * b), Math.max(s * a, s * b), r, albedo);
    at(0.6, 0.64, 0.12, 1);
    at(0.66, 0.78, 0.62, 0.62);
    at(0.8, 0.91, 0.62, 0.42);
    at(0.93, 1.0, 0.36, 0.95);
    at(1.02, 1.09, 0.11, 1);
  }
}

function shoe(m: Mesh) {
  const lerpTable = (table: V2[], x: number) => {
    let i = 0;
    while (i < table.length - 2 && x > table[i + 1][0]) i++;
    const [x0, y0] = table[i];
    const [x1, y1] = table[i + 1];
    const t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
    return y0 + (y1 - y0) * t * t * (3 - 2 * t);
  };
  const halfWidth = (x: number) =>
    lerpTable([[-1, 0.14], [-0.88, 0.27], [-0.4, 0.31], [0.1, 0.33], [0.5, 0.38], [0.82, 0.3], [1, 0.08]], x);
  const top = (x: number) =>
    lerpTable(
      [[-1, 0.34], [-0.86, 0.46], [-0.6, 0.34], [-0.34, 0.4], [-0.14, 0.54], [0.5, 0.06], [0.78, -0.02], [1, -0.2]],
      x,
    );
  const BOTTOM = -0.32;
  const rows: V3[][] = [];
  const COLS = 24;
  const open = (x: number, j: number) => {
    const up = Math.sin((j / COLS) * 2 * Math.PI);
    return x > -0.84 && x < -0.2 && up > 0.8;
  };
  for (let i = 0; i <= 26; i++) {
    const x = -1 + (2 * i) / 26;
    const w = halfWidth(x);
    const hi = top(x);
    rows.push(
      Array.from({ length: COLS }, (_, j): V3 => {
        const a = (j / COLS) * 2 * Math.PI;
        const s = Math.sin(a);
        const c = Math.cos(a);
        const rise = (Math.sign(s) * Math.abs(s) ** 0.65 + 1) / 2;
        const taper = 1 - 0.34 * rise;
        const dip = open(x, j) ? 0.3 : 0;
        return [x, BOTTOM + (hi - BOTTOM) * rise - dip, Math.sign(c) * Math.abs(c) ** 0.65 * w * taper];
      }),
    );
  }
  m.skin(rows, true, (p, _, j) => (open(p[0], j) ? 0 : 0.86));
  // Midsole and outsole, following the same outline a little wider
  const outline: V2[] = [];
  for (let i = 0; i <= 24; i++) {
    const x = -1 + (2 * i) / 24;
    outline.push([x * 1.04, halfWidth(x) + 0.045]);
  }
  const loop: V2[] = [...outline, ...outline.map(([x, z]): V2 => [x, -z]).reverse()];
  m.extrude(loop, [[-0.46, 0.98], [-0.42, 1], [-0.26, 1]], (u, v, w) => [u, w, v], 1);
  m.extrude(loop, [[-0.53, 0.97], [-0.465, 0.985]], (u, v, w) => [u, w, v], 0.12);
  // Laces across the throat
  for (let i = 0; i < 4; i++) {
    const x = 0.0 + i * 0.105;
    m.box([x, top(x) + 0.015, 0], [0.028, 0.022, 0.17], i % 2 ? 1 : 0.1);
  }
}

function asteroid(m: Mesh) {
  // Icosahedron, subdivided, then pushed around by a little deterministic noise
  const g = (1 + Math.sqrt(5)) / 2;
  const verts: V3[] = (
    [
      [-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g],
      [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1],
    ] as V3[]
  ).map(norm);
  let faces: V3[][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4],
    [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8],
    [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ].map((f) => f.map((i) => verts[i]));
  const mid = (a: V3, b: V3) => norm([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  for (let k = 0; k < 3; k++) {
    faces = faces.flatMap(([a, b, c]) => {
      const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    });
  }
  const craters: [V3, number, number][] = [
    [norm([0.6, 0.5, 0.7]), 0.42, 0.2],
    [norm([-0.7, 0.1, 0.6]), 0.34, 0.16],
    [norm([0.1, -0.8, 0.5]), 0.46, 0.2],
    [norm([0.2, 0.3, -0.9]), 0.5, 0.22],
    [norm([-0.4, 0.8, -0.1]), 0.3, 0.14],
  ];
  const shape = (p: V3): V3 => {
    const [x, y, z] = p;
    let r =
      0.82 +
      0.09 * Math.sin(2.1 * x + 1.3 * y + 0.4) +
      0.07 * Math.sin(3.4 * y - 2.2 * z + 1.7) +
      0.035 * Math.sin(7.1 * x + 5.3 * z) +
      0.025 * Math.sin(9.7 * y - 6.1 * x + 2.2);
    for (const [c, radius, depth] of craters) {
      const d = Math.acos(Math.min(1, x * c[0] + y * c[1] + z * c[2])) / radius;
      if (d < 1) r -= depth * (1 - d * d) ** 2;
      else if (d < 1.25) r += 0.035 * (1 - Math.abs(d - 1.1) / 0.15);
    }
    return [x * r * 1.12, y * r * 0.86, z * r * 0.94];
  };
  for (const [a, b, c] of faces) m.tri(shape(a), shape(b), shape(c), 0.8);
}

const BUILDERS: Record<MeshId, (m: Mesh) => void> = {
  knight,
  floppy,
  page,
  note,
  volleyball,
  barbell,
  shoe,
  asteroid,
};

export type MeshAtlas = {
  data: Float32Array;
  ranges: Record<MeshId, { first: number; count: number }>;
};

let atlas: MeshAtlas | null = null;
const built: { id: MeshId; data: Float32Array }[] = [];

/** Build the next mesh, if there are any still to do: a few ms each, for
    whoever's got other things to be getting on with (Orbit.tsx). True when
    they're all done. */
export function buildMesh(): boolean {
  const ids = Object.keys(BUILDERS) as MeshId[];
  const id = ids[built.length];
  if (id) {
    const m = new Mesh();
    BUILDERS[id](m);
    built.push({ id, data: Float32Array.from(m.data) });
  }
  return built.length === ids.length;
}

/** Every mesh in one buffer, built the first time it's asked for */
export function meshAtlas(): MeshAtlas {
  if (atlas) return atlas;
  while (!buildMesh());
  const ranges = {} as MeshAtlas['ranges'];
  const data = new Float32Array(built.reduce((n, m) => n + m.data.length, 0));
  let at = 0;
  for (const m of built) {
    ranges[m.id] = { first: at / MESH_STRIDE, count: m.data.length / MESH_STRIDE };
    data.set(m.data, at);
    at += m.data.length;
  }
  atlas = { data, ranges };
  return atlas;
}
