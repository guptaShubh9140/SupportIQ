import type { Credentials } from "./api";

export type FormValues = Credentials & { name: string; confirm: string };
export type Errors = Partial<Record<keyof FormValues, string>>;

export function validate({ name, email, password, confirm }: FormValues, creating: boolean) {
  const errors: Errors = {};
  if (creating && (name.length < 2 || name.length > 100)) {
    errors.name = "Enter a name between 2 and 100 characters.";
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address.";
  }
  if (!password) {
    errors.password = "Enter your password.";
  } else if (creating && [...password].length < 12) {
    errors.password = "Use at least 12 characters.";
  } else if (new TextEncoder().encode(password).length > 72) {
    errors.password = "Use at most 72 bytes. Some characters use more than one byte.";
  }
  if (creating && (!confirm || password !== confirm)) {
    errors.confirm = "Re-enter the same password.";
  }
  return errors;
}
