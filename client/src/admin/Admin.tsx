import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowLeft, Building2, CalendarDays, ChartColumn, CreditCard, History, LogOut, Moon, RefreshCw, ShieldCheck, Sun, UsersRound } from "lucide-react";
import { Avatar, Button, Select } from "../components/ui";
import type { Session } from "../auth/api";
import { useRemote } from "../dashboard/useRemote";
import { platformApi, tabs, type Tab } from "./api";
import { Directory } from "./Directory";
import { Health, Summary } from "./Reports";
import "./admin.css";

const icons = { overview: ChartColumn, users: UsersRound, workspaces: Building2, subscriptions: CreditCard, audit: History, metrics: Activity };
const subtitles = {
  overview: "Account growth, support activity and plan usage across SupportIQ.",
  users: "Review accounts and control access to the platform.",
  workspaces: "Manage workspace availability without accessing private conversations.",
  subscriptions: "Review billing history for the configured payment mode.",
  audit: "Review account and workspace status changes made by platform admins.",
  metrics: "Current API process and dependencies. Refreshes every 30 seconds while visible.",
};

export default function Admin({ path, session, signOut, signingOut }: {
  path: string; session: Session; signOut: () => Promise<void>; signingOut: boolean;
}) {
  const key = path.split("/")[1] || "";
  const tab = Object.hasOwn(tabs, key) ? key as Tab : "overview";
  const api = useMemo(() => platformApi(session.accessToken), [session.accessToken]);
  const [dark, setDark] = useState(false);
  const [failed, setFailed] = useState(false);
  const [days, setDays] = useState(30);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(n => n + 1);
  useEffect(() => { document.title = tabs[tab] + " | Platform admin | SupportIQ"; }, [tab]);
  useEffect(() => {
    function visible() { if (!document.hidden) refresh(); }
    const timer = tab === "metrics" ? window.setInterval(visible, 30000) : undefined;
    document.addEventListener("visibilitychange", visible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [tab]);
  return <div className={"dashboard platform" + (dark ? " dark" : "")}>
    <header className="pa-head">
      <div className="pa-width pa-top">
        <a href="#/admin" className="pa-brand"><img src="/mark.svg" alt="" width="32"/>SupportIQ</a>
        <span className="pa-role"><ShieldCheck size={15}/>Platform admin</span>
        <a className="pa-back" href="#/overview" aria-label="Back to workspace"><ArrowLeft size={16}/><span>Workspace</span></a>
        <Button variant="icon" aria-label={dark ? "Use light mode" : "Use dark mode"} onClick={() => setDark(!dark)}>
          {dark ? <Sun/> : <Moon/>}
        </Button>
        <span className="pa-user" title={session.user.email}><Avatar name={session.user.name}/>{session.user.name}</span>
        <Button variant="icon" aria-label="Sign out" title="Sign out" disabled={signingOut}
          onClick={async () => { try { await signOut(); } catch { setFailed(true); } }}><LogOut/></Button>
      </div>
      <nav aria-label="Platform" className="pa-width pa-nav">
        {(Object.keys(tabs) as Tab[]).map(item => {
          const Icon = icons[item];
          return <a key={item} aria-current={item === tab ? "page" : undefined} href={item === "overview" ? "#/admin" : "#/admin/" + item}>
            <Icon size={17}/>{tabs[item]}
          </a>;
        })}
      </nav>
    </header>
    <main className="pa-width pa-main">
      {failed && <p role="alert">Sign out failed. Try again.</p>}
      <div className="pa-flex">
        <div><h1>{tab === "overview" ? "Platform overview" : tabs[tab]}</h1><p>{subtitles[tab]}</p></div>
        <div className="pa-tools">
          {tab === "overview" && <Select icon={<CalendarDays size={16}/>} value={"Last " + days + " days"}
            label="Reporting period" options={["Last 7 days", "Last 30 days", "Last 90 days"]} change={value => setDays(Number(value.split(" ")[1]))}/>}
          <Button onClick={refresh} aria-label="Refresh page" title="Refresh page"><RefreshCw size={16}/></Button>
        </div>
      </div>
      {tab === "overview" ? <OverviewPanel api={api} days={days} revision={revision}/> :
       tab === "metrics" ? <Health api={api} revision={revision}/> :
       <Directory api={api} key={tab} tab={tab} revision={revision}/>}
    </main>
  </div>;
}

function OverviewPanel({ api, days, revision }: { api: ReturnType<typeof platformApi>; days: number; revision: number }) {
  const { data, error } = useRemote(() => api.overview(days), [api, days], 0, revision);
  if (error) return <p role="alert">{error}</p>;
  return data ? <Summary key={days} data={data}/> : <p role="status">Loading platform activity...</p>;
}
