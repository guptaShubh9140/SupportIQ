import { createHash, randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { env } from "../config/env.js";
import type { Upload } from "../middlewares/attachments.js";
import { ApiError } from "../utils/api-error.js";

type Stored = {
  fileId: string; name: string; mime: string; size: number;
  storage: "mongodb" | "cloudinary"; key?: string | null; content?: Buffer | null;
};

const unavailable = () => new ApiError(502, "ATTACHMENT_UNAVAILABLE", "File storage is temporarily unavailable.");

function signature(value: string) {
  if (!env.CLOUDINARY_API_SECRET || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_CLOUD_NAME) throw unavailable();
  return createHash("sha256").update(value + env.CLOUDINARY_API_SECRET);
}

// Only server-generated IDs and fixed parameters are signed. Raw assets keep their extension.
async function cloudWrite(key: string, content?: Buffer) {
  const params = {
    ...(content && { overwrite: "false" }),
    public_id: key, timestamp: String(Math.floor(Date.now() / 1000)), type: "authenticated",
  };
  const form = new FormData();
  for (const [field, value] of Object.entries(params)) form.set(field, value);
  const canonical = Object.entries(params).sort(([a], [b]) => a.localeCompare(b))
    .map(([field, value]) => field + "=" + value).join("&");
  form.set("signature", signature(canonical).digest("hex"));
  form.set("api_key", env.CLOUDINARY_API_KEY!);
  if (content) form.set("file", new Blob([new Uint8Array(content)]), key);
  const url = "https://api.cloudinary.com/v1_1/" + env.CLOUDINARY_CLOUD_NAME + "/raw/";
  const result = await fetch(url + (content ? "upload" : "destroy"), {
    method: "POST", body: form, redirect: "error", signal: AbortSignal.timeout(20000),
  });
  if (!result.ok) throw unavailable();
  const data = await result.json() as Record<string, unknown>;
  if (content ? data.public_id !== key || data.resource_type !== "raw" || data.type !== "authenticated"
              : data.result !== "ok" && data.result !== "not found") throw unavailable();
}

export async function discardFiles(files: Stored[]) {
  await Promise.all(files.map(async file => {
    if (!file.key) return;
    try { await cloudWrite(file.key); }
    catch { console.error("Cloudinary cleanup failed for attachment", file.fileId); }
  }));
}

export async function storeFiles(files: Upload[]) {
  const saved: Stored[] = [];
  try {
    for (const { name, mime, content } of files) {
      const file: Stored = {
        fileId: new Types.ObjectId().toString(), name, mime, size: content.length, storage: env.ATTACHMENT_STORAGE,
      };
      saved.push(file);
      if (file.storage === "mongodb") file.content = content;
      else {
        file.key = randomUUID() + name.slice(name.lastIndexOf(".")).toLowerCase();
        await cloudWrite(file.key, content);
      }
    }
    return saved;
  } catch {
    await discardFiles(saved);
    throw unavailable();
  }
}

export async function readFile(file: Stored): Promise<Buffer> {
  if (file.storage === "mongodb" && file.content) return file.content;
  if (!file.key) throw unavailable();
  try {
    // Keep signed URLs on the server so every download rechecks ticket access.
    const sig = signature(file.key).digest("base64url").slice(0, 8);
    const url = "https://res.cloudinary.com/" + env.CLOUDINARY_CLOUD_NAME + "/raw/authenticated/s--" + sig + "--/" + file.key;
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000) });
    if (!response.ok || !response.body) throw unavailable();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > file.size) throw unavailable();
      chunks.push(chunk);
    }
    if (size !== file.size) throw unavailable();
    return Buffer.concat(chunks);
  } catch { throw unavailable(); }
}
