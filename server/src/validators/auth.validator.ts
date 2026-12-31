import { z } from "zod";
import { isValidPassword, PASSWORD_POLICY_MESSAGE, MAX_PASSWORD_BYTES } from "../utils/password-policy.js";

export const registrationSchema = z.strictObject({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().refine(isValidPassword, PASSWORD_POLICY_MESSAGE),
});

export type RegistrationInput = z.infer<typeof registrationSchema>;

export const loginSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).refine(value => Buffer.byteLength(value, "utf8") <= MAX_PASSWORD_BYTES),
});

export type LoginInput = z.infer<typeof loginSchema>;
