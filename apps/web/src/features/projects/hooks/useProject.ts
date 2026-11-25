import { canRetryRead, createReadRecovery } from "../../../shared/stream/recovery";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { read, type Snapshot } from "../../../shared/api/index";
import { connectEvents } from "../../../shared/stream/connection";
import { parseProjectEvent } from "../../../shared/stream/contracts";
import { createProjectStore } from "../../../shared/stream/project-store";
import { applyProductChange } from "../model/apply-change";

export function useProject(projectId: string) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [connection, setConnection] = useState("正在读取项目");
  const [error, setError] = useState("");
  const generation = useRef(0);
  const refresh = useRef<() => Promise<void>>(async () => {});
  const stream = useMemo(() => createProjectStore(projectId), [projectId]);

  useEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    let close: (() => void) | undefined;
    let watermark = -1;
    let stopped = false;
    let refreshing = false;
    let requested = false;
    const recovery = createReadRecovery(() => { void load(); });
    setSnapshot(null);
    setError("");
    setConnection("正在读取项目");
    function receive(data: unknown) {
      if (stopped) return;
      const value = parseProjectEvent(data);
      if (value.project_id !== projectId) throw new Error("项目事件归属无效");
      if (value.source === "product") {
        if (value.sequence <= watermark) return;
        watermark = value.sequence;
        setSnapshot((previous) => previous ? applyProductChange(previous, value) : previous);
      }
      stream.dispatch(value);
    }
    async function load() {
      if (stopped) return;
      requested = true;
      if (refreshing) return;
      refreshing = true;
      try {
        while (requested && !stopped) {
          requested = false;
          const next = await read<Snapshot>(`/projects/${projectId}/snapshot`, controller.signal);
          if (stopped || current !== generation.current) return;
          if (next.project.project_id !== projectId || !Number.isSafeInteger(next.event_sequence)) throw new Error("项目快照无效，请重新读取。");
          if (next.event_sequence >= watermark) {
            watermark = next.event_sequence;
            stream.reconcile(next);
            setSnapshot(next);
            setError("");
          }
          recovery.reset();
          if (!close) {
            close = connectEvents(`/projects/${projectId}/events?after_sequence=${watermark}`, {
              "run.event": receive,
              "product.changed": receive,
              "task.detail": receive,
            }, {
              onOpen: () => { setConnection("已连接"); setError(""); },
              onError: () => setConnection("连接中断，正在重连"),
              onInvalid: (failure) => setError(failure instanceof Error ? failure.message : String(failure)),
              onResync: () => {
                close?.(); close = undefined;
                setConnection("正在重新核验");
                void load();
              },
            });
          }
        }
      } catch (failure) {
        if (!stopped) {
          setError(failure instanceof Error ? failure.message : String(failure));
          if (!close && canRetryRead(failure)) {
            setConnection("连接中断，正在重连");
            recovery.schedule();
          }
        }
      } finally { refreshing = false; }
    }
    refresh.current = load;
    void load();
    return () => { stopped = true; recovery.cancel(); controller.abort(); close?.(); };
  }, [projectId, stream]);

  const reload = useCallback(() => refresh.current(), []);
  return { snapshot, connection, error, reload, stream };
}
