import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { User } from "../src/models/user.model.js";

test("user normalizes identity and uses safe account defaults", () => {
  const user = new User({ name: "  Sample User  ", email: "  SAMPLE@example.org  " });
  assert.equal(user.name, "Sample User");
  assert.equal(user.email, "sample@example.org");
  assert.equal(user.platformRole, "user");
  assert.equal(user.isActive, true);
  assert.equal(user.emailVerifiedAt, null);
});

test("schema rejects invalid or missing fields, invalid roles and plaintext hashes", async () => {
  const user = new User({ name: " ", email: "bad-email", platformRole: "agent", passwordHash: "plaintext" });
  await assert.rejects(user.validate(), (error: unknown) => {
    assert.ok(error instanceof mongoose.Error.ValidationError);
    for (const field of ["name", "email", "platformRole", "passwordHash"]) {
      assert.ok(error.errors[field], field);
    }
    return true;
  });
  await assert.rejects(new User().validate(), (error: unknown) => {
    assert.ok(error instanceof mongoose.Error.ValidationError && error.errors.passwordHash);
    return true;
  });
});

test("password validation rejects short or oversized UTF-8 inputs", async () => {
  const user = new User();
  await assert.rejects(user.setPassword("too-short"), { code: "INVALID_PASSWORD" });
  await assert.rejects(user.setPassword("🙂".repeat(19)), { code: "INVALID_PASSWORD" });
  assert.equal(user.passwordHash, undefined);
  assert.equal(await user.verifyPassword("example"), false);
});

test("passwords are hashed, checked and omitted from serialized documents", async () => {
  const password = "sample-password-123";
  const user = new User({ name: "Sample User", email: "sample@example.org" });
  await user.setPassword(password);
  assert.ok(user.passwordHash);
  assert.notEqual(user.passwordHash, password);
  assert.equal(bcrypt.getRounds(user.passwordHash), 12);
  assert.equal(await user.verifyPassword(password), true);
  assert.equal(await user.verifyPassword("wrong-password"), false);
  assert.equal(await user.verifyPassword("x".repeat(73)), false);
  await user.validate();
  assert.equal("passwordHash" in user.toJSON(), false);
  assert.equal("passwordHash" in user.toObject(), false);
  assert.equal(JSON.stringify(user).includes(user.passwordHash), false);
});
