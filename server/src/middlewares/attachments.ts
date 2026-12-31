import busboy from "busboy";
import { raw, type Request } from "express";
import { z } from "zod";
import { ApiError } from "../utils/api-error.js";

const maxFile = 5 * 1024 * 1024;
const maxTotal = 2 * maxFile;

// Cap the whole request, including chunked requests and multipart overhead.
export const attachmentBody = raw({ type: "multipart/form-data", limit: maxTotal + 65536, inflate: false });
export type Upload = { name: string; mime: string; content: Buffer };

const invalid = () => new ApiError(400, "INVALID_ATTACHMENT", "Check the file type, name and contents.");
const tooLarge = () => new ApiError(413, "ATTACHMENT_LIMIT", "Up to 3 files, 5 MB each and 10 MB total.");

function validate(name: string, declared: string, content: Buffer): Upload {
  name = name.replace(/[\x00-\x1f\x7f-\x9f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g, "_").trim();
  if (!content.length || name.length > 150 || name.lastIndexOf(".") < 1) throw invalid();
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  const starts = (value: string) => content.subarray(0, value.length).toString("latin1") === value;
  let mime: string | undefined;
  if (ext === "png" && starts("\x89PNG\r\n\x1a\n")) mime = "image/png";
  if (["jpg", "jpeg"].includes(ext) && starts("\xff\xd8\xff")) mime = "image/jpeg";
  if (ext === "webp" && starts("RIFF") && content.toString("latin1", 8, 12) === "WEBP") mime = "image/webp";
  if (ext === "pdf" && starts("%PDF-")) mime = "application/pdf";
  if (ext === "txt" && !content.includes(0)) {
    try { new TextDecoder("utf-8", { fatal: true }).decode(content); } catch { throw invalid(); }
    mime = "text/plain";
  }
  if (!mime || (declared !== mime && declared !== "application/octet-stream")) throw invalid();
  return { name, mime, content };
}

export async function parseAttachments(req: Request) {
  let body = "";
  let total = 0;
  const files: Upload[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      const parser = busboy({
        headers: req.headers, defParamCharset: "utf8",
        limits: { files: 3, fileSize: maxFile + 1, fields: 1, fieldSize: 20001, parts: 5 },
      });
      parser.on("field", (field, value, info) => {
        if (field !== "body" || info.valueTruncated) return reject(invalid());
        body = value;
      });
      parser.on("file", (field, stream, info) => {
        const chunks: Buffer[] = [];
        stream.on("error", reject);
        stream.on("limit", () => reject(tooLarge()));
        stream.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxTotal) reject(tooLarge());
          else chunks.push(chunk);
        });
        stream.on("end", () => {
          if (field !== "attachments" || !info.filename) return reject(invalid());
          try { files.push(validate(info.filename, info.mimeType, Buffer.concat(chunks))); }
          catch (error) { reject(error); }
        });
      });
      parser.on("filesLimit", () => reject(tooLarge()));
      parser.on("fieldsLimit", () => reject(invalid()));
      parser.on("partsLimit", () => reject(tooLarge()));
      parser.on("error", reject);
      parser.on("close", resolve);
      parser.end(req.body);
    });
  } catch (error) {
    throw error instanceof ApiError ? error : invalid();
  }
  if (!files.length) throw invalid();
  return { body: z.string().trim().max(5000).parse(body), files };
}
