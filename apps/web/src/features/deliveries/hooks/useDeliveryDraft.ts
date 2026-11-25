import { useCallback, useEffect, useRef, useState } from "react";
import { deliverySchema, type Artwork, type Delivery } from "../model/delivery";
import { publicationPlainText } from "../model/publication-text";
import { draftKey } from "../../../shared/storage/local";
import { useUndoHistory } from "../../../shared/hooks/useUndoHistory";
import type { Pending } from "../../../shared/api/index";

function normalizeDelivery(value: Delivery): Delivery {
  return {
    ...value,
    publication_format: "plain",
    publication_text:
      value.publication_format === "plain"
        ? value.publication_text
        : publicationPlainText(value.publication_text),
  };
}

function contentFingerprint(value: Delivery): string {
  return JSON.stringify([value.title, value.publication_text, value.artworks]);
}

function loadInitialDraft(key: string, delivery: Delivery): Delivery {
  try {
    const stored = localStorage.getItem(key);
    if (stored) {
      const cached = JSON.parse(stored);
      const value = deliverySchema.parse(cached.draft ?? cached);
      if (
        cached.dirty === true ||
        (!cached.draft && value.revision === delivery.revision)
      ) {
        return value;
      }
    }
  } catch {
    /* A corrupt draft must not replace the saved collection. */
  }
  return normalizeDelivery(delivery);
}

export function useDeliveryDraft(
  projectId: string,
  delivery: Delivery,
  execute: (operation: Pending) => Promise<boolean>,
  locked: boolean,
) {
  const key = draftKey(projectId, `delivery:${delivery.delivery_id}`);
  const history = useUndoHistory<Delivery>(() => loadInitialDraft(key, delivery), {
    limit: 50,
    coalesceMs: 450,
  });
  const draft = history.present;
  const latest = history.presentRef;

  const [saved, setSaved] = useState<Delivery>(() => normalizeDelivery(delivery));
  const savedRef = useRef(saved);
  savedRef.current = saved;

  const [warning, setWarning] = useState("");
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  const inFlight = useRef<Promise<boolean> | null>(null);
  const failedContent = useRef("");

  const dirty = contentFingerprint(draft) !== contentFingerprint(saved);
  const conflict = delivery.revision > draft.revision;

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({ draft, dirty }));
    } catch {
      setWarning("浏览器无法保存草稿，请保存作品集");
    }
  }, [key, draft, dirty]);

  const change = useCallback(
    (next: Delivery, coalesceKey?: string) => {
      setTouched(true);
      history.commit(next, coalesceKey);
    },
    [history],
  );

  const changeArtwork = useCallback(
    (next: Artwork, coalesceKey?: string) => {
      const current = latest.current;
      change(
        {
          ...current,
          artworks: current.artworks.map((item) =>
            item.artwork_id === next.artwork_id ? next : item,
          ),
        },
        coalesceKey,
      );
    },
    [change, latest],
  );

  const undo = useCallback(() => {
    setTouched(true);
    history.undo((previous, current) => ({ ...previous, revision: current.revision }));
  }, [history]);

  const redo = useCallback(() => {
    setTouched(true);
    history.redo((restored, current) => ({ ...restored, revision: current.revision }));
  }, [history]);

  const reloadSavedVersion = useCallback(() => {
    const current = normalizeDelivery(delivery);
    history.reset(current);
    savedRef.current = current;
    setSaved(current);
    setTouched(false);
    setWarning("");
  }, [delivery, history]);

  const save = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) return inFlight.current;
    const submitted = latest.current;
    const fingerprint = contentFingerprint(submitted);
    if (fingerprint === contentFingerprint(savedRef.current)) return true;

    history.breakCoalesce();
    setSaving(true);
    const operation = (async () => {
      try {
        const accepted = await execute({
          path: `/projects/${projectId}/deliveries/${delivery.delivery_id}`,
          body: {
            method: "PUT",
            command_id: crypto.randomUUID(),
            expected_revision: submitted.revision,
            title: submitted.title,
            publication_text: submitted.publication_text,
            publication_format: "plain",
            artworks: submitted.artworks,
          },
        });
        if (!accepted) {
          failedContent.current = fingerprint;
          setWarning("修改已保留，请重试保存作品集");
          return false;
        }
        const revision = submitted.revision + 1;
        savedRef.current = { ...submitted, revision };
        setSaved(savedRef.current);
        history.replace((current) => ({ ...current, revision }));
        failedContent.current = "";
        setWarning("");
        return true;
      } catch (failure) {
        failedContent.current = fingerprint;
        setWarning(String(failure));
        return false;
      } finally {
        inFlight.current = null;
        setSaving(false);
      }
    })();
    inFlight.current = operation;
    return operation;
  }, [delivery.delivery_id, execute, history, latest, projectId]);

  useEffect(() => {
    if (
      !dirty ||
      !touched ||
      locked ||
      saving ||
      conflict ||
      failedContent.current === contentFingerprint(draft)
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void save();
    }, 650);
    return () => clearTimeout(timer);
  }, [draft, dirty, touched, locked, saving, conflict, save]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (!(await save())) return false;
    if (contentFingerprint(latest.current) !== contentFingerprint(savedRef.current)) {
      return save();
    }
    return true;
  }, [latest, save]);

  const isArtworkModified = useCallback(
    (artwork: Artwork) => {
      const baseline = saved.artworks.find(
        (item) => item.artwork_id === artwork.artwork_id,
      );
      return !baseline || JSON.stringify(baseline) !== JSON.stringify(artwork);
    },
    [saved.artworks],
  );

  return {
    draft,
    saved,
    latest,
    dirty,
    touched,
    conflict,
    saving,
    warning,
    setWarning,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    change,
    changeArtwork,
    undo,
    redo,
    save,
    flush,
    reloadSavedVersion,
    isArtworkModified,
  };
}
