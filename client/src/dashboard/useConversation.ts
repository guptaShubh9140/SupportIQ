import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { ConnectionError, errorMessage, type WorkspaceApi } from "../workspaces/api";
import type { Ticket } from "./data";
import { conversationApi, mergeMessages, refreshHistory, type Message, type Submission } from "./conversation";

export function useConversation(client: WorkspaceApi, token: string, orgId: string, id: string, staff: boolean, version: number) {
  const api = useMemo(() => conversationApi(client, orgId, id, staff), [client, orgId, id, staff]);
  const [ticket, setTicket] = useState<Ticket | Submission>();
  const [{ messages, next }, setHistory] = useState<{ messages: Message[]; next?: number }>({ messages: [] });
  const [error, setError] = useState("");
  const [connection, setConnection] = useState("Connecting");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
  const refresh = useCallback(() => setAttempt(n => n + 1), []);
  const receive = useCallback((message: Message) => {
    setHistory(old => ({ ...old, messages: mergeMessages(old.messages, [message], staff) }));
  }, [staff]);

  useEffect(() => {
    const socket = io({
      transports: ["websocket"], autoConnect: false,
      auth: { token, organizationId: orgId, ticketId: id, audience: staff ? "staff" : "customer" },
    });
    socket.on("ticket:message", receive);
    socket.on("connect", () => { setConnection("Live"); refresh(); });
    socket.on("disconnect", () => setConnection("Offline"));
    socket.on("connect_error", () => setConnection("Offline"));
    socket.connect();
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      socket.off();
      socket.disconnect();
    };
  }, [token, orgId, id, staff, receive, refresh]);

  useEffect(() => {
    const request = ++revision.current;
    setBusy(true);
    setError("");
    Promise.all([api.get(), api.history(1)]).then(([result, history]) => {
      if (request !== revision.current) return;
      setTicket(result.ticket);
      setHistory(old => refreshHistory(old.messages, history.messages, history.pagination.total, staff));
    }).catch(err => {
      if (request !== revision.current) return;
      setError(errorMessage(err));
      // A failed connection should not discard an unsent draft. Clear data on access errors.
      if (!(err instanceof ConnectionError)) {
        setTicket(undefined);
        setHistory({ messages: [] });
      }
    }).finally(() => { if (request === revision.current) setBusy(false); });
    return () => { revision.current++; };
  }, [api, attempt, version, staff]);

  async function older() {
    if (!next || busy) return;
    const request = ++revision.current;
    setBusy(true);
    setError("");
    try {
      const history = await api.history(next);
      if (request !== revision.current) return;
      setHistory(old => ({
        messages: mergeMessages(old.messages, history.messages, staff),
        next: next < history.pagination.totalPages ? next + 1 : undefined,
      }));
    } catch (err) {
      if (request === revision.current) setError(errorMessage(err));
    } finally {
      if (request === revision.current) setBusy(false);
    }
  }

  return { ticket, api, messages, next, connection, busy, error, refresh, receive, older };
}
