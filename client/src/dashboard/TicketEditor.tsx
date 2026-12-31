import { useState } from "react";
import { RotateCcw, Sparkles, UserCheck } from "lucide-react";
import { Button, Modal } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import { actions, changes, label, priorities, reference, type Priority, type Status, type Ticket, type TicketPatch } from "./data";
import type { TicketApi } from "./ticketApi";
import { useRemote } from "./useRemote";

type Props = {
  api: TicketApi; manager: boolean; userId: string; close: () => void;
  saved: (ticket: Ticket, created: boolean) => void;
};

export function TicketEditor({ id, ...props }: Props & { id?: string }) {
  const { data, error, retry } = useRemote(async () => id ? (await props.api.get(id)).ticket : null, [id]);
  const [busy, setBusy] = useState(false);
  return <Modal title={id ? "Ticket " + reference(id) : "New ticket"} onClose={() => { if (!busy) props.close(); }}>
    {error ? <div role="alert" className="form"><p>{error}</p><Button onClick={retry}>Retry</Button></div> :
      data === undefined ? <p className="py-6" role="status">Loading...</p> :
      <EditorForm {...props} ticket={data} retry={retry} setBusy={setBusy}/>}
  </Modal>;
}

function Assignment({ api, current }: { api: TicketApi; current?: string | null }) {
  const { data, error, retry } = useRemote(api.assignees, [api]);
  return <label>Assignee
    {error ? <span role="alert">{error} <Button variant="link" onClick={retry}>Retry</Button></span> :
      !data ? <span>Loading team...</span> :
      <select className="field" name="assigneeId" defaultValue={current ?? ""}>
        <option value="">Unassigned</option>
        {current && !data.some(m => m.id === current) && <option value={current}>Inactive member</option>}
        {data.map(m => <option key={m.id} value={m.id}>{m.name} ({m.email})</option>)}
      </select>}
  </label>;
}

function EditorForm({ api, manager, userId, saved, close, ticket, retry, setBusy }: Props & {
  ticket: Ticket | null; retry: () => void; setBusy: (value: boolean) => void;
}) {
  const { busy, error, run } = useAction();
  const rights = ticket && actions(ticket, manager, userId);
  const editable = !ticket || rights?.edit;
  const classification = ticket?.classification;
  const canSave = editable || rights?.status;
  const assigned = ticket?.assigneeId;
  const save = (submit: () => Promise<{ ticket: Ticket }>) => run(async () => {
    setBusy(true);
    try {
      const result = await submit();
      saved(result.ticket, !ticket);
    } finally { setBusy(false); }
  });

  return <form className="form ticket-form" onSubmit={event => {
    event.preventDefault();
    if (!canSave || busy) return;
    const fields = new FormData(event.currentTarget);
    const text = (key: string) => String(fields.get(key) ?? "").trim();
    const details = {
      requesterEmail: text("requesterEmail").toLowerCase(),
      subject: text("subject"), description: text("description"),
      priority: (text("priority") || undefined) as Priority | undefined,
      assigneeId: text("assigneeId") || undefined,
    };
    if (!ticket) {
      void save(() => api.create(details));
      return;
    }
    const input: TicketPatch = editable ? details : {};
    if (ticket.chatId) delete input.requesterEmail;
    if (fields.has("assigneeId") && !details.assigneeId) input.assigneeId = null;
    if (rights?.status) input.status = text("status") as Status;
    const patch = changes(ticket, input);
    if (Object.keys(patch).length) void save(() => api.update(ticket.id, patch));
    else close();
  }}>
    {ticket && <div className="ticket-meta">
      <span className="status" data-value={label(ticket.status)}>{label(ticket.status)}</span>
      <span className="priority" data-value={label(ticket.priority)}><i/>{label(ticket.priority)} priority</span>
      <small>Updated {new Date(ticket.updatedAt).toLocaleString()}</small>
    </div>}
    {editable ? <>
      {ticket?.chatId && !ticket.requesterId ? <p>Anonymous website visitor</p> : <label>Customer email<input type="email" name="requesterEmail" required maxLength={254} className="field"
        placeholder="customer@example.com" defaultValue={ticket?.requesterEmail} readOnly={!!ticket?.requesterId}/></label>}
      <label>Subject<input required name="subject" maxLength={160} className="field" pattern=".*\S.*"
        placeholder="What needs attention?" defaultValue={ticket?.subject}/></label>
      <label>Description<textarea className="field" required rows={4} name="description" maxLength={10000}
        placeholder="Describe the issue and any steps already tried." defaultValue={ticket?.description}
        onChange={e => e.target.setCustomValidity(e.target.value.trim() ? "" : "Enter a description.")}/></label>
    </> : ticket && <div className="ticket-details">
      <h3>{ticket.subject}</h3><small>{ticket.requesterEmail}</small>
      <p className="mt-3 whitespace-pre-wrap">{ticket.description}</p>
      <small className="mt-3">{assigned ? (assigned === userId ? "Assigned to you" : "Assigned to a teammate") : "Unassigned"}</small>
    </div>}
    {classification && <div className="classification">
      <Sparkles size={16}/><span>{label(classification.category)} &middot; {label(classification.sentiment)} sentiment
        <small>Suggested priority: {label(classification.suggestedPriority)}{classification.needsReview && " / Review needed"}</small>
      </span>
    </div>}
    {canSave && <div className="ticket-fields">
      {editable && <label>Priority<select className="field" name="priority" defaultValue={ticket?.priority ?? ""}>
        {!ticket && <option value="">Auto (AI)</option>}
        {priorities.map(p => <option key={p} value={p}>{label(p)}</option>)}
      </select></label>}
      {rights?.status && <label>Status<select name="status" className="field" defaultValue={ticket?.status}>
        {rights.choices.map(s => <option key={s} value={s}>{label(s)}</option>)}
      </select></label>}
    </div>}
    {manager && editable && <Assignment api={api} current={assigned}/>}
    {error && <div className="ws-error" role="alert">{error} {ticket && <Button variant="link" onClick={retry}>Reload ticket</Button>}</div>}
    {canSave ? <Button type="submit" variant="primary" disabled={busy}>
      {busy ? "Saving..." : ticket ? "Save changes" : "Create ticket"}
    </Button> : rights?.claim ?
      <Button variant="primary" disabled={busy} onClick={() => save(() => api.update(ticket.id, { assigneeId: userId }))}><UserCheck size={16}/>Claim ticket</Button> :
      rights?.reopen ? <Button variant="primary" disabled={busy} onClick={() => save(() => api.update(ticket.id, { status: "open" }))}><RotateCcw size={15}/>Reopen ticket</Button> :
        <p>This ticket is read-only for your account.</p>}
  </form>;
}
