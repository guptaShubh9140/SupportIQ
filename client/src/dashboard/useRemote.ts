import { useEffect, useState, type DependencyList } from "react";
import { errorMessage } from "../workspaces/api";

// Each request belongs to one workspace and query. Ignore responses after a filter or workspace change.
export function useRemote<T>(load: () => Promise<T>, dependencies: DependencyList, delay = 0, revision = 0) {
  const [result, setResult] = useState<{ data?: T; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  // Keep the current page visible during background updates of the same query.
  useEffect(() => setResult({}), [...dependencies, attempt]);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const data = await load();
        if (active) setResult({ data });
      } catch (error) {
        if (active) setResult({ error: errorMessage(error) });
      }
    }, delay);
    return () => { active = false; window.clearTimeout(timer); };
  }, [...dependencies, attempt, revision]);
  return { ...result, retry: () => setAttempt(n => n + 1) };
}
