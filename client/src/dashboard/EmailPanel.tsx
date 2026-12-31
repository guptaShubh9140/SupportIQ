import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import { errorMessage, type WorkspaceApi } from "../workspaces/api";
import { elapsed } from "./data";
import { inboxApi, type Audience, type EmailSettings } from "./inbox";
import "./email.css";

const labels = { queued: "Queued", previewed: "Preview", accepted: "Accepted by provider", failed: "Failed" };

export function EmailPanel({ client, orgId, audience, back, open }: {
  client: WorkspaceApi; orgId: string; audience: Audience; back: () => void; open: (id: string) => void;
}) {
  const api = useMemo(() => inboxApi(client, orgId, audience), [client, orgId, audience]);
  const [data, setData] = useState<EmailSettings>();
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [requested, setRequested] = useState(false);
  const [version, setVersion] = useState(0);
  const action = useAction();

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function load() {
      try {
        const result = await api.emails();
        if (!active) return;
        setData(result);
        setError("");
        if (result.recent.some(row => row.state === "queued")) {
          timer = window.setTimeout(load, 5000);
        }
      } catch (err) {
        if (active) setError(errorMessage(err));
      }
    }
    if (!action.busy) void load();
    return () => { active = false; window.clearTimeout(timer); };
  }, [api, version, action.busy]);

  const save = (enabled: boolean) => action.run(async () => {
    if (data) setData({ ...data, enabled });
    try {
      setData(await api.setEmail(enabled, code || undefined));
    } catch (err) {
      setData(data);
      throw err;
    }
    setCode("");
    setRequested(false);
  });
  const requestCode = () => action.run(async () => {
    await api.requestCode();
    setRequested(true);
    setCode("");
  });
  const preview = data?.mode === "preview";
  return <div className="email-panel">
    <header>
      <Button variant="icon" aria-label="Back to notifications" onClick={back}><ArrowLeft/></Button>
      <h2>Email notifications</h2>
      <Button variant="icon" aria-label="Refresh emails" disabled={action.busy} onClick={() => setVersion(v => v + 1)}><RefreshCw/></Button>
    </header>
    {(error || action.error) && <p className="ws-error" role="alert">{error || action.error}</p>}
    {!data && !error && <p role="status">Loading preferences...</p>}
    {data && (data.mode === "off" ? <p>Email is disabled on this server.</p> : <>
      <div className="email-choice">
        <strong>{preview ? "Local previews" : "Ticket emails"}</strong>
        <p>{preview ? "Preview messages here without sending email." :
          audience === "staff" ? "Get ticket updates and overdue alerts for this workspace." :
            "Get confirmations, replies and status updates for your requests here."}</p>
        {!preview && !data.verified && !data.enabled ? <>
          {requested && <form onSubmit={event => { event.preventDefault(); void save(true); }}>
            <label>Enter the code sent to your account email. It expires in 10 minutes.
              <input aria-label="Verification code" type="text" inputMode="numeric" autoComplete="one-time-code"
                maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} placeholder="6-digit code"/>
            </label>
            <Button type="submit" variant="primary" disabled={action.busy || code.length !== 6}>Verify and enable</Button>
          </form>}
          <Button variant="link" disabled={action.busy} onClick={requestCode}>{requested ? "Send another code" : "Send verification code"}</Button>
        </> : <label className="email-check">
          <input type="checkbox" checked={data.enabled} disabled={action.busy} onChange={e => save(e.target.checked)}/>
          {action.busy ? "Saving..." : preview ? "Generate previews" : "Email me about tickets"}
        </label>}
      </div>
      <h3>{preview ? "Recent previews" : "Recent emails"}</h3>
      {!data.recent.length && <p>No emails yet. New ticket activity will appear here when enabled.</p>}
      {data.recent.map(row => <button key={row.id} className="email-row" onClick={() => open(row.ticketId)}>
        <small data-state={row.state}>{labels[row.state]} &middot; {elapsed(row.createdAt)}</small>
        <strong>{row.subject}</strong>
        <span>{row.message}</span>
      </button>)}
    </>)}
  </div>;
}
