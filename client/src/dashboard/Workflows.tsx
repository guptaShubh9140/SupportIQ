import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Bolt, Clock3, GitBranch, History, ListFilter, Pencil, Plus, RefreshCw, Trash2, Zap } from "lucide-react";
import { Button, Card, Modal } from "../components/ui";
import { useAction, Confirm } from "../workspaces/Actions";
import type { WorkspaceApi } from "../workspaces/api";
import { label, priorities, reference } from "./data";
import type { Assignees } from "./ticketApi";
import { useRemote } from "./useRemote";
import { draft, editable, triggers, workflowApi, type Rule, type SavedRule, type WorkflowApi } from "./workflowApi";
import "./workflows.css";

function conditions(r: Rule) {
  return [r.keywords.length ? r.keywords.join(" or ") : "", r.category && label(r.category),
    r.sentiment && label(r.sentiment), r.priority && label(r.priority) + " priority"].filter(Boolean).join(" + ") || "Any ticket";
}
function actions(r: Rule, team: Assignees) {
  return [r.assignTo && "Assign to " + (team.find(m => m.id === r.assignTo)?.name ?? "unavailable member"),
    r.setPriority && "Set " + r.setPriority + " priority", r.followUpMinutes && "Remind in " + r.followUpMinutes + " min"]
    .filter(Boolean).join(" / ");
}

function Editor({ initial, team, api, done, close }: {
  initial: Rule | SavedRule; team: Assignees; api: WorkflowApi; done: () => void; close: () => void;
}) {
  const before = "_id" in initial ? initial : undefined;
  const [rule, setRule] = useState(() => editable(initial));
  const [words, setWords] = useState(rule.keywords.join(", "));
  const keywords = words.split(",").map(word => word.trim()).filter(Boolean);
  const invalid = keywords.length > 10 || keywords.some(k => k.length > 60);
  const submit = useAction();
  const change = (patch: Partial<Rule>) => setRule(current => ({ ...current, ...patch }));
  const select = (name: "category" | "sentiment" | "priority" | "setPriority", title: string, values: readonly string[]) =>
    <label>{title}<select aria-label={title} className="field" value={rule[name] ?? ""}
      onChange={e => change({ [name]: e.target.value || null })}>
      <option value="">{name === "setPriority" ? "Keep priority" : "Any"}</option>
      {values.map(value => <option key={value} value={value}>{label(value)}</option>)}
    </select></label>;
  const summary = actions(rule, team);
  return <Modal title={before ? "Edit rule" : "New rule"} onClose={() => { if (!submit.busy) close(); }}>
    <form className="form wf-form" onSubmit={e => {
      e.preventDefault();
      if (!summary || invalid) return;
      void submit.run(async () => { await api.save({ ...rule, keywords }, before); done(); });
    }}>
      <div className="wf-name">
        <label>Rule name<input required minLength={2} maxLength={80} data-initial-focus className="field" placeholder="Route billing requests"
          value={rule.name} onChange={e => change({ name: e.target.value })}/></label>
        <label>Order<input className="field" type="number" min={1} max={100} required value={rule.order || ""}
          onChange={e => change({ order: Number(e.target.value) })}/></label>
      </div>
      <div className="wf-step"><strong><Zap size={16}/>When</strong>
        <select className="field" aria-label="Trigger" value={rule.trigger}
          onChange={e => change({ trigger: e.target.value as Rule["trigger"] })}>
          {Object.entries(triggers).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
      </div>
      <div className="wf-step"><strong><ListFilter size={16}/>If all conditions match</strong>
        <label>Any keyword<input className="field" value={words} onChange={e => setWords(e.target.value)}
          maxLength={620} placeholder="refund, invoice, payment"/></label>
        <small>Separate keywords with commas. Searches {rule.trigger === "customer_reply" ? "the new reply" : "the subject and description"}. Leave blank to match any text.</small>
        {invalid && <p role="alert">Use up to 10 keywords of 60 characters each.</p>}
        <div className="wf-options">
          {select("category", "Category", ["billing", "account", "technical", "security", "feature_request", "general"])}
          {select("sentiment", "Sentiment", ["positive", "neutral", "negative"])}
          {select("priority", "Priority", priorities)}
        </div>
      </div>
      <div className="wf-step"><strong><Bolt size={16}/>Then</strong>
        <label>Assign if unassigned<select className="field" aria-label="Assign if unassigned" value={rule.assignTo ?? ""}
          onChange={e => change({ assignTo: e.target.value || null })}>
          <option value="">Keep assignment</option>
          {rule.assignTo && !team.some(m => m.id === rule.assignTo) && <option value={rule.assignTo}>Unavailable member</option>}
          {team.map(m => <option key={m.id} value={m.id}>{m.name} ({m.email})</option>)}
        </select></label>
        <div className="wf-options">
          {select("setPriority", "Set priority", priorities)}
          <label>Follow-up (minutes)<input className="field" placeholder="Off" type="number" min={1} max={43200}
            value={rule.followUpMinutes ?? ""} onChange={e => change({ followUpMinutes: e.target.value ? Number(e.target.value) : null })}/></label>
        </div>
        <small>Manual priorities stay unchanged. Follow-ups remind the current assignee or owner in their inbox if the ticket is still active.</small>
      </div>
      <p className="wf-preview">{summary || "Choose at least one action."}</p>
      {before && <small>Saving a change cancels pending reminders for the previous version.</small>}
      {submit.error && <p className="ws-error" role="alert">{submit.error}</p>}
      <div className="wf-footer">
        <label><input type="checkbox" checked={rule.enabled} onChange={e => change({ enabled: e.target.checked })}/>Enabled</label>
        <Button disabled={submit.busy} onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={submit.busy || invalid || !summary || rule.name.trim().length < 2}>
          {submit.busy ? "Saving..." : "Save rule"}</Button>
      </div>
    </form>
  </Modal>;
}

function HistoryList({ api, open, version }: { api: WorkflowApi; open: (id: string) => void; version: number }) {
  const [page, setPage] = useState(1);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) setTick(t => t + 1); }, 30000);
    return () => clearInterval(timer);
  }, []);
  const { data, error, retry } = useRemote(() => api.history(page), [api, page], 0, tick + version);
  if (error) return <p role="alert">{error} <Button onClick={retry}>Retry</Button></p>;
  if (!data) return <p role="status">Loading history...</p>;
  if (!data.runs.length) return <Card className="wf-empty"><History/><h2>No executions yet</h2><p>Matching tickets and scheduled follow-ups will appear here.</p></Card>;
  return <Card className="wf-list">{data.runs.map(run => <article className="wf-run" key={run._id}>
    <span className="wf-badge" data-state={run.state}>{label(run.state)}</span>
    <div><strong>{run.name}</strong><small>{triggers[run.trigger]} &middot; Version {run.revision} &middot; {new Date(run.createdAt).toLocaleString()}</small>
      <p>{run.detail}</p>
      {run.state === "scheduled" && run.dueAt && <span className="wf-time"><Clock3 size={14}/>Due {new Date(run.dueAt).toLocaleString()}</span>}
    </div>
    <Button variant="link" onClick={() => open(run.ticketId)}>{reference(run.ticketId)}<ArrowRight size={15}/></Button>
  </article>)}
    {data.pagination.totalPages > 1 && <div className="ticket-pager">
      Page {page} of {data.pagination.totalPages}
      <Button onClick={() => setPage(page - 1)} disabled={page === 1}>Previous</Button>
      <Button onClick={() => setPage(page + 1)} disabled={page >= data.pagination.totalPages}>Next</Button>
    </div>}
  </Card>;
}

export function Workflows({ client, org, version, open }: { client: WorkspaceApi; org: string; version: number; open: (id: string) => void }) {
  const api = useMemo(() => workflowApi(client, org), [client, org]);
  const [history, setHistory] = useState(false);
  const [editing, setEditing] = useState<Rule | SavedRule>();
  const [removing, setRemoving] = useState<SavedRule>();
  const [revision, setRevision] = useState(0);
  const toggle = useAction();
  const refresh = () => setRevision(n => n + 1);
  const { data, error } = useRemote(async () => {
    const [{ rules }, team] = await Promise.all([api.list(), client.assignees(org)]);
    return { rules, team };
  }, [api], 0, revision);
  const done = () => { setEditing(undefined); setRemoving(undefined); setHistory(false); refresh(); };
  const add = <Button variant="primary" disabled={!data || data.rules.length >= 100} onClick={() => data && setEditing(draft(data.rules))}>
    <Plus size={17}/>New rule</Button>;
  return <>
    <div className="page-title"><div><h1>Automations</h1><p>Route tickets, set priorities and schedule staff follow-ups.</p></div>
      <div className="page-tools"><Button variant="icon" aria-label="Refresh automations" onClick={refresh}><RefreshCw/></Button>{add}</div>
    </div>
    <div className="wf-tabs">
      <button aria-pressed={!history} onClick={() => setHistory(false)}><GitBranch size={16}/>Rules</button>
      <button aria-pressed={history} onClick={() => setHistory(true)}><History size={16}/>Execution history</button>
    </div>
    {history ? <HistoryList api={api} open={open} version={revision + version}/> : <>
      <p>Rules run in ascending order. The first enabled match wins. Pausing a rule cancels its pending follow-ups.</p>
      {toggle.error && <p role="alert" className="ws-error">{toggle.error}</p>}
      {error ? <p role="alert">{error}</p> : !data ? <p role="status">Loading rules...</p> :
        !data.rules.length ? <Card className="wf-empty"><Zap/><h2>Create your first rule</h2>
          <p>Try routing new tickets containing &ldquo;refund&rdquo; to a teammate and scheduling a reminder in 60 minutes.</p>
          <Button onClick={() => setEditing(draft(data.rules))}>Create rule</Button>
        </Card> :
        <Card className="wf-list">{data.rules.map(rule => <article key={rule._id} className="wf-rule">
          <span className="wf-index">{rule.order}</span>
          <div><strong>{rule.name}</strong><div className="wf-flow">
            <span>{triggers[rule.trigger]}</span><ArrowRight size={14}/><span>{conditions(rule)}</span>
            <ArrowRight size={14}/><span>{actions(rule, data.team)}</span>
          </div></div>
          <div className="wf-buttons">
            <button role="switch" aria-checked={rule.enabled} aria-label={"Enable " + rule.name} disabled={toggle.busy}
              onClick={() => toggle.run(async () => { await api.save({ ...rule, enabled: !rule.enabled }, rule); refresh(); })}>
              <span/>{rule.enabled ? "Active" : "Paused"}
            </button>
            <Button variant="icon" aria-label={"Edit " + rule.name} onClick={() => setEditing(rule)}><Pencil/></Button>
            <Button variant="icon" aria-label={"Delete " + rule.name} onClick={() => setRemoving(rule)}><Trash2/></Button>
          </div>
        </article>)}</Card>}
    </>}
    {editing && data && <Editor initial={editing} team={data.team} api={api} done={done} close={() => setEditing(undefined)}/>}
    {removing && <Confirm title="Delete rule" action={async () => { await api.remove(removing); done(); }}
      destructive close={() => setRemoving(undefined)}>Delete {removing.name} and cancel its scheduled follow-ups? Execution history will remain available.</Confirm>}
  </>;
}
