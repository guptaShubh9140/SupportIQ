import { appOrigin, waitForApp } from "../launch.ts";

export type Credentials = { email: string; password: string };
export type User = {
  id: string;
  name: string;
  email: string;
  platformRole: "user" | "super_admin";
};
export type Session = { user: User; accessToken: string; expiresIn: number };

const messages: Record<string, string> = {
  INVALID_CREDENTIALS: "Incorrect email or password. Please try again.",
  DUPLICATE_RESOURCE: "This email is already registered. Sign in with your existing account.",
  VALIDATION_ERROR: "Check your email address and the other details you entered.",
  RATE_LIMIT_EXCEEDED: "Too many attempts. Please try again later.",
  DATABASE_UNAVAILABLE: "The database is unavailable. Please try again later.",
  SERVER_STARTING: "SupportIQ is temporarily unavailable. Wait a minute and try again.",
  UNTRUSTED_ORIGIN: "Sign-in is unavailable at this address. Open the configured SupportIQ site.",
};

export class AuthError extends Error {
  constructor(code: string) {
    super(messages[code] ?? "Couldn't reach the account service. Please try again.");
    this.code = code;
  }
  readonly code: string;
}

// An idle tab can outlive the free server. Wake it with a read, without
// replaying passwords, registration writes or rotating refresh cookies.
let lastResponse = Date.now();
async function post<T>(path: string, body?: Credentials, cancel?: AbortSignal): Promise<T> {
  if (globalThis.location?.origin === appOrigin && Date.now() - lastResponse > 10 * 60_000) {
    const ready = await waitForApp(cancel ?? new AbortController().signal);
    if (!ready) throw new AuthError("SERVER_STARTING");
  }
  const timeout = AbortSignal.timeout(30000);
  const response = await fetch("/api/auth/" + path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal: cancel ? AbortSignal.any([cancel, timeout]) : timeout,
  });
  if ([502, 503, 504].includes(response.status) && !response.headers.get("content-type")?.includes("application/json")) {
    throw new AuthError("SERVER_STARTING");
  }
  const result = await response.json().catch(() => { throw new AuthError("INVALID_RESPONSE"); });
  if (response.status < 500) lastResponse = Date.now();
  if (!response.ok || !result.success) throw new AuthError(result.code);
  return result.data;
}

export function register(input: Credentials & { name: string }, cancel?: AbortSignal) {
  return post<{ user: User }>("register", input, cancel);
}

export function login(input: Credentials, cancel?: AbortSignal) {
  return post<Session>("login", input, cancel);
}

// A refresh rotates the HttpOnly cookie. Share concurrent requests, including Strict Mode effects.
let pending: Promise<Session> | undefined;
export function refresh() {
  pending ??= post<Session>("refresh").finally(() => { pending = undefined; });
  return pending;
}

export async function logout() {
  await pending?.catch(() => undefined);
  await post<void>("logout");
}
