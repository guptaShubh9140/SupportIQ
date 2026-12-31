import mongoose from "mongoose";
import { env } from "./env.js";

// Share one connection pool across requests. Avoid queuing writes during outages.
mongoose.set("bufferCommands", false);

export async function databaseReady(): Promise<boolean> {
  const { db, readyState } = mongoose.connection;
  if (!db || readyState !== 1) return false;
  try {
    const result = await db.command({ ping: 1 }, { timeoutMS: 2000 });
    return result.ok === 1;
  } catch {
    return false;
  }
}

export async function connectDatabase() {
  await mongoose.connect(env.MONGODB_URI, {
    appName: "SupportIQ",
    // Give quick feedback when the local development service is stopped.
    ...(env.NODE_ENV === "development" && { serverSelectionTimeoutMS: 5000 }),
  });
  if (!(await databaseReady())) throw new Error("Database ping failed");
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
