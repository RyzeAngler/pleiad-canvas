import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError, pendingSchema, read, write, type Pending, type Project } from "../../../shared/api/index";
import { loadLocal } from "../../../shared/storage/local";

export function useProjectCatalog() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const projectName = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const createPending = useRef<Pending | null>(null);

  function openCreateDialog() {
    dialog.current?.showModal();
    projectName.current?.focus();
  }

  async function refreshProjects() {
    try {
      let cursor: string | null = null;
      const all: Project[] = [];
      do {
        const page: { items: Project[]; next_cursor: string | null } =
          await read(
            `/projects${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
          );
        all.push(...page.items);
        cursor = page.next_cursor;
      } while (cursor);
      setProjects(all);
      setProjectsLoaded(true);
    } catch (failure) {
      setError(String(failure));
    }
  }
  useEffect(() => {
    void refreshProjects();
    try {
      const saved = loadLocal<Pending | null>(
        "canvas:create-project",
        null,
        pendingSchema.nullable(),
      );
      if (saved) {
        if (saved.path !== "/projects" || typeof saved.body.title !== "string")
          throw new Error("未决新建项目请求格式无效");
        createPending.current = saved;
        setTitle(saved.body.title);
        openCreateDialog();
      }
    } catch (failure) {
      setError(`无法恢复新建项目请求。${String(failure)}`);
    }
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError("");
    try {
      if (!createPending.current)
        createPending.current = {
          path: "/projects",
          body: { command_id: crypto.randomUUID(), title },
        };
      try {
        localStorage.setItem(
          "canvas:create-project",
          JSON.stringify(createPending.current),
        );
      } catch {
        setError("新建请求身份仅保留在当前页面，请保持页面打开以核验结果。");
      }
      const receipt = await write(createPending.current);
      const id = receipt.result.project_id;
      if (typeof id !== "string") throw new Error("项目回执缺少身份");
      createPending.current = null;
      try {
        localStorage.removeItem("canvas:create-project");
      } catch {
        setError("项目已创建，本地未决请求清理失败，请核对项目列表。");
      }
      await refreshProjects();
      dialog.current?.close();
      setTitle("");
      navigate(`/projects/${id}`);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status < 500) {
        createPending.current = null;
        try {
          localStorage.removeItem("canvas:create-project");
        } catch {
          setError("请求失败，本地未决身份未能清理。");
        }
      }
      setError(String(failure));
    } finally {
      setCreating(false);
    }
  }

  return { projects, projectsLoaded, error, setError, createPending, dialog, projectName, title, setTitle, creating, create, openCreateDialog, refreshProjects };
}
