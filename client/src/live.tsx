import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./index.css";
import Landing from "./Landing";
import { appOrigin, waitForApp } from "./launch";

const routes = new Map([
  ["#/login", "Sign in"], ["#/register", "Create workspace"], ["#/help", "Help Center"],
]);

function home() {
  history.replaceState(null, "", "#/");
  window.dispatchEvent(new Event("hashchange"));
}

function Connect({ route }: { route: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    window.addEventListener("pagehide", cancel);
    void waitForApp(controller.signal).then(ready => {
      if (controller.signal.aborted || location.hash !== route) return;
      // Keep cookies and the entire authenticated app on the original host.
      if (ready) location.replace(appOrigin + "/" + route);
      else setFailed(true);
    });
    return () => {
      cancel();
      window.removeEventListener("pagehide", cancel);
      element.close();
    };
  }, [route, attempt]);

  return <div className="lp" style={{ minHeight: 0 }}>
    <dialog ref={dialog} className="lp-dialog" aria-labelledby="connect-title" onCancel={home}>
      <small>SupportIQ</small>
      <h2 id="connect-title">{routes.get(route)}</h2>
      <p role="status">{failed
        ? "The server is taking longer than expected. Please try again."
        : "Connecting to SupportIQ. This can take up to a minute after a period of inactivity. Your page will open automatically."}</p>
      <div className="lp-buttons">
        {failed && <button className="lp-primary" onClick={() => { setFailed(false); retry(n => n + 1); }}>Try again</button>}
        <button className="lp-secondary" onClick={home}>Cancel</button>
      </div>
    </dialog>
  </div>;
}

function LiveHome() {
  const [route, setRoute] = useState(location.hash);
  useEffect(() => {
    const update = () => setRoute(location.hash);
    window.addEventListener("hashchange", update);
    // Start waking the server while this visitor reads the homepage.
    // One read per visit. Navigation always makes its own fresh readiness check.
    if (!routes.has(location.hash)) {
      void fetch(appOrigin + "/readyz", {
        credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30000),
      }).catch(() => {});
    }
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return <>
    <Landing chooseRole={false} enter={() => {}}/>
    {routes.has(route) && <Connect key={route} route={route}/>}
  </>;
}

createRoot(document.getElementById("root")!).render(<LiveHome/>);
