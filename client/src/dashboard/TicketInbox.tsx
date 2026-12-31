import { useState } from "react";
import { EmailPanel } from "./EmailPanel";
import { Mail, AlarmClock, Bell, CheckCheck, CircleCheck, MessageSquare, Ticket, UserCheck, X } from "lucide-react";
import { Button, Popover } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import { elapsed, label, reference } from "./data";
import type { Notice } from "./inbox";
import { useLiveInbox, type Subscription } from "./useLiveInbox";
import "./inbox.css";

const descriptions = {
  follow_up: "Ticket follow-up due", sla_reply: "First reply overdue", sla_resolution: "Resolution overdue",
  created: "New ticket", assigned: "Assigned to you", reply: "New reply", status: "Status changed",
};
const icons = { follow_up: AlarmClock, sla_reply: AlarmClock, sla_resolution: AlarmClock, created: Ticket, assigned: UserCheck, reply: MessageSquare, status: CircleCheck };

function AlertText({ item }: { item: Notice }) {
  const Icon = icons[item.kind];
  return <>
    <span className={"alert-icon alert-" + item.kind}><Icon size={17}/></span>
    <span>{descriptions[item.kind]}{item.status && " / " + label(item.status)}
      <small>{reference(item.ticketId)} &middot; {elapsed(item.createdAt)}</small>
    </span>
  </>;
}

type Props = Subscription & {
  visible: boolean; toggle: () => void; close: () => void; open: (id: string) => void;
};

export function TicketInbox(props: Props) {
  const { visible, toggle, close, open } = props;
  const { data, error, state, toast, dismiss, read, reload } = useLiveInbox(props);
  const mark = useAction();
  const [email, setEmail] = useState(false);
  const count = data?.unreadCount ?? 0;

  function visit(item: Notice) {
    dismiss();
    if (!item.readAt) void mark.run(() => read(item.id));
    open(item.ticketId);
  }

  return <>
    <Popover label="Notifications" open={visible} toggle={() => {
      dismiss();
      if (!visible) {
        setEmail(false);
        void reload();
      }
      toggle();
    }} onClose={close} trigger={<>
      <Bell size={20}/>
      {count > 0 && <b className="notice-count" aria-hidden="true">{count > 99 ? "99+" : count}</b>}
    </>}>
      <section className="inbox-panel">
        {email ? <EmailPanel key={props.orgId + props.audience} client={props.client} orgId={props.orgId}
          audience={props.audience} back={() => setEmail(false)} open={open}/> : <>
        <header>
          <div><h2>Notifications</h2>
            <small><i data-state={state}/>{state} &middot; {count} unread</small>
          </div>
          <Button variant="link" disabled={!count || mark.busy} onClick={() => mark.run(() => read())}>
            <CheckCheck size={16}/>Read all
          </Button>
        </header>
        <button className="email-link" onClick={() => setEmail(true)}><Mail size={16}/>Email</button>
        {error && <div className="p-3" role="alert">{error}<Button onClick={reload}>Retry notifications</Button></div>}
        {mark.error && <p role="alert" className="p-2">{mark.error}</p>}
        {!error && !data && <p className="p-3">Loading...</p>}
        {!error && data && !data.notifications.length && <div className="empty-inbox">
          <Bell size={22}/><strong>No notifications yet</strong><small>Ticket updates will appear here.</small>
        </div>}
        {data?.notifications.map(item => <button key={item.id} disabled={mark.busy}
          className={"menu-item" + (item.readAt ? "" : " unread-row")} onClick={() => visit(item)}>
          <AlertText item={item}/><i className={item.readAt ? "seen" : "new"} aria-label={item.readAt ? "Read" : "Unread"}/>
        </button>)}
        </>}
      </section>
    </Popover>
    <span className="sr-only" role="status">{data && count + " unread notifications"}</span>
    {toast && !visible && <div className="inbox-toast panel" role="status">
      <button className="menu-item" disabled={mark.busy} onClick={() => visit(toast)}><AlertText item={toast}/></button>
      <Button variant="icon" aria-label="Dismiss notification" onClick={dismiss}><X/></Button>
    </div>}
  </>;
}
