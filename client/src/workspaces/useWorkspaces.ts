import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "../auth/api";
import { errorMessage, workspaceApi } from "./api";
import { selectWorkspace, type Workspace } from "./model";

export function useWorkspaces(session: Session, requestedId?: string) {
  const key = "supportiq.workspace." + session.user.id;
  const [preferred, setPreferred] = useState(() => {
    try { return localStorage.getItem(key) ?? ""; } catch { return ""; }
  });
  const [items, setItems] = useState<Workspace[]>();
  const [failure, setFailure] = useState("");
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  const api = useMemo(() => workspaceApi(session.accessToken, reload), [session.accessToken, reload]);
  const revision = useRef(0);

  useEffect(() => {
    const current = ++revision.current;
    api.list().then(rows => {
      if (current !== revision.current) return;
      setItems(rows);
      setFailure("");
    }).catch(err => {
      if (current === revision.current) setFailure(errorMessage(err));
    });
    return () => { revision.current++; };
  }, [api, version]);

  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);

  const active = selectWorkspace(items ?? [], requestedId ?? preferred);
  useEffect(() => {
    if (!items) return;
    setPreferred(active?.id ?? "");
    try {
      if (active) localStorage.setItem(key, active.id);
      else localStorage.removeItem(key);
    } catch { /* The selection still works in memory. */ }
  }, [items, key, active]);

  function select(id: string) {
    setPreferred(id);
    window.location.hash = "/overview";
  }

  function save(workspace: Workspace, open: boolean) {
    // An older list response must not overwrite a successful edit.
    revision.current++;
    setItems(previous => [workspace, ...(previous ?? []).filter(item => item.id !== workspace.id)]);
    if (open) select(workspace.id);
    else if (workspace.archivedAt && active?.id === workspace.id) setPreferred("");
    reload();
  }

  return { api, items: items ?? [], active, select, save, reload, failure, loading: !items && !failure };
}

export type Workspaces = ReturnType<typeof useWorkspaces>;
