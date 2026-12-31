import { useState, type ReactNode } from "react";
import { Button, Modal } from "../components/ui";
import { errorMessage } from "./api";

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  return { busy, error, run };
}

export function Confirm({ title, children, action, close, destructive = false }: {
  title: string; children: ReactNode; action: () => Promise<void>; close: () => void; destructive?: boolean;
}) {
  const { busy, error, run } = useAction();
  return <Modal title={title} onClose={() => { if (!busy) close(); }}>
    <p className="my-5 wrap-anywhere">{children}</p>
    {error && <p className="ws-error" role="alert">{error}</p>}
    <div className="mt-4 flex justify-end gap-2">
      <Button disabled={busy} onClick={close}>Cancel</Button>
      <Button disabled={busy} variant="primary" className={destructive ? "ws-danger" : ""}
        onClick={() => run(action)}>{busy ? "Saving..." : title}</Button>
    </div>
  </Modal>;
}
