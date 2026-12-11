import { createRenderEffect, For, Show } from "solid-js";
import { render } from "@solidjs/web";
import { Grid } from "./Grid";
import { Settings } from "./Settings";
import { alertModal, calcOpen, page, ready, setState, start, state, toasts } from "./store";
import { AlertsModal } from "./widgets/Alerts";
import { CalculatorModal } from "./widgets/Converter";
import type { Settings as SettingsState } from "./model";
import { applyTheme } from "./themes";
import { TitleBar } from "./TitleBar";
import "./styles.css";

function App() {
  // The theme is a DOM binding (CSS variables on <html>): a render effect writes it before the user effects run,
  // so a chart that rebuilds on the same change already reads the new colors.
  createRenderEffect(
    () => JSON.parse(JSON.stringify(state.settings)) as SettingsState,
    (s) => applyTheme(s),
  );
  return (
    <>
      <TitleBar />
      <main class="main">
        <Show when={ready()} fallback={<div class="boot">Conectando con los mercados…</div>}>
          <Show when={page() === "panel"} fallback={<Settings />}>
            <Grid />
          </Show>
        </Show>
      </main>
      <Show when={calcOpen()}>
        <CalculatorModal />
      </Show>
      <Show when={alertModal()}>
        <AlertsModal />
      </Show>
      <div class="toasts" aria-live="polite">
        <For each={toasts()}>{(t) => <div class={`toast ${t.kind}`}>{t.text}</div>}</For>
      </div>
    </>
  );
}

render(() => <App />, document.getElementById("root")!);
// Development only: lets tests over CDP read and set the state.
if (import.meta.env.DEV) Object.assign(window, { __am: { state, setState } });
start();
