import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  FolderSimple,
  MagnifyingGlass,
  Paperclip,
  ImageSquare,
  PencilLine,
  Lightbulb,
  CheckCircle,
  X,
} from "@phosphor-icons/react";
import { z } from "zod";
import { AssistantAvatar } from "../features/conversation/components/AssistantIdentity";
import { ApiError, read, write, type Pending, type Project, type Snapshot } from "../shared/api/index";
import { contentUrl, uploadReference, uploadedReferenceId } from "../features/assets/api";
import { storeSetupDraft } from "../features/project-setup/hooks/useProjectSetup";
import {
  createSetupDraft, REFERENCE_LIMITS, saveSetupPath, setupCommand, type SetupDraft,
} from "../features/project-setup/model/setup";
import { draftKey, loadLocal } from "../shared/storage/local";
import { useDragDrop } from "../shared/hooks/useDragDrop";

const homeDraft = z.object({
  text: z.string().max(20000),
  projectId: z.string().nullable(),
});
const homeCreate = z.object({ command_id: z.string(), title: z.string() });

const shortcuts = [
  { label: "商品主图", desc: "主视觉与场景图", icon: ImageSquare, tone: "blue" },
  { label: "商品文案", desc: "详情页与种草正文", icon: PencilLine, tone: "violet" },
  { label: "上新方案", desc: "整套图文创意规划", icon: Lightbulb, tone: "amber" },
  { label: "卖点核对", desc: "结合实拍提炼卖点", icon: CheckCircle, tone: "green" },
] as const;
const shortcutLabels = new Set<string>(shortcuts.map((item) => item.label));

export function Home({
  projects,
  projectsLoaded,
  onProjectChange,
  onNewProject,
}: {
  projects: Project[];
  projectsLoaded: boolean;
  onProjectChange: () => Promise<void>;
  onNewProject: () => void;
}) {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [composing, setComposing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [covers, setCovers] = useState<Record<string, string>>({});
  const input = useRef<HTMLInputElement>(null);
  const storageAvailable = useRef(true);
  const pendingCreate = useRef<z.infer<typeof homeCreate> | null>(null);

  useEffect(() => {
    try {
      const saved = loadLocal(
        "canvas:home",
        { text: "", projectId: null },
        homeDraft,
      );
      setText(saved.text);
      setProjectId(saved.projectId);
      setComposing(!!saved.text || saved.projectId !== null);
      pendingCreate.current = loadLocal(
        "canvas:home-create",
        null,
        homeCreate.nullable(),
      );
      if (pendingCreate.current) setComposing(true);
    } catch {
      setError("草稿仅保留在当前页面，请复制文字。");
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (composing) document.querySelector<HTMLTextAreaElement>(".home textarea")?.focus();
  }, [composing]);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem("canvas:home", JSON.stringify({ text, projectId }));
    } catch {
      setError("草稿仅保留在当前页面，请复制文字。");
    }
  }, [text, projectId, ready]);

  useEffect(() => {
    const controller = new AbortController();
    const visible = projects
      .filter((project) => !project.archived_at)
      .slice(-12);
    void Promise.all(
      visible.map(async (project) => {
        try {
          const snapshot = await read<Snapshot>(
            `/projects/${project.project_id}/snapshot`,
            controller.signal,
          );
          const version = snapshot.asset_versions.find(
            (item) => item.role === "normalized_reference",
          );
          if (version && !controller.signal.aborted)
            setCovers((current) => ({
              ...current,
              [project.project_id]: version.asset_version_id,
            }));
        } catch {
          /* Missing covers degrade silently to placeholder cards without polluting global errors. */
        }
      }),
    );
    return () => controller.abort();
  }, [projects]);

  function addFiles(values: FileList | File[]) {
    if (busy || projectId !== null) return;
    const selected = Array.from(values);
    if (files.length + selected.length > REFERENCE_LIMITS.product) {
      setError(`最多上传 ${REFERENCE_LIMITS.product} 张商品原图`);
      return;
    }
    if (
      selected.some(
        (file) =>
          !["image/png", "image/jpeg", "image/webp"].includes(file.type),
      )
    ) {
      setError("请选择 PNG、JPEG 或 WebP 图片");
      return;
    }
    if (selected.some((file) => file.size > 25 * 1024 * 1024)) {
      setError("单张图片不能超过 25 MiB");
      return;
    }
    setError("");
    setFiles((current) => [...current, ...selected]);
  }

  function store(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      storageAvailable.current = false;
      setError("草稿仅保留在当前页面，请保持页面打开。");
    }
  }

  function remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      storageAvailable.current = false;
      setError("草稿仅保留在当前页面，请保持页面打开。");
    }
  }

  function handoff(
    target: string,
    attachments: string[] | null,
    pending: Pending | null,
    message = "",
    modelConfigurationRequired = false,
    setupDraft: SetupDraft | null = null,
  ) {
    remove("canvas:home");
    setText("");
    setProjectId(null);
    setFiles([]);
    navigate(`/projects/${target}`, {
      state: {
        ...(attachments === null
          ? {}
          : { composerTransfer: { text, attachments, pending } }),
        ...(storageAvailable.current
          ? {}
          : { storageWarning: "草稿仅保留在当前页面，请保持页面打开。" }),
        ...(message ? { notice: message } : {}),
        ...(setupDraft ? { setupDraft } : {}),
        modelConfigurationRequired,
      },
    });
  }

  async function start(event: FormEvent) {
    event.preventDefault();
    if (busy || (projectId === null && !text.trim() && !files.length)) return;
    setBusy(true);
    setError("");
    let target = projectId;
    const attachments: string[] = [];
    let pendingAction: Pending | null = null;
    let setupDraft: SetupDraft | null = null;
    const persistSetup = (draft: SetupDraft | null) => {
      setupDraft = draft;
      try {
        if (target) storeSetupDraft(target, draft);
      } catch {
        storageAvailable.current = false;
      }
    };
    try {
      if (target) {
        handoff(target, null, null);
        return;
      }
      if (!pendingCreate.current)
        pendingCreate.current = {
          command_id: crypto.randomUUID(),
          title: text.trim().slice(0, 40) || "未命名商品",
        };
      store("canvas:home-create", pendingCreate.current);
      const created = await write({
        path: "/projects",
        body: pendingCreate.current,
      });
      if (typeof created.result.project_id !== "string")
        throw new Error("项目回执缺少身份");
      target = created.result.project_id;
      setProjectId(target);
      store(draftKey(target, "composer"), { text, attachments });
      store("canvas:home", { text, projectId: target });
      remove("canvas:home-create");
      pendingCreate.current = null;
      for (const file of files) {
        const commandId = crypto.randomUUID();
        pendingAction = {
          path: `/projects/${target}/uploads`,
          body: { command_id: commandId, reference_kind: "product" },
          upload: true,
        };
        store(draftKey(target, "pending"), pendingAction);
        const receipt = await uploadReference(target, file, "product", commandId);
        attachments.push(uploadedReferenceId(receipt));
        const draft = createSetupDraft();
        persistSetup({ ...draft, values: { ...draft.values, product_reference_ids: [...attachments] } });
        store(draftKey(target, "composer"), { text, attachments });
        remove(draftKey(target, "pending"));
        pendingAction = null;
      }
      if (attachments.length) {
        const draft = createSetupDraft();
        draft.values = { ...draft.values, product_reference_ids: [...attachments] };
        const body = setupCommand(draft);
        persistSetup({ ...draft, pending: body });
        try {
          await write({ path: saveSetupPath(target), body });
          persistSetup(null);
        } catch (failure) {
          if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500)
            persistSetup(draft);
          throw failure;
        }
      }
      pendingAction = {
        path: `/projects/${target}/messages`,
        body: {
          command_id: crypto.randomUUID(),
          text,
          attachment_version_ids: attachments,
          target_execution_id: null,
        },
      };
      store(draftKey(target, "pending"), pendingAction);
      await write(pendingAction);
      pendingAction = null;
      remove(draftKey(target, "pending"));
      remove(draftKey(target, "composer"));
      await onProjectChange();
      handoff(target, null, null);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status < 500 && target) {
        pendingAction = null;
        remove(draftKey(target, "pending"));
      }
      const message =
        failure instanceof Error ? failure.message : String(failure);
      setError(message);
      if (target) {
        await onProjectChange();
        handoff(
          target,
          attachments,
          pendingAction,
          message,
          failure instanceof ApiError &&
            failure.code === "model_not_configured",
          setupDraft,
        );
      } else if (failure instanceof ApiError && failure.status < 500) {
        pendingCreate.current = null;
        remove("canvas:home-create");
      }
    } finally {
      setBusy(false);
    }
  }

  const { dragging, dragProps } = useDragDrop(busy || projectId !== null, addFiles);
  const visible = projects
    .filter(
      (project) =>
        !project.archived_at &&
        project.title.toLowerCase().includes(search.toLowerCase()),
    )
    .slice()
    .reverse();
  if (!ready || !projectsLoaded)
    return <main className="loading" id="workspace">正在读取项目…</main>;
  if (!projects.length && !composing)
    return (
      <main className="home welcome" id="workspace">
        <div className="welcome-content">
          <AssistantAvatar hero />
          <h1>让商品的好，<br />被看见。</h1>
          <div className="welcome-capabilities" aria-label="创作类型">
            {shortcuts.slice(0, 3).map(({ label, icon: Icon, tone }) => (
              <span key={label}>
                <span className={`feature-icon tone-${tone}`} aria-hidden="true"><Icon size={20} weight="duotone" /></span>
                {label}
              </span>
            ))}
          </div>
          <button className="primary welcome-start" onClick={() => setComposing(true)}>
            开始创作 <ArrowRight size={19} />
          </button>
          {error && <p role="alert" className="error">{error}</p>}
        </div>
      </main>
    );
  return (
    <main className="home" id="workspace">
      <div className="home-heading">
        <h1>创作商品图片与文案</h1>
        <p className="home-subheading">上传实拍参考图，一句话生成整套商品海报与发布文案</p>
      </div>
      <form
        className={`home-composer${dragging ? " is-dragging" : ""}`}
        onSubmit={(event) => void start(event)}
        {...dragProps}
      >
        {dragging && (
          <div className="drop-overlay" aria-hidden="true">
            松开鼠标上传商品参考图
          </div>
        )}
        <div className="home-input-row">
          <div className="home-files">
            {files.map((file, index) => (
              <FilePreview
                key={`${file.name}-${index}`}
                file={file}
                onRemove={() =>
                  setFiles((current) =>
                    current.filter((item, position) => position !== index),
                  )
                }
              />
            ))}
          </div>
          <textarea
            rows={1}
            aria-label="首页创作需求"
            maxLength={20000}
            placeholder="描述商品与创作需求，按 Enter 开始（Shift + Enter 换行）…"
            value={text}
            disabled={busy || projectId !== null}
            onChange={(event) => setText(event.target.value)}
            onPaste={(event) => {
              if (event.clipboardData.files.length)
                addFiles(event.clipboardData.files);
            }}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing &&
                event.nativeEvent.keyCode !== 229
              ) {
                event.preventDefault();
                if (!busy && (projectId !== null || text.trim() || files.length)) {
                  event.currentTarget.form?.requestSubmit();
                }
              }
            }}
          />
        </div>
        <div className="home-composer-actions">
          <button
            type="button"
            title="上传商品图（支持拖拽或粘贴）"
            disabled={busy || projectId !== null}
            onClick={() => input.current?.click()}
          >
            <Paperclip size={20} />
            上传商品图
          </button>
          <button
            className="primary"
            disabled={
              busy || (projectId === null && !text.trim() && !files.length)
            }
          >
            {busy ? "发送中" : projectId ? "继续项目" : "开始"}
            <ArrowRight size={20} />
          </button>
        </div>
        <input
          className="sr-only"
          ref={input}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          aria-label="首页选择商品图片"
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {projectId && (
        <Link className="home-resume" to={`/projects/${projectId}`}>
          继续未完成的项目
          <ArrowRight size={16} />
        </Link>
      )}
      <div className="task-shortcuts">
        {shortcuts.map(({ label, desc, icon: Icon, tone }) => (
          <button
            type="button"
            key={label}
            aria-label={label}
            disabled={busy || projectId !== null}
            onClick={() => {
              setText((current) => {
                const trimmed = current.trim();
                if (!trimmed || shortcutLabels.has(trimmed)) return label;
                if (trimmed.includes(label)) return current;
                return `${label}：${current}`;
              });
              document
                .querySelector<HTMLTextAreaElement>(".home textarea")
                ?.focus();
            }}
          >
            <span className={`feature-icon tone-${tone}`} aria-hidden="true"><Icon size={21} weight="duotone" /></span>
            <span className="shortcut-copy">
              <strong>{label}</strong>
              <small>{desc}</small>
            </span>
          </button>
        ))}
      </div>
      {projects.length > 0 && <section id="recent-projects" className="recent-projects">
        <div className="recent-projects-heading">
          <h2>最近项目</h2>
          {projects.length > 0 && (
            <label className="project-search">
              <MagnifyingGlass size={16} />
              <input
                aria-label="搜索项目"
                placeholder="搜索项目"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          )}
        </div>
        {visible.length ? (
          <div className="project-grid">
            {visible.map((project) => (
              <Link
                className="project-card"
                to={`/projects/${project.project_id}`}
                key={project.project_id}
              >
                {covers[project.project_id] ? (
                  <img
                    src={contentUrl(
                      project.project_id,
                      covers[project.project_id],
                    )}
                    alt={project.title}
                  />
                ) : (
                  <div className="project-cover-empty">
                    <FolderSimple size={35} weight="duotone" />
                  </div>
                )}
                <strong>{project.title}</strong>
                {project.created_at && (
                  <small>
                    {new Intl.DateTimeFormat("zh-CN", {
                      month: "short",
                      day: "numeric",
                    }).format(new Date(project.created_at))}
                  </small>
                )}
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty-projects">
            <FolderSimple size={30} />
            <p>{search ? "没有找到项目" : "还没有项目"}</p>
            {!search && <button onClick={onNewProject}>新建项目</button>}
          </div>
        )}
      </section>}
    </main>
  );
}

function FilePreview({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const value = URL.createObjectURL(file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);
  return (
    <div className="home-file">
      <img src={url} alt={file.name} />
      <button type="button" aria-label={`移除 ${file.name}`} onClick={onRemove}>
        <X size={14} />
      </button>
    </div>
  );
}
