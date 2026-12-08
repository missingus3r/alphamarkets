import type { Alert, AlertKind, Quote } from "./model";

export const KIND_LABEL: Record<AlertKind, string> = {
  above: "Sube a",
  below: "Baja a",
  upPct: "Sube en el día",
  downPct: "Baja en el día",
};

/** Whether an active alert fires with this quote. */
export function fires(a: Alert, q: Quote | undefined): boolean {
  if (!a.active || !q || q.price == null) return false;
  switch (a.kind) {
    case "above":
      return q.price >= a.value;
    case "below":
      return q.price <= a.value;
    case "upPct":
      return q.changePct != null && q.changePct >= a.value;
    case "downPct":
      return q.changePct != null && q.changePct <= -Math.abs(a.value);
  }
}

/** The kind that makes sense for a target price, given where the price is now. */
export function kindFor(target: number, price: number | null): AlertKind {
  return price != null && target < price ? "below" : "above";
}

/** How far the price is from the target, in % of the price (positive: still to go). */
export function distancePct(a: Alert, q: Quote | undefined): number | null {
  if (!q || q.price == null || q.price === 0) return null;
  if (a.kind === "above") return ((a.value - q.price) / q.price) * 100;
  if (a.kind === "below") return ((q.price - a.value) / q.price) * 100;
  if (q.changePct == null) return null;
  return a.kind === "upPct" ? a.value - q.changePct : q.changePct + Math.abs(a.value);
}
