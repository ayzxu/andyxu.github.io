import { describe, expect, it } from "vitest";
import { BUILDINGS, groundAt, standAt } from "../world";
import {
  ATLAS_WIDTH,
  ENTERED,
  SIGNS,
  builtOn,
  directions,
  nearestPath,
  packFaces,
  signGeometry,
} from "../signs";

const corners = (s: (typeof SIGNS)[number]) => {
  const [fx, fz] = s.facing;
  const [rx, rz] = [fz, -fx];
  return [-1, 0, 1].flatMap((u) =>
    [-1, 1].map((v) => [
      s.x + rx * u * s.half[0] + fx * v * s.half[1],
      s.z + rz * u * s.half[0] + fz * v * s.half[1],
    ]),
  );
};

describe("the campus signs", () => {
  it("has the ones that matter", () => {
    const ids = SIGNS.map((s) => s.id);
    for (const id of [
      "entrance",
      "tepper-quad",
      "tepper-school",
      "sky-plaque",
      "scotty-plaque",
    ])
      expect(ids).toContain(id);
    expect(
      SIGNS.filter((s) => s.kind === "pylon").length,
    ).toBeGreaterThanOrEqual(6);
  });

  it("stands every freestanding sign on open ground, off the walks and roads", () => {
    for (const s of SIGNS.filter(
      (s) =>
        s.kind === "wall" ||
        s.kind === "pylon" ||
        (s.kind === "plaque" && s.boxes.length),
    )) {
      for (const [x, z] of corners(s)) {
        expect(builtOn(x, z), `${s.id} in a building`).toBeNull();
        const p = nearestPath(x, z, 16);
        if (p) expect(p.d, `${s.id} on a path`).toBeGreaterThan(p.half);
      }
      // nothing in front of its face for a couple of metres
      for (const d of [1, 2.5])
        expect(
          builtOn(s.x + s.facing[0] * d, s.z + s.facing[1] * d),
          `${s.id} faces a wall`,
        ).toBeNull();
      // …and it reaches the ground and stands up out of it
      const g = groundAt(s.x, s.z);
      const b = s.boxes[0];
      expect(b.at[1] - b.half[1]).toBeLessThan(g);
      expect(b.at[1] + b.half[1]).toBeGreaterThan(g + 0.6);
    }
  });

  it("faces each sign toward where people are", () => {
    for (const s of SIGNS.filter((s) => s.kind === "pylon")) {
      const p = nearestPath(s.x, s.z, 12, "walk")!;
      expect(p).not.toBeNull();
      expect(
        (p.px - s.x) * s.facing[0] + (p.pz - s.z) * s.facing[1],
      ).toBeGreaterThan(0);
    }
// the three walls look across Forbes Avenue: the university's from the
    // campus side (north), the Tepper Quad's two from theirs (south)
    const facing = (id: string) => SIGNS.find((s) => s.id === id)!.facing[1];
    expect(facing("entrance")).toBeLessThan(-0.9);
    expect(facing("tepper-quad")).toBeGreaterThan(0.9);
    expect(facing("tepper-school")).toBeGreaterThan(0.9);
    // and stand where Street View has them: the name before Warner Hall,
    // the Tepper signs side by side on the far kerb
    const at = (id: string) => SIGNS.find((s) => s.id === id)!;
    expect(Math.hypot(at("entrance").x + 40, at("entrance").z + 131.5)).toBeLessThan(6);
    expect(Math.hypot(at("tepper-quad").x - at("tepper-school").x, at("tepper-quad").z - at("tepper-school").z)).toBeLessThan(30);
    const door = at("door:Tepper School of Business");
    expect(door.facing[1]).toBeGreaterThan(0.7);
  });

  it("points a pylon's arrows the right way", () => {
    // looking north from the middle of the Cut: Forbes and the sculpture are ahead
    const rows = directions(-14, -6, [0, -1]);
    expect(rows.length).toBeGreaterThan(3);
    const sky = rows.find((r) => r.label === "Walking to the Sky");
    expect(sky?.turn).toBe(0);
    // …and looking south they're behind
    expect(
      directions(-14, -6, [0, 1]).find((r) => r.label === "Walking to the Sky")
        ?.turn,
    ).toBe(4);
  });

  it("gives the buildings their doors, on their own walls and clear in front", () => {
    const doors = SIGNS.filter((s) => s.kind === "door");
    expect(doors.length).toBeGreaterThan(ENTERED.length * 0.8);
    for (const d of doors) {
      const name = d.id.slice(5);
      expect(BUILDINGS.some((b) => b.name === name)).toBe(true);
      // the wall is just behind it, and it opens onto nothing built
      expect(
        builtOn(d.x - d.facing[0] * 1.2, d.z - d.facing[1] * 1.2)?.name,
      ).toBe(name);
      expect(builtOn(d.x + d.facing[0] * 2, d.z + d.facing[1] * 2)).toBeNull();
      const letters = d.faces.find((f) => f.art.kind === "letters")!;
      expect(letters.art.kind === "letters" && letters.art.lines[0].text).toBe(
        name.toUpperCase(),
      );
    }
  });

  it("packs every face into the atlas without overlap", () => {
    const { slots, height } = packFaces(SIGNS.flatMap((s) => s.faces));
    expect(height).toBeLessThanOrEqual(4096);
    const all = [...slots.values()];
    for (const s of all)
      expect(
        s.x >= 0 && s.y >= 0 && s.x + s.w <= ATLAS_WIDTH && s.y + s.h <= height,
      ).toBe(true);
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const [a, b] = [all[i], all[j]];
        expect(
          a.x + a.w <= b.x ||
            b.x + b.w <= a.x ||
            a.y + a.h <= b.y ||
            b.y + b.h <= a.y,
        ).toBe(true);
      }
  });

  it("builds whole triangles with outward normals", () => {
    const g = signGeometry();
    expect(g.solid.position.length % 9).toBe(0);
    expect(g.lettered.position.length / 3).toBe(g.lettered.uv.length / 2);
    expect(g.solid.colour.length).toBe(g.solid.position.length / 3);
    expect(
      [...g.solid.position, ...g.lettered.position, ...g.lettered.uv].every(
        Number.isFinite,
      ),
    ).toBe(true);
    // each lettered face looks the way its sign does
    const s = SIGNS.find((s) => s.id === "entrance")!;
    const one = signGeometry([s]);
    expect(one.lettered.normal[0]).toBeCloseTo(s.facing[0], 5);
    expect(one.lettered.normal[2]).toBeCloseTo(s.facing[1], 5);
  });
  it("builds Hamerschlag Hall's steps: up from the Mall to its door, and climbable", () => {
    const flight = SIGNS.find((s) => s.id === "steps:Hamerschlag Hall")!;
    const door = SIGNS.find((s) => s.id === "door:Hamerschlag Hall")!;
    expect(flight && door).toBeTruthy();
    expect(flight.boxes.length).toBeGreaterThan(20);
    // walked from the foot of the flight to the door: always up, a step at a time
    const [fx, fz] = flight.facing;
    const far = flight.half[1] * 2 + 1.5;
    let last = standAt(door.x + fx * far, door.z + fz * far).y;
    const foot = last;
    for (let d = far; d >= 1; d -= 0.1) {
      const y = standAt(door.x + fx * d, door.z + fz * d, last).y;
      expect(y - last, `a step at ${d.toFixed(1)} m`).toBeLessThan(0.5);
      expect(y - last).toBeGreaterThan(-0.5);
      last = y;
    }
    // …to the terrace, a storey up, where the door is
    expect(last - foot).toBeGreaterThan(1.5);
    const sill = Math.min(...door.faces.map((f) => f.at[1] - f.h / 2));
    expect(Math.abs(sill - last)).toBeLessThan(0.4);
  });
});
