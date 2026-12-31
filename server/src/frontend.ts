import { accessSync, constants } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express } from "express";
import helmet from "helmet";
import { env } from "./config/env.js";

// The compiled server and client use the same directory layout locally and in Docker.
export function serveFrontend(app: Express) {
  const root = fileURLToPath(new URL("../../client/dist/", import.meta.url));
  for (const entry of ["index.html", "chat.html", "supportiq-widget.js", "assets"]) {
    accessSync(join(root, entry), constants.R_OK);
  }

  const checkout = env.BILLING_MODE === "test" || env.BILLING_MODE === "live";
  const payments = checkout ? ["https://*.razorpay.com"] : [];
  const socket = env.CLIENT_ORIGIN.replace(/^http/, "ws");
  function policy(chat: boolean) {
    return helmet.contentSecurityPolicy({ directives: {
      "frame-ancestors": chat ? ["https:", "http:"] : ["'self'"],
      "frame-src": chat ? ["'none'"] : ["'self'", ...payments],
      "script-src": ["'self'", ...(!chat && checkout ? ["https://checkout.razorpay.com"] : [])],
      "connect-src": ["'self'", socket, ...(chat ? [] : payments)],
      "img-src": ["'self'", "data:", "blob:", ...(chat ? [] : payments)],
      "upgrade-insecure-requests": env.CLIENT_ORIGIN.startsWith("https:") ? [] : null,
    } });
  }

  app.get(["/", "/index.html"], policy(false), (_req, res) => {
    res.set("Cache-Control", "no-cache").sendFile("index.html", { root });
  });
  // Only the public guest chat is allowed inside third-party sites.
  app.get("/chat.html", policy(true), (_req, res) => {
    res.removeHeader("X-Frame-Options");
    res.set("Cross-Origin-Resource-Policy", "cross-origin");
    res.set("Cache-Control", "no-cache").sendFile("chat.html", { root });
  });
  app.get("/supportiq-widget.js", (_req, res) => {
    res.set("Cross-Origin-Resource-Policy", "cross-origin");
    res.set("Cache-Control", "no-cache").sendFile("supportiq-widget.js", { root });
  });
  app.use("/assets", express.static(join(root, "assets"), {
    immutable: true, maxAge: "1y", redirect: false, index: false,
  }));
  app.get(/^\/[\w-]+\.svg$/, express.static(root, { maxAge: "1h", redirect: false, index: false }));
}
