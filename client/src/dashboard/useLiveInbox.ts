import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { ConnectionError, errorMessage, type WorkspaceApi } from "../workspaces/api";
import { applyUpdate, inboxApi, type Audience, type Inbox, type Notice, type Update } from "./inbox";

export type Subscription = {
  token: string; orgId: string; audience: Audience; client: WorkspaceApi;
  refresh: (tickets: ReadonlySet<string> | null) => void;
};

export function useLiveInbox({ token, orgId, audience, client, refresh }: Subscription) {
  const api = useMemo(() => inboxApi(client, orgId, audience), [client, orgId, audience]);
  const [data, setData] = useState<Inbox>();
  const [error, setError] = useState("");
  const [state, setState] = useState<"Connecting" | "Live" | "Reconnecting">("Connecting");
  const [toast, setToast] = useState<Notice>();
  const pending = useRef<Update[] | null>(null);
  const onRefresh = useEffectEvent(refresh);

  const reload = useCallback(async () => {
    // Replay live changes that arrive while a snapshot is in flight.
    const updates: Update[] = [];
    pending.current = updates;
    try {
      const response = await api.list();
      if (pending.current !== updates) return;
      const snapshot = updates.reduce(applyUpdate, response);
      setData(snapshot);
      setError("");
      setToast(old => snapshot.notifications.some(n => n.id === old?.id && !n.readAt) ? old : undefined);
    } catch (err) {
      if (pending.current !== updates) return;
      if (!(err instanceof ConnectionError)) {
        setData(undefined);
        setToast(undefined);
      }
      setError(errorMessage(err));
    } finally {
      if (pending.current === updates) pending.current = null;
    }
  }, [api]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let live = false;
    let batch: number | undefined;
    let lastRefresh = 0;
    let burst = 0;
    let full = false;
    const changed = new Set<string>();
    const socket = io("/notifications", {
      auth: { token, organizationId: orgId, audience }, transports: ["websocket"], autoConnect: false,
      timeout: 7000, reconnectionDelayMax: 4000,
    });

    // Collapse bursts into a single refresh without postponing updates indefinitely.
    function schedule(id?: string) {
      if (id) changed.add(id);
      else full = true;
      if (batch !== undefined) return;
      // Reports use several API calls. Back off during sustained ticket traffic.
      const elapsed = Date.now() - lastRefresh;
      if (elapsed > 6000) burst = 0;
      const interval = burst >= 3 ? 5000 : 1600;
      batch = window.setTimeout(() => {
        burst++;
        batch = undefined;
        lastRefresh = Date.now();
        onRefresh(full ? null : new Set(changed));
        changed.clear();
        full = false;
      }, Math.max(220, interval - elapsed));
    }

    function offline() {
      live = false;
      setState("Reconnecting");
    }

    socket.on("connect_error", offline);
    socket.on("disconnect", offline);
    socket.on("ticket:changed", ({ ticketId }: { ticketId: string }) => schedule(ticketId));
    socket.on("notification:update", (event: Update) => {
      pending.current?.push(event);
      setData(old => applyUpdate(old ?? { notifications: [], unreadCount: 0 }, event));
      if (event.action === "sync") {
        live = true;
        setState("Live");
        schedule();
      }
      if (event.action === "new" && event.notification) setToast(event.notification);
      if (event.action === "read") setToast(old => old?.id === event.notification?.id ? undefined : old);
      if (event.action === "read-all") setToast(undefined);
      if (event.action === "read-all" || event.action === "sync") void reload();
    });

    function fallback() {
      if (live || document.hidden) return;
      void reload();
      schedule();
      if (!socket.active) socket.connect();
    }

    setState("Connecting");
    socket.connect();
    const initial = window.setTimeout(fallback, 2500);
    const interval = window.setInterval(fallback, 30000);
    window.addEventListener("online", fallback);
    document.addEventListener("visibilitychange", fallback);
    return () => {
      pending.current = null;
      window.clearTimeout(initial);
      window.clearTimeout(batch);
      window.clearInterval(interval);
      window.removeEventListener("online", fallback);
      document.removeEventListener("visibilitychange", fallback);
      socket.off();
      socket.disconnect();
    };
  }, [token, orgId, audience, reload]);

  async function read(id?: string) {
    await api.read(id);
    await reload();
  }
  return { data, error, state, toast, dismiss: () => setToast(undefined), read, reload };
}
