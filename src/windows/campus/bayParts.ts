/* bayParts — making small things out of a few shapes, each part in a colour
   of its own, all in one mesh: the boats, the cable cars, what people hold.
   Metres; +z is ahead and +y up. */

import * as THREE from 'three';

type P3 = readonly [number, number, number];

export class Parts {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private c: P3 = [1, 1, 1];

  /** What follows is this colour */
  in(hex: string): this {
    const c = new THREE.Color(hex);
    this.c = [c.r, c.g, c.b];
    return this;
  }

  /** A triangle, counter-clockwise as it's faced (with normals of its own at each corner, if they're given) */
  tri(a: P3, b: P3, c: P3, na?: P3, nb?: P3, nc?: P3): this {
    let n: P3 | null = null;
    if (!na) {
      const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const m = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const l = Math.hypot(m[0], m[1], m[2]);
      if (l < 1e-9) return this;
      n = [m[0] / l, m[1] / l, m[2] / l];
    }
    this.pos.push(...a, ...b, ...c);
    this.nor.push(...(na ?? n!), ...(nb ?? n!), ...(nc ?? n!));
    for (let i = 0; i < 3; i++) this.col.push(...this.c);
    return this;
  }
  quad(a: P3, b: P3, c: P3, d: P3): this {
    return this.tri(a, b, c).tri(a, c, d);
  }

  /** A box of a size, its middle at a place; `taper`: its top this much of the size of its foot (across, along) */
  box(w: number, h: number, d: number, x: number, y: number, z: number, taper: readonly [number, number] = [1, 1]): this {
    const at = (sx: number, sy: number, sz: number): P3 => [x + (sx * w * (sy > 0 ? taper[0] : 1)) / 2, y + (sy * h) / 2, z + (sz * d * (sy > 0 ? taper[1] : 1)) / 2];
    return this.quad(at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1))
      .quad(at(1, -1, -1), at(-1, -1, -1), at(-1, 1, -1), at(1, 1, -1))
      .quad(at(1, -1, 1), at(1, -1, -1), at(1, 1, -1), at(1, 1, 1))
      .quad(at(-1, -1, -1), at(-1, -1, 1), at(-1, 1, 1), at(-1, 1, -1))
      .quad(at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1), at(-1, 1, -1))
      .quad(at(-1, -1, -1), at(1, -1, -1), at(1, -1, 1), at(-1, -1, 1));
  }

  /** A round bar from a to b, as thick as `r0` at one end and `r1` at the other */
  bar(a: P3, b: P3, r0: number, r1 = r0, sides = 6): this {
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const u = new THREE.Vector3(0, 1, 0);
    if (Math.abs(dir.y) > 0.9) u.set(1, 0, 0);
    u.cross(dir).normalize();
    const v = new THREE.Vector3().crossVectors(dir, u);
    const ring = (o: P3, r: number, i: number): [P3, P3] => {
      const t = (i / sides) * Math.PI * 2;
      const n: P3 = [u.x * Math.cos(t) + v.x * Math.sin(t), u.y * Math.cos(t) + v.y * Math.sin(t), u.z * Math.cos(t) + v.z * Math.sin(t)];
      return [[o[0] + n[0] * r, o[1] + n[1] * r, o[2] + n[2] * r], n];
    };
    for (let i = 0; i < sides; i++) {
      const [p0, n0] = ring(a, r0, i);
      const [p1, n1] = ring(a, r0, i + 1);
      const [q0] = ring(b, r1, i);
      const [q1] = ring(b, r1, i + 1);
      this.tri(p0, p1, q1, n0, n1, n1).tri(p0, q1, q0, n0, n1, n0);
      if (r1 > 0.004) this.tri(q0, q1, b);
      if (r0 > 0.004) this.tri(p1, p0, a);
    }
    return this;
  }

  /** A ball, squashed to a size */
  ball(x: number, y: number, z: number, rx: number, ry = rx, rz = rx, around = 8, up = 5): this {
    const at = (i: number, j: number): [P3, P3] => {
      const [t, f] = [(i / around) * Math.PI * 2, (j / up) * Math.PI];
      const n: P3 = [Math.sin(f) * Math.cos(t), Math.cos(f), Math.sin(f) * Math.sin(t)];
      return [[x + n[0] * rx, y + n[1] * ry, z + n[2] * rz], n];
    };
    for (let j = 0; j < up; j++)
      for (let i = 0; i < around; i++) {
        const [[a, na], [b, nb], [c, nc], [d, nd]] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        if (j) this.tri(a, b, c, na, nb, nc);
        if (j + 1 < up) this.tri(a, c, d, na, nc, nd);
      }
    return this;
  }

  /** A skin over a row of sections, each a line of points from one side round to
      the other: smooth, both its ends open. It's seen from the side where, the
      sections running away from you, each one's points run from left to right */
  skin(sections: P3[][], smooth = true): this {
    const normal = (i: number, j: number): P3 => {
      const [a, b] = [sections[Math.min(i + 1, sections.length - 1)][j], sections[Math.max(i - 1, 0)][j]];
      const row = sections[i];
      const [c, d] = [row[Math.min(j + 1, row.length - 1)], row[Math.max(j - 1, 0)]];
      const [ux, uy, uz] = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const [vx, vy, vz] = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
      const m = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const l = Math.hypot(m[0], m[1], m[2]) || 1;
      return [-m[0] / l, -m[1] / l, -m[2] / l];
    };
    for (let i = 0; i + 1 < sections.length; i++)
      for (let j = 0; j + 1 < sections[i].length; j++) {
        const [a, b, c, d] = [sections[i][j], sections[i + 1][j], sections[i + 1][j + 1], sections[i][j + 1]];
        if (smooth) {
          const [na, nb, nc, nd] = [normal(i, j), normal(i + 1, j), normal(i + 1, j + 1), normal(i, j + 1)];
          this.tri(a, c, b, na, nc, nb).tri(a, d, c, na, nd, nc);
        } else this.quad(a, d, c, b);
      }
    return this;
  }

  /** A flat shape across x and z, faced from above, pulled up from y0 to y1 */
  slab(ring: (readonly [number, number])[], y0: number, y1: number): this {
    let area = 0;
    ring.forEach(([x, z], i) => {
      const [a, b] = ring[(i + 1) % ring.length];
      area += x * b - a * z;
    });
    // (counter-clockwise from above is negative here: z runs down the page)
    const r = area > 0 ? [...ring].reverse() : ring;
    r.forEach(([x, z], i) => {
      const [a, b] = r[(i + 1) % r.length];
      this.quad([x, y0, z], [a, y0, b], [a, y1, b], [x, y1, z]);
    });
    const faces = THREE.ShapeUtils.triangulateShape(
      r.map(([x, z]) => new THREE.Vector2(x, z)),
      [],
    );
    for (const [i, j, k] of faces) {
      const [a, b, c] = [r[i], r[j], r[k]];
      const up = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) < 0;
      const [p, q, s] = up ? [a, b, c] : [a, c, b];
      this.tri([p[0], y1, p[1]], [q[0], y1, q[1]], [s[0], y1, s[1]]);
    }
    return this;
  }

  /** Everything `other` has, moved and turned */
  add(other: Parts, m: THREE.Matrix4): this {
    const v = new THREE.Vector3();
    const n3 = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < other.pos.length; i += 3) {
      v.set(other.pos[i], other.pos[i + 1], other.pos[i + 2]).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.set(other.nor[i], other.nor[i + 1], other.nor[i + 2]).applyMatrix3(n3).normalize();
      this.nor.push(v.x, v.y, v.z);
    }
    for (const c of other.col) this.col.push(c);
    return this;
  }

  get triangles() {
    return this.pos.length / 9;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}
