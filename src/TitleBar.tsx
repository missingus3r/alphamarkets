import { getCurrentWindow } from "@tauri-apps/api/window";
import { createSignal, For, Show } from "solid-js";
import { newWidget, WIDGET_KINDS } from "./defaults";
import * as f from "./format";
import { findSpot } from "./layout";
import type { WidgetType } from "./model";
import { calcOpen, feeds, now, page, quotes, setAlertModal, setCalcOpen, setPage, setState, state } from "./store";

const FEED_NAMES: Record<string, string> = { binance: "Binance", yahoo: "Yahoo en vivo", finnhub: "Finnhub", poll: "Consultas" };
const STATE_LABEL: Record<string, string> = { off: "apagada", connecting: "conectando", live: "en vivo", error: "con error" };

/** New York session, computed locally (holidays aside); a live SPY quote overrides it. Since 2026-12-06 Nasdaq
 *  and NYSE Arca trade 23 h: pre-market 4:00, regular 9:30–16:00, post-market to 20:00, overnight 21:00–4:00. */
function nyse(): { open: boolean; label: string } {
  const spy = quotes["yf:SPY"]?.market ?? quotes["yf:AAPL"]?.market;
  if (spy && spy !== "24h") return { open: spy === "open", label: wallStreet(spy) };
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(now()));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const mins = (Number(get("hour")) % 24) * 60 + Number(get("minute"));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  const weekday = day >= 1 && day <= 5;
  const market =
    (day <= 4 && mins >= 1260) || (weekday && mins < 240) ? "night"
    : !weekday ? "closed"
    : mins < 570 ? "pre"
    : mins < 960 ? "open"
    : mins < 1200 ? "post"
    : "closed";
  return { open: market === "open", label: wallStreet(market) };
}

function wallStreet(market: string): string {
  const l = f.MARKET_LABEL[market] ?? "";
  return l.startsWith("Mercado") ? l.replace("Mercado", "Wall Street") : `Wall Street: ${l.toLowerCase()}`;
}

function AddMenu() {
  const [open, setOpen] = createSignal(false);
  const add = (t: WidgetType) => {
    const k = WIDGET_KINDS[t];
    const spot = findSpot(state.widgets, k.w, k.h);
    setState((s) => void s.widgets.push(newWidget(t, spot.x, spot.y)));
    setOpen(false);
    setPage("panel");
    requestAnimationFrame(() => document.querySelector(".card:last-of-type")?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };
  return (
    <div class="menu-wrap">
      <button type="button" class="btn primary" onClick={() => setOpen(!open())} aria-expanded={open() ? "true" : "false"}>
        + Agregar widget
      </button>
      <Show when={open()}>
        <div class="menu-scrim" onClick={() => setOpen(false)} />
        <div class="menu" role="menu">
          <For each={Object.entries(WIDGET_KINDS) as [WidgetType, (typeof WIDGET_KINDS)[WidgetType]][]}>
            {([t, k]) => (
              <button type="button" role="menuitem" onClick={() => add(t)}>
                <b>{k.name}</b>
                <small>{k.note}</small>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

export function TitleBar() {
  const win = getCurrentWindow();
  const ny = () => nyse();
  return (
    <header class="titlebar" data-tauri-drag-region>
      <span class="brand" data-tauri-drag-region>
        <svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true">
          <path d="M5 23l8-8 5 4 9-11" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        AlphaMarkets
      </span>
      <nav class="tabs">
        <button type="button" class={{ on: page() === "panel" }} onClick={() => setPage("panel")}>
          Panel
        </button>
        <button type="button" class={{ on: page() === "settings" }} onClick={() => setPage("settings")}>
          Ajustes
        </button>
      </nav>
      <div class="titlebar-mid" data-tauri-drag-region>
        <span class="clock num" data-tauri-drag-region title="Hora de Montevideo">
          {new Date(now()).toLocaleTimeString("es-UY", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}
        </span>
        <span class={["market", { open: ny().open }]} data-tauri-drag-region>
          <i />
          {ny().label}
        </span>
        <span class="feeds" title="Fuentes de datos: tocá para ver el detalle" onClick={() => setPage("settings")}>
          <For each={feeds().filter((x) => x.state !== "off")} keyed={(s) => s.name}>
            {(s) => (
              <span class={`feed ${s().state}`} title={`${FEED_NAMES[s().name]}: ${STATE_LABEL[s().state]} · ${s().symbols} símbolos · último dato ${f.ago(s().lastMsg, now())}${s().error ? `\n${s().error}` : ""}`}>
                <i />
                {FEED_NAMES[s().name]}
              </span>
            )}
          </For>
        </span>
      </div>
      <button type="button" class={["btn ghost alerts-btn", { on: calcOpen() }]} title="Pasar entre dólares, pesos, cripto, gramos y onzas" onClick={() => setCalcOpen(!calcOpen())}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <rect x="3" y="1.5" width="10" height="13" rx="1.5" />
          <path d="M5.5 4.5h5M5.5 8h1M9.5 8h1M5.5 11h1M9.5 11h1" />
        </svg>
        Calculadora
      </button>
      <button
        type="button"
        class="btn ghost alerts-btn"
        title="Ver y crear alertas de precio"
        onClick={() => setAlertModal({})}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M8 1.5a4 4 0 0 0-4 4v2.6L2.6 10.5h10.8L12 8.1V5.5a4 4 0 0 0-4-4zM6.4 12.3a1.7 1.7 0 0 0 3.2 0" />
        </svg>
        Alertas
        <Show when={state.alerts.some((a) => a.active)}>
          <span class="badge num">{state.alerts.filter((a) => a.active).length}</span>
        </Show>
        <Show when={state.alerts.some((a) => a.triggeredAt && now() - a.triggeredAt < 3600_000)}>
          <span class="badge fired" title="Se disparó una alerta en la última hora">!</span>
        </Show>
      </button>
      <Show when={page() === "panel"}>
        <button
          type="button"
          class={["btn ghost lock", { on: state.settings.locked }]}
          title={state.settings.locked ? "El panel está fijo: tocá para poder mover y agrandar widgets" : "Fijar el panel para no mover nada sin querer"}
          onClick={() => setState((s) => void (s.settings.locked = !s.settings.locked))}
        >
          {state.settings.locked ? "Desbloquear" : "Bloquear"}
        </button>
        <AddMenu />
      </Show>
      <span class="winbtns">
        <button type="button" class="winbtn" title="Minimizar" onClick={() => win.minimize()}>
          <svg viewBox="0 0 10 10" width="10" height="10">
            <path d="M0 5h10" />
          </svg>
        </button>
        <button type="button" class="winbtn" title="Maximizar" onClick={() => win.toggleMaximize()}>
          <svg viewBox="0 0 10 10" width="10" height="10">
            <path d="M.5.5h9v9h-9z" />
          </svg>
        </button>
        <button type="button" class="winbtn close" title="Cerrar" onClick={() => win.close()}>
          <svg viewBox="0 0 10 10" width="10" height="10">
            <path d="M0 0l10 10M10 0L0 10" />
          </svg>
        </button>
      </span>
    </header>
  );
}
