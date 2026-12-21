// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // In development the API runs separately; the built app is served by the API itself.
    proxy: { "/api": "http://localhost:8080", "/config.json": "http://localhost:8080", "/healthz": "http://localhost:8080" },
  },
  build: { outDir: "dist", sourcemap: true },
});
