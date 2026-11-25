import { useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { read, type TaskDetail } from "../../../shared/api/index";
import { ProjectStreamContext } from "../../../shared/stream/context";
import { parseTaskDetail } from "../../../shared/stream/contracts";
import { createProjectStore } from "../../../shared/stream/project-store";
import { useActivityTimeline } from "../../../shared/stream/useActivityTimeline";

export function useAgentTask(projectId: string, taskId: string) {
  const [loaded, setLoaded] = useState<TaskDetail | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const contextStore = useContext(ProjectStreamContext);
  const localStore = useMemo(() => createProjectStore(projectId), [projectId]);
  const store = contextStore?.projectId === projectId ? contextStore : localStore;
  const subscribe = useCallback((listener: () => void) => store.subscribeTarget({kind: "task", id: taskId}, listener), [store, taskId]);
  const getSnapshot = useCallback(() => store.getActivity({kind: "task", id: taskId}), [store, taskId]);
  const activity = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const timeline = useActivityTimeline(projectId, {kind: "task", id: taskId}, store);
  const pushed = activity.detail;
  const current = loaded?.task.task_id === taskId && loaded.task.project_id === projectId ? loaded : null;
  const detail = pushed && (!current || pushed.task.revision >= current.task.revision) ? pushed : current;
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    setLoaded(null);
    setError("");
    read<unknown>(`/projects/${projectId}/tasks/${taskId}`, controller.signal)
      .then((data) => {
        const next = parseTaskDetail(data);
        if (!live) return;
        if (next.task.task_id !== taskId || next.task.project_id !== projectId) throw new Error("任务记录无效，请重新读取");
        store.acceptTask(next.task);
        setLoaded(next);
      })
      .catch((failure) => { if (live) setError(failure instanceof Error ? failure.message : String(failure)); });
    return () => { live = false; controller.abort(); };
  }, [projectId, taskId, attempt, store]);
  return {
    detail, task: detail?.task ?? null, error, timeline,
    refresh: () => { setAttempt((value) => value + 1); timeline.retry(); },
  };
}
