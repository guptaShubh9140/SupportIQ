import { useEffect, useState } from "react";
import { AuthError, logout, refresh, type Session } from "./api";

export function useSession() {
  // The access token lives only in React memory. The server owns the refresh cookie.
  const [session, setSession] = useState<Session | null>();
  const [notice, setNotice] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (session === null || signingOut) return;
    let active = true;
    async function renew() {
      try {
        const next = await refresh();
        if (active) setSession(next);
      } catch (error) {
        if (!active) return;
        const expired = error instanceof AuthError && error.code === "INVALID_REFRESH_TOKEN";
        setNotice(expired ? (session ? "Your session expired. Please sign in again." : "")
          : "We couldn't restore your session. Please sign in or reload to retry.");
        setSession(null);
      }
    }
    const timer = session ? window.setTimeout(renew, session.expiresIn * 900) : undefined;
    if (!session) void renew();
    return () => { active = false; window.clearTimeout(timer); };
  }, [session, signingOut]);

  function signIn(next: Session) {
    setNotice("");
    setSession(next);
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await logout();
      setSession(null);
      setNotice("");
      window.location.hash = document.querySelector('meta[name="supportiq-demo"]') ? "/demo" : "/login";
    } finally {
      setSigningOut(false);
    }
  }

  return { session, notice, signIn, signOut, signingOut };
}
