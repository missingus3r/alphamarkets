/** The smaller widgets: big price tile, heatmap and the ticker tape. */
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import * as f from "../format";
import type { Widget } from "../model";
import { Change, DayRange, MarketDot, PriceText, Segmented, Slider, Spark, SymbolListEditor, SymbolPicker, Field, Toggle } from "../parts";
import { caps, GOLD_ESTIMATE_ID, marketValue, needCaps, quotes, selected, setSelected, sortIds, updateWidget } from "../store";
import { heatLayout } from "../treemap";
import { fullName, groupOf, label } from "../symbols";

// ── Precio grande ──────────────────────────────────────────────────────────────────────────────────────

export function TileView(props: { w: Widget }) {
  const id = () => props.w.config.id ?? "bn:BTCUSDT";
  const q = () => quotes[id()];
  return (
    <div class="tile" onClick={() => setSelected(id())}>
      <div class="tile-head">
        <MarketDot q={q()} />
        <b>{label(id())}</b>
        <small>{fullName(id(), q())}</small>
      </div>
      <PriceText value={q()?.price} class={`tile-price ${f.dir(q()?.changePct)}`} />
      <div class="tile-sub">
        <Change q={q()} abs />
        <span class="dim">{q()?.currency ?? ""}</span>
      </div>
      <Spark id={id()} q={q()} area class="tile-spark" />
      <div class="tile-range">
        <span class="num dim">{f.price(q()?.dayLow)}</span>
        <DayRange q={q()} />
        <span class="num dim">{f.price(q()?.dayHigh)}</span>
      </div>
    </div>
  );
}

export function TileConfig(props: { w: Widget }) {
  return (
    <Field label="Símbolo" note={`Ahora: ${label(props.w.config.id ?? "")} · ${fullName(props.w.config.id ?? "")}`}>
      <SymbolPicker onPick={(id) => updateWidget(props.w.id, { config: { id } })} placeholder="Buscar otro símbolo" />
    </Field>
  );
}

// ── Mapa de calor ──────────────────────────────────────────────────────────────────────────────────────

/** 0…1: how strong the tile's color is (±4 % is full). */
const strength = (p: number | null | undefined) => (p == null ? 0 : Math.min(1, Math.abs(p) / 4));

function sizeValue(id: string, by: "cap" | "price" | "equal"): { v: number | null; note: string } {
  if (by === "equal") return { v: 1, note: "" };
  if (by === "price") return { v: quotes[id]?.price ?? null, note: "" };
  return { v: marketValue(id), note: id === GOLD_ESTIMATE_ID ? "estimado: todo el oro extraído" : "" };
}

export function HeatmapView(props: { w: Widget }) {
  const ids = () => props.w.config.ids ?? [];
  const by = () => props.w.config.sizeBy ?? "cap";
  const [box, setBox] = createSignal({ w: 0, h: 0 });
  let el!: HTMLDivElement;
  onSettled(() => {
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  });
  // The compute copies the list, so it tracks every symbol in it (not only the array).
  createEffect(
    () => (by() === "cap" ? [...ids()] : null),
    (list) => void (list && needCaps(list)),
  );
  const layout = createMemo(() =>
    heatLayout(
      ids().map((id) => ({ id, group: groupOf(id), value: sizeValue(id, by()).v })),
      box().w,
      box().h,
      { grouped: props.w.config.grouped ?? true, soft: !props.w.config.exact },
    ),
  );
  const rects = () => layout().tiles;
  const info = createMemo(() => new Map(ids().map((id) => [id, { ...sizeValue(id, by()), guessed: rects().find((r) => r.id === id)?.guessed ?? false }])));
  const sizeText = (id: string) => {
    const x = info().get(id);
    if (!x || by() === "equal") return "";
    if (x.guessed) return by() === "cap" ? " · sin valor de mercado (tamaño promedio)" : "";
    return by() === "cap" ? ` · vale US$ ${f.compact(x.v)}${x.note ? ` (${x.note})` : ""}` : "";
  };
  return (
    <div class="heat" ref={el}>
      {/* Keyed by name and id: each new layout is made of fresh objects, but a tile stays the same element (and
          slides to its new place) while its symbol is in the widget. */}
      <For each={layout().groups.filter((g) => g.titled)} keyed={(g) => g.name}>
        {(g) => (
          <span class="heat-group" style={{ left: `${g().x}px`, top: `${g().y}px`, width: `${g().w}px` }}>
            {g().name}
          </span>
        )}
      </For>
      <For each={rects()} keyed={(r) => r.id}>
        {(cur) => {
          const id = () => cur().id;
          const q = () => quotes[id()];
          const mix = () => Math.round(12 + strength(q()?.changePct) * 68);
          const side = () => (f.dir(q()?.changePct) === "down" ? "var(--down)" : f.dir(q()?.changePct) === "up" ? "var(--up)" : "var(--surface2)");
          const size = () => (cur().w < 46 || cur().h < 26 ? "xs" : cur().w < 84 || cur().h < 56 ? "s" : cur().w > 220 && cur().h > 140 ? "l" : "m");
          return (
            <button
              type="button"
              class={["heat-tile", size(), { sel: selected() === id(), guessed: !!info().get(id())?.guessed && by() === "cap" }]}
              style={{
                left: `${cur().x}px`,
                top: `${cur().y}px`,
                width: `${cur().w}px`,
                height: `${cur().h}px`,
                background: `color-mix(in oklab, ${side()} ${mix()}%, var(--surface2))`,
              }}
              onClick={() => setSelected(id())}
              title={`${fullName(id(), q())}: ${f.price(q()?.price)} (${f.pct(q()?.changePct)})${sizeText(id())}`}
            >
              <Show when={size() !== "xs"}>
                <b>{label(id())}</b>
                <span class="num">{f.pct(q()?.changePct)}</span>
                <Show when={size() !== "s"}>
                  <small class="num">{f.price(q()?.price)}</small>
                </Show>
                <Show when={size() !== "s" && info().get(id())?.guessed && by() === "cap"}>
                  <small class="heat-note">sin valor de mercado</small>
                </Show>
              </Show>
            </button>
          );
        }}
      </For>
      <Show when={by() === "cap" && ids().some((id) => !caps[id] && id !== GOLD_ESTIMATE_ID)}>
        <span class="heat-loading dim">Buscando valores de mercado…</span>
      </Show>
    </div>
  );
}

export function HeatmapConfig(props: { w: Widget }) {
  return (
    <>
      <Field label="Tamaño de cada cuadro" note="Valor de mercado: lo que vale la empresa o la moneda entera (en los ETF, lo que tienen invertido). Precio: lo que cuesta una unidad.">
        <Segmented
          small
          value={props.w.config.sizeBy ?? "cap"}
          options={[
            { value: "cap", label: "Valor de mercado" },
            { value: "price", label: "Precio" },
            { value: "equal", label: "Todos iguales" },
          ]}
          onChange={(v) => updateWidget(props.w.id, { config: { sizeBy: v } })}
        />
      </Field>
      <Toggle
        value={props.w.config.grouped ?? true}
        onChange={(v) => updateWidget(props.w.id, { config: { grouped: v } })}
        label="Agrupar por tipo"
        note="Cripto, acciones, metales… en bloques propios, así lo chico no queda tapado por lo grande"
      />
      <Toggle
        value={props.w.config.exact ?? false}
        onChange={(v) => updateWidget(props.w.id, { config: { exact: v } })}
        label="Proporción exacta"
        note="Apagado, el tamaño se suaviza: el que vale más sigue siendo más grande, pero los chicos se pueden leer"
      />
      <SymbolListEditor ids={props.w.config.ids ?? []} onChange={(ids) => updateWidget(props.w.id, { config: { ids } })} />
    </>
  );
}

export function ListConfig(props: { w: Widget }) {
  return <SymbolListEditor ids={props.w.config.ids ?? []} onChange={(ids) => updateWidget(props.w.id, { config: { ids } })} />;
}

// ── Cinta ──────────────────────────────────────────────────────────────────────────────────────────────

export function TickerView(props: { w: Widget }) {
  const ids = () => props.w.config.ids ?? [];
  const items = () => (
    <For each={sortIds(ids(), props.w.config.sort)}>
      {(id) => {
        const q = () => quotes[id];
        return (
          <span class="tick" onClick={() => setSelected(id)}>
            <b>{label(id)}</b>
            <PriceText value={q()?.price} />
            <Change q={q()} />
          </span>
        );
      }}
    </For>
  );
  return (
    <div class="ticker">
      <Show when={ids().length}>
        <div class="ticker-track" style={{ "animation-duration": `${props.w.config.speed ?? 60}s` }}>
          <div class="ticker-run">{items()}</div>
          <div class="ticker-run" aria-hidden="true">
            {items()}
          </div>
        </div>
      </Show>
    </div>
  );
}

export function TickerConfig(props: { w: Widget }) {
  return (
    <>
      <Field label="Velocidad" note="Segundos que tarda una vuelta completa">
        <Slider value={props.w.config.speed ?? 60} min={15} max={240} step={5} unit=" s" onChange={(speed) => updateWidget(props.w.id, { config: { speed } })} />
      </Field>
      <ListConfig w={props.w} />
    </>
  );
}
