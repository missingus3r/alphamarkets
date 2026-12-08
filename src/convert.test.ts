import { describe, expect, test } from "vitest";
import { convertMoney, convertWeight, moneyUnits, parseAmount } from "./convert";

const ctx = {
  mid: { USD: 40, EUR: 44, BRL: 8, ARS: 0.04 },
  uyuPerUsd: 42,
  ids: ["bn:BTCUSDT", "yf:GC=F", "yf:HG=F", "yf:AAPL"],
  price: (id: string) => ({ "bn:BTCUSDT": 40000, "yf:GC=F": 3110.34768, "yf:HG=F": 4.5359237 })[id] ?? null,
  currency: () => "USD",
  label: (id: string) => id,
};

describe("calculator", () => {
  test("weights", () => {
    expect(convertWeight(1, "ozt", "g")).toBeCloseTo(31.1034768);
    expect(convertWeight(1000, "g", "kg")).toBe(1);
    expect(convertWeight(1, "x", "g")).toBeNull();
  });

  test("currencies go through the dollar", () => {
    const u = moneyUnits(ctx);
    const by = (id: string) => u.find((x) => x.id === id);
    expect(convertMoney(1, by("cur:USD"), by("cur:UYU"))).toBeCloseTo(42);
    expect(convertMoney(1, by("cur:EUR"), by("cur:USD"))).toBeCloseTo(1.1);
    expect(convertMoney(1000, by("cur:USD"), by("s:bn:BTCUSDT"))).toBeCloseTo(0.025);
  });

  test("metals by weight", () => {
    const u = moneyUnits(ctx);
    const by = (id: string) => u.find((x) => x.id === id);
    expect(by("m:yf:GC=F:g")!.usd).toBeCloseTo(100);
    expect(by("m:yf:GC=F:kg")!.usd).toBeCloseTo(100000);
    expect(by("m:yf:HG=F:kg")!.usd).toBeCloseTo(10);
    // Gold grams in pesos: 1 g = 100 USD = 4200 UYU.
    expect(convertMoney(1, by("m:yf:GC=F:g"), by("cur:UYU"))).toBeCloseTo(4200);
  });

  test("unknown prices give no result", () => {
    const u = moneyUnits({ ...ctx, uyuPerUsd: null });
    expect(convertMoney(1, u.find((x) => x.id === "cur:USD"), u.find((x) => x.id === "cur:UYU"))).toBeNull();
    expect(u.find((x) => x.id === "s:yf:AAPL")!.usd).toBeNull();
  });

  test("amounts in both notations", () => {
    expect(parseAmount("1.234,5")).toBe(1234.5);
    expect(parseAmount("1234.5")).toBe(1234.5);
    expect(parseAmount("1.000.000")).toBe(1000000);
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });
});
