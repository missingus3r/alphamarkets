/** Alerts window: opened from the title bar or a list's bell (with that symbol already picked). */
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { distancePct, KIND_LABEL, kindFor } from "../alertRules";
import { parseAmount } from "../convert";
import * as f from "../format";
import type { AlertKind } from "../model";
import { SymbolPicker } from "../parts";
import { addAlert, alertModal, alertText, quotes, setAlertModal, setState, state, toast, watchedIds } from "../store";
import { fullName, label } from "../symbols";

function AlertForm(props: { symbol?: string }) {
  const [symbol, setSymbol] = createSignal(() => props.symbol ?? "");
  const [kind, setKind] = createSignal<AlertKind>("above");
  const [value, setValue] = createSignal("");
  const [note, setNote] = createSignal("");
  const isPct = () => kind() === "upPct" || kind() === "downPct";
  let input!: HTMLInputElement;
  // A symbol picked: start from its current price, so a small change makes the target.
  // The compute reads the price too, but only a new symbol does something: a live price must not overwrite what
  // is being typed.
  createEffect(
    () => ({ s: symbol(), p: quotes[symbol()]?.price, pct: isPct() }),
    ({ s, p, pct }, prev) => {
      if (prev && prev.s === s) return;
      if (s && p != null && !pct) setValue(f.price(p).replace(/\./g, ""));
      if (s) queueMicrotask(() => input?.focus());
    },
  );
  const create = () => {
    const v = parseAmount(value());
    if (!symbol()) return toast("Elegí un símbolo.", "error");
    if (v == null || v <= 0) return toast(isPct() ? "Escribí un porcentaje mayor que cero." : "Escribí un precio mayor que cero.", "error");
    // A price target on the wrong side would fire at once: pick the side from where the price is now.
    const k = isPct() ? kind() : kindFor(v, quotes[symbol()]?.price ?? null);
    addAlert({ symbol: symbol(), kind: k, value: v, note: note().trim() });
    toast(`Alerta creada: ${label(symbol())} ${KIND_LABEL[k].toLowerCase()} ${isPct() ? `${f.price(v, 2)} %` : f.price(v)}`);
    setValue("");
    setNote("");
  };
  return (
    <div class="alert-form">
      <Show
        when={symbol()}
        fallback={
          <>
            <SymbolPicker onPick={setSymbol} placeholder="¿De qué símbolo?" autofocus />
            <div class="chips">
              <For each={watchedIds().slice(0, 18)}>
                {(id) => (
                  <button type="button" class="chip" onClick={() => setSymbol(id)}>
                    {label(id)}
                  </button>
                )}
              </For>
            </div>
          </>
        }
      >
        <div class="alert-sym">
          <b>{label(symbol())}</b>
          <span class="dim">{fullName(symbol(), quotes[symbol()])}</span>
          <span class="num">ahora {f.price(quotes[symbol()]?.price)}</span>
          <button type="button" class="link" onClick={() => setSymbol("")}>
            cambiar
          </button>
        </div>
        <div class="alert-row">
          <select value={isPct() ? kind() : "price"} onChange={(e) => setKind(e.currentTarget.value === "price" ? "above" : (e.currentTarget.value as AlertKind))}>
            <option value="price">Llega al precio</option>
            <option value="upPct">{KIND_LABEL.upPct}</option>
            <option value="downPct">{KIND_LABEL.downPct}</option>
          </select>
          <input ref={input} class="num" inputmode="decimal" placeholder={isPct() ? "%" : "precio"} value={value()} onInput={(e) => setValue(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && create()} />
          <Show when={isPct()}>
            <span class="dim">%</span>
          </Show>
        </div>
        <input placeholder="Nota (opcional): por qué la pusiste" value={note()} onInput={(e) => setNote(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && create()} />
        <div class="alert-row">
          <button type="button" class="btn primary" onClick={create}>
            Crear alerta
          </button>
        </div>
      </Show>
    </div>
  );
}

export function AlertsModal() {
  const active = () => state.alerts.filter((a) => a.active);
  const fired = () => state.alerts.filter((a) => !a.active).sort((a, b) => (b.triggeredAt ?? 0) - (a.triggeredAt ?? 0));
  const remove = (id: string) =>
    setState((s) => {
      const i = s.alerts.findIndex((a) => a.id === id);
      if (i >= 0) s.alerts.splice(i, 1);
    });
  const rearm = (id: string) =>
    setState((s) => {
      const a = s.alerts.find((x) => x.id === id);
      if (a) Object.assign(a, { active: true, triggeredAt: null, triggeredPrice: null });
    });
  const close = () => setAlertModal(null);
  onSettled(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  });
  return (
    <div class="modal-scrim" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="modal" role="dialog" aria-modal="true" aria-label="Alertas de precio">
        <div class="modal-head">
          <h2>Alertas de precio</h2>
          <button type="button" class="icon" title="Cerrar (Esc)" onClick={close}>
            ×
          </button>
        </div>
        {/* Keyed by the symbol it opened with: the bell of another row starts a fresh form. */}
        <Show when={alertModal()} keyed>
          {(m) => <AlertForm symbol={m.symbol} />}
        </Show>
        <div class="modal-list">
          <Show when={!active().length && !fired().length}>
            <p class="empty">Todavía no hay alertas.</p>
          </Show>
          <Show when={active().length}>
            <div class="alert-sep">Esperando</div>
          </Show>
          <For each={active()}>
            {(a) => {
              const d = () => distancePct(a, quotes[a.symbol]);
              return (
                <div class="alert-item" title={a.note}>
                  <span class="alert-text">
                    {alertText(a)}
                    <Show when={a.note}>
                      <small class="dim"> · {a.note}</small>
                    </Show>
                  </span>
                  <span class="num dim">{d() == null ? "—" : `falta ${f.price(Math.max(0, d()!), 2)} %`}</span>
                  <button type="button" class="icon danger" title="Borrar la alerta" onClick={() => remove(a.id)}>
                    ×
                  </button>
                </div>
              );
            }}
          </For>
          <Show when={fired().length}>
            <div class="alert-sep">Disparadas</div>
            <For each={fired()}>
              {(a) => (
                <div class="alert-item fired" title={a.note}>
                  <span class="alert-text">{alertText(a)}</span>
                  <span class="num dim">{a.triggeredAt ? `${f.dayTime(a.triggeredAt)} a ${f.price(a.triggeredPrice)}` : ""}</span>
                  <button type="button" class="icon" title="Volver a activarla" onClick={() => rearm(a.id)}>
                    ↺
                  </button>
                  <button type="button" class="icon danger" title="Borrar la alerta" onClick={() => remove(a.id)}>
                    ×
                  </button>
                </div>
              )}
            </For>
          </Show>
        </div>
      </div>
    </div>
  );
}
