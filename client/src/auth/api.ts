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

async function post<T>(path: string, body?: Credentials): Promise<T> {
  const response = await fetch("/api/auth/" + path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(15000),
  });
  if ([502, 503, 504].includes(response.status) && !response.headers.get("content-type")?.includes("application/json")) {
    throw new AuthError("SERVER_STARTING");
  }
  const result = await response.json().catch(() => { throw new AuthError("INVALID_RESPONSE"); });
  if (!response.ok || !result.success) throw new AuthError(result.code);
  return result.data;
}

export function register(input: Credentials & { name: string }) {
  return post<{ user: User }>("register", input);
}

export function login(input: Credentials) {
  return post<Session>("login", input);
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
