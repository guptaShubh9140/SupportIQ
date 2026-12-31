import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import mongoose from "mongoose";

// Local tests and the isolated portfolio launcher register a disposer before connecting.
export async function startTestMongo(t: { after: (dispose: () => Promise<void>) => void }) {
  const portProbe = createServer();
  portProbe.listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const address = portProbe.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  await new Promise<void>(resolve => portProbe.close(() => resolve()));

  const parent = resolve(tmpdir());
  const directory = await mkdtemp(join(parent, "supportiq-user-test-"));
  const baseUri = `mongodb://127.0.0.1:${port}`;
  const mongo = spawn("mongod", [
    "--dbpath", directory, "--bind_ip", "127.0.0.1", "--port", String(port),
    "--wiredTigerCacheSizeGB", "0.25",
  ], { windowsHide: true });
  let logs = "";
  let spawnError: Error | undefined;
  mongo.stdout.on("data", chunk => { logs += String(chunk); });
  mongo.stderr.on("data", chunk => { logs += String(chunk); });
  mongo.on("error", error => { spawnError = error; });
  t.after(async () => {
    await mongoose.disconnect();
    if (mongo.pid && mongo.exitCode === null && mongo.signalCode === null) {
      if (logs.includes("Waiting for connections")) {
        const client = new mongoose.mongo.MongoClient(baseUri + "/admin", { serverSelectionTimeoutMS: 2000 });
        try { await client.db().command({ shutdown: 1, force: true, timeoutSecs: 0 }); }
        catch { /* MongoDB closes the connection during shutdown. */ }
        finally { await client.close(); }
      }
      for (let i = 0; i < 50 && mongo.exitCode === null && mongo.signalCode === null; i++) await wait(100);
      if (mongo.exitCode === null && mongo.signalCode === null) {
        const exited = once(mongo, "exit");
        mongo.kill();
        await exited;
      }
    }
    // Remove only the temporary directory created for this test.
    assert.equal(dirname(resolve(directory)), parent);
    assert.ok(directory.startsWith(join(parent, "supportiq-user-test-")));
    await rm(directory, { recursive: true, force: true });
  });

  for (let i = 0; i < 450 && !logs.includes("Waiting for connections") &&
      mongo.exitCode === null && !spawnError; i++) await wait(100);
  if (spawnError) throw spawnError;
  assert.ok(logs.includes("Waiting for connections"), "Test MongoDB did not start.");
  await mongoose.connect(baseUri + "/supportiq_test", { serverSelectionTimeoutMS: 5000 });
}
