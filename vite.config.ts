import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // The browser-only build is a static site that can be hosted under any path.
  base: mode === "browser" ? "./" : "/",
  resolve: {
    alias:
      mode === "browser"
        ? [
            {
              find: "node:crypto",
              replacement: fileURLToPath(
                new URL("./src/local/crypto-shim.ts", import.meta.url),
              ),
            },
          ]
        : [],
  },
  optimizeDeps: { exclude: ["@electric-sql/pglite"] },
  server: {
    proxy: {
      "/api": {
        target: process.env.CORECRM_API_ORIGIN ?? "http://127.0.0.1:3000",
      },
    },
  },
}));
