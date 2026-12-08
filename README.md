# AlphaMarkets

Panel de mercados en tiempo real para Windows: cripto, acciones, ETFs, metales y monedas (también en pesos
uruguayos), en widgets que movés y agrandás como quieras. Parte de **AlphaSuite** de [Tiny Moon Labs](https://tinymoonlabs.com),
junto a [AlphaTerm](https://github.com/missingus3r/alphaterm) y [AlphaDisk](https://github.com/missingus3r/alphadisk).

![AlphaMarkets](docs/captura.png)

## Qué tiene

- **Precios en vivo**: Binance para cripto y el canal en vivo de Yahoo Finance para acciones, ETFs, índices y
  metales, con reconexión sola. Opcional: Finnhub con tu propia clave.
- **Widgets**: lista de precios con mini gráfico y señal técnica (RSI y media de 50 días), gráfico de velas con
  medias, RSI y máximo histórico, metales por onza o por gramo, monedas en pesos, mapa de calor por valor de
  mercado, precio grande y cinta. Se arrastran, se agrandan y se ordenan.
- **Alertas de precio** (sube a, baja a, % en el día) con sonido y aviso de Windows.
- **Calculadora** entre monedas, cripto, acciones y metales.
- **Horario extendido de EE. UU.**: pre-apertura, post-cierre y sesión nocturna.
- **Temas**: 7 temas más colores, letras, esquinas y fondos a gusto.

## Compilar

Necesitás Node 20+, Rust estable y WebView2 (viene con Windows 11).

```bat
npm install
npx tauri dev            :: desarrollo (Vite en el puerto 1440)
build-release.bat        :: versión instalada con acceso directo en el escritorio
```

Pruebas: `cd src-tauri && cargo test` y `npx vitest run`.

## Cómo está hecho

Tauri 2 + Rust + SolidJS + Vite. Todo lo que trae datos corre en Rust (sin CORS ni claves en el navegador); la
interfaz solo dibuja. El panel se guarda en `%LOCALAPPDATA%\uy.alphamarkets.app\state.json`.

Los canales de Yahoo usados no son oficiales y pueden cambiar sin aviso. Nada de esto es consejo financiero.

## Licencia

MIT © missingus3r
