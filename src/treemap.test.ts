import { describe, expect, test } from "vitest";
import { heatLayout, squarify, weights } from "./treemap";

describe("treemap", () => {
  test("areas follow the values and fill the box", () => {
    const r = squarify(
      [
        { id: "a", v: 6 },
        { id: "b", v: 6 },
        { id: "c", v: 4 },
        { id: "d", v: 3 },
        { id: "e", v: 2 },
        { id: "f", v: 2 },
        { id: "g", v: 1 },
      ],
      600,
      400,
    );
    expect(r).toHaveLength(7);
    const area = (id: string) => r.find((x) => x.id === id)!;
    const total = r.reduce((s, x) => s + x.w * x.h, 0);
    expect(total).toBeCloseTo(600 * 400);
    expect(area("a").w * area("a").h).toBeCloseTo(6 * area("g").w * area("g").h);
    for (const x of r) {
      expect(x.x).toBeGreaterThanOrEqual(-1e-9);
      expect(x.y).toBeGreaterThanOrEqual(-1e-9);
      expect(x.x + x.w).toBeLessThanOrEqual(600 + 1e-6);
      expect(x.y + x.h).toBeLessThanOrEqual(400 + 1e-6);
    }
  });

  test("the biggest comes first, top left", () => {
    const r = squarify(
      [
        { id: "small", v: 1 },
        { id: "big", v: 10 },
      ],
      100,
      100,
    );
    expect(r[0]).toMatchObject({ id: "big", x: 0, y: 0 });
  });

  test("nothing to draw", () => {
    expect(squarify([], 100, 100)).toEqual([]);
    expect(squarify([{ id: "a", v: 0 }], 100, 100)).toEqual([]);
  });

  test("unknown values take the median, tiny ones a floor", () => {
    const w = weights([100, 10, null, 0.0001]);
    expect(w[2]).toEqual({ v: 10, guessed: true });
    expect(w[3].guessed).toBe(false);
    expect(w[3].v).toBeGreaterThan(0.5);
  });
});

describe("heatmap layout", () => {
  const items = [
    { id: "gold", group: "Metales", value: 26e12 },
    { id: "aapl", group: "Acciones", value: 5e12 },
    { id: "msft", group: "Acciones", value: 3e12 },
    { id: "btc", group: "Cripto", value: 850e9 },
    { id: "eth", group: "Cripto", value: 158e9 },
    { id: "ltc", group: "Cripto", value: 2.45e9 },
  ];
  const area = (r: { w: number; h: number }) => r.w * r.h;

  test("grouped and soft: small coins stay visible, bigger is still bigger", () => {
    const { tiles, groups } = heatLayout(items, 600, 300, { grouped: true, soft: true });
    expect(groups.map((g) => g.name).sort()).toEqual(["Acciones", "Cripto", "Metales"]);
    const t = (id: string) => tiles.find((x) => x.id === id)!;
    expect(area(t("btc"))).toBeGreaterThan(area(t("eth")));
    expect(area(t("eth"))).toBeGreaterThan(area(t("ltc")));
    expect(area(t("ltc"))).toBeGreaterThan(40 * 40);
    // The crypto block has as much room as its three symbols ask for: half the panel.
    const crypto = groups.find((g) => g.name === "Cripto")!;
    expect(area(crypto) / (600 * 300)).toBeCloseTo(0.5);
  });

  test("exact and ungrouped: plain proportion", () => {
    const { tiles, groups } = heatLayout(items, 600, 300, { grouped: false, soft: false });
    expect(groups).toEqual([]);
    const t = (id: string) => tiles.find((x) => x.id === id)!;
    expect(area(t("gold")) / area(t("aapl"))).toBeCloseTo(26 / 5, 1);
  });
});
