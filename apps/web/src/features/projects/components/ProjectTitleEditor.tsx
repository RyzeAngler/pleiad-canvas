import { useEffect, useRef, useState } from "react";
import { PencilSimple } from "@phosphor-icons/react";
import type { Project } from "../../../shared/api/index";
import "./projects.css";

export function ProjectTitleEditor({
  project,
  onRename,
}: {
  project: Project;
  onRename: (project: Project, title: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(project.title);
  const [status, setStatus] = useState("");
  const [statusTone, setStatusTone] = useState<"saved" | "error" | "saving" | "">("");
  const saving = useRef(false);
  const cancelled = useRef(false);
  const composing = useRef(false);
  const fadeTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!editing) setTitle(project.title);
  }, [project.title, editing]);

  useEffect(() => {
    return () => {
      if (fadeTimer.current !== null) window.clearTimeout(fadeTimer.current);
    };
  }, []);

  async function submit() {
    if (saving.current || cancelled.current || composing.current) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setStatus("项目名不能为空");
      setStatusTone("error");
      return;
    }
    if (trimmed === project.title) {
      setEditing(false);
      setStatus("");
      setStatusTone("");
      return;
    }
    saving.current = true;
    setStatus("正在保存…");
    setStatusTone("saving");
    try {
      await onRename(project, trimmed);
      setEditing(false);
      setStatus("已保存");
      setStatusTone("saved");
      if (fadeTimer.current !== null) window.clearTimeout(fadeTimer.current);
      fadeTimer.current = window.setTimeout(() => {
        setStatus("");
        setStatusTone("");
      }, 1800);
    } catch (failure) {
      setStatus(failure instanceof Error ? failure.message : "保存失败，请重试");
      setStatusTone("error");
    } finally {
      saving.current = false;
    }
  }

  return (
    <div className="project-title-editor">
      {editing ? (
        <input
          autoFocus
          aria-label="项目名称"
          maxLength={200}
          value={title}
          disabled={statusTone === "saving"}
          onChange={(event) => setTitle(event.target.value)}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onBlur={() => {
            void submit();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return;
            if (event.key === "Escape") {
              cancelled.current = true;
              setTitle(project.title);
              setEditing(false);
              setStatus("");
              setStatusTone("");
            }
            if (event.key === "Enter") {
              event.preventDefault();
              void submit();
            }
          }}
        />
      ) : (
        <button
          className="project-title-button"
          type="button"
          title="点击就地重命名项目"
          aria-label={`重命名项目：${project.title}`}
          onClick={() => {
            cancelled.current = false;
            setTitle(project.title);
            setStatus("");
            setStatusTone("");
            setEditing(true);
          }}
        >
          <span>{project.title}</span>
          <PencilSimple size={14} className="project-title-pencil" aria-hidden="true" />
        </button>
      )}
      {status && (
        <span
          role="status"
          className={`project-title-status${statusTone ? ` is-${statusTone}` : ""}`}
        >
          {status}
        </span>
      )}
    </div>
  );
}
