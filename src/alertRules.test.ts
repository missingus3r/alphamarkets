import { describe, expect, test } from "vitest";
import { distancePct, fires, kindFor } from "./alertRules";
import type { Alert, Quote } from "./model";

const q = (price: number, changePct: number | null = null) => ({ id: "x", price, changePct }) as Quote;
const a = (kind: Alert["kind"], value: number, active = true) =>
  ({ id: "a", symbol: "x", kind, value, active, createdAt: 0, triggeredAt: null, triggeredPrice: null, note: "" }) as Alert;

describe("alerts", () => {
  test("price targets", () => {
    expect(fires(a("above", 100), q(100))).toBe(true);
    expect(fires(a("above", 100), q(99.9))).toBe(false);
    expect(fires(a("below", 100), q(99))).toBe(true);
    expect(fires(a("below", 100, false), q(99))).toBe(false);
    expect(fires(a("below", 100), undefined)).toBe(false);
  });

  test("daily moves", () => {
    expect(fires(a("upPct", 3), q(1, 3.2))).toBe(true);
    expect(fires(a("downPct", 3), q(1, -3))).toBe(true);
    expect(fires(a("downPct", -3), q(1, -3.5))).toBe(true);
    expect(fires(a("downPct", 3), q(1, -2))).toBe(false);
    expect(fires(a("upPct", 3), q(1, null))).toBe(false);
  });

  test("kind follows the side of the target", () => {
    expect(kindFor(90, 100)).toBe("below");
    expect(kindFor(110, 100)).toBe("above");
  });

  test("distance to the target", () => {
    expect(distancePct(a("above", 110), q(100))).toBeCloseTo(10);
    expect(distancePct(a("below", 90), q(100))).toBeCloseTo(10);
    expect(distancePct(a("downPct", 3), q(1, -1))).toBeCloseTo(2);
  });
});
