import { For, Show } from "solid-js";
import * as f from "../format";
import type { Widget } from "../model";
import { Change, PriceText, Toggle } from "../parts";
import { fx, fxLoading, now, quotes, refreshFx, state, updateWidget } from "../store";
import { nextOpening } from "../schedule";

const NAMES: Record<string, string> = { USD: "Dólar", EUR: "Euro", BRL: "Real", ARS: "Peso argentino" };
const FLAGS: Record<string, string> = { USD: "US$", EUR: "€", BRL: "R$", ARS: "AR$" };

export function FxView(props: { w: Widget }) {
  const codes = () => props.w.config.codes ?? ["USD", "EUR", "BRL", "ARS"];
  const d = () => fx();
  const next = () => {
    void now();
    return nextOpening(new Date(), state.settings.fx.openTime);
  };
  const live = () => quotes["yf:UYU=X"];
  return (
    <div class="fx">
      <div class="fx-grid">
        <span class="fx-h" />
        <span class="fx-h">Compra</span>
        <span class="fx-h">Venta</span>
        <span class="fx-h" title="Tipo de cambio medio del mercado internacional (ER-API)">
          Medio
        </span>
        <For each={codes()}>
          {(code) => {
            const r = () => d()?.dolarapi?.[code];
            return (
              <>
                <span class="fx-cur">
                  <i>{FLAGS[code] ?? code}</i>
                  {NAMES[code] ?? code}
                </span>
                <span class="num">{f.price(r()?.compra, 2)}</span>
                <span class="num strong">{f.price(r()?.venta, 2)}</span>
                <span class="num dim">{f.price(d()?.erapi?.[code], 2)}</span>
              </>
            );
          }}
        </For>
      </div>
      <Show when={props.w.config.live}>
        <div class="fx-live" title="USD/UYU de Yahoo, se mueve durante el día">
          <span>Interbancario en vivo</span>
          <PriceText value={live()?.price} digits={3} />
          <Change q={live()} />
        </div>
      </Show>
      <div class="fx-foot">
        <Show when={d()} fallback={<span class="dim">{fxLoading() ? "Trayendo cotizaciones…" : "Sin datos todavía"}</span>}>
          <span class="dim" title={d()?.dolarapiError || d()?.erapiError || ""}>
            {d()?.dolarapiError ? "DolarAPI no respondió · " : ""}Actualizado {f.dayTime(d()!.fetchedAt)} · próxima {f.dayTime(next())}
          </span>
        </Show>
        <button type="button" class="icon" title="Actualizar ahora" onClick={refreshFx} classList={{ spin: fxLoading() }}>
          ↻
        </button>
      </div>
    </div>
  );
}

export function FxConfig(props: { w: Widget }) {
  const c = () => props.w.config;
  const codes = ["USD", "EUR", "BRL", "ARS"];
  return (
    <div class="cfg-cols">
      <For each={codes}>
        {(code) => (
          <Toggle
            value={(c().codes ?? codes).includes(code)}
            label={NAMES[code]}
            onChange={(v) => {
              const cur = c().codes ?? codes;
              updateWidget(props.w.id, { config: { codes: codes.filter((x) => (x === code ? v : cur.includes(x))) } });
            }}
          />
        )}
      </For>
      <Toggle value={!!c().live} onChange={(v) => updateWidget(props.w.id, { config: { live: v } })} label="Dólar interbancario en vivo" note="Yahoo, USD/UYU" />
    </div>
  );
}
