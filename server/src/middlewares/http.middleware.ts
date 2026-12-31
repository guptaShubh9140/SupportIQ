import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { env } from "../config/env.js";
import { ApiError } from "../utils/api-error.js";

const buckets = [25, 100, 250, 500, 1000, 5000];
const latency = Array<number>(buckets.length + 1).fill(0);
let active = 0, completed = 0, errors = 0, rejected = 0, limited = 0, aborted = 0, totalMs = 0;

export function httpMetrics() {
  return {
    uptimeSeconds: Math.floor(process.uptime()), active, completed, aborted,
    serverErrors: errors, clientErrors: rejected, limited,
    meanMs: completed ? Math.round(totalMs / completed * 10) / 10 : 0,
    latency: { upperBoundsMs: [...buckets, null], counts: [...latency] },
  };
}

export const observe: RequestHandler = (req, res, next) => {
  const start = performance.now();
  const requestId = randomUUID();
  res.set("X-Request-Id", requestId);
  active++;
  res.once("close", () => {
    active--;
    const ms = performance.now() - start;
    const status = res.writableFinished ? res.statusCode : 499;
    if (!res.writableFinished) aborted++;
    else {
      completed++;
      totalMs += ms;
      if (status >= 500) errors++;
      else if (status >= 400) rejected++;
      if (status === 429) limited++;
      const index = buckets.findIndex(n => ms <= n);
      const slot = index < 0 ? buckets.length : index;
      latency[slot] = (latency[slot] ?? 0) + 1;
    }
    // Only log framework route templates. URLs, IPs, bodies and headers may contain private data.
    if (env.HTTP_LOGS && req.path !== "/readyz") {
      const route = typeof req.route?.path === "string" ? req.route.path : "other";
      console.info(JSON.stringify({ event: "http", requestId, method: req.method, route, status, ms: Math.round(ms) }));
    }
  });
  next();
};

function validateKeys(value: unknown, depth = 0) {
  if (!value || typeof value !== "object") return;
  if (depth > 12) throw new ApiError(400, "INVALID_INPUT", "Request nesting exceeds the limit.");
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith("$") || /[.\[\]\x00]/.test(key) || ["__proto__", "prototype", "constructor"].includes(key)) {
      throw new ApiError(400, "INVALID_INPUT", "Unsupported request field.");
    }
    validateKeys(child, depth + 1);
  }
}

// Apply after body parsing. Webhook signatures use the unchanged raw buffer in their own route.
export const validateInput: RequestHandler = (req, _res, next) => {
  const query = req.query;
  if (Object.values(query).some(Array.isArray)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Supply each query parameter once.");
  }
  validateKeys(query);
  validateKeys(req.body);
  next();
};
