import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { copyFileSync, mkdirSync } from "node:fs";

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), {
    name: "static-landing",
    apply: (_, env) => env.command === "build" && ["portfolio", "live"].includes(env.mode),
    transformIndexHtml: {
      order: "pre",
      handler: html => html.replace("/src/main.tsx", "/src/" + mode + ".tsx"),
    },
    writeBundle({ dir }) {
      copyFileSync("public/mark.svg", dir + "/mark.svg");
      if (mode === "live") return;
      mkdirSync(dir + "/screenshots", { recursive: true });
      for (const name of ["overview", "ticket", "feedback"]) {
        const path = "/screenshots/" + name + ".png";
        copyFileSync("../docs" + path, dir + path);
      }
    },
  }],
  build: mode === "portfolio" || mode === "live"
    ? { outDir: "dist/" + mode, copyPublicDir: false, rollupOptions: { input: "index.html" } }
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
