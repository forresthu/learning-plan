import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Vite builds the React SPA into dist/client, which Wrangler serves as static assets.
// In dev, API and auth requests are forwarded to `wrangler dev` (Worker + local D1).
export default defineConfig(({ isSsrBuild }) => ({
  publicDir: "web/public",
  plugins: [react(), tailwindcss()],
  build: { outDir: "dist/client", emptyOutDir: true, copyPublicDir: !isSsrBuild },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8787",
      "/auth": "http://localhost:8787",
    },
  },
}));
