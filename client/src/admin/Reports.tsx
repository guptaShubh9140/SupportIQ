import { useState, type ReactNode } from "react";
import { Timer, ArrowUpRight, Building2, CircleDollarSign, Database, Server, Ticket, UsersRound } from "lucide-react";
import { Card } from "../components/ui";
import { useRemote } from "../dashboard/useRemote";
import { money, number, type Overview, type PlatformApi } from "./api";

function Stat({ icon, label, value, hint }: { icon: ReactNode; label: string; value: string; hint: string }) {
  return <Card className="pa-stat"><span>{icon}{label}</span><strong>{value}</strong><small>{hint}</small></Card>;
}
const utc = (date: string) => new Date(date).toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: "UTC" });

function ActivityChart({ daily }: Pick<Overview, "daily">) {
  const [cursor, setCursor] = useState(daily.length - 1);
  const item = daily[cursor]!;
  const colors = { tickets: "#7954ee", users: "#0daea3" };
  const max = Math.max(4, Math.ceil(Math.max(...daily.map(d => Math.max(d.users, d.tickets))) / 4) * 4);
  const x = (i: number) => 100 * i / (daily.length - 1);
  const y = (n: number) => 100 * (1 - n / max);
  return <Card className="pa-chart">
    <div className="pa-flex"><h2>Daily activity</h2>
      <span className="pa-legend"><i/>Tickets<i/>New users</span></div>
    <p aria-live="polite">{utc(item.date)} UTC &middot; {number(item.tickets)} {item.tickets === 1 ? "ticket" : "tickets"} &middot; {number(item.users)} new {item.users === 1 ? "user" : "users"}</p>
    <div className="pa-plot">
      {[0, 1, 2, 3, 4].map(n => <div key={n} className="pa-gridline" style={{ top: n * 25 + "%" }}><span>{number((4 - n) * max / 4)}</span></div>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="pa-fill" x2="0" y2="1">
          <stop stopColor={colors.tickets} stopOpacity=".17"/><stop offset="1" stopColor={colors.tickets} stopOpacity=".01"/>
        </linearGradient></defs>
        {(["tickets", "users"] as const).map(key => {
          const points = daily.map((d, i) => x(i) + "," + y(d[key])).join(" ");
          return <g key={key}>
            {key === "tickets" && <polygon points={"0,100 " + points + " 100,100"} fill="url(#pa-fill)"/>}
            <polyline points={points} stroke={colors[key]} vectorEffect="non-scaling-stroke" fill="none" strokeWidth="2.6" strokeLinejoin="round"/>
          </g>;
        })}
      </svg>
      <div className="pa-guide" style={{ left: x(cursor) + "%" }}>
        {(["tickets", "users"] as const).map(key => <i key={key} style={{ top: y(item[key]) + "%", background: colors[key] }}/>)}
      </div>
      <input type="range" aria-label="Activity date" min="0" max={daily.length - 1} value={cursor}
        aria-valuetext={item.date} onChange={e => setCursor(Number(e.target.value))}
        onPointerMove={e => {
          if (e.pointerType !== "mouse") return;
          const r = e.currentTarget.getBoundingClientRect();
          setCursor(Math.min(daily.length - 1, Math.max(0, Math.round((e.clientX - r.left) / r.width * (daily.length - 1)))));
        }}/>
      <div className="pa-axis">{[0, 1, 2, 3, 4].map(i => <span key={i}>{utc(daily[Math.round(i * (daily.length - 1) / 4)]!.date)}</span>)}</div>
    </div>
  </Card>;
}

export function Summary({ data: d }: { data: Overview }) {
  const free = d.plans.free * 100 / (d.workspaces || 1);
  const pro = free + d.plans.pro * 100 / (d.workspaces || 1);
  const paid = d.plans.enterprise + d.plans.pro;
  return <>
    <div className="pa-stats">
      <Stat icon={<UsersRound/>} label="Users" value={number(d.totalUsers)} hint={number(d.activeUsers) + " active / " + number(d.inactiveUsers) + " suspended"}/>
      <Stat icon={<Building2/>} label="Workspaces" value={number(d.workspaces)} hint={number(d.workspaces - d.archived) + " active / " + number(d.archived) + " archived"}/>
      <Stat icon={<Ticket/>} label="Tickets" value={number(d.tickets)} hint={number(d.activeTickets) + " unresolved"}/>
      <Stat icon={<CircleDollarSign/>} label={d.mode === "live" ? "Gross receipts" : "Receipts (" + d.mode + ")"}
        value={money(d.gross)} hint={number(d.captures) + (d.captures === 1 ? " payment in " : " payments in ") + d.days + " days"}/>
    </div>
    <div className="pa-charts">
      <ActivityChart daily={d.daily}/>
      <Card className="pa-mix">
        <div className="pa-flex"><h2>Workspace plans</h2><span className="pa-pill">{d.mode} mode</span></div>
        <div className="pa-ring" style={{ background: d.workspaces ?
          "conic-gradient(#9eabe0 0 " + free + "%,#7851eb " + free + "% " + pro + "%,#0daea3 " + pro + "%)" : "var(--edge)" }}>
          <div><strong>{number(paid)}</strong><small>Pro &amp; Enterprise</small></div>
        </div>
        {(["free", "pro", "enterprise"] as const).map(key => <div className="pa-plan" key={key}><i className={key}/>{key}<b>{number(d.plans[key])}</b></div>)}
      </Card>
    </div>
    <Card className="pa-flex pa-revenue">
      <div><h2>Monthly plan value &middot; {money(d.monthlyValue)}</h2>
        <p>Current prices of active subscriptions, including scheduled cancellations. {d.mode !== "live" && "No live payments are included."}</p></div>
      <a className="control link" href="#/admin/subscriptions">View subscriptions <ArrowUpRight size={16}/></a>
    </Card>
  </>;
}

export function Health({ api, revision }: { api: PlatformApi; revision: number }) {
  const { data, error } = useRemote(async () => ({ ...await api.metrics(), at: new Date().toLocaleTimeString() }), [api], 0, revision);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Checking health...</p>;
  const { reports: cache, http } = data;
  const services = [["API", "Responding"], ["MongoDB", data.database ? "Connected" : "Unavailable"],
    ["Redis reports", !cache.configured ? "Not configured" : cache.ready ? "Connected" : "Fallback"]];
  return <>
    <div className="pa-stats">
      <Stat icon={<Server/>} label="Uptime" value={Math.floor(http.uptimeSeconds / 3600) + "h " + Math.floor(http.uptimeSeconds / 60) % 60 + "m"} hint={"Updated " + data.at}/>
      <Stat icon={<Ticket/>} label="Requests" value={number(http.completed)} hint={http.active + " active / " + http.aborted + " aborted"}/>
      <Stat icon={<Timer/>} label="Mean latency" value={http.meanMs + " ms"} hint="Completed requests"/>
      <Stat icon={<Database/>} label="Server errors" value={number(http.serverErrors)} hint={http.clientErrors + " client errors / " + http.limited + " limited"}/>
    </div>
    <div className="pa-charts">
      <Card><h2>Response times</h2><p>Completed requests since startup</p>
        {http.latency.counts.map((n, i) => <div key={i} className="pa-bar">
          <span>{i === 0 ? "0" : http.latency.upperBoundsMs[i-1]}{http.latency.upperBoundsMs[i] ? " - " + http.latency.upperBoundsMs[i] : "+"} ms</span>
          <progress value={n} max={Math.max(...http.latency.counts, 1)}/><b>{number(n)}</b></div>)}
      </Card>
      <Card><h2>Services</h2>{services.map(([label, status]) =>
        <div key={label} className="pa-line">{label}<b>{status}</b></div>)}
        <h2 className="mt-5">Report cache</h2>
        {(["hits", "misses", "shared", "bypasses", "failures"] as const).map(key =>
          <div className="pa-line capitalize" key={key}>{key}<b>{number(cache[key])}</b></div>)}
      </Card>
    </div>
  </>;
}
