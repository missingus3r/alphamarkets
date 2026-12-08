/**
 * The calculator: money (currencies, crypto, stocks and metals by weight, all through their value in dollars) and
 * plain weight (troy ounce, gram, …).
 */
import { GRAMS_PER_UNIT } from "./symbols";

export const WEIGHTS: { id: string; label: string; g: number }[] = [
  { id: "ozt", label: "Onza troy", g: 31.1034768 },
  { id: "g", label: "Gramo", g: 1 },
  { id: "kg", label: "Kilo", g: 1000 },
  { id: "lb", label: "Libra", g: 453.59237 },
  { id: "oz", label: "Onza común", g: 28.349523125 },
];

export function convertWeight(v: number, from: string, to: string): number | null {
  const a = WEIGHTS.find((w) => w.id === from);
  const b = WEIGHTS.find((w) => w.id === to);
  return a && b ? (v * a.g) / b.g : null;
}

export interface MoneyUnit {
  id: string;
  label: string;
  group: "Monedas" | "Metales" | "Cripto y acciones";
  /** Dollars per one unit; null while its price is unknown. */
  usd: number | null;
}

export interface MoneyContext {
  /** UYU per unit of each currency (ER-API), for EUR, BRL, ARS against USD. */
  mid: Record<string, number> | null;
  /** UYU per USD (the rate picked in settings). */
  uyuPerUsd: number | null;
  ids: string[];
  price: (id: string) => number | null;
  currency: (id: string) => string | null;
  label: (id: string) => string;
}

const CURRENCIES: [string, string][] = [
  ["USD", "Dólar"],
  ["UYU", "Peso uruguayo"],
  ["EUR", "Euro"],
  ["BRL", "Real"],
  ["ARS", "Peso argentino"],
];

export function moneyUnits(ctx: MoneyContext): MoneyUnit[] {
  const out: MoneyUnit[] = [];
  for (const [code, name] of CURRENCIES) {
    let usd: number | null = null;
    if (code === "USD") usd = 1;
    else if (code === "UYU") usd = ctx.uyuPerUsd ? 1 / ctx.uyuPerUsd : null;
    else if (ctx.mid?.[code] && ctx.mid.USD) usd = ctx.mid[code] / ctx.mid.USD;
    out.push({ id: `cur:${code}`, label: `${name} (${code})`, group: "Monedas", usd });
  }
  for (const id of ctx.ids) {
    const p = ctx.price(id);
    const cur = ctx.currency(id);
    const usd = p != null && (cur == null || cur === "USD") ? p : null;
    const grams = GRAMS_PER_UNIT[id];
    if (grams) {
      const perGram = usd == null ? null : usd / grams;
      const name = ctx.label(id);
      const weights = id === "yf:HG=F" ? ["lb", "kg", "g"] : ["ozt", "g", "kg"];
      for (const w of weights) {
        const g = WEIGHTS.find((x) => x.id === w)!.g;
        out.push({ id: `m:${id}:${w}`, label: `${name} · ${WEIGHTS.find((x) => x.id === w)!.label.toLowerCase()}`, group: "Metales", usd: perGram == null ? null : perGram * g });
      }
    } else {
      out.push({ id: `s:${id}`, label: ctx.label(id), group: "Cripto y acciones", usd });
    }
  }
  return out;
}

export function convertMoney(amount: number, from: MoneyUnit | undefined, to: MoneyUnit | undefined): number | null {
  if (!from || !to || from.usd == null || to.usd == null || to.usd === 0) return null;
  return (amount * from.usd) / to.usd;
}

/** "1.234,5" or "1234.5" → 1234.5 (es-UY: dot thousands, comma decimals; a lone dot is a decimal point). */
export function parseAmount(s: string): number | null {
  let t = s.trim().replace(/\s/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, "");
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}
