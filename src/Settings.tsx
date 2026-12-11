import { createSignal, For, reconcile, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { api } from "./api";
import { DEFAULT_SETTINGS, defaultState, mergeState } from "./defaults";
import * as f from "./format";
import type { FeedStatus, ThemeVars } from "./model";
import { Field, Segmented, Slider, Toggle } from "./parts";
import { exportState, feeds, fx, fxLoading, now, refreshFx, setState, state, toast } from "./store";
import { NUM_FONTS, presetOf, PRESETS, themeVars, UI_FONTS, UPDOWN } from "./themes";

type Section = "look" | "sources" | "fx" | "alerts" | "data";
const SECTIONS: { id: Section; label: string }[] = [
  { id: "look", label: "Apariencia" },
  { id: "sources", label: "Fuentes de datos" },
  { id: "fx", label: "Monedas" },
  { id: "alerts", label: "Alertas" },
  { id: "data", label: "Panel y datos" },
];

const set = <K extends keyof typeof state.settings>(k: K, v: (typeof state.settings)[K]) => setState((s) => void (s.settings[k] = v));

function Block(props: { title: string; note?: string; children: JSX.Element }) {
  return (
    <section class="block">
      <h3>{props.title}</h3>
      <Show when={props.note}>
        <p class="block-note">{props.note}</p>
      </Show>
      {props.children}
    </section>
  );
}

// ── Apariencia ─────────────────────────────────────────────────────────────────────────────────────────

const COLOR_FIELDS: { k: keyof ThemeVars; label: string }[] = [
  { k: "accent", label: "Acento" },
  { k: "up", label: "Sube" },
  { k: "down", label: "Baja" },
  { k: "bg", label: "Fondo" },
  { k: "surface", label: "Widgets" },
  { k: "text", label: "Texto" },
];

function Look() {
  const v = () => themeVars(state.settings);
  const pick = (id: string) => {
    const p = presetOf(id);
    setState((s) => void Object.assign(s.settings, { theme: id, overrides: {}, fontUi: p.fontUi ?? DEFAULT_SETTINGS.fontUi, fontNum: p.fontNum ?? DEFAULT_SETTINGS.fontNum }));
  };
  const setColor = (k: keyof ThemeVars, val: string | undefined) =>
    setState((s) => {
      if (val == null) delete s.settings.overrides[k];
      else s.settings.overrides[k] = val;
    });
  return (
    <>
      <Block title="Tema">
        <div class="presets">
          <For each={PRESETS}>
            {(p) => (
              <button type="button" class={["preset", { on: state.settings.theme === p.id }]} onClick={() => pick(p.id)} style={{ background: p.vars.bg, color: p.vars.text }}>
                <span class="preset-swatch" style={{ background: p.vars.surface }}>
                  <i style={{ background: p.vars.accent }} />
                  <i style={{ background: p.vars.up }} />
                  <i style={{ background: p.vars.down }} />
                </span>
                <b style={{ "font-family": `"${p.fontNum ?? "Bahnschrift"}"` }}>{p.name}</b>
                <small style={{ color: p.vars.dim }}>{p.note}</small>
              </button>
            )}
          </For>
        </div>
      </Block>
      <Block title="Colores" note="Cambian el tema elegido. «Volver» deja el color del tema.">
        <div class="colors">
          <For each={COLOR_FIELDS}>
            {(c) => (
              <label class="color-field">
                <input type="color" value={v()[c.k]} onInput={(e) => setColor(c.k, e.currentTarget.value)} />
                <span>{c.label}</span>
                <Show when={state.settings.overrides[c.k]}>
                  <button type="button" class="link" onClick={() => setColor(c.k, undefined)}>
                    volver
                  </button>
                </Show>
              </label>
            )}
          </For>
        </div>
        <Field label="Sube y baja" note="Pares listos">
          <div class="chips">
            <For each={UPDOWN}>
              {(u) => (
                <button
                  type="button"
                  class="chip"
                  onClick={() => {
                    setColor("up", u.up);
                    setColor("down", u.down);
                  }}
                >
                  <i class="dot" style={{ background: u.up }} />
                  <i class="dot" style={{ background: u.down }} />
                  {u.name}
                </button>
              )}
            </For>
          </div>
        </Field>
      </Block>
      <Block title="Letra">
        <Field label="Textos">
          <select onChange={(e) => set("fontUi", e.currentTarget.value)}>
            <For each={UI_FONTS}>
              {(x) => (
                <option value={x} selected={x === state.settings.fontUi}>
                  {x}
                </option>
              )}
            </For>
          </select>
        </Field>
        <Field label="Números" note="Precios y porcentajes">
          <span class="font-row">
            <select onChange={(e) => set("fontNum", e.currentTarget.value)}>
              <For each={NUM_FONTS}>
                {(x) => (
                  <option value={x} selected={x === state.settings.fontNum}>
                    {x}
                  </option>
                )}
              </For>
            </select>
            <span class="num font-sample">98.412,57 +2,31 %</span>
          </span>
        </Field>
        <Field label="Tamaño">
          <Slider value={state.settings.fontSize} min={11} max={17} unit=" px" onChange={(x) => set("fontSize", x)} />
        </Field>
      </Block>
      <Block title="Widgets">
        <Field label="Estilo">
          <Segmented
            value={state.settings.cardStyle}
            options={[
              { value: "flat", label: "Plano" },
              { value: "line", label: "Con borde" },
              { value: "raised", label: "Elevado" },
              { value: "glass", label: "Vidrio" },
            ]}
            onChange={(x) => set("cardStyle", x)}
          />
        </Field>
        <Field label="Fondo del panel">
          <Segmented
            value={state.settings.pattern}
            options={[
              { value: "none", label: "Liso" },
              { value: "dots", label: "Puntos" },
              { value: "grid", label: "Cuadrícula" },
            ]}
            onChange={(x) => set("pattern", x)}
          />
        </Field>
        <Field label="Esquinas">
          <Slider value={state.settings.radius} min={0} max={22} unit=" px" onChange={(x) => set("radius", x)} />
        </Field>
        <Field label="Separación">
          <Slider value={state.settings.gap} min={2} max={24} unit=" px" onChange={(x) => set("gap", x)} />
        </Field>
        <Field label="Alto de fila" note="La unidad de la grilla">
          <Slider value={state.settings.rowHeight} min={24} max={56} unit=" px" onChange={(x) => set("rowHeight", x)} />
        </Field>
        <Toggle value={state.settings.flash} onChange={(x) => set("flash", x)} label="Destello al cambiar un precio" note="Verde si sube, rojo si baja" />
        <Toggle value={state.settings.compact} onChange={(x) => set("compact", x)} label="Acomodar solo hacia arriba" note="Los widgets suben a llenar los huecos" />
      </Block>
    </>
  );
}

// ── Fuentes ────────────────────────────────────────────────────────────────────────────────────────────

function Status(props: { s: FeedStatus | undefined }) {
  const label = () => ({ off: "Apagada", connecting: "Conectando…", live: "En vivo", error: "Con error" })[props.s?.state ?? "off"];
  return (
    <span class={`status ${props.s?.state ?? "off"}`}>
      <i />
      {label()}
      <Show when={props.s && props.s.state !== "off"}>
        <small>
          {props.s!.symbols} símbolos · {props.s!.msgs.toLocaleString("es-UY")} datos · último {f.ago(props.s!.lastMsg, now())}
        </small>
      </Show>
      <Show when={props.s?.error}>
        <small class="err">{props.s!.error}</small>
      </Show>
    </span>
  );
}

function Sources() {
  const s = () => state.settings.sources;
  const setS = <K extends keyof typeof state.settings.sources>(k: K, v: (typeof state.settings.sources)[K]) => setState((st) => void (st.settings.sources[k] = v));
  const st = (n: string) => feeds().find((x) => x.name === n);
  const [showKey, setShowKey] = createSignal(false);
  // What is being typed, until it is committed on change: a re-run of the field's bindings must not erase it.
  const [keyDraft, setKeyDraft] = createSignal(() => s().finnhubKey);
  const [testing, setTesting] = createSignal(false);
  const test = async () => {
    setTesting(true);
    try {
      toast(await api.testFinnhub(s().finnhubKey), "up");
    } catch (e) {
      toast(String(e), "error");
    } finally {
      setTesting(false);
    }
  };
  const importKey = async () => {
    const k = await api.dashboardFinnhubKey().catch(() => null);
    if (k) {
      setS("finnhubKey", k);
      toast("Clave de Finnhub copiada del System Dashboard.", "up");
    } else toast("No encontré una clave de Finnhub en el System Dashboard.", "error");
  };
  return (
    <>
      <Block title="En vivo" note="Conexiones abiertas que mandan cada precio apenas cambia.">
        <div class="source">
          <div class="source-head">
            <Toggle value={s().binance} onChange={(v) => setS("binance", v)} label="Binance" note="Cripto (los símbolos «en Binance»). Gratis, sin clave, cada segundo." />
            <Status s={st("binance")} />
          </div>
        </div>
        <div class="source">
          <div class="source-head">
            <Toggle
              value={s().yahoo}
              onChange={(v) => setS("yahoo", v)}
              label="Yahoo Finance"
              note="Acciones, ETFs, metales (futuros), índices, monedas y la cripto que no está en Binance. Gratis, sin clave. Canal no oficial: si Yahoo lo cambia, quedan las consultas."
            />
            <Status s={st("yahoo")} />
          </div>
        </div>
        <div class="source">
          <div class="source-head">
            <span class="toggle-text">
              Finnhub
              <small>Acciones y ETFs de EE. UU. Gratis con clave: hasta ~50 símbolos y una sola conexión por clave (si el System Dashboard la usa a la vez, se pisan).</small>
            </span>
            <Status s={st("finnhub")} />
          </div>
          <Field label="Clave">
            <span class="key-row">
              <input
                type={showKey() ? "text" : "password"}
                value={keyDraft()}
                placeholder="Pegá la clave de finnhub.io"
                onInput={(e) => setKeyDraft(e.currentTarget.value)}
                onChange={(e) => setS("finnhubKey", e.currentTarget.value.trim())}
                spellcheck="false"
              />
              <button type="button" class="btn ghost" onClick={() => setShowKey(!showKey())}>
                {showKey() ? "Ocultar" : "Ver"}
              </button>
              <button type="button" class="btn" onClick={test} disabled={!s().finnhubKey || testing()}>
                {testing() ? "Probando…" : "Probar"}
              </button>
              <button type="button" class="btn ghost" onClick={importKey}>
                Traer del System Dashboard
              </button>
            </span>
          </Field>
          <Field label="Acciones de EE. UU. en vivo por" note="Lo demás (metales, índices) sigue por Yahoo">
            <Segmented
              value={s().stockStream}
              options={[
                { value: "yahoo", label: "Yahoo" },
                { value: "finnhub", label: "Finnhub" },
              ]}
              onChange={(v) => {
                if (v === "finnhub" && !s().finnhubKey) toast("Primero pegá la clave de Finnhub.", "error");
                setS("stockStream", v);
              }}
            />
          </Field>
        </div>
      </Block>
      <Block title="Consultas" note="Pedidos cada tanto: la primera foto de cada precio, el historial de los gráficos y la red de seguridad si el canal en vivo pierde un símbolo.">
        <div class="source">
          <div class="source-head">
            <span class="toggle-text">
              Yahoo Finance (consultas)
              <small>Precio, cierre anterior, rango del día e historial.</small>
            </span>
            <Status s={st("poll")} />
          </div>
          <Field label="Cada">
            <Slider value={s().pollSecs} min={15} max={300} step={15} unit=" s" onChange={(v) => setS("pollSecs", v)} />
          </Field>
        </div>
        <div class="source">
          <div class="source-head">
            <span class="toggle-text">
              DolarAPI y ER-API
              <small>Monedas en pesos uruguayos: compra y venta (DolarAPI) y el tipo medio internacional (ER-API).</small>
            </span>
            <span class={`status ${fx() ? (fx()!.dolarapiError || fx()!.erapiError ? "error" : "live") : "off"}`}>
              <i />
              {fx() ? `Último pedido ${f.ago(fx()!.fetchedAt, now())}` : "Sin pedir todavía"}
              <Show when={fx()?.dolarapiError}>
                <small class="err">DolarAPI: {fx()!.dolarapiError}</small>
              </Show>
              <Show when={fx()?.erapiError}>
                <small class="err">ER-API: {fx()!.erapiError}</small>
              </Show>
            </span>
          </div>
        </div>
      </Block>
    </>
  );
}

// ── Monedas ────────────────────────────────────────────────────────────────────────────────────────────

function Fx() {
  const [time, setTime] = createSignal(() => state.settings.fx.openTime);
  return (
    <Block title="Monedas" note="El dólar, el euro, el real y el peso argentino cambian una vez por día: se piden al abrir la app y cada día hábil a la hora de apertura.">
      <Field label="Hora de apertura" note="Hora de Montevideo, de lunes a viernes">
        <input
          type="time"
          value={time()}
          onInput={(e) => setTime(e.currentTarget.value)}
          onChange={(e) => setState((s) => void (s.settings.fx.openTime = e.currentTarget.value || "10:00"))}
        />
      </Field>
      <Field label="Dólar para pasar metales a pesos">
        <Segmented
          value={state.settings.fx.uyuRate}
          options={[
            { value: "venta", label: "Venta (DolarAPI)" },
            { value: "mid", label: "Medio (ER-API)" },
          ]}
          onChange={(v) => setState((s) => void (s.settings.fx.uyuRate = v))}
        />
      </Field>
      <button type="button" class="btn" onClick={refreshFx} disabled={fxLoading()}>
        {fxLoading() ? "Actualizando…" : "Actualizar ahora"}
      </button>
    </Block>
  );
}

// ── Alertas ────────────────────────────────────────────────────────────────────────────────────────────

function AlertsSettings() {
  return (
    <Block title="Alertas" note="Una alerta suena una sola vez y queda en «Disparadas» hasta que la vuelvas a activar.">
      <Toggle value={state.settings.alerts.sound} onChange={(v) => setState((s) => void (s.settings.alerts.sound = v))} label="Sonido" />
      <Toggle value={state.settings.alerts.notify} onChange={(v) => setState((s) => void (s.settings.alerts.notify = v))} label="Aviso de Windows" note="Aparece aunque la ventana esté minimizada" />
      <button
        type="button"
        class="btn"
        onClick={async () => {
          const { sendNotification, isPermissionGranted, requestPermission } = await import("@tauri-apps/plugin-notification");
          let ok = await isPermissionGranted();
          if (!ok) ok = (await requestPermission()) === "granted";
          if (ok) sendNotification({ title: "AlphaMarkets", body: "Así se ven los avisos de las alertas." });
          else toast("Windows no dio permiso para avisos.", "error");
        }}
      >
        Probar el aviso
      </button>
    </Block>
  );
}

// ── Datos ──────────────────────────────────────────────────────────────────────────────────────────────

function Data() {
  const [text, setText] = createSignal("");
  const [confirmReset, setConfirmReset] = createSignal(false);
  const copy = async () => {
    await navigator.clipboard.writeText(exportState());
    toast("Copié el panel completo (widgets, ajustes y alertas) al portapapeles.", "up");
  };
  const load = () => {
    try {
      const parsed = JSON.parse(text());
      if (!parsed || !Array.isArray(parsed.widgets)) throw new Error("no tiene widgets");
      setState(reconcile(mergeState(parsed)));
      setText("");
      toast("Panel importado.", "up");
    } catch (e) {
      toast(`Eso no es un panel de AlphaMarkets: ${e instanceof Error ? e.message : e}`, "error");
    }
  };
  return (
    <>
      <Block title="Copiar y pasar" note="Para llevar el panel a otra PC o guardar una copia: incluye widgets, ajustes, alertas y la clave de Finnhub.">
        <button type="button" class="btn" onClick={copy}>
          Copiar el panel
        </button>
        <textarea class="num" rows={5} placeholder="Pegá acá un panel copiado y tocá «Cargar este panel»" value={text()} onInput={(e) => setText(e.currentTarget.value)} />
        <button type="button" class="btn" onClick={load} disabled={!text().trim()}>
          Cargar este panel
        </button>
      </Block>
      <Block title="Volver al panel de fábrica" note="Reemplaza los widgets y los ajustes por los de fábrica. Las alertas y la clave de Finnhub se conservan.">
        <Show
          when={confirmReset()}
          fallback={
            <button type="button" class="btn danger" onClick={() => setConfirmReset(true)}>
              Volver al panel de fábrica
            </button>
          }
        >
          <p>¿Seguro? Tu acomodo actual se pierde (copialo antes si lo querés guardar).</p>
          <span class="key-row">
            <button
              type="button"
              class="btn danger"
              onClick={() => {
                const d = defaultState();
                d.alerts = state.alerts.slice();
                d.settings.sources.finnhubKey = state.settings.sources.finnhubKey;
                setState(reconcile(d));
                setConfirmReset(false);
                toast("Panel de fábrica restaurado.");
              }}
            >
              Sí, volver al de fábrica
            </button>
            <button type="button" class="btn ghost" onClick={() => setConfirmReset(false)}>
              Cancelar
            </button>
          </span>
        </Show>
      </Block>
    </>
  );
}

export function Settings() {
  const [sec, setSec] = createSignal<Section>("look");
  return (
    <div class="settings">
      <nav class="settings-nav">
        <For each={SECTIONS}>
          {(s) => (
            <button type="button" class={{ on: sec() === s.id }} onClick={() => setSec(s.id)}>
              {s.label}
            </button>
          )}
        </For>
      </nav>
      <div class="settings-body">
        <Show when={sec() === "look"}>
          <Look />
        </Show>
        <Show when={sec() === "sources"}>
          <Sources />
        </Show>
        <Show when={sec() === "fx"}>
          <Fx />
        </Show>
        <Show when={sec() === "alerts"}>
          <AlertsSettings />
        </Show>
        <Show when={sec() === "data"}>
          <Data />
        </Show>
      </div>
    </div>
  );
}
