import { canRetryRead, createReadRecovery } from "@/lib/stream/recovery";
import { useEffect } from "react";
import { connectEvents } from "@/lib/stream/connection";
import { modelSnapshotSchema, type ModelSnapshot } from "@/features/model-settings/api";

export function useModelSettingsStream(
  sequence: number | null,
  apply: (snapshot: ModelSnapshot) => ModelSnapshot,
  reload: (signal?: AbortSignal) => Promise<ModelSnapshot>,
  onError: (message: string) => void,
) {
  useEffect(() => {
    if (sequence === null) return;
    let live = true;
    let recovering = false;
    let close: (() => void) | undefined;
    const controller = new AbortController();
    const recovery = createReadRecovery(() => { void recover(); });
    const report = (error: unknown) => { if (live) onError(error instanceof Error ? error.message : String(error)); };
    function open(cursor: number) {
      close = connectEvents(`/model-settings/events?after_sequence=${cursor}`, {
        "model-settings.changed": (data) => { if (live) apply(modelSnapshotSchema.parse(data)); },
      }, {
        onInvalid: report,
        onResync: () => { void recover(); },
      });
    }
    async function recover() {
      if (recovering || !live) return;
      recovering = true;
      close?.();
      close = undefined;
      try {
        const snapshot = await reload(controller.signal);
        if (live) {
          recovery.reset();
          onError("");
          open(snapshot.configuration_sequence);
        }
      } catch (error) {
        report(error);
        if (live && canRetryRead(error)) recovery.schedule();
      } finally { recovering = false; }
    }
    open(sequence);
    return () => { live = false; recovery.cancel(); controller.abort(); close?.(); };
  }, [sequence, apply, reload, onError]);
}
