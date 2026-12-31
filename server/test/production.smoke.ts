import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import mongoose from "mongoose";
import { startTestMongo } from "./helpers/local-mongo.js";

test("compiled production server with a disposable database", { timeout: 120000 }, async t => {
  await startTestMongo(t);
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const socket = probe.address();
  assert.ok(socket && typeof socket !== "string");
  const port = String(socket.port);
  await new Promise<void>(resolve => probe.close(() => resolve()));
  // Never inherit deployment credentials or a developer's database URL.
  const server = spawn(process.execPath, ["dist/server.js"], {
    windowsHide: true, stdio: "inherit",
    env: {
      NODE_ENV: "production", SUPPORTIQ_SKIP_DOTENV: "1", HOST: "127.0.0.1", PORT: port, SERVE_CLIENT: "true",
      CLIENT_ORIGIN: "http://localhost:" + port, TRUST_PROXY_HOPS: "0",
      MONGODB_URI: "mongodb://127.0.0.1:" + mongoose.connection.port + "/supportiq_smoke",
      JWT_ACCESS_SECRET: randomBytes(32).toString("hex"), EMAIL_MODE: "off", BILLING_MODE: "off",
      KNOWLEDGE_PROVIDER: "local", REPLY_PROVIDER: "local", ATTACHMENT_STORAGE: "mongodb",
    },
  });
  try {
    for (let i = 0; i < 180; i++) {
      assert.equal(server.exitCode, null, "Server exited during startup");
      try {
        const status = await fetch("http://127.0.0.1:" + port + "/readyz");
        await status.body?.cancel();
        if (status.ok) break;
      } catch { /* server starting */ }
      await wait(250);
    }
    const result = await promisify(execFile)(process.execPath, ["../scripts/smoke.mjs", "--exercise", "--private-docs"], {
      env: { SMOKE_PORT: port }, windowsHide: true, timeout: 45000,
    });
    console.log(result.stdout.trim());
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, "exit");
      server.kill();
      await stopped;
    }
  }
});
