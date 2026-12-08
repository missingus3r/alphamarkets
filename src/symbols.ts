import type { Quote } from "./model";

/** Short labels and names for the symbols the defaults use; anything else falls back to the feed's name. */
const KNOWN: Record<string, { label: string; name: string }> = {
  "bn:BTCUSDT": { label: "BTC", name: "Bitcoin" },
  "bn:ETHUSDT": { label: "ETH", name: "Ethereum" },
  "bn:SOLUSDT": { label: "SOL", name: "Solana" },
  "bn:LTCUSDT": { label: "LTC", name: "Litecoin" },
  "bn:XRPUSDT": { label: "XRP", name: "Ripple" },
  "bn:BNBUSDT": { label: "BNB", name: "BNB" },
  "bn:DOGEUSDT": { label: "DOGE", name: "Dogecoin" },
  "bn:ADAUSDT": { label: "ADA", name: "Cardano" },
  "bn:PAXGUSDT": { label: "PAXG", name: "Oro tokenizado (24/7)" },
  "yf:XMR-USD": { label: "XMR", name: "Monero" },
  "yf:GC=F": { label: "Oro", name: "Oro · futuro COMEX" },
  "yf:SI=F": { label: "Plata", name: "Plata · futuro COMEX" },
  "yf:PL=F": { label: "Platino", name: "Platino · futuro NYMEX" },
  "yf:PA=F": { label: "Paladio", name: "Paladio · futuro NYMEX" },
  "yf:HG=F": { label: "Cobre", name: "Cobre · futuro COMEX" },
  "yf:CL=F": { label: "Petróleo", name: "Petróleo WTI" },
  "yf:UYU=X": { label: "USD/UYU", name: "Dólar interbancario" },
  "yf:^GSPC": { label: "S&P 500", name: "Índice S&P 500" },
  "yf:^IXIC": { label: "Nasdaq", name: "Índice Nasdaq" },
  "yf:^DJI": { label: "Dow", name: "Dow Jones" },
  "yf:^RUT": { label: "Russell 2000", name: "Índice Russell 2000" },
  "yf:^VIX": { label: "VIX", name: "Índice del miedo (volatilidad)" },
  "yf:^BVSP": { label: "Bovespa", name: "Bolsa de San Pablo" },
  "yf:^MERV": { label: "Merval", name: "Bolsa de Buenos Aires" },
  "yf:EURUSD=X": { label: "EUR/USD", name: "Euro en dólares" },
  "yf:BRL=X": { label: "USD/BRL", name: "Dólar en reales" },
  "yf:ARS=X": { label: "USD/ARS", name: "Dólar en pesos argentinos (oficial)" },
  "yf:DX-Y.NYB": { label: "DXY", name: "Índice del dólar" },
  "bn:TRXUSDT": { label: "TRX", name: "Tron" },
  "bn:AVAXUSDT": { label: "AVAX", name: "Avalanche" },
  "bn:LINKUSDT": { label: "LINK", name: "Chainlink" },
  "bn:DOTUSDT": { label: "DOT", name: "Polkadot" },
};

/** What the "+" of a list offers, by group. */
export const SUGGESTIONS: { group: string; ids: string[] }[] = [
  { group: "Acciones y ETFs", ids: ["yf:AAPL", "yf:MSFT", "yf:NVDA", "yf:TSLA", "yf:AMZN", "yf:GOOGL", "yf:META", "yf:SPCX", "yf:AMD", "yf:NFLX", "yf:SPY", "yf:VOO", "yf:QQQ", "yf:IWM", "yf:GLD", "yf:SLV"] },
  { group: "Cripto", ids: ["bn:BTCUSDT", "bn:ETHUSDT", "bn:SOLUSDT", "bn:XRPUSDT", "bn:BNBUSDT", "bn:DOGEUSDT", "bn:ADAUSDT", "bn:LTCUSDT", "bn:TRXUSDT", "bn:AVAXUSDT", "bn:LINKUSDT", "bn:DOTUSDT", "yf:XMR-USD"] },
  { group: "Metales", ids: ["yf:GC=F", "yf:SI=F", "yf:PL=F", "yf:PA=F", "yf:HG=F", "bn:PAXGUSDT"] },
  { group: "Índices", ids: ["yf:^GSPC", "yf:^IXIC", "yf:^DJI", "yf:^RUT", "yf:^VIX", "yf:^BVSP", "yf:^MERV"] },
  { group: "Monedas", ids: ["yf:UYU=X", "yf:EURUSD=X", "yf:BRL=X", "yf:ARS=X", "yf:DX-Y.NYB"] },
];

/** The kind of asset, for grouping (suggestion groups first, then by the shape of the id). */
export function groupOf(id: string): string {
  const g = SUGGESTIONS.find((x) => x.ids.includes(id));
  if (g) return g.group;
  if (GRAMS_PER_UNIT[id]) return "Metales";
  if (id.startsWith("bn:") || /^yf:.+-USD$/.test(id)) return "Cripto";
  if (id.includes("^")) return "Índices";
  if (id.endsWith("=X") || id.includes("DX-Y")) return "Monedas";
  return "Acciones y ETFs";
}

export function label(id: string): string {
  const k = KNOWN[id];
  if (k) return k.label;
  const sym = id.slice(id.indexOf(":") + 1);
  if (id.startsWith("bn:")) return sym.replace(/(USDT|USDC|FDUSD)$/, "");
  return sym.replace(/-USD$/, "");
}

export function fullName(id: string, q?: Quote): string {
  return KNOWN[id]?.name ?? q?.name ?? label(id);
}

export function feedOf(id: string): "Binance" | "Yahoo" | "?" {
  return id.startsWith("bn:") ? "Binance" : id.startsWith("yf:") ? "Yahoo" : "?";
}

/** Troy ounce and pound in grams: metal futures quote per oz (gold, silver, platinum, palladium) or per lb (copper). */
export const GRAMS_PER_UNIT: Record<string, number> = {
  "yf:GC=F": 31.1034768,
  "yf:SI=F": 31.1034768,
  "yf:PL=F": 31.1034768,
  "yf:PA=F": 31.1034768,
  "bn:PAXGUSDT": 31.1034768,
  "yf:HG=F": 453.59237,
};

export const UNIT_LABEL: Record<string, string> = { "yf:HG=F": "lb" };

export const DEFAULTS = {
  crypto: ["bn:BTCUSDT", "bn:ETHUSDT", "bn:SOLUSDT", "bn:XRPUSDT", "bn:LTCUSDT", "yf:XMR-USD"],
  stocks: ["yf:SPCX", "yf:AAPL", "yf:MSFT", "yf:NVDA", "yf:TSLA", "yf:SPY", "yf:VOO", "yf:QQQ"],
  metals: ["yf:GC=F", "yf:SI=F", "yf:PL=F", "yf:PA=F", "yf:HG=F", "bn:PAXGUSDT"],
  indexes: ["yf:^GSPC", "yf:^IXIC", "yf:^DJI"],
};
