/**
 * Window state: the persisted document (widgets, settings, alerts), the live quotes, and the caches that hang
 * off them (sparklines, daily closes for the signals, UYU rates).
 */
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { createEffect, createRoot, createSignal, createStore, flush, reconcile, snapshot } from "solid-js";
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

/** Changes a widget in place (same object, so its view is not rebuilt); `config` merges key by key. */
export function updateWidget(id: string, patch: Partial<Widget>) {
  setState((s) => {
    const w = s.widgets.find((x) => x.id === id);
    if (!w) return;
    const { config, ...rest } = patch;
    Object.assign(w, rest);
    if (config) assignInPlace(w.config, config);
  });
}

export function removeWidget(id: string) {
  setState((s) => {
    const i = s.widgets.findIndex((w) => w.id === id);
    if (i >= 0) s.widgets.splice(i, 1);
  });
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

export const [sparks, setSparks] = createStore<Record<string, { points: number[] }>>({});
export const [daily, setDaily] = createStore<Record<string, { closes: number[] }>>({});

/** Object.assign on a store draft, but arrays are rewritten in place: Solid 2 wants the same array, not a copy. */
function assignInPlace<T extends object>(target: T, patch: Partial<T>) {
  for (const [k, v] of Object.entries(patch)) {
    const cur = (target as Record<string, unknown>)[k];
    if (Array.isArray(cur) && Array.isArray(v)) {
      if (cur.length !== v.length || cur.some((x, i) => x !== v[i])) cur.splice(0, cur.length, ...v);
    } else (target as Record<string, unknown>)[k] = v;
  }
}

/** Sets an entry of a keyed store, keeping the entry object when there is one (only the fields that changed notify). */
function putEntry<T extends object>(s: Record<string, T>, id: string, v: T) {
  const cur = s[id];
  if (cur) assignInPlace(cur, v);
  else s[id] = v;
}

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

/**
 * When each cached thing was last fetched, by `<kind>:<id>`. Plain data, not a store: the `need*` helpers run from
 * effect callbacks, where a reactive read would not update anyway (and Solid warns about it).
 */
const fetchedAt = new Map<string, number>();
const pending = new Set<string>();
const SPARK_TTL = 5 * 60_000;
const DAILY_TTL = 60 * 60_000;
const ATH_TTL = 6 * 3600_000;
const CAPS_TTL = 6 * 3600_000;
const fresh = (key: string, ttl: number) => Date.now() - (fetchedAt.get(key) ?? -Infinity) < ttl;

/** Runs `job` through the queue unless `key` is fresh or already on its way. */
function fetchOnce(key: string, ttl: number, job: () => Promise<void>) {
  if (pending.has(key) || fresh(key, ttl)) return;
  pending.add(key);
  enqueue(async () => {
    try {
      await job();
    } finally {
      fetchedAt.set(key, Date.now());
      pending.delete(key);
    }
  });
}

export function needSpark(id: string) {
  fetchOnce(`s:${id}`, SPARK_TTL, async () => {
    const points = await api.history(id, "1d").then((c) => c.map((x) => x.c), () => [] as number[]);
    setSparks((s) => putEntry(s, id, { points }));
  });
}

export function needDaily(id: string) {
  fetchOnce(`d:${id}`, DAILY_TTL, async () => {
    const closes = await api.history(id, "6mo").then((c) => c.map((x) => x.c), () => [] as number[]);
    setDaily((s) => putEntry(s, id, { closes }));
  });
}

/** All-time high (highest high of the whole history) per symbol, refreshed every 6 h. */
export const [aths, setAths] = createStore<Record<string, { high: number | null; when: number | null }>>({});
export function needAth(id: string) {
  fetchOnce(`a:${id}`, ATH_TTL, async () => {
    let high: number | null = null;
    let when: number | null = null;
    try {
      const c = await api.history(id, "max");
      let best: { h: number; t: number } | null = null;
      for (const x of c) if (!best || x.h > best.h) best = { h: x.h, t: x.t };
      high = best?.h ?? null;
      when = best ? best.t * 1000 : null;
    } catch {
      /* no history: no line */
    }
    setAths((s) => putEntry(s, id, { high, when }));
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
export const [caps, setCaps] = createStore<Record<string, { v: number | null }>>({});
let capsTimer: number | undefined;
const capsWanted = new Set<string>();
export function needCaps(ids: readonly string[]) {
  for (const id of ids) if (!fresh(`c:${id}`, CAPS_TTL)) capsWanted.add(id);
  if (!capsWanted.size || capsTimer) return;
  capsTimer = window.setTimeout(async () => {
    const list = [...capsWanted];
    capsWanted.clear();
    try {
      const got = await api.marketCaps(list);
      for (const id of list) fetchedAt.set(`c:${id}`, Date.now());
      setCaps((s) => {
        for (const id of list) putEntry(s, id, { v: got[id] ?? null });
      });
    } catch {
      // Try again in 10 min, not on every repaint; what was known stays.
      for (const id of list) fetchedAt.set(`c:${id}`, Date.now() - CAPS_TTL + 600_000);
      setCaps((s) => {
        for (const id of list) if (!s[id]) s[id] = { v: null };
      });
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

// A plain flag besides the signal: a signal read right after its write still returns the old value.
let fxBusy = false;
export async function refreshFx() {
  if (fxBusy) return;
  fxBusy = true;
  setFxLoading(true);
  try {
    const d = await api.fx();
    setFx(() => d);
  } catch (e) {
    toast(`No se pudieron traer las monedas: ${e}`, "error");
  } finally {
    fxBusy = false;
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
    setState((s) => void Object.assign(s.alerts[i], { active: false, triggeredAt: Date.now(), triggeredPrice: q.price }));
    const up = a.kind === "above" || a.kind === "upPct";
    const text = `${label(a.symbol)} ${up ? "llegó a" : "bajó a"} ${f.price(q.price)} (${f.pct(q.changePct)} hoy)`;
    toast(text, up ? "up" : "down", 12000);
    if (state.settings.alerts.sound) beep(up);
    if (state.settings.alerts.notify) notify(`Alerta: ${alertText(a)}`, text + (a.note ? `\n${a.note}` : ""));
  });
}

export function addAlert(a: Omit<Alert, "id" | "createdAt" | "triggeredAt" | "triggeredPrice" | "active">) {
  setState((s) => void s.alerts.push({ ...a, id: uid(), createdAt: Date.now(), triggeredAt: null, triggeredPrice: null, active: true }));
}

// ── Startup ────────────────────────────────────────────────────────────────────────────────────────────

/** Merges each quote into the one already there, so only the fields that changed notify. */
function putQuotes(list: Quote[]) {
  setQuotes((s) => {
    for (const q of list) putEntry(s, q.id, q);
  });
}

export async function start() {
  try {
    const raw = await api.loadState();
    // Reconciled into the store (widgets and alerts by id): only what differs from the defaults notifies.
    setState(reconcile(mergeState(raw ? JSON.parse(raw) : null)));
  } catch (e) {
    toast(`No se pudo leer el estado guardado; arranco con el panel de fábrica. (${e})`, "error", 10000);
  }
  const first = await api.quotes().catch(() => [] as Quote[]);
  putQuotes(first);
  await api.onQuotes((list) => {
    putQuotes(list);
    // Writes show up after the batch flushes: the alerts must see the prices that just arrived.
    flush();
    checkAlerts(list);
  });
  await api.onFeedStatus(setFeeds);
  api.feedStatus().then(setFeeds).catch(() => {});
  setReady(true);

  createRoot(() => {
    // Saves half a second after the last change.
    let timer: number | undefined;
    createEffect(
      () => JSON.stringify(state),
      (json) => {
        clearTimeout(timer);
        timer = window.setTimeout(() => api.saveState(json).catch((e) => toast(`No se pudo guardar: ${e}`, "error")), 500);
      },
      { defer: true },
    );

    // The feeds follow the symbols on screen and the source settings.
    let cfgTimer: number | undefined;
    let known = new Set<string>();
    createEffect(
      () => {
        const s = state.settings.sources;
        return { ids: watchedIds(), finnhubKey: s.finnhubKey, stockStream: s.stockStream, pollSecs: s.pollSecs, binance: s.binance, yahoo: s.yahoo };
      },
      (cfg) => {
        const ids = cfg.ids;
        clearTimeout(cfgTimer);
        cfgTimer = window.setTimeout(() => {
        api.configure(cfg).catch((e) => toast(`Error al conectar las fuentes: ${e}`, "error"));
        const fresh = ids.filter((id) => !known.has(id) && id.startsWith("bn:"));
        if (fresh.length) api.snapshot(fresh).catch(() => {});
          known = new Set(ids);
        }, 250);
      },
    );
  });

  // UYU rates: on open, then whenever an opening (settings → fx.openTime) passed since the last fetch.
  refreshFx();
  setInterval(() => {
    setNow(Date.now());
  }, 1000);
  setInterval(() => {
    const d = fx();
    const failed = d && (d.dolarapi == null || d.erapi == null) && Date.now() - d.fetchedAt > 10 * 60_000;
    if (!fxBusy && (failed || isStale(d?.fetchedAt ?? null, new Date(), state.settings.fx.openTime))) refreshFx();
  }, 60_000);
}

/** The persisted document, for export. */
export function exportState(): string {
  return JSON.stringify(snapshot(state), null, 2);
}
