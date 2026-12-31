import { useEffect, useMemo, useState } from "react";
import {
  Workflow, ShieldCheck, CreditCard, BookOpen, ArrowUpRight, RefreshCw, Building2, ChevronsUpDown, CalendarDays, ChartColumn, ChevronDown, CircleHelp,
  LayoutDashboard, LogOut, Menu, Moon, PanelLeft, Plus, Search, Settings, Sun, Ticket as TicketIcon,
  UserRound, Users, UsersRound,
} from "lucide-react";
import { Avatar, Button, Modal, Popover, Select } from "../components/ui";
import type { Session } from "../auth/api";
import { WorkspaceList, WorkspaceMark, WorkspaceStart, Switcher } from "../workspaces/Workspaces";
import { Team } from "../workspaces/Team";
import { useWorkspaces, type Workspaces } from "../workspaces/useWorkspaces";
import { permissions, roleNames, type Workspace } from "../workspaces/model";
import { pages, reference, type Counts, type Page, type Ticket } from "./data";
import { Workflows } from "./Workflows";
import { Billing } from "./Billing";
import { KnowledgeBase } from "./KnowledgeBase";
import { FeedbackPanel } from "./FeedbackPanel";
import { Reports } from "./Reports";
import { Customers, TicketList, TicketSearch } from "./Tickets";
import { TicketEditor } from "./TicketEditor";
import { useTicketRefresh } from "./useTicketRefresh";
import { TicketInbox } from "./TicketInbox";
import { ticketApi } from "./ticketApi";
import { useRemote } from "./useRemote";
import { SlaSettings, SlaSettingsLink } from "./SlaPanel";
import { TicketDetails } from "./TicketDetails";
import "./tickets.css";

const navigation = [
  ["overview", LayoutDashboard], ["tickets", TicketIcon], ["customers", Users],
  ["knowledge", BookOpen], ["team", UsersRound], ["reports", ChartColumn], ["workflows", Workflow], ["workspaces", Building2], ["billing", CreditCard],
] as const;
const views = [["mine", "#7753ef"], ["unassigned", "#f4a329"], ["urgent", "#ef6178"]] as const;

function allowed(page: Page, item: Workspace) {
  const access = permissions(item.role);
  if (page === "billing") return item.role === "owner";
  if (page === "team") return access.viewTeam;
  if (page === "workflows") return access.manageTickets;
  if (page === "reports") return access.viewAnalytics;
  return true;
}

type Overlay = "switch" | "search" | "profile" | "settings" | "sla" | "new" | "drawer" | { id: string };

function Sidebar({ admin, page, counts, openSettings, navigate, workspace, switchWorkspace }: {
  admin: boolean; workspace: Workspace; switchWorkspace: () => void;
  page: Page; counts?: Counts; openSettings: () => void; navigate: () => void;
}) {
  const link = (key: Page, icon: React.ReactNode, count?: number) =>
    <a href={"#/" + key} key={key} title={pages[key]} aria-label={pages[key]} onClick={navigate}
      className="nav-link" aria-current={page === key ? "page" : undefined}>
      {icon}<span>{pages[key]}</span>{count !== undefined && <small>{count}</small>}
    </a>;
  return <>
    <a className="brand" href="#/overview" aria-label="SupportIQ home" onClick={navigate}>
      <img src="/mark.svg" width="34" height="34" alt=""/><span>SupportIQ</span>
    </a>
    <nav aria-label="Workspace" className="navigation">
      <button className="ws-switch" aria-label="Switch workspace" title={workspace.name} onClick={switchWorkspace}>
        <WorkspaceMark item={workspace}/>
        <span className="min-w-0 flex-1 truncate">{workspace.name}<small>{roleNames[workspace.role]}</small></span>
        <ChevronsUpDown size={16}/>
      </button>
      {navigation.filter(([key]) => allowed(key, workspace)).map(([key, Icon]) => link(key, <Icon/>))}
      {admin && <a className="nav-link" href="#/admin" title="Platform admin" aria-label="Platform admin" onClick={navigate}>
        <ShieldCheck/><span>Platform admin</span>
      </a>}
      <p>Ticket views</p>
      {views.map(([key, color]) => link(key, <i style={{ background: color }}/>, counts?.[key]))}
    </nav>
    <div className="nav-bottom">
      <a href="#/help" className="help-promo" aria-label="Help center" title="Help center">
        <CircleHelp/>
        <span>Need help?<small>Help Center <ArrowUpRight size={14}/></small></span>
        <img src="/mascot.svg" alt="" />
      </a>
      <button className="nav-link" title="Settings" aria-label="Settings" onClick={openSettings}><Settings/><span>Settings</span></button>
    </div>
  </>;
}

type DashboardProps = {
  detail?: { orgId: string; ticketId: string };
  page: Page; session: Session; signOut: () => Promise<void>; signingOut: boolean;
};

export default function Dashboard(props: DashboardProps) {
  const ws = useWorkspaces(props.session, props.detail?.orgId);
  const [dark, setDark] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const workspace = ws.active;
  const denied = workspace && !allowed(props.page, workspace);
  useEffect(() => {
    if (denied) window.location.replace("#/overview");
  }, [denied, props.page]);
  useEffect(() => {
    if (!ws.loading) document.title = (!workspace ? (ws.items.length ? "Workspaces" : "Set up workspace") :
      pages[props.page] + " | " + workspace.name) + " | SupportIQ";
  }, [props.page, ws.loading, ws.items.length, workspace]);

  if (!workspace || ws.failure) return <WorkspaceStart admin={props.session.user.platformRole === "super_admin"} ws={ws} email={props.session.user.email}
    signOut={props.signOut} signingOut={props.signingOut}/>;

  return <WorkspaceDashboard key={workspace.id + workspace.role} {...props} page={denied ? "overview" : props.page}
    ws={ws} workspace={workspace} dark={dark} setDark={setDark} collapsed={collapsed} setCollapsed={setCollapsed}/>;
}

function WorkspaceDashboard({ detail, page, session, signOut, signingOut, ws, workspace, dark, setDark, collapsed, setCollapsed }:
  DashboardProps & {
    ws: Workspaces; workspace: Workspace; dark: boolean; setDark: (value: boolean) => void;
    collapsed: boolean; setCollapsed: (value: boolean) => void;
  }) {
  const user = session.user;
  const me = user.name;
  const api = useMemo(() => ticketApi(ws.api, workspace.id), [ws.api, workspace.id]);
  const { version, detailVersion, refresh } = useTicketRefresh(detail?.ticketId);
  const [created, setCreated] = useState(0);
  const [notice, setNotice] = useState("");
  const { data: counts } = useRemote(api.counts, [api, page], 0, version);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [logoutError, setLogoutError] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const [days, setDays] = useState(14);
  const [menu, setMenu] = useState<"profile" | "bell" | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const close = () => setOverlay(null);
  function show(next: Overlay) { setMenu(null); setOverlay(next); }
  const open = (id: string) => {
    setMenu(null);
    close();
    window.location.hash = "/tickets/" + workspace.id + "/" + id;
  };
  function saved(ticket: Ticket, isNew: boolean) {
    close();
    if (isNew) {
      setCreated(n => n + 1);
      window.location.hash = "/tickets";
    }
    setNotice("Ticket " + reference(ticket.id) + (isNew ? " created" : " updated"));
    refresh();
  }
  const isSummary = (page === "overview" || page === "reports") && permissions(workspace.role).viewAnalytics;
  const name = me.split(" ")[0];
  const sidebar = <Sidebar admin={user.platformRole === "super_admin"} workspace={workspace} switchWorkspace={() => show("switch")} counts={counts} page={page} openSettings={() => show("settings")} navigate={close}/>;

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!overlay && !document.querySelector("dialog[open]")) show("search");
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [overlay]);
  useEffect(() => { setOverlay(null); setMenu(null); }, [page, detail?.ticketId]);

  const theme = <Button variant="icon" aria-label={dark ? "Use light mode" : "Use dark mode"} onClick={() => setDark(!dark)}>
    {dark ? <Sun/> : <Moon/>}
  </Button>;
  const profile = <><Avatar name={me}/><span className="account-name">{me}<small>{roleNames[workspace.role]}</small></span></>;

  return <div className={"dashboard" + (dark ? " dark" : "") + (collapsed ? " collapsed" : "")}>
    <aside className="sidebar">{sidebar}</aside>
    <div className="workspace">
      <header className="topbar">
        <Button variant="icon" className="desktop-toggle" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><PanelLeft/></Button>
        <Button variant="icon" className="mobile-toggle" aria-label="Open navigation" onClick={() => show("drawer")}><Menu/></Button>
        <a href="#/overview" className="mobile-brand"><img src="/mark.svg" alt="" width="28"/>SupportIQ</a>
        <button className="quick-search" onClick={() => show("search")} aria-label="Search tickets">
          <Search size={18}/><span>Search tickets...</span><kbd>Ctrl K</kbd>
        </button>
        <div className="top-actions">
          {theme}
          <TicketInbox client={ws.api} orgId={workspace.id} token={session.accessToken} audience="staff"
            visible={menu === "bell"} open={open} refresh={refresh}
            toggle={() => setMenu(menu === "bell" ? null : "bell")} close={() => setMenu(null)}/>
          <div className="divider"/>
          <Popover label="Profile menu" open={menu === "profile"} toggle={() => setMenu(menu === "profile" ? null : "profile")}
            onClose={() => setMenu(null)} trigger={<>{profile}<ChevronDown size={15}/></>}>
            <button className="menu-item" onClick={() => show("profile")}><UserRound size={17}/>My profile</button>
            <a href="#/workspaces" className="menu-item" onClick={() => setMenu(null)}><Building2 size={17}/>Manage workspaces</a>
            <button className="menu-item" onClick={() => show("settings")}><Settings size={17}/>Settings</button>
            <a className="menu-item" href="#/help"><CircleHelp size={17}/>Help Center</a>
            <button className="menu-item" disabled={signingOut} onClick={async () => {
              setLogoutError(false);
              try { await signOut(); } catch { setLogoutError(true); }
            }}><LogOut size={17}/>{signingOut ? "Signing out..." : "Sign out"}</button>
            {logoutError && <p role="alert" className="p-2 text-sm">Sign out failed. Please retry.</p>}
          </Popover>
        </div>
      </header>
      <main className="content">
        {detail ? detail.orgId === workspace.id ?
          <TicketDetails key={detail.ticketId} id={detail.ticketId} orgId={workspace.id} session={session}
            staff={{ api, manager: permissions(workspace.role).manageTickets, edit: () => show({ id: detail.ticketId }) }}
            client={ws.api} version={detailVersion}/> :
          <p role="alert">This workspace is unavailable. <a href="#/tickets">Back to tickets</a></p> :
          page === "workflows" ? <Workflows client={ws.api} org={workspace.id} open={open} version={version}/> :
          page === "billing" ? <Billing client={ws.api} orgId={workspace.id} name={workspace.name}/> :
          page === "knowledge" ? <KnowledgeBase client={ws.api} orgId={workspace.id}
            manager={permissions(workspace.role).manageTickets}/> :
          page === "workspaces" ? <WorkspaceList ws={ws}/> : page === "team" ?
          <Team workspace={workspace} api={ws.api} userId={user.id}/> : <>
        <div className="page-title">
          <div><h1>{pages[page]}</h1>
            <p>{page === "overview" ? "Welcome back, " + name + ". Here's your support summary." :
              ["mine", "urgent", "unassigned"].includes(page) ? workspace.name + " / Unresolved tickets" : workspace.name}</p>
          </div>
          <div className="page-tools">
            <Button variant="icon" aria-label="Refresh tickets" title="Refresh tickets" onClick={() => refresh()}><RefreshCw/></Button>
            {page === "tickets" && <a className="control plain" href={"#/support/" + workspace.id}>Customer portal<ArrowUpRight size={16}/></a>}
            {isSummary && <Select label="Date range" value={"Last " + days + " days"} icon={<CalendarDays size={16}/>}
              options={["Last 7 days", "Last 14 days", "Last 30 days", "Last 90 days"]} change={v => setDays(Number(v.split(" ")[1]))}/>}
            <Button variant="primary" onClick={() => show("new")}><Plus size={18}/>New ticket</Button>
          </div>
        </div>
        {isSummary && page === "reports" && <div className="cs-tabs" role="group" aria-label="Analytics report">
          <button aria-pressed={!feedback} onClick={() => setFeedback(false)}>Ticket insights</button>
          <button aria-pressed={feedback} onClick={() => setFeedback(true)}>Customer satisfaction</button>
        </div>}
        {isSummary && (page === "reports" && feedback ?
          <FeedbackPanel key={days} api={api} days={days} version={version} open={open}/> :
          <Reports key={page + days} api={api} days={days} version={version} open={page === "reports" ? open : undefined}/> )}
        {page === "customers" ? <Customers api={api} version={version} open={open}/> :
          page !== "reports" && <TicketList manager={permissions(workspace.role).manageTickets} key={page + created} page={page} userId={user.id} api={api} version={version} open={open}/>}
        </>}
        {notice && <div role="status" className="ticket-saved">{notice}</div>}
      </main>
    </div>
    {overlay === "switch" && <Switcher ws={ws} close={close}/>}
    {overlay === "drawer" && <Modal title="Navigation" drawer onClose={close}>{sidebar}</Modal>}
    {overlay === "search" && <Modal title="Search tickets" onClose={close}><TicketSearch api={api} version={version} open={open}/></Modal>}
    {(overlay === "new" || (overlay && typeof overlay === "object")) &&
      <TicketEditor api={api} manager={permissions(workspace.role).manageTickets} userId={user.id}
        id={overlay === "new" ? undefined : overlay.id} saved={saved} close={close}/>}
    {overlay === "sla" && <SlaSettings api={api} manager={permissions(workspace.role).manageTickets}
      close={close} saved={() => { close(); setNotice("SLA policy saved"); }}/>}
    {overlay === "settings" && <Modal title="Settings" onClose={close}>
      <SlaSettingsLink show={() => show("sla")}/>
      <div className="menu-item justify-between">Appearance: {dark ? "Dark" : "Light"}{theme}</div>
      <div className="menu-item justify-between">Reporting period<Select label="Reporting period" value={days + " days"}
        options={["7 days", "14 days", "30 days"]} change={v => setDays(parseInt(v))}/></div>
    </Modal>}
    {overlay === "profile" && <Modal title="My profile" onClose={close}>
      <div className="menu-item my-4">{profile}</div><p className="mb-2 wrap-anywhere">{user.email}</p>
      <p className="wrap-anywhere">{workspace.name} &middot; {roleNames[workspace.role]}</p>
      <p>Platform role: {user.platformRole === "super_admin" ? "Super admin" : "User"}</p>
    </Modal>}
  </div>;
}
