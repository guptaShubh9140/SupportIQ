import type { RequestListener } from "node:http";

export const starting: RequestListener = (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Retry-After", "3");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "GET" && req.url?.split("?")[0] === "/" && req.headers.accept?.includes("text/html")) {
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    res.writeHead(503, { "Content-Type": "text/html; charset=utf-8" });
    res.end('<!doctype html><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="3"><title>Starting SupportIQ</title><main><h1>Starting SupportIQ</h1><p>The workspace will open automatically when it is ready.</p></main>');
    return;
  }
  res.writeHead(503, { "Content-Type": "application/json" });
  res.end(req.url === "/readyz" ? '{"ready":false}' : '{"success":false,"code":"SERVER_STARTING"}');
};
