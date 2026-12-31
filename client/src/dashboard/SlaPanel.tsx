import { useEffect, useState } from "react";
import { AlarmClock, ChevronRight } from "lucide-react";
import { Button, Card, Modal } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import { label, priorities, type Ticket } from "./data";
import { clockLabel, type Policy } from "./sla";
import type { TicketApi } from "./ticketApi";
import { useRemote } from "./useRemote";
import "./sla.css";

const date = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function SlaPanel({ ticket }: { ticket: Ticket }) {
  const [now, setNow] = useState(Date.now);
  const stopped = ticket.status === "resolved" || ticket.status === "closed";
  const sla = ticket.sla;
  useEffect(() => {
    if (!sla || stopped) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [sla, stopped]);
  if (!sla) return null;
  return <Card className="sla-panel">
    <h2 className="flex items-center gap-2"><AlarmClock size={17}/>SLA deadlines</h2>
    <small>{label(sla.priority)} priority at start &middot; 24/7</small>
    {([
      ["First reply", sla.replyDueAt, sla.firstReplyAt, sla.replyEscalatedAt],
      ["Resolution", sla.resolutionDueAt, ticket.resolvedAt, sla.resolutionEscalatedAt],
    ] as const).map(([name, due, completed, breach]) => {
      const state = clockLabel(due, completed, stopped, now);
      return <div className="sla-clock" key={name}>
        <div>{name}<b data-state={state}>{state}</b></div>
        <small>Due {date(due)}</small>
        {completed && <small>Completed {date(completed)}</small>}
        {breach && <small className="sla-warning">Escalated {date(breach)}</small>}
      </div>;
    })}
  </Card>;
}

export function SlaSettingsLink({ show }: { show: () => void }) {
  return <button className="menu-item justify-between" onClick={show}>SLA policy<ChevronRight size={16}/></button>;
}

export function SlaSettings({ api, manager, close, saved }: {
  api: TicketApi; manager: boolean; close: () => void; saved: () => void;
}) {
  const { data, error, retry } = useRemote(api.policy, [api]);
  const action = useAction();
  return <Modal title="SLA policy" onClose={() => { if (!action.busy) close(); }}>
    <p className="text-sm my-3">Set targets in minutes for new and reopened tickets. Clocks run around the clock, including weekends and pending time.</p>
    {error ? <div role="alert">{error}<Button onClick={retry}>Retry</Button></div> : !data ?
      <p role="status">Loading policy...</p> :
      <form className="form" onSubmit={e => {
        e.preventDefault();
        if (!manager || action.busy) return;
        const fields = new FormData(e.currentTarget);
        const next = { ...data.policy };
        for (const priority of priorities) {
          next[priority] = {
            reply: Number(fields.get(priority + "-reply")),
            resolution: Number(fields.get(priority + "-resolution")),
          };
        }
        void action.run(async () => {
          for (const priority of priorities) {
            if (next[priority].reply > next[priority].resolution) {
              throw new Error(label(priority) + " priority requires a first reply target at or before resolution.");
            }
          }
          await api.savePolicy(next);
          saved();
        });
      }}>
        <div className="sla-grid">
          <strong>Priority</strong><strong>First reply</strong><strong>Resolution</strong>
          {[...priorities].reverse().map(priority => <PolicyRow key={priority} priority={priority} policy={data.policy}
            disabled={!manager || action.busy}/>)}
        </div>
        <p>Missed deadlines alert the workspace owner, admins and assigned agent. Internal notes and customer messages do not count as a staff reply.</p>
        {action.error && <div className="ws-error" role="alert">{action.error}</div>}
        {manager ? <Button variant="primary" type="submit" disabled={action.busy}>{action.busy ? "Saving..." : "Save policy"}</Button>
          : <p>Only workspace owners and admins can change these targets.</p>}
      </form>}
  </Modal>;
}

function PolicyRow({ priority, policy, disabled }: { priority: keyof Policy; policy: Policy; disabled: boolean }) {
  return <>
    <span className="priority" data-value={label(priority)}><i/>{label(priority)}</span>
    {(["reply", "resolution"] as const).map(field => <input type="number" key={field} className="field" min={1} max={43200}
      required disabled={disabled} name={priority + "-" + field} defaultValue={policy[priority][field]}
      aria-label={label(priority) + (field === "reply" ? " first reply" : " resolution") + " minutes"}/>)}
  </>;
}
