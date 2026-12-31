import assert from "node:assert/strict";
import { once } from "node:events";
import test, { type TestContext } from "node:test";
import express, { type Express } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { app } from "../src/app.js";
import { env } from "../src/config/env.js";
import { errorHandler } from "../src/middlewares/error.middleware.js";
import { ApiError } from "../src/utils/api-error.js";

async function listen(t: TestContext, application: Express) {
  const server = application.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}

async function checkError(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const data = await response.json();
  assert.equal(data.success, false);
  assert.equal(data.code, code);
  assert.equal(typeof data.message, "string");
  return data;
}

test("Express app returns consistent errors for unknown routes and invalid bodies", async t => {
  const url = await listen(t, app);
  await checkError(await fetch(url + "/api/missing"), 404, "ROUTE_NOT_FOUND");
  await checkError(await fetch(url + "/api/health", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: '{"invalid":',
  }), 400, "INVALID_JSON");
  await checkError(await fetch(url + "/api/health", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ value: "x".repeat(env.BODY_LIMIT_KB * 1024) }),
  }), 413, "PAYLOAD_TOO_LARGE");
});

test("rate limiting returns the same error format and Retry-After header", async t => {
  const url = await listen(t, app);
  for (let i = 0; i <= env.RATE_LIMIT_MAX; i++) {
    const response = await fetch(url + "/api/health");
    if (response.status === 429) {
      assert.ok(response.headers.has("retry-after"));
      await checkError(response, 429, "RATE_LIMIT_EXCEEDED");
      return;
    }
    assert.equal(response.status, 200);
    await response.body?.cancel();
  }
  assert.fail("Expected the rate limiter to return 429");
});

test("error middleware maps expected errors and catches rejected async routes", async t => {
  const fixture = express();
  fixture.set("env", "production");
  fixture.get("/forbidden", () => { throw new ApiError(403, "FORBIDDEN", "Access denied."); });
  fixture.get("/validation", () => { z.object({ email: z.email() }).parse({ email: "invalid" }); });
  fixture.get("/cast", () => { throw new mongoose.Error.CastError("ObjectId", "private-value", "id"); });
  fixture.get("/duplicate", () => {
    throw new mongoose.mongo.MongoServerError({ message: "private-value", code: 11000 });
  });
  fixture.get("/async-error", async () => {
    throw new Error("private-value");
  });
  fixture.use(errorHandler);
  const url = await listen(t, fixture);

  await checkError(await fetch(url + "/forbidden"), 403, "FORBIDDEN");
  const validation = await checkError(await fetch(url + "/validation"), 400, "VALIDATION_ERROR");
  assert.deepEqual(validation.details, [{ field: "email", code: "invalid_format" }]);

  for (const [route, status, code] of [
    ["/cast", 400, "INVALID_VALUE"],
    ["/duplicate", 409, "DUPLICATE_RESOURCE"],
    ["/async-error", 500, "INTERNAL_SERVER_ERROR"],
  ] as const) {
    const response = await checkError(await fetch(url + route), status, code);
    assert.doesNotMatch(JSON.stringify(response), /private-value|stack/);
  }
});
