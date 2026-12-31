import { env } from "../config/env.js";
import type { Mail } from "./email-template.js";

export class RejectedEmail extends Error {}

export async function sendEmail(to: string, message: Mail, key: string) {
  if (env.EMAIL_MODE !== "resend" || !env.RESEND_API_KEY || !env.EMAIL_FROM) throw new RejectedEmail();
  const { subject, text, html } = message;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(7000),
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json", "Idempotency-Key": key,
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text, html }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status < 500 && ![408, 409, 429].includes(response.status)) throw new RejectedEmail();
    throw new Error("Temporary email failure");
  }
  const result = await response.json() as { id?: unknown };
  if (!result || typeof result.id !== "string" || !result.id) throw new Error("Missing email acknowledgement");
  return result.id;
}
