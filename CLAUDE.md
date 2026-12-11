# AlphaMarkets

Panel de mercados en tiempo real para Windows: cripto, acciones, ETFs, metales y monedas en pesos uruguayos, en
widgets que se mueven y se agrandan, con temas, alertas de precio y señales técnicas (RSI y media de 50 días).
Mismo stack que AlphaTerm y AlphaDisk: Tauri 2 + Rust + Solid 2 (`solid-js` + `@solidjs/web`, plugin
`@solidjs/vite-plugin`) + Vite. Solo en español (sin i18n, a pedido del
usuario). Para qué es: ver todo en vivo y decidir cuándo comprar y vender.

## Cómo está armado

- **Rust (`src-tauri/src`)** trae todos los datos (sin CORS ni claves en el navegador):
  - `quote.rs`: `Hub`, una cotización por id. Los feeds aplican actualizaciones parciales (`Update`); un precio más
    viejo que el que hay solo llena campos vacíos. `lib.rs` emite cada 200 ms el evento `quotes` con lo que cambió y
    cada 1 s `feed-status` si cambió.
  - `feeds.rs`: un websocket por fuente con reconexión (pausa 2 s → 60 s). `route` decide quién transmite cada id.
    - `binance`: `wss://stream.binance.com:9443/stream?streams=<par>@miniTicker/…` (ids `bn:BTCUSDT`). Cambio = contra
      la apertura de 24 h.
    - `yahoo`: `wss://streamer.finance.yahoo.com/?version=2`, mensajes JSON con protobuf en base64 (`proto.rs`,
      decodificado a mano; campos de `pricing.proto` de yfinance). Ids `yf:AAPL`, `yf:GC=F`, `yf:UYU=X`, `yf:^GSPC`.
      Canal no oficial: transmite también los sábados (cripto) y queda callado con todo cerrado.
    - `finnhub` (opcional, con clave): solo tickers simples de EE. UU. (`is_plain_ticker`) si
      `stockStream = "finnhub"`. Una conexión por clave: choca con el System Dashboard si lo usa al mismo tiempo.
    - `poll`: foto de Yahoo (`/v8/finance/chart`) de cada id `yf:` cada `pollSecs` (15–3600): primer precio, cierre
      anterior, rango del día y estado del mercado (`currentTradingPeriod`). Fuera del horario normal toma el
      precio de la última vela extendida.
  - **Horario de 23 h** (Nasdaq y NYSE Arca desde el 6/12/2026): pre-apertura 4:00, normal 9:30–16:00, post-cierre
    hasta 20:00, pausa 20–21, **sesión nocturna** 21:00–4:00 de Nueva York (domingo a la noche → viernes a la
    mañana). Yahoo no la lista en `currentTradingPeriod`: `rest::us_overnight` (con `ny_offset`, horario de verano
    calculado a mano) da el estado `night` a acciones/ETF de EE. UU. (`EQUITY`/`ETF` con zona `America/New_York`,
    o `is_plain_ticker` en el canal). Fuera del horario normal el cambio del día lo calcula el hub (el `change` de
    Yahoo es de la sesión normal); en pre-apertura y nocturna, contra el último cierre normal (`regularMarketPrice`).
    El historial intradía (1D, 5D, 1M) pide `includePrePost=true`.
  - `rest.rs`: historial (`history`, Yahoo o klines de Binance según el id), búsqueda (Yahoo + pares USDT de
    Binance), monedas (`fx`: DolarAPI compra/venta + ER-API medio, todo en UYU).
  - `commands.rs`: `load_state`/`save_state` (un JSON opaco en `%LOCALAPPDATA%\uy.alphamarkets.app\state.json`,
    escritura atómica), `configure`, `snapshot`, `test_finnhub`, `dashboard_finnhub_key` (lee la clave «Finnhub» de
    `Desktop\system_dashboard_widget\config.json`).
- **Interfaz (`src`)**:
  - `store.ts`: el estado persistido (`AppState`: widgets, settings, alertas), las cotizaciones en vivo, cachés de
    mini gráficos (1 día, 5 min) y cierres diarios (6 meses, 1 h) con cola de 3 pedidos, monedas, alertas (sonido +
    aviso de Windows por `tauri-plugin-notification`). `watchedIds()` junta todo lo que hay en pantalla y manda
    `configure` 250 ms después del último cambio. Guarda 500 ms después del último cambio.
  - `layout.ts`: grilla de 12 columnas, `settle` (el arrastrado queda fijo, los demás bajan; con `compact` suben a
    los huecos) y `findSpot`. `Grid.tsx`: arrastre por el encabezado, tamaño por la esquina; la vista previa es
    exactamente `dropLayout`, lo mismo que se aplica al soltar.
  - Widgets (`src/widgets`): lista de precios (mini gráfico, señal, rango, volumen; al pasar el mouse, campanita y
    ×), metales (onza/gramo, en pesos, relación oro/plata), gráfico (lightweight-charts 5: velas/área, medias 20/50,
    RSI en un segundo panel, última vela en vivo, «sigue a la lista», rangos 1D…5A y **Máx** = todo el historial, con
    el máximo histórico como línea punteada y la distancia a él), precio grande, mapa de calor, monedas y cinta. Cada
    uno tiene `View` y opcional `Config` (el engranaje), registrados en `Grid.tsx` (`VIEWS`) y `defaults.ts`
    (`WIDGET_KINDS`). Los widgets con lista tienen un **+** (`AddSymbols` en `parts.tsx`): sugerencias por grupo
    (`SUGGESTIONS` en `symbols.ts`) que se prenden y apagan, más un buscador. Lista, metales y cinta tienen además un
    botón de **orden** (`SortMenu`, `config.sort`, `sortIds` en `store.ts`): como se agregaron, lo que vale, precio,
    más suba, más baja. Ordena solo la vista; `config.ids` guarda el orden manual.
  - Mapa de calor: **treemap** (`treemap.ts`, squarified; `heatLayout`) con tamaño por `config.sizeBy`: valor de
    mercado (por defecto), precio o igual. Por defecto **agrupado por tipo** (`groupOf` en `symbols.ts`; cada bloque
    con área según cuántos símbolos tiene) y **suavizado** (raíz del valor): con proporción exacta y sin grupos, el oro
    estimado y Apple tapaban a toda la cripto menos el BTC (5/12). `config.grouped`/`config.exact`
    lo apagan. Sin dato → la mediana de su grupo, recuadro punteado claro por dentro (`::after`; un borde externo se perdía con la separación) y «sin valor de mercado» si entra.
  - Valor de mercado: `market_caps` en Rust (`caps.rs`, Yahoo `/v7/finance/quote`: `marketCap`, o `netAssets` en
    los ETF; pide cookie de `fc.yahoo.com` + `getcrumb` a mano, sin el feature `cookies` de reqwest, y los reusa
    12 h). En la interfaz `needCaps`/`marketValue` (cada 6 h). El oro (`GC=F`) no tiene: se estima con las 216.265 t
    extraídas en la historia (World Gold Council, fin de 2024) × precio de la onza.
  - Alertas y calculadora son **ventanas modales**, con botón en la barra de arriba. Alertas (`widgets/Alerts.tsx`,
    `alertModal`): la cuenta de activas y un «!» si alguna se disparó en la última hora; la campanita de una fila la
    abre con ese símbolo elegido. Calculadora (`widgets/Converter.tsx`, `calcOpen`, lógica en `convert.ts`): dinero
    entre monedas, cripto, acciones y metales por onza/gramo/kilo (todo vía su valor en dólares; usa lo que hay en
    el panel más los metales principales) y peso entre onza troy, gramo, kilo, libra, onza común; lo último elegido
    queda en `settings.calc`. Las dos fueron widgets hasta el 5/12: `mergeState` saca los guardados y compacta.
  - Máximo histórico: `needAth`/`athOf` en `store.ts` (el máximo de `history(id, "max")`, cada 6 h, o el precio de hoy
    si lo supera). `history` con `max`: Yahoo mensual; un par de Binance pide antes `<BASE>-USD` a Yahoo (más años).
  - `themes.ts`: 7 temas (Grafito por defecto: tinta azulada con acento latón y números en Bahnschrift) +
    colores propios, letras, tamaño, esquinas, separación, alto de fila, estilo de widget (plano, borde, elevado,
    vidrio) y fondo (liso, puntos, cuadrícula). Todo va a variables CSS en `<html>`.
  - `schedule.ts`: las monedas se piden al abrir y en cada apertura hábil (`fx.openTime`, 10:00 por defecto); si una
    fuente falló, se reintenta cada 10 min.
  - `indicators.ts` (SMA, RSI de Wilder, `signal`), `alertRules.ts` (sube a, baja a, sube/baja % en el día; una alerta
    se dispara una vez y queda en «Disparadas» hasta reactivarla).

## Cómo correr

- Rust no está en el PATH: anteponer `PATH="$HOME/.cargo/bin:$PATH"`.
- Tests: `cd src-tauri && cargo test` (hub, protobuf con un mensaje real, rutas de feeds, URLs) y `npx vitest run`
  (grilla, indicadores, alertas, horario de monedas, calculadora, treemap). Tipos: `npx tsc --noEmit`.
- Desarrollo: `npx tauri dev -- -- --cdp-port 9341`. Vite usa el puerto fijo **1440** (AlphaTerm 1420, AlphaDisk 1430).
  Con CDP: `node scripts/cdp.mjs shot <png>` y `node scripts/cdp.mjs eval "<js>"`; en desarrollo
  `window.__am = { state, setState }` deja leer y cambiar el estado desde ahí (`setState(s => { s.x = … })`: en
  Solid 2 el setter recibe un borrador, no hay setters por ruta).
- Versión instalada: `build-release.bat` (CRLF) = `npx tauri build --no-bundle` + `node scripts/install.mjs`: copia el
  exe a `%LOCALAPPDATA%\AlphaMarkets\versiones\<v>` y crea/actualiza el acceso directo «AlphaMarkets <v>» del
  escritorio (y los anclados a la barra). No borra versiones viejas. El panel vive aparte (state.json), así que
  todas las versiones abren con el mismo.
- Repo público: github.com/missingus3r/alphamarkets (MIT). Sin app-versions todavía.

## Gotchas

- Las versiones del crate `tauri` y de `@tauri-apps/api`/`cli` tienen que coincidir en major.minor (hoy 2.13): si no,
  `tauri dev` avisa «version mismatched».
- Yahoo responde 429 sin un user agent de navegador (`rest::client`).
- Binance no tiene Monero: XMR va por Yahoo (`yf:XMR-USD`). El oro en vivo las 24 h es PAXG (`bn:PAXGUSDT`, token
  respaldado por oro físico); los futuros (`GC=F`, `SI=F`, …) cotizan casi 24 h de domingo a viernes.
- El cobre (`HG=F`) cotiza por libra, los demás metales por onza troy: `GRAMS_PER_UNIT` en `symbols.ts`.
- `<select value={…}>` con opciones de un `<For>` no queda elegido (Solid pone el valor antes de que existan las
  opciones): marcar `selected` en cada `<option>`. Si la lista se rearma en cada tick (la calculadora), `keyed` por
  id para que las opciones no se recreen.
- Solid 2: una escritura se ve recién al terminar la tanda (microtarea) o tras `flush()`; por eso `onQuotes` hace
  `flush()` antes de revisar alertas y el gráfico guarda las velas en una variable común además de la señal.
- Solid 2: en `createEffect(calculo, aplicar)` todo lo reactivo se lee en `calculo`; leer el estado dentro de
  `aplicar` da el aviso STRICT_READ_UNTRACKED. Los efectos no comparan valores: comparar con `prev` en `aplicar`.
  El tema va en un `createRenderEffect` (corre antes que los efectos comunes) para que el gráfico, al rearmarse,
  lea los colores nuevos.
- Solid 2 avisa (IMMUTABLE_UPDATE_IN_STORE) si se reemplaza un objeto o arreglo del store por una copia: cambiar el
  borrador en el lugar (`assignInPlace`/`putEntry` en `store.ts`). Volver al panel de fábrica o importar uno sí
  reemplaza los widgets (ids nuevos) y ese aviso ahí es esperado.
- Solid 2: en `<For keyed={…}>` el hijo recibe un accesor (`u()`); `aria-*` booleanos van como `"true"`/`"false"`
  (un `false` saca el atributo).
- lightweight-charts dibuja en UTC: `chartTime` (Chart.tsx) corre las velas intradía a la hora de la PC; las
  diarias no (su fecha es el día). Al recargar el historial (cada 5 min) se conservan las velas en vivo más nuevas
  que lo que trae la fuente.
- La clase del estado «24h» en CSS se escribe `.mdot.\32 4h` (un nombre de clase que empieza con número).
- El destructive-guard bloquea `rm -r` en Bash: pedir permiso y usar PowerShell `Remove-Item` explicando qué se borra.
