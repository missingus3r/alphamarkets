import { describe, expect, test } from "vitest";
import { isStale, lastOpening, nextOpening, parseTime } from "./schedule";

// 2026-12-04 is a Friday, 2026-12-05 a Saturday, 2026-12-07 a Monday.
const at = (s: string) => new Date(s);

describe("fx schedule", () => {
  test("parse", () => {
    expect(parseTime("9:30")).toEqual({ h: 9, m: 30 });
    expect(parseTime("bad")).toEqual({ h: 10, m: 0 });
  });

  test("next opening skips the weekend", () => {
    expect(nextOpening(at("2026-12-04T09:00:00"), "10:00")).toEqual(at("2026-12-04T10:00:00"));
    expect(nextOpening(at("2026-12-04T10:00:00"), "10:00")).toEqual(at("2026-12-07T10:00:00"));
    expect(nextOpening(at("2026-12-05T12:00:00"), "10:00")).toEqual(at("2026-12-07T10:00:00"));
  });

  test("last opening looks back past the weekend", () => {
    expect(lastOpening(at("2026-12-05T12:00:00"), "10:00")).toEqual(at("2026-12-04T10:00:00"));
    expect(lastOpening(at("2026-12-07T09:59:00"), "10:00")).toEqual(at("2026-12-04T10:00:00"));
  });

  test("stale after an opening", () => {
    expect(isStale(null, at("2026-12-05T12:00:00"), "10:00")).toBe(true);
    expect(isStale(at("2026-12-04T10:05:00").getTime(), at("2026-12-06T12:00:00"), "10:00")).toBe(false);
    expect(isStale(at("2026-12-04T10:05:00").getTime(), at("2026-12-07T10:01:00"), "10:00")).toBe(true);
  });
});
