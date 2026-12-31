export const BCRYPT_ROUNDS = 12;
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_BYTES = 72;
export const PASSWORD_POLICY_MESSAGE =
  "Password must have at least 12 characters and at most 72 UTF-8 bytes.";

export function isValidPassword(password: string): boolean {
  return typeof password === "string" &&
    [...password].length >= MIN_PASSWORD_LENGTH &&
    Buffer.byteLength(password, "utf8") <= MAX_PASSWORD_BYTES;
}
