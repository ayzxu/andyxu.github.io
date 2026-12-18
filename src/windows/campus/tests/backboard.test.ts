import { describe, expect, it } from "vitest";
import "../venues";
import { HOOPS } from "../venues";
import { balls, launch, makeBall, stepBalls } from "../ballPhysics";

/* The backboard stops a ball however hard it's thrown and however long the
   frame: a fast one used to step clean over its thin slab and fly on behind
   the hoop. */

/** How far in front of the board (on the court side) the ball is */
const front = (b: { x: number; z: number }, h: (typeof HOOPS)[number]) =>
  (b.x - h.bx) * h.nx + (b.z - h.bz) * h.nz;

describe("the backboard", () => {
  for (const [speed, dt] of [
    [8, 1 / 60],
    [30, 1 / 60],
    [60, 1 / 60],
    [90, 1 / 60],
    [150, 1 / 60],
    [200, 1 / 60],
    [300, 1 / 60],
    [120, 1 / 20],
    [25, 1 / 10],
    [60, 1 / 10],
  ] as const) {
    it(`stops a ball at ${speed} m/s with ${Math.round(1 / dt)} frames a second`, () => {
      // (from a few spots, so the steps don't happen to land on the board)
      for (const h of HOOPS)
        for (const from of [3, 3.07, 3.15, 3.22]) {
          const sx = -h.nz;
          const sz = h.nx;
          // from out on the court, straight at the board, beside the rim
          const b = makeBall(
            "basket",
            h.bx + h.nx * from + sx * 0.5,
            h.y + 0.4,
            h.bz + h.nz * from + sz * 0.5,
            true,
          );
          balls.push(b);
          launch(b, -h.nx * speed, 0.5, -h.nz * speed, null);
          let behind = false;
          // (till just after it gets there: a rebound off a far wall that comes
          // back over the board later is another story)
          for (let i = 0; i < (from / speed + 0.15) / dt; i++) {
            stepBalls(dt, b.x, b.z);
            // (behind the board itself, at its height: not rolling under it later,
            // or somewhere far off after a bounce)
            const across = (b.x - h.bx) * sx + (b.z - h.bz) * sz;
            if (
              front(b, h) < 0 &&
              front(b, h) > -20 &&
              Math.abs(across) < 3 &&
              b.y > h.y - 0.3
            )
              behind = true;
          }
          balls.splice(balls.indexOf(b), 1);
          expect(behind).toBe(false);
        }
    });
  }

  it("still lets a ball pass by beside it", () => {
    const h = HOOPS[0];
    const sx = -h.nz;
    const sz = h.nx;
    // well wide of the board, it carries on past its plane
    const b = makeBall(
      "basket",
      h.bx + h.nx * 3 + sx * 2.5,
      h.y + 0.4,
      h.bz + h.nz * 3 + sz * 2.5,
      true,
    );
    balls.push(b);
    launch(b, -h.nx * 30, 0.5, -h.nz * 30, null);
    for (let i = 0; i < 20; i++) stepBalls(1 / 60, b.x, b.z);
    balls.splice(balls.indexOf(b), 1);
    expect(front(b, h)).toBeLessThan(0);
  });
});
