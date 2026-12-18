import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { read } from "@/lib/api/client";
import { ProjectStreamContext } from "@/lib/stream/context";
import { parseRunEventPage } from "@/lib/stream/contracts";
import { createProjectStore, type ProjectStore } from "@/lib/stream/project-store";
import { canRetryRead, createReadRecovery } from "@/lib/stream/recovery";
import type { ActivityTarget } from "@/lib/stream/timeline";

/** One resource subscription; historical pages merge with the already-open project SSE. */
export function useActivityTimeline(projectId: string, target: ActivityTarget, suppliedStore?: ProjectStore) {
  const contextStore = useContext(ProjectStreamContext);
  const localStore = useMemo(() => createProjectStore(projectId), [projectId]);
  const store = suppliedStore ?? (contextStore?.projectId === projectId ? contextStore : localStore);
  const { kind, id } = target;
  const subscribe = useCallback((listener: () => void) => store.subscribeTarget({kind, id}, listener), [store, kind, id]);
  const getSnapshot = useCallback(() => store.getActivity({kind, id}), [store, kind, id]);
  const activity = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [state, setState] = useState({ loading: true, hasMore: false, error: "" });
  const load = useRef<() => void>(() => {});
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let cursor: string | null = null;
    let loading = false;
    let requested = false;
    const recovery = createReadRecovery(() => { void fetchHistory(); });
    const resource = kind === "task" ? "tasks" : "executions";
    setState({ loading: true, hasMore: false, error: "" });
    async function fetchHistory() {
      if (!active) return;
      requested = true;
      if (loading) return;
      loading = true;
      setState((previous) => ({ ...previous, loading: true, error: "" }));
      try {
        do {
          requested = false;
          let more: boolean;
          do {
            const query = new URLSearchParams({ limit: "200" });
            if (cursor !== null) query.set("after_cursor", cursor);
            const page = parseRunEventPage(await read<unknown>(
              `/projects/${encodeURIComponent(projectId)}/${resource}/${encodeURIComponent(id)}/events/history?${query}`,
              controller.signal,
            ));
            if (!active) return;
            if (page.events.some((event) => event.project_id !== projectId || (kind === "task"
              ? event.task_id !== id : event.execution_id !== id || event.task_id !== null))) throw new Error("执行历史归属无效");
            if (page.has_more && page.next_cursor === cursor) throw new Error("执行历史游标未推进");
            store.ingestHistory({kind, id}, page.events);
            cursor = page.next_cursor;
            more = page.has_more;
            setState({ loading: true, hasMore: more, error: "" });
          } while (more && active);
        } while (requested && active);
        recovery.reset();
      } catch (failure) {
        if (active) {
          setState((previous) => ({ ...previous, error: failure instanceof Error ? failure.message : String(failure) }));
          if (canRetryRead(failure)) recovery.schedule();
        }
      } finally {
        loading = false;
        if (active) setState((previous) => ({ ...previous, loading: false }));
      }
    }
    load.current = () => { recovery.reset(); void fetchHistory(); };
    const unsubscribeRecovery = store.subscribeRecovery(() => { void fetchHistory(); });
    void fetchHistory();
    return () => { active = false; recovery.cancel(); controller.abort(); unsubscribeRecovery(); };
  }, [projectId, kind, id, store]);
  const loadMore = useCallback(() => load.current(), []);
  return { runs: activity.runs, ...state, loadMore, retry: loadMore };
}
