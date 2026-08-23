import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// The renderer lives in app/ and is loaded by the premium Electron main process
// either from the dev server (PREMIUM_VITE_URL) or from app/dist/index.html.
export default defineConfig({
  root: path.resolve(__dirname),
  base: "./",
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: path.resolve(__dirname, "dist"),
    emptyOutDir: true,
    sourcemap: true,
  },
});
