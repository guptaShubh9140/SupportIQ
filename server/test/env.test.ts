import assert from "node:assert/strict";
import test from "node:test";
import { parseEnv } from "../src/config/env.js";
const base = { JWT_ACCESS_SECRET: "ab".repeat(32) };

test("converts numeric settings and supplies local defaults", () => {
  const settings = parseEnv({ ...base, PORT: "5100", RATE_LIMIT_MAX: "25" });
  assert.equal(settings.PORT, 5100);
  assert.equal(settings.RATE_LIMIT_MAX, 25);
  assert.equal(settings.HOST, "127.0.0.1");
});

test("combined production server validates its public URL and proxy boundary", () => {
  const prod = { ...base, NODE_ENV: "production", SERVE_CLIENT: "true", MONGODB_URI: "mongodb://mongo/supportiq" };
  assert.throws(() => parseEnv(prod), /CLIENT_ORIGIN/);
  assert.throws(() => parseEnv({ ...prod, CLIENT_ORIGIN: "http://support.example.org" }), /HTTPS/);
  const render = { ...prod, RENDER_EXTERNAL_URL: "https://example.onrender.com" };
  assert.equal(parseEnv(render).CLIENT_ORIGIN, render.RENDER_EXTERNAL_URL);
  assert.equal(parseEnv(render).BILLING_MODE, "off");
  assert.equal(parseEnv(render).TRUST_PROXY_HOPS, 0);
  assert.equal(parseEnv(render).SERVE_CLIENT, true);
  assert.equal(parseEnv({ ...render, CLIENT_ORIGIN: "https://help.example.org" }).CLIENT_ORIGIN, "https://help.example.org");
  assert.throws(() => parseEnv({ ...render, TRUST_PROXY_HOPS: "true" }), /TRUST_PROXY_HOPS/);
  assert.equal(parseEnv({ ...prod, CLIENT_ORIGIN: "http://localhost:8080" }).SERVE_CLIENT, true);
});

test("identifies invalid settings before startup", () => {
  for (const [key, value] of Object.entries({
    PORT: "65536", NODE_ENV: "prod", HOST: "http://localhost",
    CLIENT_ORIGIN: "https://example.org/path", RATE_LIMIT_MAX: "-1",
    RATE_LIMIT_WINDOW_MS: "0", BODY_LIMIT_KB: "abc",
  })) {
    assert.throws(() => parseEnv({ ...base, [key]: value }), new RegExp(key));
  }
});

test("accepts local and Atlas URIs and requires a database in production", () => {
  const uri = "mongodb+srv://cluster.example.com/supportiq?retryWrites=true";
  assert.equal(parseEnv({ ...base, MONGODB_URI: uri }).MONGODB_URI, uri);
  assert.equal(parseEnv(base).MONGODB_URI, "mongodb://127.0.0.1:27017/supportiq");
  assert.throws(() => parseEnv({ ...base, NODE_ENV: "production" }), /MONGODB_URI/);
  assert.throws(() => parseEnv({ ...base, MONGODB_URI: "https://example.org" }), /MONGODB_URI/);
});

test("requires a suitable JWT secret and validates token and cookie settings", () => {
  assert.throws(() => parseEnv({}), /JWT_ACCESS_SECRET/);
  assert.throws(() => parseEnv({ JWT_ACCESS_SECRET: "short" }), /JWT_ACCESS_SECRET/);
  assert.throws(() => parseEnv({ ...base, ACCESS_TOKEN_TTL_SECONDS: "7200" }), /ACCESS_TOKEN_TTL_SECONDS/);
  assert.throws(() => parseEnv({ ...base, REFRESH_TOKEN_TTL_DAYS: "0" }), /REFRESH_TOKEN_TTL_DAYS/);
  assert.throws(() => parseEnv({ ...base, REFRESH_COOKIE_SAME_SITE: "none" }), /REFRESH_COOKIE_SAME_SITE/);
  assert.equal(parseEnv(base).ACCESS_TOKEN_TTL_SECONDS, 900);
});

test("Cloudinary requires explicit storage selection and server credentials", () => {
  assert.equal(parseEnv(base).ATTACHMENT_STORAGE, "mongodb");
  const cloud = { ...base, ATTACHMENT_STORAGE: "cloudinary", CLOUDINARY_CLOUD_NAME: "demo", CLOUDINARY_API_KEY: "key", CLOUDINARY_API_SECRET: "secret" };
  assert.equal(parseEnv(cloud).ATTACHMENT_STORAGE, "cloudinary");
  for (const key of ["CLOUDINARY_API_KEY", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_SECRET"]) {
    assert.throws(() => parseEnv({ ...cloud, [key]: "" }), new RegExp(key));
  }
  assert.throws(() => parseEnv({ ...cloud, CLOUDINARY_CLOUD_NAME: "../test" }), /CLOUDINARY_CLOUD_NAME/);
});
