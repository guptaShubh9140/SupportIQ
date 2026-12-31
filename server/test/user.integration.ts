import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { createUser, initializeUserModel, User } from "../src/models/user.model.js";
import { startTestMongo } from "./helpers/local-mongo.js";

test("persists users, enforces unique emails and protects password hashes", { timeout: 60000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();

  const input = {
    name: "Test User",
    email: " TEST@example.org ",
    password: "sample-password-123",
    platformRole: "super_admin",
    isActive: false,
  };
  const created = await createUser(input);
  assert.equal(created.platformRole, "user");
  assert.equal(created.isActive, true);
  assert.ok(created.createdAt instanceof Date && created.updatedAt instanceof Date);

  const publicUser = await User.findById(created._id).orFail();
  assert.equal(publicUser.passwordHash, undefined);
  const authenticatedUser = await User.findOne({ email: "test@example.org" }).select("+passwordHash").orFail();
  assert.ok(authenticatedUser.passwordHash);
  assert.notEqual(authenticatedUser.passwordHash, input.password);
  assert.equal(await authenticatedUser.verifyPassword(input.password), true);
  assert.equal("passwordHash" in authenticatedUser.toJSON(), false);

  const hash = authenticatedUser.passwordHash;
  authenticatedUser.name = "Updated User";
  await authenticatedUser.save();
  assert.equal(authenticatedUser.passwordHash, hash);
  await authenticatedUser.setPassword("another-password-456");
  await authenticatedUser.save();
  const updated = await User.findById(created._id).select("+passwordHash").orFail();
  assert.notEqual(updated.passwordHash, hash);
  assert.equal(await updated.verifyPassword("another-password-456"), true);
  assert.equal(await updated.verifyPassword(input.password), false);

  await assert.rejects(createUser({ ...input, email: "test@example.org" }),
    (error: unknown) => error instanceof mongoose.mongo.MongoServerError && error.code === 11000);
  assert.equal(await User.countDocuments(), 1);
});
