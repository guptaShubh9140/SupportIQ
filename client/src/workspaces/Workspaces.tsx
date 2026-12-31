import { useState } from "react";
import {
  Archive, ArrowRight, Building2, Check, ChevronRight, KeyRound, LogOut, Pencil, Plus, RotateCcw, Settings2,
} from "lucide-react";
import { Button, Card, Modal } from "../components/ui";
import { Confirm, useAction } from "./Actions";
import { permissions, roleNames, slugFor, type Workspace } from "./model";
import type { Workspaces } from "./useWorkspaces";
import "./workspaces.css";

export function WorkspaceMark({ item }: { item: Workspace }) {
  return <span className="ws-mark" aria-hidden="true">{[...item.name][0]?.toUpperCase()}</span>;
}

export function Switcher({ ws, close }: { ws: Workspaces; close: () => void }) {
  return <Modal title="Switch workspace" onClose={close}>
    <div className="ws-options">
      {ws.items.filter(item => !item.archivedAt).map(item =>
        <button key={item.id} className="menu-item" onClick={() => { close(); ws.select(item.id); }}>
          <WorkspaceMark item={item}/>
          <span className="min-w-0 flex-1 truncate">{item.name}<small>{roleNames[item.role]} &middot; {item.slug}</small></span>
          {ws.active?.id === item.id ? <Check size={18} aria-label="Current"/> : <ChevronRight size={16}/>}
        </button>)}
    </div>
    <a className="menu-item" href="#/workspaces" onClick={close}><Settings2 size={17}/>Manage workspaces</a>
  </Modal>;
}

type FormMode = "create" | "join" | Workspace;

function WorkspaceForm({ mode, ws, close }: { mode: FormMode; ws: Workspaces; close?: () => void }) {
  const editing = typeof mode === "object" ? mode : undefined;
  const [slug, setSlug] = useState(editing?.slug ?? "");
  const [custom, setCustom] = useState(false);
  const { busy, error, run } = useAction();
  const title = editing ? "Save changes" : mode === "join" ? "Join workspace" : "Create workspace";
  return <form className="form ws-form" onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const get = (key: string) => String(fields.get(key) ?? "").trim();
    void run(async () => {
      const name = get("name");
      if (mode !== "join" && name.length < 2) throw new Error("Enter at least two characters for your workspace name.");
      if (mode === "create" && slug.length < 3) throw new Error("Use at least three characters for the workspace ID.");
      const { organization } = mode === "join" ? await ws.api.join(get("code")) :
        editing ? await ws.api.update(editing.id, name, get("description")) :
        await ws.api.create(name, slug, get("description"));
      close?.();
      ws.save(organization, !editing);
    });
  }}>
    {mode === "join" ? <>
      <p>Sign in with the email address your teammate invited, then enter their one-time code.</p>
      <label>Invitation code
        <input className="field" data-initial-focus name="code" required autoComplete="off" spellCheck={false}
          pattern="[A-Za-z0-9_\-]{43}" title="Enter the 43-character code" placeholder="Paste invitation code"
          onChange={e => { e.target.value = e.target.value.trim(); }}/>
      </label>
    </> : <>
      <label>Workspace name
        <input data-initial-focus className="field" required minLength={2} maxLength={100} name="name"
          defaultValue={editing?.name} placeholder="Acme Support" onChange={e => {
            if (!custom && !editing) setSlug(slugFor(e.target.value));
          }}/>
      </label>
      <label>Workspace ID
        <input className="field" aria-label="Workspace ID" value={slug} required minLength={3} maxLength={63} readOnly={!!editing}
          placeholder="acme-support" pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Use lowercase letters or numbers separated by single hyphens"
          onChange={e => { setCustom(true); setSlug(e.target.value.toLowerCase()); }}/>
        <small>{editing ? "The workspace ID is permanent." : "Choose a unique, permanent ID of 3 to 63 letters, numbers or hyphens."}</small>
      </label>
      <label>Description (optional)
        <textarea className="field" name="description" defaultValue={editing?.description}
          rows={2} maxLength={500} placeholder="What does your team handle?"/>
      </label>
    </>}
    {error && <p role="alert" className="ws-error">{error}</p>}
    <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving..." : title}<ArrowRight size={16}/></Button>
  </form>;
}

export function Onboarding({ ws }: { ws: Workspaces }) {
  const [mode, setMode] = useState<"create" | "join">("create");
  return <Card className="ws-start">
    <div className="ws-banner">
      <div><h1>Set up your workspace</h1>
        <p>Create a space for your support team or join one with an invitation.</p>
      </div>
      <img src="/mascot.svg" alt=""/>
    </div>
    <div className="ws-setup">
      <div className="ws-tabs">
        <button aria-pressed={mode === "create"} onClick={() => setMode("create")}><Building2 size={16}/>Create new</button>
        <button aria-pressed={mode === "join"} onClick={() => setMode("join")}><KeyRound size={16}/>Join existing</button>
      </div>
      <WorkspaceForm ws={ws} mode={mode} key={mode}/>
    </div>
  </Card>;
}

export function WorkspaceList({ ws }: { ws: Workspaces }) {
  const [mode, setMode] = useState<FormMode | null>(null);
  const [target, setTarget] = useState<Workspace | null>(null);
  const close = () => { setMode(null); setTarget(null); };
  return <>
    <div className="page-title flex-wrap">
      <div><h1>Workspaces</h1><p>Manage your organizations or join a team.</p></div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setMode("join")}><KeyRound size={16}/>Join workspace</Button>
        <Button variant="primary" onClick={() => setMode("create")}><Plus size={17}/>New workspace</Button>
      </div>
    </div>
    {[false, true].map(archived => {
      const rows = ws.items.filter(o => !!o.archivedAt === archived);
      if (!rows.length) return null;
      return <section key={String(archived)}>
        <h2 className="mb-3">{archived ? "Archived" : "Active"} ({rows.length})</h2>
        <div className="ws-grid">{rows.map(item => {
          const current = item.id === ws.active?.id;
          return <Card key={item.id} className="ws-card">
            <div className="flex items-center gap-3">
              <WorkspaceMark item={item}/>
              <div className="min-w-0 flex-1">
                <h3 className="wrap-anywhere font-semibold">{item.name}</h3>
                <small className="wrap-anywhere">{item.slug}</small>
              </div>
              <span className="ws-role">{roleNames[item.role]}</span>
            </div>
            <p className="my-4 flex-1 wrap-anywhere">{item.description}</p>
            <div className="ws-actions">
              {!archived && <Button variant="link" onClick={() => ws.select(item.id)}>
                {current ? <><Check size={15}/>Current workspace</> : <>Open workspace<ArrowRight size={15}/></>}
              </Button>}
              {permissions(item.role).manageWorkspace && <div className="ml-auto flex gap-1">
                {!archived && <Button variant="icon" aria-label={"Edit " + item.name} title="Edit workspace" onClick={() => setMode(item)}><Pencil/></Button>}
                {archived ? <Button onClick={() => setTarget(item)}><RotateCcw size={15}/>Restore</Button> :
                  <Button variant="icon" aria-label={"Archive " + item.name} title="Archive workspace" onClick={() => setTarget(item)}><Archive/></Button>}
              </div>}
            </div>
          </Card>;
        })}</div>
      </section>;
    })}
    {mode && <Modal title={mode === "create" ? "New workspace" : mode === "join" ? "Join workspace" : "Edit workspace"} onClose={close}>
      <WorkspaceForm ws={ws} mode={mode} close={close}/>
    </Modal>}
    {target && <Confirm title={target.archivedAt ? "Restore workspace" : "Archive workspace"}
      close={close} destructive={!target.archivedAt} action={async () => {
        const { organization } = await ws.api.archive(target.id, !target.archivedAt);
        close();
        ws.save(organization, !!target.archivedAt);
      }}>
      {target.archivedAt ? <>Restore <b>{target.name}</b> and let its members access it again?</> :
        <>Archive <b>{target.name}</b>? Members will lose access until you restore it.</>}
    </Confirm>}
  </>;
}

export function WorkspaceStart({ admin, ws, email, signOut, signingOut }: {
  admin: boolean;
  ws: Workspaces; email: string; signOut: () => Promise<void>; signingOut: boolean;
}) {
  const { run, error } = useAction();
  return <div className="dashboard ws-welcome">
    <header className="topbar">
      <a className="brand" href="#/overview"><img src="/mark.svg" width="32" alt=""/>SupportIQ</a>
      <span className="ml-auto hidden truncate sm:block">{email}</span>
      {admin && <a className="control plain max-sm:ml-auto" href="#/admin">Platform admin</a>}
        <Button className="max-sm:ml-auto" disabled={signingOut} onClick={() => run(signOut)}><LogOut size={16}/>Sign out</Button>
    </header>
    <main className="content">
      {error && <p className="ws-error" role="alert">{error}</p>}
      {ws.loading ? <p role="status">Loading workspaces...</p> : ws.failure ?
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p role="alert">{ws.failure}</p><Button onClick={ws.reload}>Retry</Button>
        </Card> : ws.items.length ? <WorkspaceList ws={ws}/> : <Onboarding ws={ws}/>}
    </main>
  </div>;
}
