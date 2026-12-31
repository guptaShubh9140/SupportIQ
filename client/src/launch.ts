export const appOrigin = "https://supportiq-ixhp.onrender.com";

// Run only for a visitor opening the live app. A waking host can return HTML
// with status 200, so accept only an explicit, fresh readiness response.
export async function waitForApp(cancel: AbortSignal): Promise<boolean> {
  const stop = AbortSignal.any([cancel, AbortSignal.timeout(90000)]);
  while (!stop.aborted) {
    try {
      const response = await fetch(appOrigin + "/readyz", {
        credentials: "omit", cache: "no-store", redirect: "error",
        signal: AbortSignal.any([stop, AbortSignal.timeout(15000)]),
      });
      if (response.ok && (await response.json())?.ready === true) return !stop.aborted;
    } catch {
      // Gateway errors, timeouts and non-JSON startup pages are transient.
    }
    if (stop.aborted) break;
    await new Promise<void>(resolve => {
      function finish() {
        clearTimeout(timer);
        stop.removeEventListener("abort", finish);
        resolve();
      }
      const timer = setTimeout(finish, 5000);
      stop.addEventListener("abort", finish, { once: true });
    });
  }
  return false;
}
