import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./index.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={<div role="status" className="grid min-h-dvh place-items-center text-muted">Opening SupportIQ...</div>}><App /></Suspense>
  </StrictMode>,
);
