import { useEffect, useState } from "react";
import { ArrowRight, Play } from "lucide-react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./index.css";
import Landing from "./Landing";

import { appOrigin, waitForApp } from "./launch";

function Launcher({ explore }: { explore: () => void }) {
  const [state, setState] = useState<"idle" | "opening" | "failed">(
    new URLSearchParams(location.search).get("open") === "app" ? "opening" : "idle"
  );
  const opening = state === "opening";
  useEffect(() => {
    if (!opening) return;
    // Back should return to the preview without launching the app again.
    if (location.search) history.replaceState(null, "", location.pathname + location.hash);
    const controller = new AbortController();
    const cancel = () => { controller.abort(); setState("idle"); };
    window.addEventListener("pagehide", cancel);
    void waitForApp(controller.signal).then(ready => {
      if (controller.signal.aborted) return;
      if (ready) {
        setState("idle");
        location.assign(appOrigin);
      } else setState("failed");
    });
    return () => {
      controller.abort();
      window.removeEventListener("pagehide", cancel);
    };
  }, [opening]);

  return <>
    <div className="lp-buttons">
      <button className="lp-primary" onClick={() => setState(opening ? "idle" : "opening")}>
        {opening ? "Cancel" : state === "failed" ? "Try again" : "Open live app"}
        {!opening && <ArrowRight size={17}/>}
      </button>
      <button className="lp-secondary" onClick={() => { setState("idle"); explore(); }}>
        <Play size={15}/>Explore a ticket
      </button>
    </div>
    <small role="status">{opening ? "Starting SupportIQ. This can take about a minute. The app will open automatically."
      : state === "failed" ? "The live app is taking longer than expected. Try again or explore a sample ticket here."
      : "Explore the sample ticket without an account, or open the live workspace."}</small>
  </>;
}

const hosted = location.origin === "https://supportiq-preview.onrender.com";
createRoot(document.getElementById("root")!).render(
  <Landing preview launcher={hosted ? explore => <Launcher explore={explore}/> : undefined}/>
);
