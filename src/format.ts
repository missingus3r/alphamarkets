/** Numbers the way the panel shows them (es-UY: dot for thousands, comma for decimals). */

const nf = (d: number) => new Intl.NumberFormat("es-UY", { minimumFractionDigits: d, maximumFractionDigits: d });
const cache = new Map<number, Intl.NumberFormat>();
const fmt = (d: number) => {
  let f = cache.get(d);
  if (!f) cache.set(d, (f = nf(d)));
  return f;
};

/** Decimals that keep ~5 significant digits: 98.123,45 · 3,4567 · 0,000012. */
export function decimalsFor(v: number): number {
  const a = Math.abs(v);
  if (a >= 1000) return 2;
  if (a >= 1) return a >= 100 ? 2 : 3;
  if (a === 0) return 2;
  return Math.min(8, Math.max(4, -Math.floor(Math.log10(a)) + 3));
}

export function price(v: number | null | undefined, d?: number): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return fmt(d ?? decimalsFor(v)).format(v);
}

export function pct(v: number | null | undefined, sign = true): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${sign && v > 0 ? "+" : ""}${fmt(2).format(v)} %`;
}

export function signed(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v > 0 ? "+" : ""}${price(v)}`;
}

/** 1,2 k · 34,5 M · 1,02 B */
export function compact(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a >= 1e12) return `${fmt(2).format(v / 1e12)} T`;
  if (a >= 1e9) return `${fmt(2).format(v / 1e9)} B`;
  if (a >= 1e6) return `${fmt(1).format(v / 1e6)} M`;
  if (a >= 1e3) return `${fmt(1).format(v / 1e3)} k`;
  return fmt(0).format(v);
}

export function dir(v: number | null | undefined): "up" | "down" | "flat" {
  if (v == null || v === 0 || !Number.isFinite(v)) return "flat";
  return v > 0 ? "up" : "down";
}

/** "hace 3 s", "hace 5 min", "hace 2 h", or a date. */
export function ago(ms: number, now = Date.now()): string {
  if (!ms) return "nunca";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `hace ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `hace ${h} h`;
  return new Date(ms).toLocaleDateString("es-UY");
}

export function clock(d: Date | number): string {
  return new Date(d).toLocaleTimeString("es-UY", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export function dayTime(d: Date | number): string {
  return new Date(d).toLocaleString("es-UY", { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export const MARKET_LABEL: Record<string, string> = {
  open: "Mercado abierto",
  pre: "Pre-apertura",
  post: "Post-cierre",
  night: "Sesión nocturna",
  closed: "Mercado cerrado",
  "24h": "Opera 24 h",
};
