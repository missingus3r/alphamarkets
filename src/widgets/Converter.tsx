/** Calculator window: opened from the title bar; what was last picked stays in settings.calc. */
import { For, onSettled, Show } from "solid-js";
import { convertMoney, convertWeight, moneyUnits, parseAmount, WEIGHTS } from "../convert";
import * as f from "../format";
import type { Settings } from "../model";
import { Segmented } from "../parts";
import { fx, quotes, setCalcOpen, setState, state, uyuPerUsd, watchedIds } from "../store";
import { DEFAULTS, label } from "../symbols";

/** Indexes are points and currency pairs are rates, not things you buy in dollars: they stay out. */
const priced = (id: string) => !id.includes("^") && !id.endsWith("=X") && !id.includes("DX-Y");

export function CalculatorModal() {
  const c = () => state.settings.calc;
  const set = (patch: Partial<Settings["calc"]>) => setState((s) => void Object.assign(s.settings.calc, patch));
  const mode = () => c().mode;
  const units = () =>
    moneyUnits({
      mid: fx()?.erapi ?? null,
      uyuPerUsd: uyuPerUsd(),
      ids: [...new Set([...DEFAULTS.metals.slice(0, 5), ...watchedIds()])].filter(priced),
      price: (id) => quotes[id]?.price ?? null,
      currency: (id) => quotes[id]?.currency ?? null,
      label,
    });
  const from = () => c().from;
  const to = () => c().to;
  const amount = () => parseAmount(c().amount);
  const conv = (a: number) => {
    if (mode() === "weight") return convertWeight(a, from(), to());
    const u = units();
    return convertMoney(
      a,
      u.find((x) => x.id === from()),
      u.find((x) => x.id === to()),
    );
  };
  const result = () => (amount() == null ? null : conv(amount()!));
  const rate = () => conv(1);
  const unitName = (id: string) => (mode() === "weight" ? WEIGHTS.find((w) => w.id === id)?.label : units().find((u) => u.id === id)?.label) ?? id;
  // `selected` on each option (not `value` on the select): the select's value would be set before its options exist.
  const options = (cur: () => string) =>
    mode() === "weight" ? (
      <For each={WEIGHTS}>
        {(w) => (
          <option value={w.id} selected={w.id === cur()}>
            {w.label}
          </option>
        )}
      </For>
    ) : (
      <For each={["Monedas", "Metales", "Cripto y acciones"]}>
        {(g) => (
          <optgroup label={g}>
            {/* units() is rebuilt on every price tick: keyed by id so the options stay put. */}
            <For each={units().filter((u) => u.group === g)} keyed={(u) => u.id}>
              {(u) => (
                <option value={u().id} selected={u().id === cur()}>
                  {u().label}
                  {u().usd == null ? " (sin precio)" : ""}
                </option>
              )}
            </For>
          </optgroup>
        )}
      </For>
    );
  const close = () => setCalcOpen(false);
  let input!: HTMLInputElement;
  onSettled(() => {
    input.focus();
    input.select();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  });
  return (
    <div class="modal-scrim" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="modal calc" role="dialog" aria-modal="true" aria-label="Calculadora">
        <div class="modal-head">
          <h2>Calculadora</h2>
          <Segmented
            small
            value={mode()}
            options={[
              { value: "money", label: "Dinero" },
              { value: "weight", label: "Peso" },
            ]}
            onChange={(m) => set(m === "money" ? { mode: m, from: "cur:USD", to: "cur:UYU" } : { mode: m, from: "ozt", to: "g" })}
          />
          <button type="button" class="icon" title="Cerrar (Esc)" onClick={close}>
            ×
          </button>
        </div>
        <div class="conv">
          <div class="conv-row">
            <input ref={input} class="num conv-amount" inputmode="decimal" value={c().amount} onInput={(e) => set({ amount: e.currentTarget.value })} aria-label="Cantidad" />
            <select onChange={(e) => set({ from: e.currentTarget.value })} aria-label="De">
              {options(from)}
            </select>
          </div>
          <button type="button" class="icon conv-swap" title="Dar vuelta" onClick={() => set({ from: to(), to: from() })}>
            ⇅
          </button>
          <div class="conv-row">
            <output class="num conv-result">{result() == null ? "—" : f.price(result())}</output>
            <select onChange={(e) => set({ to: e.currentTarget.value })} aria-label="A">
              {options(to)}
            </select>
          </div>
          <Show when={rate() != null}>
            <p class="conv-rate dim">
              1 {unitName(from())} = <span class="num">{f.price(rate())}</span> {unitName(to())}
            </p>
          </Show>
          <Show when={amount() == null}>
            <p class="hint">Escribí una cantidad, por ejemplo 1.500 o 0,25.</p>
          </Show>
          <Show when={mode() === "money"}>
            <p class="hint">Los pesos salen con el dólar elegido en Ajustes › Monedas; cripto y acciones, con las que tenés en el panel.</p>
          </Show>
        </div>
      </div>
    </div>
  );
}
