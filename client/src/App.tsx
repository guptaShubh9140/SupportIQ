import { lazy, Suspense, useEffect, useState } from "react";
import Landing from "./Landing";
const HelpCenter = lazy(() => import("./HelpCenter"));
import AuthPage from "./auth/AuthPage";
import { useSession } from "./auth/useSession";
const Dashboard = lazy(() => import("./dashboard/Dashboard"));
import { pages, type Page } from "./dashboard/data";
const CustomerPortal = lazy(() => import("./dashboard/CustomerPortal").then(m => ({ default: m.CustomerPortal })));
import "./dashboard/dashboard.css";

const Admin = lazy(() => import("./admin/Admin"));
const route = () => window.location.hash.slice(2);

export default function App() {
  const [current, setCurrent] = useState(route);
  const [registeredEmail, setRegisteredEmail] = useState("");
  const { session, notice, signIn, signOut, signingOut } = useSession();

  useEffect(() => {
    const navigate = () => {
      setCurrent(route());
      if (route() !== "login" && !route().startsWith("support/")) setRegisteredEmail("");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);

  const detail = /^tickets\/([a-f0-9]{24})\/([a-f0-9]{24})$/.exec(current);
  const portal = /^support\/([a-f0-9]{24})(?:\/([a-f0-9]{24}))?(\/register)?$/.exec(current);
  const destination = portal ? current.replace(/\/register$/, "") : "login";
  const page = detail ? "tickets" : Object.hasOwn(pages, current) ? current as Page : "overview";
  const creating = current === "register" || !!portal?.[3];
  const home = !current || current === "demo";
  const title = !session && home ? "AI customer support" : current === "help" ? "Help Center" : session ? pages[page] : creating ? "Create account" : "Sign in";
  useEffect(() => { if (!session || portal || current === "help") document.title = portal && session ? "Customer portal | SupportIQ" : title + " | SupportIQ"; }, [title, session, current]);
  useEffect(() => {
    if (session && (current === "login" || current === "demo" || creating)) window.location.replace(portal ? "#/" + destination : "#/overview");
  }, [current, creating, session]);

  if (current === "help") return <HelpCenter />;
  if (session === undefined) return <div role="status" className="grid min-h-dvh place-items-center text-muted">Opening SupportIQ...</div>;
  if (!session && home) return <Landing chooseRole={current === "demo"} enter={(next, path) => {
    window.location.replace("#/" + path);
    setCurrent(path);
    signIn(next);
  }}/>;
  if (!session) return <AuthPage key={current} returnTo={portal ? "#/" + destination : undefined} creating={creating} registeredEmail={registeredEmail}
    notice={notice} onRegistered={email => {
      setRegisteredEmail(email);
      window.location.hash = "/" + destination;
    }}
    onSignedIn={next => {
      signIn(next);
      if (!current) window.location.hash = "/overview";
    }}/>;

  if (/^admin(?:\/|$)/.test(current) && session.user.platformRole === "super_admin") {
    return <Suspense fallback={<p role="status">Opening platform admin...</p>}>
      <Admin key={session.user.id} path={current} session={session} signOut={signOut} signingOut={signingOut}/>
    </Suspense>;
  }

  if (portal) return <CustomerPortal key={session.user.id + portal[1]} session={session} orgId={portal[1]!}
    ticketId={portal[2]} signOut={signOut} signingOut={signingOut}/>;

  return <Dashboard detail={detail ? { orgId: detail[1]!, ticketId: detail[2]! } : undefined} key={session.user.id} page={page} session={session} signOut={signOut} signingOut={signingOut}/>;
}
