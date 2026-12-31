import { useLayoutEffect, useRef } from "react";
import { RatingForm } from "./RatingForm";
import { MessageFiles } from "./Attachments";
import { ArrowLeft, LockKeyhole, MessageSquareText, Pencil, RefreshCw, Sparkles } from "lucide-react";
import type { Session } from "../auth/api";
import { Avatar, Button, Card } from "../components/ui";
import type { WorkspaceApi } from "../workspaces/api";
import { SlaPanel } from "./SlaPanel";
import { Composer } from "./Composer";
import { conversationRights } from "./conversation";
import { actions, label, reference, type Ticket } from "./data";
import type { TicketApi } from "./ticketApi";
import { useConversation } from "./useConversation";
import { useRemote } from "./useRemote";
import "./conversation.css";

type Staff = { api: TicketApi; manager: boolean; edit: () => void };
type Props = { id: string; orgId: string; session: Session; client: WorkspaceApi; staff?: Staff; version?: number };
const date = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function Properties({ ticket, name }: { ticket: Ticket; name: string }) {
  const ai = ticket.classification;
  return <aside className="properties">
    <Card>
      <h2>Ticket details</h2>
      <dl>
        <div><dt>{ticket.chatId ? "Chat requester" : "Requester"}</dt><dd>{ticket.requesterEmail}</dd></div>
        <div><dt>Assigned to</dt><dd>{name}</dd></div>
        <div><dt>Priority</dt><dd className="priority" data-value={label(ticket.priority)}><i/>{label(ticket.priority)}</dd></div>
        <div><dt>Created</dt><dd>{date(ticket.createdAt)}</dd></div>
        <div><dt>Updated</dt><dd>{date(ticket.updatedAt)}</dd></div>
      </dl>
    </Card>
    <SlaPanel ticket={ticket}/>
    {ai && <Card>
      <h2 className="flex items-center gap-2"><Sparkles size={17} color="var(--purple)"/>AI classification</h2>
      <dl>
        <div><dt>Category</dt><dd>{label(ai.category)}</dd></div>
        <div><dt>Sentiment</dt><dd>{label(ai.sentiment)}</dd></div>
        <div><dt>Suggested priority</dt><dd>{label(ai.suggestedPriority)}</dd></div>
      </dl>
      {ai.needsReview && <small className="mt-3">Needs staff review</small>}
    </Card>}
  </aside>;
}

export function TicketDetails({ id, orgId, session, staff, client, version = 0 }: Props) {
  const thread = useConversation(client, session.accessToken, orgId, id, !!staff, version);
  const { ticket, messages, connection, error, refresh } = thread;
  const { data: members } = useRemote(async () => staff?.manager ? staff.api.assignees() : [], [staff?.api, staff?.manager], 0, version);
  const userId = session.user.id;
  const teammate = (author?: string | null) => author === userId ? "You" :
    members?.find(m => m.id === author)?.name ?? "Team member";
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const latest = messages.at(-1)?.id;
  useLayoutEffect(() => {
    const box = log.current;
    if (!box) return;
    if (anchor.current && !thread.busy) {
      box.scrollTop = anchor.current.top + box.scrollHeight - anchor.current.height;
      anchor.current = null;
    } else if (!anchor.current && follow.current && latest) box.scrollTop = box.scrollHeight;
  }, [latest, messages.length, ticket, thread.busy]);

  const full = staff && ticket && "requesterEmail" in ticket ? ticket : undefined;
  const access = full && staff && actions(full, staff.manager, userId);
  const edit = access?.claim ? "Claim ticket" : access?.reopen ? "Reopen ticket" :
    access?.edit ? "Edit ticket" : access?.status ? "Change status" : null;
  const customer = full ? full.requesterEmail : "You";
  const back = <a className="control link w-fit" href={staff ? "#/tickets" : "#/support/" + orgId}>
    <ArrowLeft size={16}/>{staff ? "All tickets" : "My requests"}</a>;
  if (!ticket) return <>{back}<Card className="ticket-feedback">{error ? <>
    <div role="alert">{error}</div><Button onClick={refresh}>Retry</Button>
  </> : <div role="status">Loading ticket...</div>}</Card></>;

  return <>
    <div className="thread-nav">
      {back}<span>{reference(id)}</span>
      <span className="status" data-value={label(ticket.status)}>{label(ticket.status)}</span>
    </div>
    <div className="page-title thread-title">
      <h1>{ticket.subject}</h1>
      {edit && <Button onClick={staff?.edit}><Pencil size={15}/>{edit}</Button>}
    </div>
    {!staff && <RatingForm key={id} ticket={ticket} api={thread.api} refresh={refresh}/>}
    <div className={full ? "thread-layout" : ""}>
      <Card className="conversation">
        <header>
          <MessageSquareText size={19}/><h2>Conversation</h2>
          <small data-live={connection === "Live"}>{connection}</small>
          <Button variant="icon" aria-label="Refresh conversation" title="Refresh conversation"
            disabled={thread.busy} onClick={refresh}><RefreshCw/></Button>
        </header>
        {error && <div className="ws-error" role="alert">{error}</div>}
        <div className="thread-log" ref={log} role="log" aria-label="Ticket conversation" tabIndex={0}
          onScroll={e => {
            const box = e.currentTarget;
            follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 45;
          }}>
          <article>
            <Avatar name={customer}/>
            <div><div className="message-head"><strong>{full?.chatId ? "Support chat" : full && !full.requesterId ? "Original request" : customer}</strong>
              <time dateTime={ticket.createdAt}>{date(ticket.createdAt)}</time></div>
              <div className="message-body">{ticket.description}</div></div>
          </article>
          {thread.next && <Button variant="link" className="mx-auto" disabled={thread.busy} onClick={() => {
            const box = log.current!;
            anchor.current = { height: box.scrollHeight, top: box.scrollTop };
            void thread.older();
          }}>Load older messages</Button>}
          {messages.map(m => {
            const name = m.sender === "customer" ? customer : staff ? teammate(m.authorId) : "Support team";
            const note = m.kind === "note";
            return <article key={m.id} className={note ? "private" : ""}>
              <Avatar name={name}/>
              <div><div className="message-head">
                <strong>{name}</strong>
                {note && <span><LockKeyhole size={13}/>Internal note</span>}
                <time dateTime={m.createdAt}>{date(m.createdAt)}</time>
              </div>
              {m.body && <div className="message-body">{m.body}</div>}
              <MessageFiles message={m} api={thread.api}/></div>
            </article>;
          })}
        </div>
        <Composer api={thread.api} rights={conversationRights(ticket, userId, !!staff?.manager, !!staff)}
          unlinked={!!full && !full.requesterId && !full.chatId} guest={!!full?.chatId && !full.requesterId} onMessage={m => {
            follow.current = true;
            thread.receive(m);
            if (log.current) log.current.scrollTop = log.current.scrollHeight;
          }}/>
      </Card>
      {full && <Properties ticket={full} name={full.assigneeId ? teammate(full.assigneeId) : "Unassigned"}/>}
    </div>
  </>;
}
