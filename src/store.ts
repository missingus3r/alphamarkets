/**
 * Window state: the persisted document (widgets, settings, alerts), the live quotes, and the caches that hang
 * off them (sparklines, daily closes for the signals, UYU rates).
 */
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { batch, createEffect, createRoot, createSignal, on } from "solid-js";
import { createStore, unwrap } from "solid-js/store";
import { fires, KIND_LABEL } from "./alertRules";
import { api, type FxData } from "./api";
import { defaultState, mergeState, uid } from "./defaults";
import * as f from "./format";
import type { Alert, AppState, FeedStatus, Quote, SortBy, Widget } from "./model";
import { isStale } from "./schedule";
import { DEFAULTS, label } from "./symbols";

export const [state, setState] = createStore<AppState>(defaultState());
export const [ready, setReady] = createSignal(false);
export const [page, setPage] = createSignal<"panel" | "settings">("panel");
export const [quotes, setQuotes] = createStore<Record<string, Quote>>({});
export const [feeds, setFeeds] = createSignal<FeedStatus[]>([]);
/** The symbol last clicked in any list: linked charts follow it. */
export const [selected, setSelected] = createSignal<string | null>(null);
/** The alerts window: open (optionally with a symbol already picked) or closed. */
export const [alertModal, setAlertModal] = createSignal<{ symbol?: string } | null>(null);
/** The calculator window. */
export const [calcOpen, setCalcOpen] = createSignal(false);
/** Clock for "hace N s" labels, once a second. */
export const [now, setNow] = createSignal(Date.now());

// ── Toasts ─────────────────────────────────────────────────────────────────────────────────────────────

export interface Toast {
  id: string;
  text: string;
  kind: "info" | "up" | "down" | "error";
}
export const [toasts, setToasts] = createSignal<Toast[]>([]);
export function toast(text: string, kind: Toast["kind"] = "info", ms = 5000) {
  const t = { id: uid(), text, kind };
  setToasts((l) => [...l, t].slice(-4));
  setTimeout(() => setToasts((l) => l.filter((x) => x !== t)), ms);
}

// ── Widgets ────────────────────────────────────────────────────────────────────────────────────────────

export function updateWidget(id: string, patch: Partial<Widget>) {
  setState("widgets", (w) => w.id === id, (w) => ({ ...w, ...patch, config: { ...w.config, ...(patch.config ?? {}) } }));
}

export function removeWidget(id: string) {
  setState("widgets", (l) => l.filter((w) => w.id !== id));
}

/** Every symbol something on screen (or an alert) needs. */
export function watchedIds(): string[] {
  const set = new Set<string>();
  for (const w of state.widgets) {
    for (const id of w.config.ids ?? []) set.add(id);
    if (w.config.id) set.add(w.config.id);
    if (w.type === "fx" && w.config.live) set.add("yf:UYU=X");
    if (w.type === "chart" && w.config.linked && selected()) set.add(selected()!);
  }
  for (const a of state.alerts) if (a.active) set.add(a.symbol);
  // The calculator prices metals and the main coins even when no widget shows them.
  if (calcOpen()) for (const id of [...DEFAULTS.metals.slice(0, 5), ...DEFAULTS.crypto.slice(0, 4)]) set.add(id);
  return [...set].sort();
}

// ── Sparklines and daily closes ───────────────────────────────────────────────────────────────────────

export const [sparks, setSparks] = createStore<Record<string, { at: number; points: number[] }>>({});
export const [daily, setDaily] = createStore<Record<string, { at: number; closes: number[] }>>({});

const queue: (() => Promise<void>)[] = [];
let busy = 0;
function enqueue(job: () => Promise<void>) {
  queue.push(job);
  pump();
}
function pump() {
  while (busy < 3 && queue.length) {
    const job = queue.shift()!;
    busy++;
    job().finally(() => {
      busy--;
      pump();
    });
  }
}

const pending = new Set<string>();
const SPARK_TTL = 5 * 60_000;
const DAILY_TTL = 60 * 60_000;

export function needSpark(id: string) {
  const key = `s:${id}`;
  const s = sparks[id];
  if (pending.has(key) || (s && Date.now() - s.at < SPARK_TTL)) return;
  pending.add(key);
  enqueue(async () => {
    try {
      const c = await api.history(id, "1d");
      setSparks(id, { at: Date.now(), points: c.map((x) => x.c) });
    } catch {
      setSparks(id, { at: Date.now(), points: [] });
    } finally {
      pending.delete(key);
    }
  });
}

export function needDaily(id: string) {
  const key = `d:${id}`;
  const d = daily[id];
  if (pending.has(key) || (d && Date.now() - d.at < DAILY_TTL)) return;
  pending.add(key);
  enqueue(async () => {
    try {
      const c = await api.history(id, "6mo");
      setDaily(id, { at: Date.now(), closes: c.map((x) => x.c) });
    } catch {
      setDaily(id, { at: Date.now(), closes: [] });
    } finally {
      pending.delete(key);
    }
  });
}

/** All-time high (highest high of the whole history) per symbol, refreshed every 6 h. */
export const [aths, setAths] = createStore<Record<string, { at: number; high: number | null; when: number | null }>>({});
export function needAth(id: string) {
  const key = `a:${id}`;
  const a = aths[id];
  if (pending.has(key) || (a && Date.now() - a.at < 6 * 3600_000)) return;
  pending.add(key);
  enqueue(async () => {
    try {
      const c = await api.history(id, "max");
      let best: { h: number; t: number } | null = null;
      for (const x of c) if (!best || x.h > best.h) best = { h: x.h, t: x.t };
      setAths(id, { at: Date.now(), high: best?.h ?? null, when: best ? best.t * 1000 : null });
    } catch {
      setAths(id, { at: Date.now(), high: null, when: null });
    } finally {
      pending.delete(key);
    }
  });
}

/** The all-time high including today's live price. */
export function athOf(id: string): { high: number; when: number | null; live: boolean } | null {
  const a = aths[id];
  const q = quotes[id];
  const hist = a?.high ?? null;
  const day = Math.max(q?.dayHigh ?? -Infinity, q?.price ?? -Infinity);
  if (hist == null && !Number.isFinite(day)) return null;
  if (hist == null || day > hist) return Number.isFinite(day) ? { high: day, when: Date.now(), live: true } : null;
  return { high: hist, when: a?.when ?? null, live: false };
}

/** Market value per symbol (heatmap sizes), refreshed every 6 h; ids without one stay null. */
export const [caps, setCaps] = createStore<Record<string, { at: number; v: number | null }>>({});
let capsTimer: number | undefined;
const capsWanted = new Set<string>();
export function needCaps(ids: string[]) {
  for (const id of ids) {
    const c = caps[id];
    if (!c || Date.now() - c.at > 6 * 3600_000) capsWanted.add(id);
  }
  if (!capsWanted.size || capsTimer) return;
  capsTimer = window.setTimeout(async () => {
    const list = [...capsWanted];
    capsWanted.clear();
    try {
      const got = await api.marketCaps(list);
      for (const id of list) setCaps(id, { at: Date.now(), v: got[id] ?? null });
    } catch {
      // Try again in 10 min, not on every repaint.
      for (const id of list) setCaps(id, { at: Date.now() - 6 * 3600_000 + 600_000, v: caps[id]?.v ?? null });
    } finally {
      capsTimer = undefined;
    }
  }, 300);
}

/**
 * Gold has no market cap of its own: the World Gold Council counts about 216.265 t mined in all history
 * (end of 2024), so its value is that times the ounce price. Marked as an estimate where it shows.
 */
const GOLD_OZ_ABOVE_GROUND = 216_265 * 32_150.7466;
export const GOLD_ESTIMATE_ID = "yf:GC=F";

/** What the whole thing is worth (market cap, ETF assets, or the gold estimate); null if unknown. */
export function marketValue(id: string): number | null {
  if (id === GOLD_ESTIMATE_ID) {
    const p = quotes[id]?.price;
    return p == null ? null : p * GOLD_OZ_ABOVE_GROUND;
  }
  return caps[id]?.v ?? null;
}

export const SORT_LABEL: Record<SortBy, string> = {
  manual: "Como los agregué",
  cap: "Lo que vale, de mayor a menor",
  price: "Precio, de mayor a menor",
  up: "Lo que más subió hoy",
  down: "Lo que más bajó hoy",
};

/** The ids in the order to show; unknown values go last, keeping their added order. */
export function sortIds(ids: string[], by: SortBy | undefined): string[] {
  if (!by || by === "manual") return ids;
  if (by === "cap") needCaps(ids);
  const key = (id: string): number | null => {
    const q = quotes[id];
    if (by === "cap") return marketValue(id);
    if (by === "price") return q?.price ?? null;
    if (by === "up") return q?.changePct ?? null;
    return q?.changePct == null ? null : -q.changePct;
  };
  return ids
    .map((id, i) => ({ id, i, k: key(id) }))
    .sort((a, b) => (a.k == null ? (b.k == null ? a.i - b.i : 1) : b.k == null ? -1 : b.k - a.k || a.i - b.i))
    .map((x) => x.id);
}

// ── UYU rates ──────────────────────────────────────────────────────────────────────────────────────────

export const [fx, setFx] = createSignal<FxData | null>(null);
export const [fxLoading, setFxLoading] = createSignal(false);

export async function refreshFx() {
  if (fxLoading()) return;
  setFxLoading(true);
  try {
    setFx(await api.fx());
  } catch (e) {
    toast(`No se pudieron traer las monedas: ${e}`, "error");
  } finally {
    setFxLoading(false);
  }
}

/** UYU per USD for converting metal prices, from the source picked in settings. */
export function uyuPerUsd(): number | null {
  const d = fx();
  if (!d) return null;
  if (state.settings.fx.uyuRate === "mid") return d.erapi?.USD ?? null;
  return d.dolarapi?.USD?.venta ?? d.erapi?.USD ?? null;
}

// ── Alerts ─────────────────────────────────────────────────────────────────────────────────────────────

let audio: AudioContext | null = null;
function beep(up: boolean) {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    for (const [i, hz] of (up ? [660, 880] : [660, 440]).entries()) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, t + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.18, t + i * 0.16 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.16 + 0.15);
      o.connect(g).connect(audio.destination);
      o.start(t + i * 0.16);
      o.stop(t + i * 0.16 + 0.16);
    }
  } catch {
    /* no audio device */
  }
}

async function notify(title: string, body: string) {
  try {
    let ok = await isPermissionGranted();
    if (!ok) ok = (await requestPermission()) === "granted";
    if (ok) sendNotification({ title, body });
  } catch {
    /* notifications unavailable */
  }
}

export function alertText(a: Alert): string {
  const v = a.kind === "above" || a.kind === "below" ? f.price(a.value) : `${f.price(Math.abs(a.value), 2)} %`;
  return `${label(a.symbol)} · ${KIND_LABEL[a.kind].toLowerCase()} ${v}`;
}

function checkAlerts(changed: Quote[]) {
  const ids = new Set(changed.map((q) => q.id));
  state.alerts.forEach((a, i) => {
    if (!a.active || !ids.has(a.symbol)) return;
    const q = quotes[a.symbol];
    if (!fires(a, q)) return;
    setState("alerts", i, { active: false, triggeredAt: Date.now(), triggeredPrice: q.price });
    const up = a.kind === "above" || a.kind === "upPct";
    const text = `${label(a.symbol)} ${up ? "llegó a" : "bajó a"} ${f.price(q.price)} (${f.pct(q.changePct)} hoy)`;
    toast(text, up ? "up" : "down", 12000);
    if (state.settings.alerts.sound) beep(up);
    if (state.settings.alerts.notify) notify(`Alerta: ${alertText(a)}`, text + (a.note ? `\n${a.note}` : ""));
  });
}

export function addAlert(a: Omit<Alert, "id" | "createdAt" | "triggeredAt" | "triggeredPrice" | "active">) {
  setState("alerts", (l) => [...l, { ...a, id: uid(), createdAt: Date.now(), triggeredAt: null, triggeredPrice: null, active: true }]);
}

// ── Startup ────────────────────────────────────────────────────────────────────────────────────────────

export async function start() {
  try {
    const raw = await api.loadState();
    setState(mergeState(raw ? JSON.parse(raw) : null));
  } catch (e) {
    toast(`No se pudo leer el estado guardado; arranco con el panel de fábrica. (${e})`, "error", 10000);
  }
  const first = await api.quotes().catch(() => [] as Quote[]);
  batch(() => first.forEach((q) => setQuotes(q.id, q)));
  await api.onQuotes((list) => {
    batch(() => list.forEach((q) => setQuotes(q.id, q)));
    checkAlerts(list);
  });
  await api.onFeedStatus(setFeeds);
  api.feedStatus().then(setFeeds).catch(() => {});
  setReady(true);

  createRoot(() => {
    // Saves half a second after the last change.
    let timer: number | undefined;
    createEffect(
      on(
        () => JSON.stringify(state),
        (json) => {
          clearTimeout(timer);
          timer = window.setTimeout(() => api.saveState(json).catch((e) => toast(`No se pudo guardar: ${e}`, "error")), 500);
        },
        { defer: true },
      ),
    );

    // The feeds follow the symbols on screen and the source settings.
    let cfgTimer: number | undefined;
    let known = new Set<string>();
    createEffect(() => {
      const ids = watchedIds();
      const s = state.settings.sources;
      const cfg = { ids, finnhubKey: s.finnhubKey, stockStream: s.stockStream, pollSecs: s.pollSecs, binance: s.binance, yahoo: s.yahoo };
      clearTimeout(cfgTimer);
      cfgTimer = window.setTimeout(() => {
        api.configure(cfg).catch((e) => toast(`Error al conectar las fuentes: ${e}`, "error"));
        const fresh = ids.filter((id) => !known.has(id) && id.startsWith("bn:"));
        if (fresh.length) api.snapshot(fresh).catch(() => {});
        known = new Set(ids);
      }, 250);
    });
  });

  // UYU rates: on open, then whenever an opening (settings → fx.openTime) passed since the last fetch.
  refreshFx();
  setInterval(() => {
    setNow(Date.now());
  }, 1000);
  setInterval(() => {
    const d = fx();
    const failed = d && (d.dolarapi == null || d.erapi == null) && Date.now() - d.fetchedAt > 10 * 60_000;
    if (!fxLoading() && (failed || isStale(d?.fetchedAt ?? null, new Date(), state.settings.fx.openTime))) refreshFx();
  }, 60_000);
}

/** The persisted document, for export. */
export function exportState(): string {
  return JSON.stringify(unwrap(state), null, 2);
}
