import { useMemo, useState } from "react";
import { Bot, Check, CreditCard, FlaskConical, ReceiptText, RefreshCw, Sparkles } from "lucide-react";
import { Button, Card, Modal } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import type { WorkspaceApi } from "../workspaces/api";
import { billingApi, purchase, type BillingInfo, type Paid } from "./billingApi";
import { useRemote } from "./useRemote";
import { label } from "./data";
import "./billing.css";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const cost = (paise: number) => currency.format(paise / 100);
const count = (n: number) => n.toLocaleString("en-IN");
const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function Usage({ info }: { info: BillingInfo }) {
  const { plan, usage, plans } = info;
  return <div className="billing-usage">
    {(["staff", "chat"] as const).map(key => {
      const title = key === "staff" ? "Staff AI requests" : "Chatbot questions";
      const limit = plans[plan][key];
      return <div key={key}>
        <div className="bill-line"><strong>{key === "staff" ? <Sparkles/> : <Bot/>}{title}</strong>
          <span>{count(usage[key])} / {count(limit)}</span></div>
        <progress aria-label={title} max={limit} value={Math.min(usage[key], limit)}/>
        {usage[key] >= limit && <p>{key === "staff" ? "Monthly limit reached." : "New questions go to your team."}</p>}
      </div>;
    })}
  </div>;
}

function History({ info }: { info: BillingInfo }) {
  return <Card className="bill-history">
    <h2><ReceiptText/>{info.mode === "demo" ? "Demo payments" : "Payment history"}</h2>
    {info.receipts.length === 0 ? <p>No payments yet.</p> :
      info.receipts.map(row => <div key={row.paymentId} className="bill-line">
        <div><b>{info.plans[row.plan].name}</b> &middot; {date(row.paidAt)}<small>{row.paymentId}</small></div>
        <b>{cost(row.amount)}</b>
      </div>)}
  </Card>;
}

type Choice = Paid | "cancel";
export function Billing({ client, orgId, name }: { client: WorkspaceApi; orgId: string; name: string }) {
  const api = useMemo(() => billingApi(client, orgId), [client, orgId]);
  const { data, error, retry } = useRemote(api.load, [orgId]);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [notice, setNotice] = useState("");
  const action = useAction();
  const sub = data?.subscription;
  const demo = data?.mode === "demo";
  const scheduled = !demo && sub?.status === "active";
  const cancellation = scheduled ? "Cancel renewal" : sub?.status === "created" ? "Cancel checkout" : "Cancel subscription";

  function perform(task: Choice | "refresh") {
    if (!data || action.busy) return;
    setNotice("");
    setChoice(null);
    void action.run(async () => {
      try {
        if (task === "refresh") await api.refresh();
        else if (task === "cancel" && sub?.id) {
          await api.cancel(sub.id, sub.status);
          setNotice(scheduled ? "Renewal cancelled." : "Cancellation confirmed.");
        } else if (task !== "cancel") setNotice(await purchase(api, data, task));
      } finally { retry(); }
    });
  }

  return <>
    <div className="page-title">
      <div><h1>Billing</h1><p className="wrap-anywhere">Plans and usage for {name}</p></div>
      <div className="page-tools">
        <Button disabled={action.busy || (!data && !error)} onClick={() => data ? perform("refresh") : retry()}>
          <RefreshCw size={15}/>Refresh billing
        </Button>
      </div>
    </div>
    {action.busy && <p role="status">Waiting for billing confirmation...</p>}
    {notice && <p role="status" className="bill-note">{notice}</p>}
    {(action.error || error) && <p className="ws-error" role="alert">{action.error || error}</p>}
    {!data ? !error && <p role="status">Loading billing...</p> : <div className="billing">
      {data.mode !== "live" && <div className="bill-mode"><FlaskConical size={17}/>
        {demo ? "Demo mode. Plan changes are simulated. No money will be charged." :
          data.mode === "test" ? "Razorpay test mode. Use test payment details only." : "Checkout is disabled."}
      </div>}
      <Card className="bill-summary">
        <div className="bill-line">
          <h2><CreditCard/>{data.plans[data.plan].name} plan</h2>
          <span>Usage resets {date(data.usage.resetAt)}</span>
        </div>
        <Usage info={data}/>
        {sub && <div className="bill-line bill-sub">
          <div><b>{data.plans[sub.plan].name} &middot; {label(sub.status)}</b>
            {sub.currentEnd && <span> &middot; {demo || sub.cancelAtEnd || sub.paidCount >= data.cycles ? "Ends " : "Current cycle ends "}{date(sub.currentEnd)}</span>}
            <small>{sub.cancelAtEnd ? "Renewal cancelled" : demo ? "30-day simulation" :
              cost(sub.amount) + " monthly, " + sub.paidCount + " of " + data.cycles + " payments"}{sub.id && " / " + sub.id}</small>
          </div>
          {sub.id && !sub.cancelAtEnd && <Button disabled={action.busy} onClick={() => setChoice("cancel")}>{cancellation}</Button>}
        </div>}
      </Card>
      <div className="bill-heading"><h2>Workspace plans</h2>
        <p>{sub ? "You can choose another plan after this subscription or checkout ends." :
          "Monthly limits are shared by everyone in this workspace."}</p>
      </div>
      <div className="bill-plans">
        {(["free", "pro", "enterprise"] as const).map(tier => {
          const plan = data.plans[tier];
          const current = tier === data.plan;
          const resume = sub?.plan === tier && sub.status === "created";
          return <Card key={tier} className={"bill-option" + (current ? " selected" : "")}>
            <div className="bill-line"><h3>{plan.name}</h3>{current && <strong><Check/>Current</strong>}</div>
            <p><b>{cost(plan.amount)}</b> / month</p>
            <ul>
              <li><Check/>{count(plan.staff)} staff AI requests</li>
              <li><Check/>{count(plan.chat)} chatbot questions</li>
            </ul>
            {tier !== "free" && (!sub || resume) && data.mode !== "off" ?
              <Button disabled={action.busy} variant={tier === "pro" ? "primary" : "plain"} onClick={() => setChoice(tier)}>
                {resume ? "Resume checkout" : "Choose " + plan.name}
              </Button> : <span className="bill-caption">{current ? "Your current plan" :
                tier === "free" ? "Included by default" : sub?.plan === tier ? "Subscription on file" : "Unavailable"}</span>}
          </Card>;
        })}
      </div>
      <p className="bill-hint">Staff requests include reply suggestions and knowledge base questions. When chatbot usage runs out, customers can still request human support.</p>
      <History info={data}/>
      {choice && <Modal title={choice === "cancel" ? cancellation : "Review " + data.plans[choice].name + " plan"}
        onClose={() => setChoice(null)}>
        <p className="my-5 wrap-anywhere">
          {choice === "cancel" ? scheduled ?
            "Stop future renewals for " + name + "? Paid access continues until the current cycle ends." :
            "Cancel immediately for " + name + "? The workspace will use Free limits." :
            demo ? "Try " + data.plans[choice].name + " in " + name + " for 30 days. This demo makes no charges." :
            (data.mode === "test" ? "Test payment only. " : "Real recurring payment. ") +
              "Authorize " + cost(data.plans[choice].amount) + " per month for " + name + " for up to " + data.cycles + " payments through Razorpay."}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={() => setChoice(null)}>Go back</Button>
          <Button variant="primary" className={choice === "cancel" ? "ws-danger" : ""} onClick={() => perform(choice)}>
            {choice === "cancel" ? "Confirm cancellation" : demo ? "Activate demo" : "Continue to Razorpay"}
          </Button>
        </div>
      </Modal>}
    </div>}
  </>;
}
