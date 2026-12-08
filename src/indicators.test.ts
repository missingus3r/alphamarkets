import { describe, expect, test } from "vitest";
import { rsi, signal, sma } from "./indicators";

describe("indicators", () => {
  test("sma", () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
  });

  test("rsi of a steady rise is 100, of a steady fall 0", () => {
    const up = Array.from({ length: 30 }, (_, i) => i + 1);
    expect(rsi(up).at(-1)).toBe(100);
    expect(rsi(up.slice().reverse()).at(-1)).toBe(0);
    expect(rsi(up)[13]).toBeNull();
  });

  test("rsi matches a known value", () => {
    // Classic Wilder example (Cutler's sheet values), first RSI ≈ 70.53.
    const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
    expect(rsi(closes)[14]).toBeCloseTo(70.46, 0);
  });

  test("signal uses the live price as today's close", () => {
    const closes = Array.from({ length: 60 }, () => 100);
    const s = signal(closes, 90);
    expect(s.trend).toBe("down");
    expect(s.zone).toBe("low");
    expect(signal([], null)).toEqual({ rsi: null, sma50: null, zone: null, trend: null });
  });
});
