import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  LineSeries,
  type UTCTimestamp,
} from "lightweight-charts";
import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { api } from "../api";
import * as f from "../format";
import { rsi, sma } from "../indicators";
import type { Candle, Range, Widget } from "../model";
import { Change, MarketDot, PriceText, SymbolPicker, Toggle } from "../parts";
import { athOf, needAth, quotes, selected, setSelected, state, updateWidget } from "../store";
import { cssVar } from "../themes";
import { fullName, label } from "../symbols";

const RANGES: { value: Range; label: string; bucket: number }[] = [
  { value: "1d", label: "1D", bucket: 300 },
  { value: "5d", label: "5D", bucket: 900 },
  { value: "1mo", label: "1M", bucket: 3600 },
  { value: "6mo", label: "6M", bucket: 86400 },
  { value: "1y", label: "1A", bucket: 86400 },
  { value: "5y", label: "5A", bucket: 604800 },
  { value: "max", label: "Máx", bucket: 2592000 },
];

/** lightweight-charts draws times in UTC. Intraday candles are shifted to this computer's clock so the axis and
 *  the crosshair read local time (the library's own advice); daily ones stay as they are, their date is the day. */
export function chartTime(t: number, bucket: number): UTCTimestamp {
  return (bucket < 86400 ? t - new Date(t * 1000).getTimezoneOffset() * 60 : t) as UTCTimestamp;
}

/** Hex color with alpha, for fills derived from theme colors. */
function alpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function ChartView(props: { w: Widget }) {
  const c = () => props.w.config;
  const symbol = () => (c().linked && selected() ? selected()! : (c().id ?? "bn:BTCUSDT"));
  const range = () => c().range ?? "1d";
  const q = () => quotes[symbol()];
  const [candles, setCandles] = createSignal<Candle[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  const [picking, setPicking] = createSignal(false);
  let host!: HTMLDivElement;
  let chart: IChartApi | undefined;
  let main: ISeriesApi<"Candlestick"> | ISeriesApi<"Area"> | undefined;
  let sma20: ISeriesApi<"Line"> | undefined;
  let sma50: ISeriesApi<"Line"> | undefined;
  let rsiLine: ISeriesApi<"Line"> | undefined;
  let athLine: IPriceLine | undefined;
  const ath = () => athOf(symbol());
  const athDistance = () => {
    const a = ath();
    const p = q()?.price;
    return a && p != null ? ((p - a.high) / a.high) * 100 : null;
  };
  /** The all-time high as a dashed line on the price axis. */
  const drawAth = () => {
    if (!main) return;
    if (athLine) {
      try {
        main.removePriceLine(athLine);
      } catch {
        /* series rebuilt */
      }
      athLine = undefined;
    }
    const a = ath();
    if (!a) return;
    athLine = main.createPriceLine({ price: a.high, color: colors().accent, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: "Máx. histórico" });
  };

  const colors = () => {
    // Read after the theme effect wrote the variables.
    void state.settings.theme;
    void JSON.stringify(state.settings.overrides);
    const accent = props.w.accent || cssVar("accent");
    return { text: cssVar("dim"), line: cssVar("line"), up: cssVar("up"), down: cssVar("down"), accent, text2: cssVar("text2"), font: cssVar("font") };
  };

  const build = () => {
    chart?.remove();
    const k = colors();
    chart = createChart(host, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: k.text, fontFamily: k.font, fontSize: 11, attributionLogo: false, panes: { separatorColor: k.line } },
      // A faint grid: it should guide the eye, not compete with the candles.
      grid: { vertLines: { color: alpha(k.line, 0.08) }, horzLines: { color: alpha(k.line, 0.16) } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: ["1d", "5d", "1mo"].includes(range()), secondsVisible: false },
      crosshair: { mode: CrosshairMode.Normal },
      localization: { locale: "es-UY", priceFormatter: (p: number) => f.price(p) },
    });
    if (c().kind === "area") {
      main = chart.addSeries(AreaSeries, { lineColor: k.accent, topColor: alpha(k.accent, 0.35), bottomColor: alpha(k.accent, 0.02), lineWidth: 2 });
    } else {
      main = chart.addSeries(CandlestickSeries, { upColor: k.up, downColor: k.down, borderVisible: false, wickUpColor: k.up, wickDownColor: k.down });
    }
    sma20 = sma50 = rsiLine = undefined;
    if (c().sma) {
      sma20 = chart.addSeries(LineSeries, { color: alpha(k.text2, 0.8), lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      sma50 = chart.addSeries(LineSeries, { color: alpha(k.accent, 0.9), lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    }
    if (c().rsi) {
      rsiLine = chart.addSeries(LineSeries, { color: k.accent, lineWidth: 1, priceLineVisible: false }, 1);
      rsiLine.createPriceLine({ price: 70, color: alpha(k.down, 0.7), lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "" });
      rsiLine.createPriceLine({ price: 30, color: alpha(k.up, 0.7), lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "" });
      const panes = chart.panes();
      if (panes[1]) panes[1].setHeight(Math.max(60, Math.round(host.clientHeight * 0.22)));
    }
    athLine = undefined;
    drawAth();
    paint(true);
  };

  const paint = (fit: boolean) => {
    if (!chart || !main) return;
    const cs = candles();
    const bucket = RANGES.find((r) => r.value === range())!.bucket;
    const t = (x: Candle) => chartTime(x.t, bucket);
    if (c().kind === "area") (main as ISeriesApi<"Area">).setData(cs.map((x) => ({ time: t(x), value: x.c })));
    else (main as ISeriesApi<"Candlestick">).setData(cs.map((x) => ({ time: t(x), open: x.o, high: x.h, low: x.l, close: x.c })));
    const closes = cs.map((x) => x.c);
    const line = (vals: (number | null)[]) => cs.flatMap((x, i) => (vals[i] == null ? [] : [{ time: t(x), value: vals[i]! }]));
    sma20?.setData(line(sma(closes, 20)));
    sma50?.setData(line(sma(closes, 50)));
    rsiLine?.setData(line(rsi(closes, 14)));
    if (fit) chart.timeScale().fitContent();
  };

  let seq = 0;
  let loaded = "";
  const load = async () => {
    const my = ++seq;
    const key = `${symbol()}|${range()}`;
    setLoading(true);
    setError("");
    try {
      const cs = await api.history(symbol(), range());
      if (my !== seq) return;
      // A reload keeps the live candles newer than what the source has (e.g. a session it does not cover yet).
      const end = cs.length ? cs[cs.length - 1].t : Infinity;
      const live = key === loaded ? candles().filter((x) => x.t > end) : [];
      loaded = key;
      setCandles([...cs, ...live]);
      if (!cs.length) setError("La fuente no tiene historial para este símbolo en este rango.");
      paint(true);
    } catch (e) {
      if (my === seq) {
        setCandles([]);
        setError(`No se pudo traer el historial: ${e}`);
        paint(true);
      }
    } finally {
      if (my === seq) setLoading(false);
    }
  };

  onMount(() => {
    build();
    // Every rebuild-worthy change: chart type, indicators, theme.
    createEffect(on([() => c().kind, () => c().sma, () => c().rsi, colors, range], () => build(), { defer: true }));
    createEffect(on([symbol, range], () => load()));
    createEffect(() => needAth(symbol()));
    createEffect(on(() => ath()?.high, () => drawAth(), { defer: true }));
    // Live: the last candle follows the quote; a new bucket opens a new candle.
    createEffect(
      on(
        () => q()?.price,
        (p) => {
          const cs = candles();
          if (p == null || !cs.length || !main) return;
          const bucket = RANGES.find((r) => r.value === range())!.bucket;
          const last = cs[cs.length - 1];
          const nowS = Math.floor((q()?.ts || Date.now()) / 1000);
          const slot = Math.floor(nowS / bucket) * bucket;
          let bar: Candle;
          if (bucket < 86400 && slot > last.t) {
            bar = { t: slot, o: last.c, h: p, l: p, c: p, v: 0 };
            cs.push(bar);
          } else {
            bar = { ...last, h: Math.max(last.h, p), l: Math.min(last.l, p), c: p };
            cs[cs.length - 1] = bar;
          }
          const time = chartTime(bar.t, bucket);
          if (c().kind === "area") (main as ISeriesApi<"Area">).update({ time, value: p });
          else (main as ISeriesApi<"Candlestick">).update({ time, open: bar.o, high: bar.h, low: bar.l, close: bar.c });
        },
        { defer: true },
      ),
    );
    // Refresh the history now and then so long sessions keep real candles (not only live-built ones).
    const timer = setInterval(() => load(), 5 * 60_000);
    onCleanup(() => {
      clearInterval(timer);
      chart?.remove();
      chart = undefined;
    });
  });

  return (
    <div class="chartw">
      <div class="chart-head">
        <button type="button" class="chart-sym" onClick={() => setPicking(!picking())} title="Cambiar el símbolo">
          <MarketDot q={q()} />
          <b>{label(symbol())}</b>
          <small>{fullName(symbol(), q())}</small>
          <span class="caret">▾</span>
        </button>
        <PriceText value={q()?.price} class="chart-price" />
        <Change q={q()} abs />
        <span class="spacer" />
        <div class="seg small">
          <For each={RANGES}>
            {(r) => (
              <button type="button" classList={{ on: range() === r.value }} onClick={() => updateWidget(props.w.id, { config: { range: r.value } })}>
                {r.label}
              </button>
            )}
          </For>
        </div>
      </div>
      <Show when={picking()}>
        <div class="chart-pick">
          <SymbolPicker
            autofocus
            placeholder="Buscar el símbolo a graficar"
            onPick={(id) => {
              updateWidget(props.w.id, { config: { id } });
              if (c().linked) setSelected(id);
              setPicking(false);
            }}
          />
        </div>
      </Show>
      <div class="chart-host" ref={host}>
        <Show when={loading() && !candles().length}>
          <div class="chart-msg">Cargando historial…</div>
        </Show>
        <Show when={error()}>
          <div class="chart-msg">{error()}</div>
        </Show>
      </div>
      <div class="chart-legend">
        <Show when={c().sma}>
          <span>
            <i class="lg sma20" /> Media 20
          </span>
          <span>
            <i class="lg sma50" /> Media 50
          </span>
        </Show>
        <Show when={c().rsi}>
          <span title="Índice de fuerza relativa de 14 períodos: debajo de 30 sobrevendido, arriba de 70 sobrecomprado.">RSI 14 · 30 / 70</span>
        </Show>
        <Show when={ath()}>
          <span title={ath()!.when ? `Máximo histórico: ${new Date(ath()!.when!).toLocaleDateString("es-UY")}` : "Máximo histórico"}>
            <i class="lg ath" /> Máx. histórico <b class="num">{f.price(ath()!.high)}</b>
            <Show when={athDistance() != null}>
              <span class={`num ${athDistance()! >= -0.05 ? "up" : "dim"}`}> {athDistance()! >= -0.05 ? "· en máximos" : `· ${f.pct(athDistance())}`}</span>
            </Show>
          </span>
        </Show>
        <Show when={c().linked}>
          <span class="dim">Sigue a la lista</span>
        </Show>
      </div>
    </div>
  );
}

export function ChartConfig(props: { w: Widget }) {
  const c = () => props.w.config;
  const set = (patch: Partial<Widget["config"]>) => updateWidget(props.w.id, { config: patch });
  return (
    <div class="cfg-cols">
      <Toggle value={c().kind !== "area"} onChange={(v) => set({ kind: v ? "candles" : "area" })} label="Velas" note="Apagado: área" />
      <Toggle value={!!c().sma} onChange={(v) => set({ sma: v })} label="Medias móviles 20 y 50" />
      <Toggle value={!!c().rsi} onChange={(v) => set({ rsi: v })} label="RSI de 14 períodos" />
      <Toggle value={!!c().linked} onChange={(v) => set({ linked: v })} label="Seguir a la lista" note="Muestra el símbolo que toques en cualquier lista" />
    </div>
  );
}
