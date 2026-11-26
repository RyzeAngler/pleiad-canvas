import { useId, type RefObject } from "react";
import { Link } from "react-router-dom";
import { Plus, X } from "@phosphor-icons/react";
import type { Project } from "../../../shared/api/index";
import { projectDate, sortProjects } from "../model/catalog";
import "./projects.css";

export function ProjectSwitcherDrawer({ dialogRef, projects, currentId, onNew }: {
  dialogRef: RefObject<HTMLDialogElement | null>; projects: Project[]; currentId?: string; onNew: () => void;
}) {
  const titleId = useId();
  return <dialog ref={dialogRef} className="project-drawer" closedby="any" aria-labelledby={titleId}
    onClick={(event) => { if (event.target === event.currentTarget) dialogRef.current?.close(); }}>
    <div className="drawer-heading"><h2 id={titleId}>项目</h2>
      <button type="button" className="icon-button" aria-label="关闭项目列表" onClick={() => dialogRef.current?.close()}><X size={20} /></button>
    </div>
    <div className="project-drawer-content">
      <button className="primary" type="button" onClick={() => { dialogRef.current?.close(); onNew(); }}><Plus size={17} />新创作</button>
      {sortProjects(projects).map((project) => <Link key={project.project_id} to={`/projects/${project.project_id}`}
        className={project.project_id === currentId ? "is-current" : undefined}
        aria-current={project.project_id === currentId ? "page" : undefined} onClick={() => dialogRef.current?.close()}>
        <span>{project.title}</span><small>{projectDate(project)}{project.archived_at ? " · 已归档" : ""}</small>
      </Link>)}
    </div>
  </dialog>;
}
