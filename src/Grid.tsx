import { createSignal, For, onSettled, Show } from "solid-js";
import { dynamic, type JSX } from "@solidjs/web";
import { WIDGET_KINDS } from "./defaults";
import { type Box, bottom, clamp, COLS, settle } from "./layout";
import type { Widget, WidgetType } from "./model";
import { AddSymbols, Field, SortMenu } from "./parts";
import { removeWidget, setState, state, updateWidget } from "./store";
import { ChartConfig, ChartView } from "./widgets/Chart";
import { FxConfig, FxView } from "./widgets/Fx";
import { MetalsConfig, MetalsView } from "./widgets/Metals";
import { HeatmapConfig, HeatmapView, ListConfig, TickerConfig, TickerView, TileConfig, TileView } from "./widgets/Small";
import { WatchlistConfig, WatchlistView } from "./widgets/Watchlist";

type W = (p: { w: Widget }) => JSX.Element;
const VIEWS: Record<WidgetType, { view: W; config?: W; bare?: boolean }> = {
  watchlist: { view: WatchlistView, config: WatchlistConfig },
  metals: { view: MetalsView, config: MetalsConfig },
  chart: { view: ChartView, config: ChartConfig },
  tile: { view: TileView, config: TileConfig },
  heatmap: { view: HeatmapView, config: HeatmapConfig },
  fx: { view: FxView, config: FxConfig },
  ticker: { view: TickerView, config: TickerConfig, bare: true },
};

interface Drag {
  id: string;
  mode: "move" | "resize";
  px: number;
  py: number;
  orig: Box;
  cur: Box;
  dx: number;
  dy: number;
}

function Card(props: { w: Widget; style: JSX.CSSProperties; dragging: boolean; onGrab: (e: PointerEvent, mode: Drag["mode"]) => void }) {
  const [open, setOpen] = createSignal(false);
  const [adding, setAdding] = createSignal(false);
  const [sorting, setSorting] = createSignal(false);
  /** The heatmap orders itself by size; the other lists get the sort button. */
  const sortable = () => ["watchlist", "metals", "ticker"].includes(props.w.type);
  const sortNote: Record<string, string> = { cap: "por valor", price: "por precio", up: "más suba", down: "más baja" };
  const v = () => VIEWS[props.w.type];
  const View = dynamic(() => v().view);
  const Config = dynamic(() => v().config);
  /** Widgets with a list of symbols get the "+" button. */
  const listy = () => ["watchlist", "metals", "heatmap", "ticker"].includes(props.w.type);
  const firstGroup = () => (props.w.type === "metals" ? "Metales" : /cripto/i.test(props.w.title) ? "Cripto" : undefined);
  const grab = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, input, select, a")) return;
    props.onGrab(e, "move");
  };
  return (
    <section
      class={["card", `type-${props.w.type}`, { dragging: props.dragging, bare: !!v().bare, locked: state.settings.locked }]}
      style={{ ...props.style, ...(props.w.accent ? { "--accent": props.w.accent } : {}) }}
    >
      <header class="card-head" onPointerDown={grab}>
        <h2>
          {props.w.title || WIDGET_KINDS[props.w.type].name}
          <Show when={sortable() && props.w.config.sort && props.w.config.sort !== "manual"}>
            <span class="sort-note"> · {sortNote[props.w.config.sort!]}</span>
          </Show>
        </h2>
        <span class="card-tools">
          <Show when={sortable()}>
            <button type="button" class={["icon sort", { on: sorting() }]} title="Ordenar la lista" aria-haspopup="menu" onClick={() => setSorting(!sorting())}>
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                <path d="M5 2.5v11M2.5 11 5 13.5 7.5 11M11 13.5v-11M8.5 5 11 2.5 13.5 5" />
              </svg>
            </button>
          </Show>
          <Show when={listy()}>
            <button type="button" class={["icon add", { on: adding() }]} title="Agregar o quitar símbolos" onClick={() => (setAdding(!adding()), setOpen(false))}>
              +
            </button>
          </Show>
          <button type="button" class={["icon", { on: open() }]} title="Configurar este widget" onClick={() => (setOpen(!open()), setAdding(false))}>
            <svg viewBox="0 0 16 16" width="13" height="13">
              <path d="M8 5.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8zM6.9 1h2.2l.4 1.8 1.3.6 1.6-1 1.6 1.6-1 1.6.6 1.3 1.8.4v2.2l-1.8.4-.6 1.3 1 1.6-1.6 1.6-1.6-1-1.3.6-.4 1.8H6.9l-.4-1.8-1.3-.6-1.6 1-1.6-1.6 1-1.6-.6-1.3L1 9.1V6.9l1.8-.4.6-1.3-1-1.6 1.6-1.6 1.6 1 1.3-.6z" />
            </svg>
          </button>
          <Show when={!state.settings.locked}>
            <button type="button" class="icon danger" title="Quitar este widget del panel" onClick={() => removeWidget(props.w.id)}>
              ×
            </button>
          </Show>
        </span>
      </header>
      <Show when={sorting()}>
        <SortMenu value={props.w.config.sort} onChange={(sort) => updateWidget(props.w.id, { config: { sort } })} onClose={() => setSorting(false)} />
      </Show>
      <div class="card-body">
        <View w={props.w} />
      </div>
      <Show when={adding()}>
        <div class="card-cfg">
          <AddSymbols ids={props.w.config.ids ?? []} first={firstGroup()} onChange={(ids) => updateWidget(props.w.id, { config: { ids } })} onClose={() => setAdding(false)} />
        </div>
      </Show>
      <Show when={open()}>
        <div class="card-cfg">
          <div class="cfg-head">
            <b>Configurar</b>
            <button type="button" class="btn ghost" onClick={() => setOpen(false)}>
              Listo
            </button>
          </div>
          <Field label="Título">
            <input value={props.w.title} placeholder={WIDGET_KINDS[props.w.type].name} onInput={(e) => updateWidget(props.w.id, { title: e.currentTarget.value })} />
          </Field>
          <Field label="Color propio" note="Vacío: el del tema">
            <span class="color-row">
              <input type="color" value={props.w.accent || "#d4a84f"} onInput={(e) => updateWidget(props.w.id, { accent: e.currentTarget.value })} />
              <Show when={props.w.accent}>
                <button type="button" class="link" onClick={() => updateWidget(props.w.id, { accent: "" })}>
                  usar el del tema
                </button>
              </Show>
            </span>
          </Field>
          <Show when={v().config}>
            <Config w={props.w} />
          </Show>
        </div>
      </Show>
      <Show when={!state.settings.locked}>
        <div class="resize" title="Arrastrá para cambiar el tamaño" onPointerDown={(e) => props.onGrab(e, "resize")} />
      </Show>
    </section>
  );
}

export function Grid() {
  let host!: HTMLDivElement;
  const [width, setWidth] = createSignal(1200);
  const [drag, setDrag] = createSignal<Drag | null>(null);
  onSettled(() => {
    const ro = new ResizeObserver(() => setWidth(host.clientWidth));
    ro.observe(host);
    return () => ro.disconnect();
  });
  const gap = () => state.settings.gap;
  const rowH = () => state.settings.rowHeight;
  const colW = () => (width() - gap() * (COLS - 1)) / COLS;

  /** Boxes as shown: while dragging, the others make room around the dragged one. */
  const boxes = (): Box[] => {
    const d = drag();
    const base = state.widgets.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
    if (!d) return base;
    return dropLayout(base, d);
  };
  /** Where everything lands if the drag ended now: the preview shows exactly the result. */
  const dropLayout = (base: Box[], d: Drag) =>
    settle(
      settle(
        base.map((b) => (b.id === d.id ? d.cur : b)),
        d.id,
        state.settings.compact,
      ),
      null,
      state.settings.compact,
    );
  const boxOf = (id: string) => boxes().find((b) => b.id === id)!;
  const px = (b: Box): JSX.CSSProperties => ({
    left: `${b.x * (colW() + gap())}px`,
    top: `${b.y * (rowH() + gap())}px`,
    width: `${b.w * colW() + (b.w - 1) * gap()}px`,
    height: `${b.h * rowH() + (b.h - 1) * gap()}px`,
  });

  const grab = (w: Widget, e: PointerEvent, mode: Drag["mode"]) => {
    if (state.settings.locked || e.button !== 0) return;
    e.preventDefault();
    const orig = { id: w.id, x: w.x, y: w.y, w: w.w, h: w.h };
    setDrag({ id: w.id, mode, px: e.clientX, py: e.clientY, orig, cur: orig, dx: 0, dy: 0 });
    const move = (ev: PointerEvent) => {
      const d = drag();
      if (!d) return;
      const dx = ev.clientX - d.px;
      const dy = ev.clientY - d.py;
      const cx = Math.round(dx / (colW() + gap()));
      const cy = Math.round(dy / (rowH() + gap()));
      const cur =
        d.mode === "move" ? clamp({ ...d.orig, x: d.orig.x + cx, y: d.orig.y + cy }) : clamp({ ...d.orig, w: d.orig.w + cx, h: d.orig.h + cy });
      if (d.mode === "resize") cur.w = Math.min(cur.w, COLS - cur.x);
      setDrag({ ...d, cur, dx, dy });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const d = drag();
      setDrag(null);
      if (!d) return;
      const placed = dropLayout(
        state.widgets.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })),
        d,
      );
      // In place: the widgets keep their identity, so no card (or chart) is rebuilt by a move.
      setState((s) => {
        for (const w of s.widgets) {
          const b = placed.find((x) => x.id === w.id);
          if (b) Object.assign(w, { x: b.x, y: b.y, w: b.w, h: b.h });
        }
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** The dragged card follows the pointer exactly; its snapped spot shows as a placeholder. */
  const styleOf = (w: Widget): JSX.CSSProperties => {
    const d = drag();
    if (d?.id !== w.id) return px(boxOf(w.id));
    if (d.mode === "move") {
      const s = px(d.orig);
      return { ...s, transform: `translate(${d.dx}px, ${d.dy}px)` };
    }
    const s = px(d.orig);
    return {
      ...s,
      width: `${Math.max(colW() * 2, d.orig.w * colW() + (d.orig.w - 1) * gap() + d.dx)}px`,
      height: `${Math.max(rowH() * 2, d.orig.h * rowH() + (d.orig.h - 1) * gap() + d.dy)}px`,
    };
  };

  const height = () => (bottom(boxes()) + 2) * (rowH() + gap());

  return (
    <div class="grid-scroll">
      <div class={["grid", { active: !!drag() }]} ref={host} style={{ height: `${height()}px`, "--row": `${rowH() + gap()}px`, "--colw": `${colW() + gap()}px` }}>
        <Show when={drag()}>{(d) => <div class="placeholder" style={px(boxOf(d().id))} />}</Show>
        <For each={state.widgets}>{(w) => <Card w={w} style={styleOf(w)} dragging={drag()?.id === w.id} onGrab={(e, m) => grab(w, e, m)} />}</For>
        <Show when={!state.widgets.length}>
          <div class="grid-empty">
            <p>El panel está vacío.</p>
            <p class="dim">Usá «Agregar widget», arriba a la derecha.</p>
          </div>
        </Show>
      </div>
    </div>
  );
}
