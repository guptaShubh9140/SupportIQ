import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./index.css";
import Landing from "./Landing";

createRoot(document.getElementById("root")!).render(<Landing preview/>);
