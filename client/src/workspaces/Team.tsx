import { useEffect, useState } from "react";
import { Check, Copy, Mail, RefreshCw, Search, UserMinus, UserPlus } from "lucide-react";
import { Avatar, Button, Card, Modal } from "../components/ui";
import { Confirm, useAction } from "./Actions";
import { errorMessage, type WorkspaceApi } from "./api";
import { permissions, roleNames, type Invitation, type Member, type MemberRole, type Workspace } from "./model";

type TeamData = Awaited<ReturnType<WorkspaceApi["team"]>>;
type Change = { type: "remove" | "role"; member: Member } | { type: "revoke"; invitation: Invitation };
type TeamProps = { workspace: Workspace; api: WorkspaceApi; userId: string };

function Invite({ workspace, api, close, reload }: Omit<TeamProps, "userId"> & { close: () => void; reload: () => void }) {
  const { busy, error, run } = useAction();
  const [result, setResult] = useState<Awaited<ReturnType<WorkspaceApi["invite"]>>>();
  const [copyStatus, setCopyStatus] = useState("");
  const roles: MemberRole[] = ["agent", "admin"];
  return <Modal title={result ? "Invitation ready" : "Invite member"} onClose={() => { if (!busy) close(); }}>
    {result ? <div className="form">
      <p className="wrap-anywhere">Share this code privately with <b>{result.invitation.email}</b>. No email was sent.
        They can use Join workspace when signed in with that address.</p>
      <label>Invitation code
        <input readOnly className="field font-mono" value={result.invitationToken} onFocus={e => e.target.select()}/>
      </label>
      <small>Shown only once. Expires {new Date(result.invitation.expiresAt).toLocaleString()}.</small>
      {copyStatus && <p role="status">{copyStatus}</p>}
      <div className="flex justify-end gap-2">
        <Button onClick={close}>Done</Button>
        <Button variant="primary" onClick={async () => {
          try { await navigator.clipboard.writeText(result.invitationToken); setCopyStatus("Code copied."); }
          catch { setCopyStatus("Select the code and copy it manually."); }
        }}><Copy size={15}/>Copy code</Button>
      </div>
    </div> : <form className="form" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void run(async () => {
        const email = String(fields.get("email")).trim().toLowerCase();
        setResult(await api.invite(workspace.id, email, fields.get("role") as MemberRole));
        reload();
      });
    }}>
      <p className="wrap-anywhere">Create a one-time code to join {workspace.name}. You'll share it directly with your teammate.</p>
      <label>Email address<input className="field" data-initial-focus required type="email" name="email" maxLength={254} placeholder="teammate@company.com"/></label>
      <label>Workspace role<select className="field" name="role">
        {roles.filter(permissions(workspace.role).manage).map(role => <option key={role} value={role}>{roleNames[role]}</option>)}
      </select></label>
      <small>Agents work on tickets. Admins can also manage agents and view analytics.</small>
      {error && <p className="ws-error" role="alert">{error}</p>}
      <Button variant="primary" type="submit" disabled={busy}>{busy ? "Creating..." : "Create invitation"}</Button>
    </form>}
  </Modal>;
}

function ConfirmChange({ change, api, workspace, close, reload }: Omit<TeamProps, "userId"> & {
  change: Change; close: () => void; reload: () => void;
}) {
  const id = workspace.id;
  const email = change.type === "revoke" ? change.invitation.email : change.member.email;
  const next = change.type === "role" && change.member.role === "agent" ? "admin" : "agent";
  const title = change.type === "revoke" ? "Revoke invitation" : change.type === "remove" ? "Remove member" : "Change role";
  return <Confirm title={title} destructive={change.type !== "role"} close={close} action={async () => {
    if (change.type === "remove") await api.remove(id, change.member.id);
    else if (change.type === "revoke") await api.revoke(id, change.invitation.id);
    else await api.changeRole(id, change.member.id, next);
    close();
    reload();
  }}>
    {change.type === "revoke" ? <>Invalidate the invitation for <b>{email}</b>?</> :
      change.type === "remove" ? <>Remove <b>{email}</b> from {workspace.name}? They will lose access immediately.</> :
      <>Change <b>{email}</b> to {roleNames[next]}? They will {next === "agent" ? "lose" : "gain"} access to team management and analytics.</>}
  </Confirm>;
}

export function Team({ workspace, userId, api }: TeamProps) {
  const [data, setData] = useState<TeamData>();
  const [failure, setFailure] = useState("");
  const [inviting, setInviting] = useState(false);
  const [change, setChange] = useState<Change | null>(null);
  const [invites, setInvites] = useState(false);
  const [query, setQuery] = useState("");
  const [version, setVersion] = useState(0);
  const reload = () => setVersion(n => n + 1);
  const access = permissions(workspace.role);
  useEffect(() => {
    if (!access.viewTeam) return;
    let active = true;
    setFailure("");
    api.team(workspace.id).then(result => {
      if (active) setData(result);
    }).catch(error => {
      if (active) { setData(undefined); setFailure(errorMessage(error)); }
    });
    return () => { active = false; };
  }, [api, workspace.id, access.viewTeam, version]);

  const matches = (value: string) => value.toLowerCase().includes(query.toLowerCase().trim());
  const members = data ? [data.owner, ...data.members].filter(m =>
    matches((m.user?.name ?? "") + " " + (m.user?.email ?? ("email" in m ? m.email : "")))) : [];
  const invitations = data?.invitations.filter(i => matches(i.email)) ?? [];
  const switchTab = (value: boolean) => { setInvites(value); setQuery(""); };
  if (!access.viewTeam) return null;

  return <>
    <div className="page-title flex-wrap">
      <div><h1>Team</h1><p>Manage access to {workspace.name}.</p></div>
      <Button variant="primary" onClick={() => setInviting(true)}><UserPlus size={16}/>Invite member</Button>
    </div>
    <Card className="ws-team">
      <div className="ws-tools">
        <div className="ws-tabs">
          <button aria-pressed={!invites} onClick={() => switchTab(false)}>Members {data && <span>{data.members.length + 1}</span>}</button>
          <button aria-pressed={invites} onClick={() => switchTab(true)}>Invitations {data && <span>{data.invitations.length}</span>}</button>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <label className="field flex min-w-0 flex-1 items-center gap-2"><Search size={16}/>
            <input type="search" className="min-w-0 outline-none" aria-label="Search team" placeholder={invites ? "Search invitations" : "Search members"}
              value={query} onChange={e => setQuery(e.target.value)}/>
          </label>
          <Button variant="icon" aria-label="Refresh team" onClick={reload}><RefreshCw/></Button>
        </div>
      </div>
      {failure ? <p role="alert" className="ws-error">{failure}</p> : !data ? <p className="p-6" role="status">Loading team...</p> :
        invites ? invitations.map(i => <div key={i.id} className="ws-row">
          <span className="ws-mark"><Mail size={17}/></span>
          <div className="ws-person"><b>{i.email}</b>
            <small>{i.status === "expired" ? "Expired" : "Expires"} {new Date(i.expiresAt).toLocaleDateString()}</small>
          </div>
          <span className="ws-role">{roleNames[i.role]}</span>
          <div className="ws-row-actions">
            {access.manage(i.role) && <Button onClick={() => setChange({ type: "revoke", invitation: i })}>Revoke</Button>}
          </div>
        </div>) : members.map(member => {
          const email = member.user?.email ?? ("email" in member ? member.email : "Account unavailable");
          const name = member.user?.name ?? email;
          const self = userId === member.userId;
          return <div key={member.userId} className="ws-row">
            <Avatar name={name}/>
            <div className="ws-person"><b>{name}</b>{self && <span> (you)</span>}
              <small>{email}{member.user?.isActive === false && " (inactive)"}</small>
            </div>
            <span className="ws-role" data-role={member.role}>{roleNames[member.role]}</span>
            <div className="ws-row-actions">
              {member.role !== "owner" && !self && access.manage(member.role) && <>
                {access.changeRoles && <Button onClick={() => setChange({ type: "role", member })}>
                  Make {member.role === "agent" ? "admin" : "agent"}
                </Button>}
                <Button variant="icon" aria-label={"Remove " + email} title="Remove member"
                  onClick={() => setChange({ type: "remove", member })}><UserMinus/></Button>
              </>}
            </div>
          </div>;
        })}
      {data && !(invites ? invitations : members).length && <p className="p-8 text-center">
        {query ? "No results found." : "No outstanding invitations."}
      </p>}
    </Card>
    <div className="ws-info"><Check size={16}/> {workspace.role === "owner"
      ? "As owner, you can manage agents and admins." : "As admin, you can invite and remove agents."}</div>
    {inviting && <Invite workspace={workspace} api={api} close={() => setInviting(false)}
      reload={() => { switchTab(true); reload(); }}/>}
    {change && <ConfirmChange change={change} workspace={workspace} api={api} close={() => setChange(null)} reload={reload}/>}
  </>;
}
