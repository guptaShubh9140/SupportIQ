import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { env } from "../config/env.js";

type Store = Pick<Redis, "get" | "set" | "status">;
const ttl = 20;

export function createReportCache(store?: Store) {
  const counts = { hits: 0, misses: 0, shared: 0, bypasses: 0, failures: 0 };
  const pending = new Map<string, Promise<object>>();
  const prefix = (org: string) => "supportiq:reports:v1:" + org + ":";
  const ready = () => store?.status === "ready";

  async function invalidate(org: string) {
    const root = prefix(org);
    for (const key of pending.keys()) if (key.startsWith(root)) pending.delete(key);
    if (!store || !ready()) return;
    // In-flight reads can only write to the previous generation.
    try { await store.set(root + "version", randomUUID(), "EX", ttl * 3); }
    catch { counts.failures++; }
  }

  async function load(org: string, report: string, fetchReport: () => Promise<object>) {
    const root = prefix(org);
    const key = root + report;
    const existing = pending.get(key);
    if (existing) { counts.shared++; return existing; }
    const execute = async () => {
      let cacheKey: string | undefined;
      if (store && ready()) {
        try {
          const version = await store.get(root + "version") ?? "initial";
          cacheKey = key + ":" + version;
          const value = await store.get(cacheKey);
          if (value) {
            const parsed = JSON.parse(value);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              counts.hits++;
              return parsed as object;
            }
          }
          counts.misses++;
        } catch { counts.failures++; cacheKey = undefined; }
      } else counts.bypasses++;
      const result = await fetchReport();
      if (cacheKey && store && ready()) {
        try { await store.set(cacheKey, JSON.stringify(result), "EX", ttl); }
        catch { counts.failures++; }
      }
      return result;
    };
    const task = execute();
    pending.set(key, task);
    try { return await task; }
    finally { if (pending.get(key) === task) pending.delete(key); }
  }
  return {
    load, invalidate,
    metrics: () => ({ ...counts, configured: !!store, ready: ready(), inFlight: pending.size, ttlSeconds: ttl }),
  };
}

const cacheUrl = env.REPORT_CACHE_URL ?? env.REDIS_URL;
const redis = cacheUrl ? new Redis(cacheUrl, {
  enableOfflineQueue: false, connectTimeout: 1500, commandTimeout: 250,
  maxRetriesPerRequest: 0, retryStrategy: times => Math.min(times * 500, 10000),
}) : undefined;
// The cache is optional. Do not print provider errors, which can contain credentials.
redis?.on("error", () => {});
export const reportCache = createReportCache(redis);
export const stopReportCache = () => redis?.disconnect();
