import { createEffect, For, Show } from "solid-js";
import * as f from "../format";
import { signal } from "../indicators";
import type { Widget } from "../model";
import { Change, DayRange, MarketDot, PriceText, Spark, SymbolListEditor, Toggle } from "../parts";
import { daily, needDaily, quotes, selected, setAlertModal, setSelected, sortIds, updateWidget } from "../store";
import { fullName, label } from "../symbols";

function SignalCell(props: { id: string }) {
  createEffect(
    () => props.id,
    (id) => needDaily(id),
  );
  const s = () => signal(daily[props.id]?.closes ?? [], quotes[props.id]?.price ?? null);
  const tip = () => {
    const v = s();
    if (v.rsi == null) return "Juntando el historial diario…";
    const zone =
      v.zone === "low" ? "sobrevendido: bajó mucho y rápido, zona donde muchos buscan comprar" : v.zone === "high" ? "sobrecomprado: subió mucho y rápido, zona donde muchos buscan vender" : "zona neutra";
    const trend = v.trend === "up" ? "por encima" : "por debajo";
    return `RSI de 14 días: ${v.rsi.toFixed(0)} (${zone}).\nEl precio está ${trend} de su media de 50 días (${f.price(v.sma50)}).\nEs una lectura técnica, no una recomendación.`;
  };
  return (
    <span class={`signal ${s().zone ?? ""}`} title={tip()}>
      <Show when={s().rsi != null} fallback={<span class="dim">…</span>}>
        <span class="num">{s().rsi!.toFixed(0)}</span>
        <i class={`trend ${s().trend}`}>{s().trend === "up" ? "▲" : "▼"}</i>
      </Show>
    </span>
  );
}

/** Bell (new alert for this symbol) and × (take it out of the widget), shown on hover. */
export function RowTools(props: { id: string; onRemove: () => void }) {
  return (
    <span class="row-tools">
      <button
        type="button"
        class="icon"
        title="Crear una alerta de precio"
        onClick={(e) => {
          e.stopPropagation();
          setAlertModal({ symbol: props.id });
        }}
      >
        <svg viewBox="0 0 16 16" width="13" height="13">
          <path d="M8 1.5a4 4 0 0 0-4 4v2.6L2.6 10.5h10.8L12 8.1V5.5a4 4 0 0 0-4-4zM6.4 12.3a1.7 1.7 0 0 0 3.2 0" />
        </svg>
      </button>
      <button
        type="button"
        class="icon danger"
        title="Quitar de este widget"
        onClick={(e) => {
          e.stopPropagation();
          props.onRemove();
        }}
      >
        ×
      </button>
    </span>
  );
}

export function WatchlistView(props: { w: Widget }) {
  const c = () => props.w.config;
  const cols = () => ["sym", c().spark && "spark", "price", "chg", c().dayRange && "range", c().volume && "vol", c().signal && "sig", "tools"].filter(Boolean) as string[];
  const template = () =>
    cols()
      .map((k) => ({ sym: "minmax(84px,1.3fr)", spark: "minmax(48px,1fr)", price: "auto", chg: "auto", range: "56px", vol: "auto", sig: "44px", tools: "44px" })[k])
      .join(" ");
  return (
    <div class="wl" style={{ "--cols": template() }}>
      <Show when={!(c().ids ?? []).length}>
        <p class="empty">Esta lista está vacía. Tocá el + de arriba y agregá acciones, cripto o metales.</p>
      </Show>
      <For each={sortIds(c().ids ?? [], c().sort)}>
        {(id) => {
          const q = () => quotes[id];
          return (
            <>
              <div class={["wl-row", { sel: selected() === id }]} onClick={() => setSelected(id)} title={`${fullName(id, q())} · ${f.MARKET_LABEL[q()?.market ?? ""] ?? ""}`}>
                <span class="wl-sym">
                  <MarketDot q={q()} />
                  <b>{label(id)}</b>
                  <small>{fullName(id, q())}</small>
                </span>
                <Show when={c().spark}>
                  <Spark id={id} q={q()} />
                </Show>
                <PriceText value={q()?.price} class="wl-price" />
                <Change q={q()} class="wl-chg pill" />
                <Show when={c().dayRange}>
                  <DayRange q={q()} />
                </Show>
                <Show when={c().volume}>
                  <span class="num dim">{f.compact(q()?.volume)}</span>
                </Show>
                <Show when={c().signal}>
                  <SignalCell id={id} />
                </Show>
                <RowTools id={id} onRemove={() => updateWidget(props.w.id, { config: { ids: (c().ids ?? []).filter((x) => x !== id) } })} />
              </div>
            </>
          );
        }}
      </For>
    </div>
  );
}

export function WatchlistConfig(props: { w: Widget }) {
  const c = () => props.w.config;
  const set = (patch: Partial<Widget["config"]>) => updateWidget(props.w.id, { config: patch });
  return (
    <>
      <div class="cfg-cols">
        <Toggle value={!!c().spark} onChange={(v) => set({ spark: v })} label="Mini gráfico del día" />
        <Toggle value={!!c().signal} onChange={(v) => set({ signal: v })} label="Señal (RSI y media de 50 días)" />
        <Toggle value={!!c().dayRange} onChange={(v) => set({ dayRange: v })} label="Rango del día" />
        <Toggle value={!!c().volume} onChange={(v) => set({ volume: v })} label="Volumen" />
      </div>
      <SymbolListEditor ids={c().ids ?? []} onChange={(ids) => set({ ids })} />
    </>
  );
}
