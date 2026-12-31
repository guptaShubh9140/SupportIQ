import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import { SupportChat } from "./SupportChat";

const orgId = new URLSearchParams(location.search).get("workspace") ?? "";
const embedded = window.parent !== window;
const host = embedded ? (document.referrer ? new URL(document.referrer).origin : "") : location.origin;
const close = embedded ? () => window.parent.postMessage("supportiq:close", host || "*") : undefined;
createRoot(document.getElementById("root")!).render(
  /^[a-f0-9]{24}$/i.test(orgId)
    ? <SupportChat orgId={orgId} storageKey={host ? "guest:" + host : undefined} close={close} standalone/>
    : <p>Invalid chat workspace.</p>,
);
