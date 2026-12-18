import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (
            id.includes("react-markdown") ||
            id.includes("remark-") ||
            id.includes("unified") ||
            id.includes("mdast") ||
            id.includes("micromark") ||
            id.includes("hast")
          ) {
            return "markdown";
          }
          if (id.includes("/zod/")) return "zod";
          if (id.includes("@phosphor-icons")) return "icons";
          if (
            id.includes("/react/") ||
            id.includes("/react-dom/") ||
            id.includes("/react-router")
          ) {
            return "react-vendor";
          }
        },
      },
    },
  },
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        configure(proxy) {
          proxy.on("proxyReq", (outgoing, incoming) => {
            // Preserve the API's same-origin boundary through the local dev proxy.
            if (incoming.headers.origin === `http://${incoming.headers.host}`)
              outgoing.setHeader("Origin", "http://127.0.0.1:8000");
          });
        },
      },
    },
  },
  test: {
    fileParallelism: false,
    environment: "jsdom",
    environmentOptions: { jsdom: { url: "http://localhost" } },
    exclude: ["node_modules/**", "dist/**", "e2e/**"],
  },
});
