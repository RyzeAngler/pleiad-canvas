import { useEffect, useRef, useState } from "react";
import { ApiError, read, write, type Pending, type Project } from "../../../shared/api/index";
import { sortProjects } from "../model/catalog";

export function useProjectCatalog(enabled = true) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [error, setError] = useState("");
  const renames = useRef(new Map<string, Pending>());

  async function refreshProjects() {
    if (!enabled) return;
    try {
      let cursor: string | null = null;
      const all: Project[] = [];
      do {
        const page: { items: Project[]; next_cursor: string | null } = await read(
          `/projects${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        );
        all.push(...page.items);
        cursor = page.next_cursor;
      } while (cursor);
      setProjects(sortProjects(all));
      setProjectsLoaded(true);
      setError("");
    } catch (failure) { setError(String(failure)); }
  }

  useEffect(() => {
    if (!enabled) {
      setProjects([]);
      setProjectsLoaded(false);
      setError("");
      return;
    }
    void refreshProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  async function renameProject(project: Project, nextTitle: string) {
    const title = nextTitle.trim();
    if (!title || title.length > 200) throw new Error("项目名需要 1–200 个字符");
    let pending = renames.current.get(project.project_id);
    if (pending && pending.body.title !== title)
      throw new Error("上次改名结果尚未确认，请先重试原名称");
    if (!pending) {
      pending = { path: `/projects/${project.project_id}`, body: {
        command_id: crypto.randomUUID(), expected_revision: project.revision,
        title, archived: Boolean(project.archived_at), method: "PATCH",
      } };
      renames.current.set(project.project_id, pending);
    }
    try {
      await write(pending);
      renames.current.delete(project.project_id);
      await refreshProjects();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409 && failure.code === "revision_conflict") {
        renames.current.delete(project.project_id);
        await refreshProjects();
        throw new Error("项目已被更新，已刷新最新名称，请确认后重试", { cause: failure });
      }
      if (failure instanceof ApiError && failure.status < 500) renames.current.delete(project.project_id);
      throw failure;
    }
  }
  return { projects, projectsLoaded, error, refreshProjects, renameProject };
}
