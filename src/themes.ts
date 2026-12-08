import type { Settings, ThemeVars } from "./model";

export interface ThemePreset {
  id: string;
  name: string;
  note: string;
  light?: boolean;
  vars: ThemeVars;
  /** Fonts the preset suggests; applied when the preset is picked. */
  fontUi?: string;
  fontNum?: string;
}

export const PRESETS: ThemePreset[] = [
  {
    id: "grafito",
    name: "Grafito",
    note: "Tinta azulada con acento latón",
    vars: { bg: "#101318", surface: "#161a21", surface2: "#1d222b", line: "#262c37", text: "#e7eaf0", text2: "#aab2c0", dim: "#6f7889", accent: "#d4a84f", up: "#3ccf91", down: "#ff5d6c" },
  },
  {
    id: "medianoche",
    name: "Medianoche",
    note: "Azul profundo, acento cian",
    vars: { bg: "#0b1222", surface: "#111a2e", surface2: "#17223a", line: "#22304d", text: "#e3ebff", text2: "#a3b2d6", dim: "#6b7aa0", accent: "#5cc8ff", up: "#34d399", down: "#fb7185" },
  },
  {
    id: "cobre",
    name: "Cobre",
    note: "Marrón tostado, acento cobre",
    vars: { bg: "#15100e", surface: "#1d1613", surface2: "#261d19", line: "#36291f", text: "#f2e6dc", text2: "#c9b4a3", dim: "#8c7564", accent: "#e0894a", up: "#6fcf97", down: "#f2647a" },
  },
  {
    id: "terminal",
    name: "Terminal",
    note: "Fósforo ámbar, letra de máquina",
    fontUi: "Cascadia Mono",
    fontNum: "Cascadia Mono",
    vars: { bg: "#0d0b07", surface: "#15120c", surface2: "#1d1910", line: "#2c2617", text: "#ffd58a", text2: "#d9a94f", dim: "#8a6d35", accent: "#ffb000", up: "#a6e05a", down: "#ff6b4a" },
  },
  {
    id: "fosforo",
    name: "Fósforo",
    note: "Verde de monitor viejo",
    fontUi: "Consolas",
    fontNum: "Consolas",
    vars: { bg: "#050d08", surface: "#0a160e", surface2: "#0f1f14", line: "#183020", text: "#b8ffcf", text2: "#6fdc95", dim: "#3f8a5a", accent: "#39ff88", up: "#39ff88", down: "#ff5470" },
  },
  {
    id: "papel",
    name: "Papel",
    note: "Claro, para de día",
    light: true,
    vars: { bg: "#eeece6", surface: "#ffffff", surface2: "#f5f3ee", line: "#dedad0", text: "#1b1e23", text2: "#4b515a", dim: "#878c94", accent: "#1f5fbf", up: "#0f8a5f", down: "#c8323f" },
  },
  {
    id: "contraste",
    name: "Alto contraste",
    note: "Negro puro, colores al máximo",
    vars: { bg: "#000000", surface: "#000000", surface2: "#121212", line: "#5a5a5a", text: "#ffffff", text2: "#e0e0e0", dim: "#a0a0a0", accent: "#ffd400", up: "#00ff7f", down: "#ff3b3b" },
  },
];

export const UI_FONTS = ["Segoe UI Variable Text", "Bahnschrift", "Cascadia Mono", "Consolas", "Georgia", "Trebuchet MS", "system-ui"];
export const NUM_FONTS = ["Bahnschrift", "Bahnschrift SemiCondensed", "Bahnschrift Condensed", "Cascadia Mono", "Consolas", "Segoe UI Variable Display", "Georgia"];

/** Common up/down color pairs, for people who read red and green poorly or want another convention. */
export const UPDOWN: { name: string; up: string; down: string }[] = [
  { name: "Verde y rojo", up: "#3ccf91", down: "#ff5d6c" },
  { name: "Azul y naranja", up: "#4aa3ff", down: "#ff9f1c" },
  { name: "Rojo sube (Asia)", up: "#ff5d6c", down: "#3ccf91" },
  { name: "Blanco y gris", up: "#f2f2f2", down: "#7c7c7c" },
];

export function presetOf(id: string): ThemePreset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}

export function themeVars(s: Settings): ThemeVars {
  return { ...presetOf(s.theme).vars, ...s.overrides };
}

const fontStack = (f: string, fallback: string) => `"${f}", ${fallback}`;

/** Writes the theme into CSS variables on <html>. */
export function applyTheme(s: Settings) {
  const v = themeVars(s);
  const root = document.documentElement.style;
  for (const [k, val] of Object.entries(v)) root.setProperty(`--${k}`, val);
  root.setProperty("--font", fontStack(s.fontUi, '"Segoe UI", system-ui, sans-serif'));
  root.setProperty("--font-num", fontStack(s.fontNum, '"Segoe UI", system-ui, sans-serif'));
  root.setProperty("--fs", `${s.fontSize}px`);
  root.setProperty("--radius", `${s.radius}px`);
  root.setProperty("--gap", `${s.gap}px`);
  document.documentElement.dataset.card = s.cardStyle;
  document.documentElement.dataset.pattern = s.pattern;
  document.documentElement.style.colorScheme = presetOf(s.theme).light ? "light" : "dark";
}

/** Reads a resolved CSS variable (for the canvas charts). */
export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
}
