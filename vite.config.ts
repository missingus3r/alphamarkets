import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";

// Tauri expects a fixed port. 1440: AlphaTerm owns 1420 and AlphaDisk 1430.
export default defineConfig({
  plugins: [solid()],
  clearScreen: false,
  server: { port: 1440, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: { target: "es2022", sourcemap: false },
});
