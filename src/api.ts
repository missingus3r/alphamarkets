import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { Candle, FeedStatus, Quote, Range, SearchHit } from "./model";

export interface FeedConfig {
  ids: string[];
  finnhubKey: string;
  stockStream: string;
  pollSecs: number;
  binance: boolean;
  yahoo: boolean;
}

export interface FxData {
  dolarapi: Record<string, { compra: number | null; venta: number | null; nombre: string; fecha: string }> | null;
  dolarapiError: string | null;
  erapi: Record<string, number> | null;
  erapiError: string | null;
  fetchedAt: number;
}

export const api = {
  loadState: () => invoke<string | null>("load_state"),
  saveState: (json: string) => invoke<void>("save_state", { json }),
  configure: (cfg: FeedConfig) => invoke<void>("configure", { cfg }),
  quotes: () => invoke<Quote[]>("quotes"),
  feedStatus: () => invoke<FeedStatus[]>("feed_status"),
  history: (id: string, range: Range) => invoke<Candle[]>("history", { id, range }),
  search: (q: string) => invoke<SearchHit[]>("search", { q }),
  fx: () => invoke<FxData>("fx"),
  snapshot: (ids: string[]) => invoke<void>("snapshot", { ids }),
  testFinnhub: (key: string) => invoke<string>("test_finnhub", { key }),
  dashboardFinnhubKey: () => invoke<string | null>("dashboard_finnhub_key"),
  marketCaps: (ids: string[]) => invoke<Record<string, number>>("market_caps", { ids }),
  onQuotes: (f: (q: Quote[]) => void): Promise<UnlistenFn> => listen<Quote[]>("quotes", (e) => f(e.payload)),
  onFeedStatus: (f: (s: FeedStatus[]) => void): Promise<UnlistenFn> => listen<FeedStatus[]>("feed-status", (e) => f(e.payload)),
};
