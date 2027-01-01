import { createServer } from "node:http";
import { once } from "node:events";
import { env } from "./config/env.js";
import { starting } from "./starting.js";

// Bind before loading the application and connecting to Atlas. Only the
// temporary handler is reachable until all collections and workers are ready.
const server = createServer(starting);
let io: import("socket.io").Server | undefined;
let disconnectDatabase: (() => Promise<void>) | undefined;
let stopReportCache: (() => void) | undefined;
let stopping = false;
let stopWorkflows: (() => Promise<void>) | undefined;
let stopEmailWorker: (() => Promise<void>) | undefined;
let stopWorker: (() => Promise<void>) | undefined;

async function shutdown() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 10000);
  deadline.unref();
  try {
    await Promise.all([stopWorker?.(), stopEmailWorker?.(), stopWorkflows?.()]);
    if (io) await io.close();
    else if (server.listening) await server[Symbol.asyncDispose]();
    stopReportCache?.();
    await disconnectDatabase?.();
    console.log("SupportIQ stopped. MongoDB disconnected.");
  } catch {
    console.error("Shutdown failed.");
    process.exitCode = 1;
  }
}

let startupError = "Could not start the HTTP server. Check HOST and PORT.";
try {
  server.listen(env.PORT, env.HOST);
  await once(server, "listening");
  console.log("SupportIQ port bound. Loading the application.");
  startupError = "Could not load application modules.";
  const { app, attachRealtime, db, initializeModels, startSlaWorker, startEmailWorker, startWorkflowWorker, stopCache }
    = await import("./runtime.js");
  disconnectDatabase = db.disconnectDatabase;
  stopReportCache = stopCache;
  startupError = "MongoDB unavailable. Check MONGODB_URI and ensure MongoDB is running.";
  await db.connectDatabase();
  console.log("MongoDB connected.");
  await initializeModels(message => { startupError = message; });
  startupError = "Could not initialize background workers or real-time messaging.";
  stopWorker = startSlaWorker();
  stopEmailWorker = startEmailWorker();
  stopWorkflows = startWorkflowWorker();
  server.off("request", starting);
  server.on("request", app);
  io = attachRealtime(server);
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  console.log(`SupportIQ listening at http://${env.HOST}:${env.PORT}`);
} catch {
  // Driver errors can contain sensitive connection details.
  console.error(startupError);
  process.exitCode = 1;
  await shutdown();
}
