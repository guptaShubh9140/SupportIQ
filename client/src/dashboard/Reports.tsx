import { useId, useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, CircleCheck, Clock3, Inbox, Ticket as TicketIcon } from "lucide-react";
import { Card } from "../components/ui";
import { label, statuses } from "./data";
import type { TicketApi } from "./ticketApi";
import { Insights, TeamReport } from "./InsightPanels";
import { duration } from "./insights";
import { useRemote } from "./useRemote";

const colors = ["#7151ee", "#4699fa", "#f6aa37", "#19ba96", "#8791a8"];

function Curve({ values, max, color }: { values: number[]; max: number; color: string }) {
  const id = useId();
  const points = values.map((v, i) => [i * 600 / (values.length - 1), 160 - 160 * v / max] as const);
  const path = points.map(([x, y], i) => {
    const prev = points[i - 1];
    if (!prev) return "M" + x + " " + y;
    const dx = (x - prev[0]) * .42;
    return ["C", prev[0] + dx, prev[1], x - dx, y, x, y].join(" ");
  }).join(" ");
  return <svg viewBox="0 0 600 160" preserveAspectRatio="none" className="curve" aria-hidden="true">
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop stopColor={color} stopOpacity=".18"/><stop offset="1" stopColor={color} stopOpacity=".015"/>
    </linearGradient></defs>
    <path d={path + " L600 160 H0 Z"} fill={"url(#" + id + ")"}/>
    <path d={path} fill="none" stroke={color} strokeWidth="2.4" vectorEffect="non-scaling-stroke" strokeLinecap="round"/>
  </svg>;
}

function Metric({ label, icon, value, before, color, series, time = false, lowerIsBetter = false }: {
  label: string; icon: ReactNode; value: number | null; before: number | null; color: string; series?: number[]; time?: boolean; lowerIsBetter?: boolean;
}) {
  const delta = before && value !== null ? Math.round((value / before - 1) * 1000) / 10 : 0;
  const Arrow = delta < 0 ? ArrowDownRight : ArrowUpRight;
  return <Card className="metric">
    <div className="flex items-center gap-2.5">
      <span className="metric-icon" style={{ color, backgroundColor: color + "18" }}>{icon}</span>{label}
    </div>
    <div className="metric-body">
      <div>
        <strong>{value === null ? "-" : time ? duration(value) : value}</strong>
        <div className="change" data-positive={lowerIsBetter ? delta <= 0 : delta >= 0} title="Compared with the previous period">
          {before && value !== null ? <>{delta !== 0 && <Arrow size={15}/>}{Math.abs(delta)}%</> : <small>No prior data</small>}
        </div>
      </div>
      {series && <div className="spark"><Curve color={color} values={series} max={Math.max(...series, 1) * 1.06}/></div>}
    </div>
  </Card>;
}

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function Reports({ api, days, version, open }: { api: TicketApi; days: number; version: number; open?: (id: string) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const { data, error, retry } = useRemote(() => api.reports(days, !!open), [api, days, !!open], 0, version);
  if (!data) return <Card className="p-5">{error ?
    <p role="alert">{error} <button className="control link" onClick={retry}>Retry</button></p> :
    <p role="status">Loading analytics...</p>}</Card>;
  const { stats, previous } = data;
  const daily = data.daily.map(d => ({ ...d, total: d.created, date: dateFormat.format(new Date(d.date)) }));
  const step = Math.ceil(Math.max(...daily.flatMap(d => [d.created, d.resolved]), 1) / 4);
  const active = hover === null ? undefined : daily[hover];
  const counts = statuses.map(status => stats.byStatus[status]);

  return <>
    {open && <div className="period-row">
      <span>Created {stats.period.from} to {stats.period.to} UTC</span>
      <span>Resolution rate <b>{stats.resolutionRatePercent === null ? "-" : stats.resolutionRatePercent + "%"}</b></span>
    </div>}
    <div className="metrics">
      <Metric label="Total tickets" value={stats.total} before={previous.total} color={colors[0]!}
        icon={<TicketIcon/>} series={daily.map(d => d.total)}/>
      <Metric label="Open tickets" value={stats.byStatus.open} before={previous.byStatus.open} color="#ed9820"
        lowerIsBetter icon={<Inbox/>}/>
      <Metric label="Resolved" value={stats.resolved} before={previous.resolved} color={colors[3]!}
        icon={<CircleCheck/>} series={daily.map(d => d.resolved)}/>
      <Metric label="Avg. resolution" value={stats.averageResolutionMinutes} before={previous.averageResolutionMinutes} color={colors[1]!}
        lowerIsBetter icon={<Clock3/>} time/>
    </div>
    {open && <Insights data={data} api={api} open={open} version={version}/>}
    <div className="charts">
      <Card className="chart">
        <div className="chart-title">
          <h2>Ticket activity</h2>
          <div className="flex gap-4">
            <span><i style={{background:colors[0]}}/>Created</span>
            <span><i style={{background:colors[3]}}/>Resolved</span>
          </div>
        </div>
        <div className="plot" onMouseLeave={() => setHover(null)}>
          {[0,1,2,3,4].map(i => <div key={i} className="grid-line" style={{ bottom: i * 25 + "%" }}><span>{i * step}</span></div>)}
          <Curve values={daily.map(d => d.total)} max={step * 4} color={colors[0]!}/>
          <Curve values={daily.map(d => d.resolved)} max={step * 4} color={colors[3]!}/>
          {daily.map((d, i) => {
            const position = i / (days - 1) * 100 + "%";
            const label = Array.from({length: 7}, (_, n) => Math.round(n * (days - 1) / 6)).includes(i);
            return <div key={i}>
              <button className="data-hit" aria-label={d.date + ", " + d.total + " created, " + d.resolved + " resolved"}
                onFocus={() => setHover(i)} onClick={() => setHover(i)} onBlur={() => setHover(null)}
                onMouseEnter={() => setHover(i)} style={{ left: position, width: (i === 0 || i === days - 1 ? 50 : 100) / (days - 1) + "%", transform: i === 0 ? "none" : i === days - 1 ? "translateX(-100%)" : undefined }}/>
              {label && <span className="x-label" style={{left: position}}>{d.date}</span>}
            </div>;
          })}
          {active && hover !== null && <div className="marker" style={{ left: hover / (days - 1) * 100 + "%" }}>
            <span style={{transform: hover > days / 2 ? "translateX(-108%)" : "translateX(8%)"}}>
              {active.date}<br/>Created {active.total}<br/>Resolved {active.resolved}
            </span>
          </div>}
        </div>
      </Card>
      <Card className="chart">
        <h2>Tickets by status</h2>
        <div className="status-content">
          <div className="status-ring">
            <svg viewBox="0 0 120 120" aria-hidden="true">
              {!stats.total && <circle cx="60" cy="60" r="50" stroke="var(--edge)" strokeWidth="15" fill="none"/>}
              {counts.map((count, i) => {
                if (!count) return null;
                const start = counts.slice(0, i).reduce((n, v) => n + v, 0) / stats.total * 360;
                const arc = count === stats.total ? 100 : Math.max(0.1, count / stats.total * 100 - 0.8);
                return <circle key={i} cx="60" cy="60" r="50" fill="none" pathLength="100" stroke={colors[i]}
                  strokeWidth="15" strokeDasharray={arc + " 100"} transform={"rotate(" + (start-90) + " 60 60)"}/>;
              })}
            </svg>
            <div><strong>{stats.total}</strong>Total tickets</div>
          </div>
          <div className="status-legend">
            {statuses.map((status, i) => <div key={status}>
              <i style={{ background: colors[i] }}/>{label(status)}<b>{counts[i]}</b>
            </div>)}
          </div>
        </div>
      </Card>
    </div>
    <p className="text-xs">Cards count tickets created in this period. Resolved includes closed tickets. Activity uses creation and resolution dates in UTC.</p>
    {data.team && <TeamReport team={data.team}/>}
  </>;
}
