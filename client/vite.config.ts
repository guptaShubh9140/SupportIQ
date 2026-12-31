import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { copyFileSync, mkdirSync } from "node:fs";

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), {
    name: "portfolio-preview",
    apply: (_, env) => env.command === "build" && env.mode === "portfolio",
    transformIndexHtml: {
      order: "pre",
      handler: html => html.replace("/src/main.tsx", "/src/portfolio.tsx"),
    },
    writeBundle({ dir }) {
      copyFileSync("public/mark.svg", dir + "/mark.svg");
      mkdirSync(dir + "/screenshots", { recursive: true });
      for (const name of ["overview", "ticket", "feedback"]) {
        const path = "/screenshots/" + name + ".png";
        copyFileSync("../docs" + path, dir + path);
      }
    },
  }],
  build: mode === "portfolio"
    ? { outDir: "dist/portfolio", copyPublicDir: false, rollupOptions: { input: "index.html" } }
    : { rollupOptions: { input: ["index.html", "chat.html"] } },
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:5000",
      "/socket.io": { target: "http://127.0.0.1:5000", ws: true },
    },
  },
}));
