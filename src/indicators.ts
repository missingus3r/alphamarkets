/** Technical indicators over closing prices (oldest first). */

/** Simple moving average; `null` until `n` values exist. */
export function sma(values: number[], n: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    out.push(i >= n - 1 ? sum / n : null);
  }
  return out;
}

/** Wilder's RSI; `null` until `n` changes exist. */
export function rsi(values: number[], n = 14): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  if (values.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  const value = () => (loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss));
  out[n] = value();
  for (let i = n + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = value();
  }
  return out;
}

export interface Signal {
  rsi: number | null;
  sma50: number | null;
  /** "low": RSI ≤ 30 (oversold) · "high": RSI ≥ 70 (overbought) · "mid" otherwise. */
  zone: "low" | "mid" | "high" | null;
  /** Price above or below its 50-day average. */
  trend: "up" | "down" | null;
}

/** Daily RSI(14) and SMA(50) with today's live price as the last close. */
export function signal(dailyCloses: number[], live: number | null): Signal {
  const closes = dailyCloses.slice();
  if (live != null && closes.length) closes[closes.length - 1] = live;
  const r = rsi(closes).at(-1) ?? null;
  const s = sma(closes, 50).at(-1) ?? null;
  const last = closes.at(-1) ?? null;
  return {
    rsi: r,
    sma50: s,
    zone: r == null ? null : r <= 30 ? "low" : r >= 70 ? "high" : "mid",
    trend: s == null || last == null ? null : last >= s ? "up" : "down",
  };
}
