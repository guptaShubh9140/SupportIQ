import { useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { Button, Modal } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import type { WorkspaceApi } from "../workspaces/api";
import { useRemote } from "../dashboard/useRemote";
import { embedCode } from "./api";

type Options = { enabled: boolean; greeting: string };

export function ChatSettings({ orgId, client, close }: { orgId: string; client: WorkspaceApi; close: () => void }) {
  const path = "/" + orgId + "/chat";
  const { data, error, retry } = useRemote(() => client.request<Options>(path), [client, path]);
  const [saved, setSaved] = useState<Options>();
  const [notice, setNotice] = useState("");
  const action = useAction();
  const item = saved ?? data;
  const code = embedCode(location.origin, orgId);
  return <Modal title="Chat widget" onClose={() => { if (!action.busy) close(); }}>
    {error ? <div role="alert">{error}<Button onClick={retry}>Retry</Button></div> :
      !item ? <p className="py-5">Loading...</p> :
      <form className="form" onChange={() => setNotice("")} onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void action.run(async () => {
          const settings = await client.request<Options>(path, "PUT", {
            enabled: form.has("enabled"), greeting: String(form.get("greeting")).trim(),
          });
          setSaved(settings);
          setNotice(settings.enabled ? "Chat is enabled." : "Chat is disabled.");
        });
      }}>
        <label className="flex! items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={item.enabled}/>
          Enable public chat and portal chat</label>
        <label>Welcome message<textarea className="field" name="greeting" rows={2} maxLength={180} required defaultValue={item.greeting}/></label>
        <p>Only articles marked for public chat can supply answers. Unanswered questions and requests for a person create tickets.</p>
        <Button type="submit" variant="primary" disabled={action.busy}>{action.busy ? "Saving..." : "Save settings"}</Button>
        {item.enabled && <>
          <label>Website embed code<textarea className="field font-mono text-xs" rows={4} readOnly value={code} onFocus={e => e.target.select()}/></label>
          <small>Paste this script before the closing body tag. Use your public HTTPS deployment for other websites.</small>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button disabled={action.busy} onClick={() => action.run(async () => {
              try { await navigator.clipboard.writeText(code); setNotice("Embed code copied."); }
              catch { throw new Error("Select and copy the embed code above."); }
            })}><Copy size={16}/>Copy code</Button>
            <a className="control link" href={"/chat.html?workspace=" + orgId} target="_blank" rel="noopener noreferrer">
              Open guest chat<ExternalLink size={15}/>
            </a>
          </div>
          <small>Guest chat uses this workspace. A handoff creates a real ticket.</small>
        </>}
        {notice && <p role="status">{notice}</p>}
        {action.error && <p className="ws-error" role="alert">{action.error}</p>}
      </form>}
  </Modal>;
}
