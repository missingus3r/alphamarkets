import type { AppState, Settings, Widget, WidgetType } from "./model";
import { settle } from "./layout";
import { DEFAULTS } from "./symbols";

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const DEFAULT_SETTINGS: Settings = {
  theme: "grafito",
  overrides: {},
  fontUi: "Segoe UI Variable Text",
  fontNum: "Bahnschrift",
  fontSize: 13,
  radius: 10,
  gap: 10,
  rowHeight: 34,
  cardStyle: "raised",
  pattern: "none",
  flash: true,
  compact: true,
  locked: false,
  sources: { binance: true, yahoo: true, stockStream: "yahoo", finnhubKey: "", pollSecs: 60 },
  fx: { openTime: "10:00", uyuRate: "venta" },
  alerts: { sound: true, notify: true },
  calc: { mode: "money", from: "m:yf:GC=F:g", to: "cur:UYU", amount: "1" },
};

/** What a new widget of each type starts with. */
export const WIDGET_KINDS: Record<WidgetType, { name: string; note: string; w: number; h: number; make: () => Partial<Widget> }> = {
  watchlist: {
    name: "Lista de precios",
    note: "Precios en vivo con variación, mini gráfico y señal",
    w: 4,
    h: 8,
    make: () => ({ title: "Lista", config: { ids: DEFAULTS.stocks.slice(0, 5), spark: true, dayRange: false, signal: true, volume: false } }),
  },
  metals: {
    name: "Metales",
    note: "Oro, plata, platino, paladio y cobre, por onza o por gramo",
    w: 3,
    h: 8,
    make: () => ({ title: "Metales", config: { ids: DEFAULTS.metals, unit: "oz", uyu: false } }),
  },
  chart: {
    name: "Gráfico",
    note: "Velas o área, medias móviles y RSI; sigue al símbolo que elijas",
    w: 5,
    h: 12,
    make: () => ({ title: "Gráfico", config: { id: "bn:BTCUSDT", range: "1d", kind: "candles", sma: true, rsi: true, linked: true } }),
  },
  tile: {
    name: "Precio grande",
    note: "Un solo símbolo, bien grande, con el rango del día",
    w: 3,
    h: 5,
    make: () => ({ title: "", config: { id: "bn:BTCUSDT" } }),
  },
  heatmap: {
    name: "Mapa de calor",
    note: "Color por cuánto se movió hoy; tamaño por lo que vale cada uno",
    w: 5,
    h: 5,
    make: () => ({ title: "Mapa de calor", config: { ids: [...DEFAULTS.crypto, ...DEFAULTS.stocks, ...DEFAULTS.metals.slice(0, 2)] } }),
  },
  fx: {
    name: "Monedas",
    note: "Dólar, euro, real y peso argentino en pesos uruguayos",
    w: 3,
    h: 7,
    make: () => ({ title: "Monedas", config: { codes: ["USD", "EUR", "BRL", "ARS"], live: true } }),
  },
  ticker: {
    name: "Cinta",
    note: "Una tira que pasa con todos los precios",
    w: 12,
    h: 2,
    make: () => ({ title: "Cinta", config: { ids: [...DEFAULTS.indexes, ...DEFAULTS.crypto.slice(0, 4), ...DEFAULTS.metals.slice(0, 2), ...DEFAULTS.stocks], speed: 60 } }),
  },
};

export function newWidget(type: WidgetType, x: number, y: number): Widget {
  const k = WIDGET_KINDS[type];
  const base = k.make();
  return { id: uid(), type, x, y, w: k.w, h: k.h, title: base.title ?? "", accent: "", config: base.config ?? {} };
}

function w(type: WidgetType, x: number, y: number, ww: number, h: number, patch: Partial<Widget> = {}): Widget {
  const n = newWidget(type, x, y);
  return { ...n, w: ww, h, ...patch, config: { ...n.config, ...(patch.config ?? {}) } };
}

export function defaultState(): AppState {
  return {
    version: 1,
    settings: structuredClone(DEFAULT_SETTINGS),
    alerts: [],
    widgets: [
      w("ticker", 0, 0, 12, 2),
      w("watchlist", 0, 2, 4, 9, { title: "Cripto", config: { ids: DEFAULTS.crypto } }),
      w("chart", 4, 2, 5, 13),
      w("metals", 9, 2, 3, 9),
      w("watchlist", 0, 11, 4, 11, { title: "Acciones y ETFs", config: { ids: [...DEFAULTS.stocks] } }),
      w("fx", 9, 11, 3, 8),
      w("heatmap", 4, 15, 5, 7),
    ],
  };
}

/** Fills whatever an older or hand-edited state.json lacks. */
export function mergeState(raw: unknown): AppState {
  const d = defaultState();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Partial<AppState>;
  const s = (r.settings ?? {}) as Partial<Settings>;
  return {
    version: 1,
    // Alerts and the calculator were widgets until 0.1.0; now they are windows. The rest closes the gap.
    widgets: Array.isArray(r.widgets) ? settle(r.widgets.filter((x) => x && WIDGET_KINDS[x.type as WidgetType]), null, true) : d.widgets,
    alerts: Array.isArray(r.alerts) ? r.alerts : [],
    settings: {
      ...d.settings,
      ...s,
      overrides: { ...(s.overrides ?? {}) },
      sources: { ...d.settings.sources, ...(s.sources ?? {}) },
      fx: { ...d.settings.fx, ...(s.fx ?? {}) },
      alerts: { ...d.settings.alerts, ...(s.alerts ?? {}) },
      calc: { ...d.settings.calc, ...(s.calc ?? {}) },
    },
  };
}
