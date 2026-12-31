import { Queue, Worker } from "bullmq";
import { env } from "./config/env.js";
import { scanSla } from "./services/sla.service.js";

// Keep the consumer in the API process so durable alerts reach the live Socket.IO inbox.
export function startSlaWorker(settings = env, scan: () => Promise<void> = scanSla) {
  const { REDIS_URL, SLA_QUEUE, SLA_SCAN_MS } = settings;
  let queue: Queue | undefined;
  let worker: Worker | undefined;
  let running: Promise<void> | undefined;
  let stopped = false;
  let lastSuccess = 0;
  let lastWarning = 0;
  function warn() {
    if (Date.now() - lastWarning < 30000) return;
    lastWarning = Date.now();
    console.error("SLA worker error. Check MongoDB and Redis connectivity. Pending work will retry.");
  }

  function run() {
    if (stopped) return Promise.resolve();
    running ??= scan().then(() => { lastSuccess = Date.now(); }).finally(() => { running = undefined; });
    return running;
  }

  if (REDIS_URL) {
    const connection = { url: REDIS_URL, maxRetriesPerRequest: null };
    queue = new Queue(SLA_QUEUE, { connection });
    worker = new Worker(SLA_QUEUE, async () => run(), { connection, concurrency: 1 });
    worker.on("error", warn);
    worker.on("failed", warn);
    queue.on("error", warn);
    void queue.upsertJobScheduler("scan-deadlines", { every: SLA_SCAN_MS }, {
      name: "scan", data: {}, opts: {
        attempts: 3, backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 50, removeOnFail: 100,
      },
    }).catch(warn);
  }

  // Catch up on startup. If Redis stalls, keep processing persisted deadlines locally.
  void run().catch(warn);
  const timer = setInterval(() => {
    if (!REDIS_URL || Date.now() - lastSuccess >= SLA_SCAN_MS * 2) void run().catch(warn);
  }, SLA_SCAN_MS);
  timer.unref();
  console.log(REDIS_URL ? "SLA worker configured for BullMQ with MongoDB fallback." : "SLA worker using MongoDB.");
  return async () => {
    stopped = true;
    clearInterval(timer);
    await Promise.allSettled([worker?.close(true), queue?.close(), running]);
  };
}
