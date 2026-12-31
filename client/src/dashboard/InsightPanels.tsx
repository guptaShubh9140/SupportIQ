import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Download, Flag, ScanSearch, Sparkles, UserRoundX } from "lucide-react";
import { Avatar, Button, Card, Modal, Select } from "../components/ui";
import { label, reference } from "./data";
import { duration, insight, recommendation, reportCsv, sortAgents, topics,
  type AgentReport, type Overview, type ReportData, type Segment } from "./insights";
import type { TicketApi } from "./ticketApi";
import { useRemote } from "./useRemote";
import "./insights.css";

const checks = [
  ["urgentUnassigned", "Unassigned", "High or urgent, unresolved", UserRoundX],
  ["negativeActive", "Negative sentiment", "Unresolved tickets", Flag],
  ["review", "Needs review", "Uncertain AI labels, all statuses", ScanSearch],
] as const;
const sentiment = ["positive", "neutral", "negative", "unclassified"];
const priority = ["urgent", "high", "medium", "low"];
const colors: Record<string, string> = {
  positive: "#17b589", neutral: "#7197ea", negative: "#ed617e", unclassified: "#a2a9c0",
  urgent: "#ed617e", high: "#ed9e36", medium: "#739cf1", low: "#19b38b",
};
type Selection = { filter: Segment; title: string };
type Choose = (selection: Selection) => void;

function download(data: ReportData) {
  const { from, to } = data.stats.period;
  const url = URL.createObjectURL(new Blob([reportCsv(data)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "SupportIQ-analytics-" + from + "-" + to + ".csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Breakdown({ group, counts, total, choose }: {
  group: "sentiment" | "priority"; counts: Record<string, number>; total: number; choose: Choose;
}) {
  const keys = (group === "priority" ? priority : sentiment).filter(k => k !== "unclassified" || counts[k]);
  const share = (key: string) => total ? (counts[key] ?? 0) * 100 / total : 0;
  return <section className="distribution">
    <h2>{group === "sentiment" ? "Predicted sentiment" : "Ticket priority"}</h2>
    <div className="distribution-bar" aria-hidden="true">
      {keys.map(key => <span key={key} style={{ width: share(key) + "%", background: colors[key] }}/>)}
    </div>
    <div className="distribution-keys">
      {keys.map(key => <button key={key} disabled={!counts[key]} title={share(key).toFixed(1) + "% of tickets"}
        onClick={() => choose({ filter: { group, value: key }, title: label(key) + " " + group })}>
        <i style={{background: colors[key]}}/>{label(key)}<b>{counts[key] ?? 0}</b>
      </button>)}
    </div>
  </section>;
}

function Matches({ api, stats, selected, close, open, version }: {
  api: TicketApi; stats: Overview; selected: Selection; close: () => void; open: (id: string) => void; version: number;
}) {
  const [page, go] = useState(1);
  const { from, to } = stats.period;
  const { data, error, retry } = useRemote(() => api.segment({ from, to }, selected.filter, page),
    [api, from, to, selected, page], 0, version);
  const last = Math.max(1, data?.pagination.totalPages ?? page);
  useEffect(() => { if (page > last) go(last); }, [page, last]);
  return <Modal title={selected.title} onClose={close}>
    <p className="my-3 text-xs">Created {from} to {to} UTC</p>
    {error ? <div role="alert">{error}<Button onClick={retry}>Retry</Button></div> :
      !data ? <p role="status">Loading tickets...</p> :
      !data.tickets.length ? <p>No matching tickets remain.</p> : <>
        {data.tickets.map(ticket => <button key={ticket.id} className="menu-item match-row" onClick={() => open(ticket.id)}>
          <span className="min-w-0 flex-1 truncate">{ticket.subject}
            <small>{reference(ticket.id)} &middot; {label(ticket.priority)} priority</small></span>
          <span className="status" data-value={label(ticket.status)}>{label(ticket.status)}</span>
        </button>)}
        <div className="ticket-pager">
          <span>{data.pagination.total} {data.pagination.total === 1 ? "ticket" : "tickets"}</span>
          <Button variant="icon" aria-label="Previous matches" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft/></Button>
          {data.pagination.page} / {last}
          <Button variant="icon" aria-label="Next matches" disabled={page >= last} onClick={() => go(page + 1)}><ChevronRight/></Button>
        </div>
      </>}
  </Modal>;
}

export function Insights({ data, api, open, version }: {
  data: ReportData; api: TicketApi; open: (id: string) => void; version: number;
}) {
  const [selected, choose] = useState<Selection>();
  const { stats, previous } = data;
  const classified = stats.total - (stats.byCategory.unclassified ?? 0);
  return <>
    <Card className="insight-summary">
      <div className="insight-heading">
        <h2><Sparkles size={19}/>AI insights</h2>
        <Button onClick={() => download(data)}><Download size={15}/>Export CSV</Button>
      </div>
      <h3>{insight(stats, previous)}</h3>
      <p>{recommendation(stats)}</p>
      <div className="focus-list">
        {checks.map(([group, title, detail, Icon]) => <button key={group} disabled={!stats.attention[group]}
          onClick={() => choose({ filter: { group }, title: title + " / " + detail })}>
          <span className="focus-title"><Icon size={16}/>{title}{!!stats.attention[group] && <ArrowUpRight size={15}/>}</span>
          <strong>{stats.attention[group]}</strong>
          <small>{detail}</small>
        </button>)}
      </div>
      <details>
        <summary>How it works &middot; {classified} of {stats.total} tickets classified</summary>
        <p>The local classifier predicts category, sentiment and priority from the subject and description.
          Weak or ambiguous matches trigger review. These predictions can be wrong. Priority reflects staff overrides.
          Checks can overlap. The summary compares ticket counts with {previous.period.from} to {previous.period.to} UTC.</p>
      </details>
    </Card>
    <div className="breakdown-grid">
      <Card className="topic-card">
        <h2>Ticket categories</h2>
        <p>Change in ticket count from the previous period</p>
        {topics(stats, previous).map(({ key, count, before }) => {
          const change = count - before;
          return <button key={key} className="topic-row" disabled={!count}
            onClick={() => choose({ filter: { group: "category", value: key }, title: label(key) + " tickets" })}>
            <span>{label(key)}</span>
            <span className="topic-track"><span style={{ width: (stats.total ? count / stats.total * 100 : 0) + "%" }}/></span>
            <b>{count}</b><small>{previous.total ? (change > 0 ? "+" : "") + change : "-"}</small>
          </button>;
        })}
      </Card>
      <Card className="mix-card">
        <Breakdown group="sentiment" total={stats.total} counts={stats.bySentiment} choose={choose}/>
        <Breakdown group="priority" total={stats.total} counts={stats.byPriority} choose={choose}/>
      </Card>
    </div>
    {selected && <Matches api={api} stats={stats} selected={selected} close={() => choose(undefined)} open={open} version={version}/>}
  </>;
}

export function TeamReport({ team }: { team: AgentReport }) {
  const [sort, setSort] = useState("Unresolved");
  const field = sort === "Assigned" ? "assigned" : sort === "Resolved" ? "resolved" : "unresolved";
  return <Card className="performance">
    <div className="insight-heading"><h2>Team performance</h2>
      <Select label="Sort team by" value={sort} options={["Unresolved", "Assigned", "Resolved"]} change={setSort}/>
    </div>
    {team.agents.length ? <div className="performance-scroll">
      <table aria-label="Team performance">
        <thead><tr><th>Team member</th><th>Assigned</th><th>Unresolved</th><th>Resolved</th><th>Avg. resolution</th></tr></thead>
        <tbody>{sortAgents(team.agents, field).map(a => <tr key={a.userId}>
          <td><div className="person"><Avatar name={a.name || "Former member"}/>{a.name || "Former member"}</div></td>
          <td data-label="Assigned">{a.assigned}</td>
          <td data-label="Unresolved">{a.unresolved}</td>
          <td data-label="Resolved">{a.resolved}</td>
          <td data-label="Avg. resolution">{a.averageResolutionMinutes === null ? "-" : duration(a.averageResolutionMinutes)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="my-3">No staff assignments or recorded resolvers in this period.</p>}
    <small>Assigned and unresolved use ticket creation dates. Resolved and average time use resolution dates and credit the resolver, including older tickets.</small>
    {!!team.unattributedResolutions && <small>Resolutions without a recorded team member &middot; {team.unattributedResolutions}</small>}
  </Card>;
}
