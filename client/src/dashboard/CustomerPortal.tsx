import { useMemo, useState } from "react";
import { PortalChat } from "../chat/SupportChat";
import { ArrowRight, LogOut, Plus } from "lucide-react";
import type { Session } from "../auth/api";
import { Button, Card, Modal } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import { workspaceApi, type WorkspaceApi } from "../workspaces/api";
import { portalApi } from "./conversation";
import { label, reference } from "./data";
import { TicketInbox } from "./TicketInbox";
import { useTicketRefresh } from "./useTicketRefresh";
import { TicketDetails } from "./TicketDetails";
import { useRemote } from "./useRemote";

type Props = {
  session: Session; orgId: string; ticketId?: string;
  signOut: () => Promise<void>; signingOut: boolean;
};

export function CustomerPortal({ session, orgId, ticketId, signOut, signingOut }: Props) {
  const client = useMemo(() => workspaceApi(session.accessToken, () => {}), [session.accessToken]);
  const logout = useAction();
  const [visible, setVisible] = useState(false);
  const { version, detailVersion, refresh } = useTicketRefresh(ticketId);
  return <div className="dashboard portal">
    <header className="portal-bar">
      <a href={"#/support/" + orgId} className="flex gap-2 items-center font-bold text-lg">
        <img src="/mark.svg" width="30" alt=""/>SupportIQ
      </a>
      <a className="control link" href="#/overview">Workspace</a>
      <TicketInbox client={client} token={session.accessToken} orgId={orgId} audience="customer" refresh={refresh}
        visible={visible} toggle={() => setVisible(!visible)} close={() => setVisible(false)}
        open={id => { setVisible(false); window.location.hash = "/support/" + orgId + "/" + id; }}/>
      <Button variant="icon" title="Sign out" aria-label="Sign out" disabled={signingOut}
        onClick={() => logout.run(signOut)}><LogOut/></Button>
    </header>
    <main className="content">
      {logout.error && <p role="alert">{logout.error}</p>}
      {ticketId ? <TicketDetails version={detailVersion} key={ticketId} id={ticketId} orgId={orgId} session={session} client={client}/> :
        <Requests version={version} orgId={orgId} client={client} email={session.user.email}/>}
    </main>
    <PortalChat orgId={orgId} userId={session.user.id} access={session.accessToken}/>
  </div>;
}

function Requests({ orgId, client, email, version }: { version: number; orgId: string; client: WorkspaceApi; email: string }) {
  const api = useMemo(() => portalApi(client, orgId), [client, orgId]);
  const path = "#/support/" + orgId + "/";
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const { data, error, retry } = useRemote(() => api.list(page), [api, page], 0, version);
  const submit = useAction();
  return <>
    <div className="page-title">
      <div><h1>My requests</h1><p>Customer portal &middot; {email}</p></div>
      <Button variant="primary" disabled={!data} onClick={() => setCreating(true)}><Plus size={17}/>New request</Button>
    </div>
    <Card>
      {error ? <div className="ticket-feedback" role="alert">{error}<Button onClick={retry}>Retry</Button></div> :
        !data ? <p role="status" className="ticket-feedback">Loading requests...</p> :
          !data.tickets.length ? <p className="ticket-feedback">You haven&apos;t submitted any requests here yet.</p> :
          data.tickets.map(ticket => <a key={ticket.id} className="request-link" href={path + ticket.id}>
            <div><strong>{ticket.subject}</strong><small>{reference(ticket.id)} &middot; {new Date(ticket.createdAt).toLocaleDateString()}</small></div>
            <span className="status" data-value={label(ticket.status)}>{label(ticket.status)}</span><ArrowRight size={16}/>
          </a>)}
      {data && data.pagination.totalPages > 1 && <div className="ticket-pager">
        <span>Page {page} of {data.pagination.totalPages}</span>
        <Button onClick={() => setPage(page - 1)} disabled={page === 1}>Previous</Button>
        <Button onClick={() => setPage(page + 1)} disabled={page === data.pagination.totalPages}>Next</Button>
      </div>}
    </Card>
    {creating && <Modal title="New request" onClose={() => { if (!submit.busy) setCreating(false); }}>
      <form className="form" onSubmit={e => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        void submit.run(async () => {
          const { ticket } = await api.create(String(values.get("subject")).trim(), String(values.get("description")).trim());
          window.location.hash = path + ticket.id;
        });
      }}>
        <label>Subject<input data-initial-focus className="field" name="subject" required maxLength={160} pattern=".*\S.*"/></label>
        <label>Description<textarea className="field" name="description" required maxLength={10000} rows={6}
          onChange={e => e.target.setCustomValidity(e.target.value.trim() ? "" : "Enter a description.")}/></label>
        {submit.error && <p role="alert" className="ws-error">{submit.error}</p>}
        <Button type="submit" variant="primary" disabled={submit.busy}>{submit.busy ? "Submitting..." : "Submit request"}</Button>
      </form>
    </Modal>}
  </>;
}
