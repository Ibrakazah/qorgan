import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The build goes straight into the FastAPI static folder: `make demo` serves it with no Node at runtime,
// and everything (fonts included) is bundled, so the demo works offline.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: "../app/static/site", emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { proxy: { "/api": "http://localhost:8000", "/health": "http://localhost:8000" } },
});
