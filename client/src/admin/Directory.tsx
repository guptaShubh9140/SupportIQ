import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Search, ShieldCheck } from "lucide-react";
import { Avatar, Button, Card, Modal } from "../components/ui";
import { useRemote } from "../dashboard/useRemote";
import { useAction } from "../workspaces/Actions";
import { actionName, day, money, tabs, type Change, type Directory as Results, type DirectoryTab, type PlatformApi } from "./api";

const filters = {
  users: ["active", "suspended"], workspaces: ["active", "archived"],
  subscriptions: ["pro", "enterprise"], audit: ["user", "workspace"],
};
const label = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
function Status({ text }: { text: string }) {
  const tone = ["active", "applied"].includes(text) ? "good" : ["archived", "suspended", "rejected", "failed", "pending"].includes(text) ? "warn" : "";
  return <span className={"pa-pill " + tone}>{text}</span>;
}

function ConfirmChange({ api, change, close, done }: {
  api: PlatformApi; change: Change; close: () => void; done: () => void;
}) {
  const { run, busy, error } = useAction();
  const [reason, setReason] = useState("");
  const action = actionName(change);
  const message = change.kind === "users" ?
    (change.enable ? "The user can sign in again. Previous sessions remain invalid." :
      "This signs the user out of every session and blocks sign-in. Their workspaces and subscriptions remain unchanged.") :
    (change.enable ? "The owner and existing members regain access." :
      "Staff and customers will lose workspace access. Only a platform admin can restore it. This does not cancel billing.");
  return <Modal title={action + (change.kind === "users" ? " account" : " workspace")} onClose={() => { if (!busy) close(); }}>
    <form className="pa-form" onSubmit={e => {
      e.preventDefault();
      if (reason.trim().length >= 5) void run(async () => { await api.update(change, reason.trim()); done(); });
    }}>
      <strong>{change.name}<small>{change.info}</small></strong>
      <p>{message}</p>
      <label>Reason for change
        <textarea data-initial-focus required minLength={5} maxLength={240} value={reason} onChange={e => setReason(e.target.value)}
          placeholder="Briefly explain this decision"/>
      </label>
      <small>Use 5 to 240 characters. Platform admins can see this reason in the audit log. Omit sensitive details.</small>
      {error && <p role="alert">{error}</p>}
      <div className="pa-tools">
        <Button disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" className={change.enable ? "" : "ws-danger"} disabled={busy || reason.trim().length < 5}>
          {busy ? "Saving..." : "Confirm " + action.toLowerCase()}
        </Button>
      </div>
    </form>
  </Modal>;
}

function Table({ data, choose }: { data: Results; choose: (item: Change) => void }) {
  const rows: { key: string; values: ReactNode[] }[] = [];
  let headers: string[];
  function action(change: Change) {
    return <Button className={!change.enable ? "pa-caution" : ""} onClick={() => choose(change)}>{actionName(change)}</Button>;
  }
  if ("users" in data) {
    headers = ["Account", "Platform role", "Joined", "Status", "Action"];
    for (const u of data.users) rows.push({ key: u.id, values: [
      <div className="pa-person"><Avatar name={u.name}/><div><b>{u.name}</b><small>{u.email}</small></div></div>,
      u.platformRole === "super_admin" ? "Super admin" : "User", day(u.createdAt),
      <Status text={u.isActive ? "active" : "suspended"}/>,
      u.platformRole === "super_admin" ? <span className="pa-protected"><ShieldCheck size={15}/>Protected</span> :
        action({ kind: "users", id: u.id, name: u.name, info: u.email, enable: !u.isActive }),
    ] });
  } else if ("workspaces" in data) {
    headers = ["Workspace", "Owner", "Plan", "Status", "Action"];
    for (const w of data.workspaces) rows.push({ key: w.id, values: [
      <><b>{w.name}</b><small>{w.slug}</small></>, w.owner, label(w.plan),
      <><Status text={w.archived ? "archived" : "active"}/>{w.platformArchived && <small>Platform hold</small>}</>,
      action({ kind: "workspaces", id: w.id, name: w.name, info: w.slug, enable: w.archived }),
    ] });
  } else if ("subscriptions" in data) {
    headers = ["Workspace", "Plan", "Monthly price", "Payments", "Cycle ends", "Status"];
    for (const s of data.subscriptions) rows.push({ key: s.id, values: [
      <><b>{s.name}</b><small>Started {day(s.createdAt)}</small></>, label(s.plan), money(s.amount), s.paidCount,
      s.currentEnd ? day(s.currentEnd) : "Unavailable",
      <><Status text={s.status}/>{s.cancelAtEnd && s.status === "active" && <small>Renewal cancelled</small>}</>,
    ] });
  } else {
    headers = ["When", "Admin", "Action", "Target", "Reason", "Outcome"];
    for (const e of data.events) rows.push({ key: e._id, values: [
      <>{day(e.createdAt)}<small>{new Date(e.createdAt).toLocaleTimeString()}</small></>,
      <span title={e.actorId}>{e.actor}<small>#{e.actorId.slice(-6)}</small></span>, label(e.action),
      <span title={e.targetId}><b>{e.name}</b><small>{label(e.target)} #{e.targetId.slice(-6)}</small></span>,
      e.reason, <Status text={e.outcome}/>,
    ] });
  }
  if (!rows.length) return <p className="pa-empty">No matching records.</p>;
  return <table><thead><tr>{headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.key}>{row.values.map((cell, i) =>
      <td key={headers[i]} data-label={headers[i]}><div>{cell}</div></td>)}</tr>)}</tbody>
  </table>;
}

export function Directory({ api, tab, revision }: { api: PlatformApi; tab: DirectoryTab; revision: number }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("");
  const [change, setChange] = useState<Change | null>(null);
  const [notice, setNotice] = useState("");
  const { data, error, retry } = useRemote(() => api.list(tab, page, q, filter), [api, tab, page, q, filter], q ? 250 : 0, revision);
  const pagination = data?.pagination;
  const searchable = tab === "users" || tab === "workspaces";
  return <>
    {notice && <p className="pa-notice" role="status">{notice}</p>}
    <Card className="pa-table">
      <div className="pa-flex pa-filters">
        <div><h2>{tabs[tab]} {pagination && <span>({pagination.total})</span>}</h2>
          {data && "subscriptions" in data && <small>{label(data.mode)} mode only. Prices are in INR.</small>}</div>
        <div className="pa-tools">
          {searchable && <label className="pa-search"><Search size={16}/>
            <input type="search" aria-label={"Search " + tab} placeholder={tab === "users" ? "Name or email" : "Name or slug"}
              value={q} maxLength={80} onChange={e => { setPage(1); setQ(e.target.value); }}/>
          </label>}
          <select aria-label={"Filter " + tab} value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }}>
            <option value="">All {tab === "audit" ? "targets" : tab === "subscriptions" ? "plans" : "statuses"}</option>
            {filters[tab].map(f => <option value={f} key={f}>{label(f)}</option>)}
          </select>
        </div>
      </div>
      {error ? <p role="alert">{error}</p> : !data ? <p role="status" className="pa-empty">Loading records...</p> :
        <Table data={data} choose={setChange}/>}
      {pagination && <div className="pa-flex pa-pager">
        <span>Page {page} of {Math.max(1, pagination.totalPages)}</span>
        <div className="pa-tools">
          <Button disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft size={15}/>Previous</Button>
          <Button disabled={page >= pagination.totalPages} onClick={() => setPage(page + 1)}>Next<ChevronRight size={15}/></Button>
        </div>
      </div>}
    </Card>
    {change && <ConfirmChange change={change} api={api} close={() => setChange(null)} done={() => {
      setNotice(change.name + " updated. The change is in the audit log.");
      if (filter && page > 1 && pagination?.total === 10 * (page - 1) + 1) setPage(page - 1);
      setChange(null);
      retry();
    }}/>}
  </>;
}
