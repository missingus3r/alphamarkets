import { For, Show } from "solid-js";
import * as f from "../format";
import type { Widget } from "../model";
import { Change, MarketDot, PriceText, Segmented, SymbolListEditor, Toggle } from "../parts";
import { RowTools } from "./Watchlist";
import { fx, quotes, refreshFx, selected, setSelected, sortIds, updateWidget, uyuPerUsd } from "../store";
import { fullName, GRAMS_PER_UNIT, label, UNIT_LABEL } from "../symbols";

export function MetalsView(props: { w: Widget }) {
  const c = () => props.w.config;
  const perGram = () => c().unit === "g";
  const unitOf = (id: string) => (perGram() && GRAMS_PER_UNIT[id] ? "g" : (UNIT_LABEL[id] ?? (GRAMS_PER_UNIT[id] ? "oz" : "")));
  const value = (id: string) => {
    const p = quotes[id]?.price;
    if (p == null) return null;
    return perGram() && GRAMS_PER_UNIT[id] ? p / GRAMS_PER_UNIT[id] : p;
  };
  const ratio = () => {
    const g = quotes["yf:GC=F"]?.price;
    const s = quotes["yf:SI=F"]?.price;
    return g && s ? g / s : null;
  };
  return (
    <div class="metals">
      <div class="metals-bar">
        <Segmented
          small
          value={c().unit ?? "oz"}
          options={[
            { value: "oz", label: "Por onza" },
            { value: "g", label: "Por gramo" },
          ]}
          onChange={(v) => updateWidget(props.w.id, { config: { unit: v } })}
        />
        <Show when={ratio()}>
          <span class="ratio" title="Cuántas onzas de plata compra una onza de oro. Históricamente se mueve entre 40 y 90.">
            Oro/plata <b class="num">{ratio()!.toFixed(1)}</b>
          </span>
        </Show>
      </div>
      <For each={sortIds(c().ids ?? [], c().sort)}>
        {(id) => {
          const q = () => quotes[id];
          return (
            <div class="metal-row" classList={{ sel: selected() === id }} onClick={() => setSelected(id)} title={fullName(id, q())}>
              <span class="wl-sym">
                <MarketDot q={q()} />
                <b>{label(id)}</b>
                <small>{id === "bn:PAXGUSDT" ? "Token 24/7, en vivo" : fullName(id, q()).split("·")[1]?.trim() ?? ""}</small>
              </span>
              <span class="metal-price">
                <PriceText value={value(id)} prefix="US$ " />
                <small class="dim">/{unitOf(id)}</small>
                <Show when={c().uyu && uyuPerUsd() != null && value(id) != null}>
                  <small class="num uyu">$ {f.price(value(id)! * uyuPerUsd()!, 2)}</small>
                </Show>
              </span>
              <Change q={q()} class="pill" />
              <RowTools id={id} onRemove={() => updateWidget(props.w.id, { config: { ids: (c().ids ?? []).filter((x) => x !== id) } })} />
            </div>
          );
        }}
      </For>
      <Show when={c().uyu && !fx()}>
        <p class="hint">
          Falta la cotización del dólar para pasar a pesos.{" "}
          <button type="button" class="link" onClick={refreshFx}>
            Traerla ahora
          </button>
        </p>
      </Show>
    </div>
  );
}

export function MetalsConfig(props: { w: Widget }) {
  const c = () => props.w.config;
  const set = (patch: Partial<Widget["config"]>) => updateWidget(props.w.id, { config: patch });
  return (
    <>
      <Toggle value={!!c().uyu} onChange={(v) => set({ uyu: v })} label="Mostrar también en pesos uruguayos" note="Usa la cotización elegida en Ajustes › Monedas" />
      <SymbolListEditor ids={c().ids ?? []} onChange={(ids) => set({ ids })} />
    </>
  );
}
