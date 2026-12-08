/** Shapes shared by the whole window. The persisted state (`AppState`) is one JSON document in state.json. */

export interface Quote {
  id: string;
  price: number | null;
  prevClose: number | null;
  change: number | null;
  changePct: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
  currency: string | null;
  name: string | null;
  market: "open" | "pre" | "post" | "night" | "closed" | "24h" | null;
  ts: number;
  src: string;
}

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface FeedStatus {
  name: string;
  state: "off" | "connecting" | "live" | "error";
  symbols: number;
  msgs: number;
  lastMsg: number;
  error: string | null;
}

export interface SearchHit {
  id: string;
  symbol: string;
  name: string;
  kind: string;
  exchange: string;
}

export type WidgetType = "watchlist" | "metals" | "chart" | "tile" | "heatmap" | "fx" | "ticker";

export interface Widget {
  id: string;
  type: WidgetType;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  /** Per-widget accent; empty uses the theme's. */
  accent: string;
  config: WidgetConfig;
}

export interface WidgetConfig {
  ids?: string[];
  /** chart / tile */
  id?: string;
  range?: Range;
  kind?: "candles" | "area";
  sma?: boolean;
  rsi?: boolean;
  /** chart: follows the symbol picked in any list. */
  linked?: boolean;
  /** watchlist columns */
  spark?: boolean;
  dayRange?: boolean;
  signal?: boolean;
  volume?: boolean;
  /** metals */
  unit?: "oz" | "g";
  uyu?: boolean;
  /** fx */
  codes?: string[];
  live?: boolean;
  /** lists: how rows are shown (ids keep the order they were added in) */
  sort?: SortBy;
  /** heatmap: what sets each tile's size */
  sizeBy?: "cap" | "price" | "equal";
  /** heatmap: one block per kind of asset (default on) */
  grouped?: boolean;
  /** heatmap: exact proportion instead of the softened one (default off) */
  exact?: boolean;
  /** ticker: seconds per lap */
  speed?: number;
}

export type SortBy = "manual" | "cap" | "price" | "up" | "down";

export type Range = "1d" | "5d" | "1mo" | "6mo" | "1y" | "5y" | "max";

export type AlertKind = "above" | "below" | "upPct" | "downPct";

export interface Alert {
  id: string;
  symbol: string;
  kind: AlertKind;
  value: number;
  active: boolean;
  createdAt: number;
  triggeredAt: number | null;
  triggeredPrice: number | null;
  note: string;
}

export interface ThemeVars {
  bg: string;
  surface: string;
  surface2: string;
  line: string;
  text: string;
  text2: string;
  dim: string;
  accent: string;
  up: string;
  down: string;
}

export interface Settings {
  theme: string;
  overrides: Partial<ThemeVars>;
  fontUi: string;
  fontNum: string;
  /** Base font size in px. */
  fontSize: number;
  radius: number;
  gap: number;
  rowHeight: number;
  cardStyle: "flat" | "line" | "raised" | "glass";
  pattern: "none" | "dots" | "grid";
  flash: boolean;
  compact: boolean;
  locked: boolean;
  sources: {
    binance: boolean;
    yahoo: boolean;
    stockStream: "yahoo" | "finnhub";
    finnhubKey: string;
    pollSecs: number;
  };
  fx: {
    /** "HH:MM", local time, weekdays. */
    openTime: string;
    /** UYU source for metal prices per gram: "venta" (DolarAPI) or "mid" (ER-API). */
    uyuRate: "venta" | "mid";
  };
  alerts: { sound: boolean; notify: boolean };
  /** The calculator window: what was last picked. */
  calc: { mode: "money" | "weight"; from: string; to: string; amount: string };
}

export interface AppState {
  version: 1;
  widgets: Widget[];
  settings: Settings;
  alerts: Alert[];
}
