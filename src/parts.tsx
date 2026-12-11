import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { api } from "./api";
import * as f from "./format";
import type { Quote, SearchHit, SortBy } from "./model";
import { needSpark, SORT_LABEL, sparks, state } from "./store";
import { feedOf, fullName, label, SUGGESTIONS } from "./symbols";

/** A price that flashes up/down color when it changes (if the setting is on). */
export function PriceText(props: { value: number | null | undefined; class?: string; digits?: number; prefix?: string }) {
  let el!: HTMLSpanElement;
  createEffect(
    () => ({ v: props.value, flash: state.settings.flash }),
    ({ v, flash }, prev) => {
      const p = prev?.v;
      if (!flash || v == null || p == null || v === p) return;
      el.classList.remove("flash-up", "flash-down");
      void el.offsetWidth; // restart the animation
      el.classList.add(v > p ? "flash-up" : "flash-down");
    },
    { defer: true },
  );
  return (
    <span ref={el} class={`num ${props.class ?? ""}`}>
      {props.prefix ?? ""}
      {f.price(props.value, props.digits)}
    </span>
  );
}

export function Change(props: { q: Quote | undefined; abs?: boolean; class?: string }) {
  return (
    <span class={`num chg ${f.dir(props.q?.changePct)} ${props.class ?? ""}`}>
      <Show when={props.abs}>{f.signed(props.q?.change)} </Show>
      {f.pct(props.q?.changePct)}
    </span>
  );
}

export function MarketDot(props: { q: Quote | undefined }) {
  return <i class={`mdot ${props.q?.market ?? "none"}`} title={f.MARKET_LABEL[props.q?.market ?? ""] ?? "Sin datos del mercado"} />;
}

/** Intraday line from the 1-day history, with the live price as its last point. */
export function Spark(props: { id: string; q: Quote | undefined; area?: boolean; class?: string }) {
  createEffect(
    () => props.id,
    (id) => needSpark(id),
  );
  const geo = () => {
    const pts = (sparks[props.id]?.points ?? []).slice();
    const live = props.q?.price;
    if (live != null && pts.length) pts.push(live);
    if (pts.length < 2) return null;
    const ref = props.q?.prevClose ?? pts[0];
    let lo = Math.min(...pts, ref);
    let hi = Math.max(...pts, ref);
    if (hi === lo) {
      hi += 1;
      lo -= 1;
    }
    const W = 100;
    const H = 30;
    const x = (i: number) => (i / (pts.length - 1)) * W;
    const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
    const line = pts.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
    return { line, area: `0,${H} ${line} ${W},${H}`, base: y(ref), up: pts[pts.length - 1] >= ref };
  };
  return (
    <svg class={`spark ${props.class ?? ""}`} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <Show when={geo()}>
        {(g) => (
          <>
            <line x1="0" x2="100" y1={g().base} y2={g().base} class="spark-base" />
            <Show when={props.area}>
              <polygon points={g().area} class={`spark-area ${g().up ? "up" : "down"}`} />
            </Show>
            <polyline points={g().line} class={`spark-line ${g().up ? "up" : "down"}`} vector-effect="non-scaling-stroke" />
          </>
        )}
      </Show>
    </svg>
  );
}

/** Where today's price sits between the day's low and high. */
export function DayRange(props: { q: Quote | undefined }) {
  const pos = () => {
    const q = props.q;
    if (!q || q.price == null || q.dayHigh == null || q.dayLow == null || q.dayHigh <= q.dayLow) return null;
    return Math.max(0, Math.min(1, (q.price - q.dayLow) / (q.dayHigh - q.dayLow)));
  };
  return (
    <span class="dayrange" title={`Mínimo ${f.price(props.q?.dayLow)} · máximo ${f.price(props.q?.dayHigh)}`}>
      <Show when={pos() != null}>
        <i style={{ left: `${(pos() ?? 0) * 100}%` }} />
      </Show>
    </span>
  );
}

export function Toggle(props: { value: boolean; onChange: (v: boolean) => void; label: JSX.Element; note?: string }) {
  return (
    <label class="toggle">
      <input type="checkbox" checked={props.value} onChange={(e) => props.onChange(e.currentTarget.checked)} />
      <span class="toggle-track" />
      <span class="toggle-text">
        {props.label}
        <Show when={props.note}>
          <small>{props.note}</small>
        </Show>
      </span>
    </label>
  );
}

export function Segmented<T extends string>(props: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; small?: boolean }) {
  return (
    <div class={["seg", { small: props.small }]} role="radiogroup">
      <For each={props.options}>
        {(o) => (
          <button type="button" role="radio" aria-checked={props.value === o.value ? "true" : "false"} class={{ on: props.value === o.value }} onClick={() => props.onChange(o.value)}>
            {o.label}
          </button>
        )}
      </For>
    </div>
  );
}

/** Search box over Yahoo and Binance; `onPick` gets the id ("yf:AAPL", "bn:BTCUSDT"). */
export function SymbolPicker(props: { onPick: (id: string) => void; placeholder?: string; autofocus?: boolean }) {
  const [q, setQ] = createSignal("");
  const [hits, setHits] = createSignal<SearchHit[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  let timer: number | undefined;
  let seq = 0;
  const run = (text: string) => {
    clearTimeout(timer);
    if (!text.trim()) {
      setHits([]);
      return;
    }
    timer = window.setTimeout(async () => {
      const my = ++seq;
      setBusy(true);
      try {
        const r = await api.search(text);
        if (my === seq) {
          setHits(r);
          setError(r.length ? "" : "Nada con ese nombre. Probá con el símbolo (AAPL, BTC, GC=F).");
        }
      } catch (e) {
        if (my === seq) setError(String(e));
      } finally {
        if (my === seq) setBusy(false);
      }
    }, 280);
  };
  onSettled(() => () => clearTimeout(timer));
  const pick = (id: string) => {
    props.onPick(id);
    setQ("");
    setHits([]);
  };
  return (
    <div class="picker">
      <input
        type="search"
        placeholder={props.placeholder ?? "Agregar símbolo: nombre o ticker"}
        value={q()}
        autofocus={props.autofocus}
        onInput={(e) => {
          setQ(e.currentTarget.value);
          run(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            const v = q().trim();
            if (/^(yf|bn):\S+$/.test(v)) pick(v);
            else if (hits()[0]) pick(hits()[0].id);
          }
          if (e.key === "Escape") {
            setQ("");
            setHits([]);
          }
        }}
      />
      <Show when={q().trim()}>
        <div class="picker-list">
          <Show when={busy() && !hits().length}>
            <div class="picker-empty">Buscando…</div>
          </Show>
          <Show when={!busy() && error()}>
            <div class="picker-empty">{error()}</div>
          </Show>
          <For each={hits()}>
            {(h) => (
              <button type="button" class="picker-hit" onClick={() => pick(h.id)}>
                <b>{h.symbol}</b>
                <span>{h.name}</span>
                <small>
                  {h.kind}
                  {h.exchange ? ` · ${h.exchange}` : ""}
                </small>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

/** Editable list of symbols: reorder, remove, add. */
export function SymbolListEditor(props: { ids: string[]; onChange: (ids: string[]) => void }) {
  const move = (i: number, d: number) => {
    const l = props.ids.slice();
    const j = i + d;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    props.onChange(l);
  };
  return (
    <div class="symlist">
      <SymbolPicker onPick={(id) => !props.ids.includes(id) && props.onChange([...props.ids, id])} />
      <ul>
        <For each={props.ids}>
          {(id, i) => (
            <li>
              <b>{label(id)}</b>
              <span>{fullName(id)}</span>
              <small>{feedOf(id)}</small>
              <button type="button" class="icon" title="Subir" onClick={() => move(i(), -1)}>
                ↑
              </button>
              <button type="button" class="icon" title="Bajar" onClick={() => move(i(), 1)}>
                ↓
              </button>
              <button type="button" class="icon danger" title="Quitar" onClick={() => props.onChange(props.ids.filter((x) => x !== id))}>
                ×
              </button>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

/**
 * The "+" of a list: suggestions by group as chips that toggle (on = in the widget), plus a search for anything else.
 * `first` picks the group it opens on.
 */
export function AddSymbols(props: { ids: string[]; onChange: (ids: string[]) => void; first?: string; onClose: () => void }) {
  const [group, setGroup] = createSignal(() => props.first ?? SUGGESTIONS[0].group);
  const toggle = (id: string) => props.onChange(props.ids.includes(id) ? props.ids.filter((x) => x !== id) : [...props.ids, id]);
  const extra = () => props.ids.filter((id) => !SUGGESTIONS.some((g) => g.ids.includes(id)));
  return (
    <div class="addsym" onKeyDown={(e) => e.key === "Escape" && props.onClose()}>
      <div class="addsym-head">
        <b>Agregar o quitar</b>
        <button type="button" class="btn ghost" onClick={props.onClose}>
          Listo
        </button>
      </div>
      <SymbolPicker onPick={(id) => !props.ids.includes(id) && props.onChange([...props.ids, id])} placeholder="Buscar cualquier acción, cripto, ETF…" autofocus />
      <div class="seg small addsym-groups">
        <For each={SUGGESTIONS}>
          {(g) => (
            <button type="button" class={{ on: group() === g.group }} onClick={() => setGroup(g.group)}>
              {g.group}
            </button>
          )}
        </For>
      </div>
      <div class="chips">
        <For each={SUGGESTIONS.find((g) => g.group === group())?.ids ?? []}>
          {(id) => (
            <button type="button" class={["chip", { on: props.ids.includes(id) }]} onClick={() => toggle(id)} title={fullName(id)} aria-pressed={props.ids.includes(id) ? "true" : "false"}>
              {props.ids.includes(id) ? "✓ " : "+ "}
              {label(id)}
            </button>
          )}
        </For>
      </div>
      <Show when={extra().length}>
        <div class="addsym-sub">También en este widget</div>
        <div class="chips">
          <For each={extra()}>
            {(id) => (
              <button type="button" class="chip on" onClick={() => toggle(id)} title={`Quitar ${fullName(id)}`}>
                ✓ {label(id)}
              </button>
            )}
          </For>
        </div>
      </Show>
      <p class="hint">Tocá uno para agregarlo; tocalo de nuevo para quitarlo.</p>
    </div>
  );
}

/** The list order menu of a card: a small popover under its button. */
export function SortMenu(props: { value: SortBy | undefined; onChange: (v: SortBy) => void; onClose: () => void }) {
  let el!: HTMLDivElement;
  onSettled(() => {
    const away = (e: PointerEvent) => !el.contains(e.target as Node) && !(e.target as Element).closest?.(".icon.sort") && props.onClose();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => (window.removeEventListener("pointerdown", away), window.removeEventListener("keydown", esc));
  });
  return (
    <div class="sort-menu" ref={el} role="menu" aria-label="Ordenar">
      <For each={Object.keys(SORT_LABEL) as SortBy[]}>
        {(k) => (
          <button
            type="button"
            role="menuitemradio"
            aria-checked={(props.value ?? "manual") === k ? "true" : "false"}
            class={{ on: (props.value ?? "manual") === k }}
            onClick={() => (props.onChange(k), props.onClose())}
          >
            {SORT_LABEL[k]}
          </button>
        )}
      </For>
    </div>
  );
}

export function Field(props: { label: string; note?: string; children: JSX.Element }) {
  return (
    <div class="field">
      <div class="field-label">
        {props.label}
        <Show when={props.note}>
          <small>{props.note}</small>
        </Show>
      </div>
      <div class="field-control">{props.children}</div>
    </div>
  );
}

export function Slider(props: { value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <span class="slider">
      <input type="range" min={props.min} max={props.max} step={props.step ?? 1} value={props.value} onInput={(e) => props.onChange(Number(e.currentTarget.value))} />
      <output class="num">
        {props.value}
        {props.unit ?? ""}
      </output>
    </span>
  );
}
