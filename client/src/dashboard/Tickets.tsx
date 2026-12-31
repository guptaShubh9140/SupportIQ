import { AlarmClock, ArrowRight, ChevronLeft, ChevronRight, Inbox, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Avatar, Button, Card } from "../components/ui";
import { elapsed, label, priorities, queryString, reference, statuses, type Page, type Ticket } from "./data";
import { escalated } from "./sla";
import { useRemote } from "./useRemote";
import type { Assignees, Pagination, TicketApi } from "./ticketApi";

type Shared = { api: TicketApi; open: (id: string) => void };
type ListProps = Shared & { version: number };

function Pager({ paging, go }: { paging: Pagination; go: (next: number) => void }) {
  const { page, totalPages, total } = paging;
  return <div className="ticket-pager">
    <span>{total} {total === 1 ? "result" : "results"}</span>
    <Button variant="icon" aria-label="Previous page" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft/></Button>
    {page} / {Math.max(totalPages, 1)}
    <Button variant="icon" aria-label="Next page" disabled={page >= totalPages} onClick={() => go(page + 1)}><ChevronRight/></Button>
  </div>;
}

function Feedback({ error, retry, empty }: { error?: string; retry: () => void; empty?: string }) {
  return <div className="ticket-feedback" role={error ? "alert" : "status"}>
    {error ? <>{error}<Button onClick={retry}>Retry</Button></> :
      empty ? <><Inbox size={26}/>{empty}</> : "Loading..."}
  </div>;
}

function TicketRow({ ticket, open, userId, people }: { ticket: Ticket; open: Shared["open"]; userId: string; people?: Assignees }) {
  const status = label(ticket.status);
  const priority = label(ticket.priority);
  const assigned = !ticket.assigneeId ? "Unassigned" : ticket.assigneeId === userId ? "Assigned to you" :
    people?.find(m => m.id === ticket.assigneeId)?.name ?? "Assigned";
  return <button className="ticket-row" onClick={() => open(ticket.id)}>
    <span className="ticket-id">{reference(ticket.id)}</span>
    <span className="ticket-subject min-w-0">
      <strong className="block truncate">{ticket.subject}</strong>
      <small className="truncate" title={assigned}>{escalated(ticket) && <span className="sla-warning">Escalated &middot; </span>}{assigned}{ticket.classification && " / " + label(ticket.classification.category)}</small>
    </span>
    <span className="person" title={ticket.requesterEmail}>
      <Avatar name={ticket.requesterEmail}/><span className="truncate">{ticket.requesterEmail}</span>
    </span>
    <span className="priority" data-value={priority}><i/>{priority}</span>
    <span className="status" data-value={status}>{status}</span>
    <span className="when" title={new Date(ticket.updatedAt).toLocaleString()}>{elapsed(ticket.updatedAt)}</span>
  </button>;
}

function Filter({ title, options, value, update, people }: {
  title: string; people?: Assignees; options: readonly string[]; value: string; update: (value: string) => void;
}) {
  return <select className="field" aria-label={title} value={value} onChange={event => update(event.target.value)}>
    <option value="">{title}</option>
    {options.map(item => <option key={item} value={item}>{item === "me" ? "Assigned to me" : label(item)}</option>)}
    {people?.map(person => <option key={person.id} value={person.id}>{person.name} ({person.email})</option>)}
  </select>;
}

export function TicketList({ api, page, userId, open, version, manager }: ListProps & { page: Page; userId: string; manager: boolean }) {
  const { data: people } = useRemote(() => manager ? api.assignees() : Promise.resolve([]), [api, manager]);
  const [filters, setFilters] = useState({ sla: "", q: "", status: "", priority: "", assigneeId: "" });
  const [number, go] = useState(1);
  const recent = page === "overview";
  const view = page === "mine" || page === "unassigned" || page === "urgent" ? page : undefined;
  const query = queryString({ ...filters, page: number, limit: recent ? 5 : 10, view });
  const { data, error, retry } = useRemote(() => api.list(query), [api, query], filters.q ? 250 : 0, version);
  const update = (key: keyof typeof filters) => (value: string) => {
    setFilters(prev => ({ ...prev, [key]: value }));
    go(1);
  };
  useEffect(() => {
    if (data && number > Math.max(1, data.pagination.totalPages)) go(Math.max(1, data.pagination.totalPages));
  }, [data, number]);
  const filtered = Object.values(filters).some(Boolean);
  return <Card className="ticket-list">
    {recent ? <div className="table-head">
      <h2>Recent tickets</h2><a className="control link" href="#/tickets">View all <ArrowRight size={16}/></a>
    </div> : <div className="ticket-filters">
      <label className="field flex items-center gap-2"><Search size={16}/>
        <input type="search" placeholder="Search tickets..." aria-label="Filter tickets" maxLength={100}
          className="w-full min-w-0 outline-none" value={filters.q} onChange={e => update("q")(e.target.value)}/>
      </label>
      <Filter title="All statuses" value={filters.status} update={update("status")}
        options={view ? statuses.slice(0, 3) : statuses}/>
      <Filter title="All priorities" value={filters.priority} update={update("priority")}
        options={page === "urgent" ? ["high", "urgent"] : priorities}/>
      {page !== "mine" && page !== "unassigned" && <Filter title="All assignments" value={filters.assigneeId}
        people={people?.filter(person => person.id !== userId)} options={["me","unassigned"]} update={update("assigneeId")}/>}
      <Button className="sla-toggle" aria-pressed={!!filters.sla} onClick={() => update("sla")(filters.sla ? "" : "escalated")}>
        <AlarmClock size={15}/>Escalated
      </Button>
      {filtered && <Button variant="link" onClick={() => { setFilters({ sla: "", q: "", status: "", priority: "", assigneeId: "" }); go(1); }}>Clear</Button>}
    </div>}
    <div className="ticket-row columns" aria-hidden="true">
      <span>Ticket ID</span><span>Subject</span><span>Customer</span><span>Priority</span><span>Status</span><span>Updated</span>
    </div>
    {data?.tickets.length ? data.tickets.map(t => <TicketRow key={t.id} ticket={t} userId={userId} people={people} open={open}/>) :
      <Feedback error={error} retry={retry} empty={data ? filtered ? "No tickets match your filters." :
        view ? "No active tickets in this view." : "No tickets yet. Create a ticket to get started." : undefined}/>}
    {!recent && data && <Pager paging={data.pagination} go={go}/>}
  </Card>;
}

export function TicketSearch({ api, open, version }: ListProps) {
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const { data, error, retry } = useRemote(async () => ({
    ...await api.list(queryString({ q: query, limit: 8 })), query,
  }), [api, query], query ? 250 : 0, version);
  useEffect(() => {
    if (submitted && data?.query === query && data.tickets[0]) open(data.tickets[0].id);
  }, [data, query, submitted, open]);
  return <>
    <label className="field mt-5 flex items-center gap-2"><Search size={17}/>
      <input data-initial-focus className="min-w-0 flex-1 outline-none" type="search" aria-label="Search query"
        maxLength={100} placeholder="Subject, email, or #ticket ID" value={query}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); setSubmitted(true); } }}
        onChange={e => { setSubmitted(false); setQuery(e.target.value); }}/>
    </label>
    <div className="mt-3">
      {data?.tickets.length ? data.tickets.map(t => <button key={t.id} className="menu-item" onClick={() => open(t.id)}>
        <span className="ticket-id">{reference(t.id)}</span><span className="truncate">{t.subject}<small>{t.requesterEmail}</small></span>
      </button>) : <Feedback retry={retry} error={error} empty={data && "No matching tickets."}/>}
    </div>
  </>;
}

export function Customers({ api, version, open }: ListProps) {
  const [page, go] = useState(1);
  const { data, error, retry } = useRemote(() => api.customers(page), [api, page], 0, version);
  if (!data?.customers.length) return <Card><Feedback error={error} retry={retry} empty={data && "Customers appear here after their first ticket."}/></Card>;
  return <>
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {data.customers.map(customer => <Card key={customer.email} className="p-5">
        <div className="flex items-center gap-3"><Avatar name={customer.email}/><strong className="truncate" title={customer.email}>{customer.email}</strong></div>
        <p className="my-3 text-sm">{customer.total} {customer.total === 1 ? "ticket" : "tickets"} &middot; {customer.unresolved} unresolved</p>
        <Button variant="link" onClick={() => open(customer.latestId)}>Latest ticket {reference(customer.latestId)}</Button>
      </Card>)}
    </div>
    <Pager paging={data.pagination} go={go}/>
  </>;
}
