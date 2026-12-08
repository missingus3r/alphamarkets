import { describe, expect, test } from "vitest";
import { bottom, clamp, collides, findSpot, settle } from "./layout";

const b = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h });

describe("layout", () => {
  test("collision needs real overlap", () => {
    expect(collides(b("a", 0, 0, 2, 2), b("b", 2, 0, 2, 2))).toBe(false);
    expect(collides(b("a", 0, 0, 2, 2), b("b", 1, 1, 2, 2))).toBe(true);
    expect(collides(b("a", 0, 0, 2, 2), b("a", 0, 0, 2, 2))).toBe(false);
  });

  test("clamp keeps boxes inside the columns", () => {
    expect(clamp(b("a", 11, -3, 4, 1))).toEqual(b("a", 8, 0, 4, 2));
    expect(clamp(b("a", 0, 0, 20, 3))).toEqual(b("a", 0, 0, 12, 3));
  });

  test("the dragged box keeps its spot and pushes the others down", () => {
    const out = settle([b("a", 0, 0, 6, 4), b("b", 0, 4, 6, 4)], "b", false);
    // b stays where it was dropped; a did not overlap so it stays too.
    expect(out).toEqual([b("a", 0, 0, 6, 4), b("b", 0, 4, 6, 4)]);
    const moved = settle([b("a", 0, 0, 6, 4), b("b", 0, 1, 6, 4)], "b", false);
    expect(moved[1]).toEqual(b("b", 0, 1, 6, 4));
    expect(moved[0]).toEqual(b("a", 0, 5, 6, 4));
  });

  test("compact lifts boxes into holes, keeping their order", () => {
    const out = settle([b("a", 0, 5, 6, 2), b("b", 6, 9, 6, 2), b("c", 0, 20, 6, 2)], null, true);
    expect(out.map((x) => [x.id, x.y])).toEqual([
      ["a", 0],
      ["b", 0],
      ["c", 2],
    ]);
  });

  test("no overlaps after settling a crowded drop", () => {
    const boxes = [b("a", 0, 0, 4, 3), b("b", 4, 0, 4, 3), b("c", 8, 0, 4, 3), b("d", 2, 1, 8, 2)];
    const out = settle(boxes, "d", true);
    for (const p of out) for (const q of out) expect(collides(p, q)).toBe(false);
    expect(out[3]).toEqual(b("d", 2, 1, 8, 2));
  });

  test("findSpot takes the first hole", () => {
    expect(findSpot([b("a", 0, 0, 6, 4)], 6, 3)).toEqual({ x: 6, y: 0 });
    expect(findSpot([b("a", 0, 0, 12, 4)], 6, 3)).toEqual({ x: 0, y: 4 });
    expect(bottom([b("a", 0, 0, 12, 4), b("b", 0, 4, 3, 5)])).toBe(9);
  });
});
