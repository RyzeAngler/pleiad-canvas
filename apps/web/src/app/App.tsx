import {
  lazy,
  Suspense,
  useRef,
} from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Sparkle, FolderSimple, GearSix, Plus, X } from "@phosphor-icons/react";
import { useProjectCatalog } from "../features/projects/hooks/useProjectCatalog";
import { ErrorBoundary } from "../shared/ui/ErrorBoundary";
import { ProjectWorkspace } from "../pages/ProjectPage";
import { Home } from "../pages/HomePage";
const ModelSettings = lazy(() =>
  import("../features/model-settings/components/ModelSettings").then((module) => ({
    default: module.ModelSettings,
  })),
);

export function App() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const administration = location.pathname === "/admin/models";
  const projectDrawer = useRef<HTMLDialogElement>(null);
  const { projects, projectsLoaded, error, setError, createPending, dialog, projectName, title, setTitle, creating, create, openCreateDialog, refreshProjects } = useProjectCatalog();

  return (
    <div className="app">
      <a className="skip" href="#workspace">
        跳到对话
      </a>
      <div className="shell">
        <header className="topbar">
          <div className="brand-group">
            <Link to="/" className="wordmark" aria-label="首页">
              <span className="brand-symbol" aria-hidden="true"><Sparkle size={20} weight="fill" /></span> <span>Pleiad Canvas</span>
            </Link>
            <span className="header-divider" />
            <button
              type="button"
              className="icon-button project-trigger"
              aria-label="项目"
              title="切换或新建项目"
              onClick={() => projectDrawer.current?.showModal()}
            >
              <FolderSimple size={21} weight="duotone" />
            </button>
          </div>
          {projectId ? (
            <select
              className="project-select"
              aria-label="当前项目"
              value={projectId}
              onChange={(e) => navigate(`/projects/${e.target.value}`)}
            >
              {projects.map((p) => (
                <option key={p.project_id} value={p.project_id}>
                  {p.title}
                  {p.archived_at ? " · 已归档" : ""}
                </option>
              ))}
            </select>
          ) : (
            <span />
          )}
          <Link
            className="icon-button settings-trigger"
            to={
              administration
                ? location.pathname + location.search
                : `/admin/models?returnTo=${encodeURIComponent(location.pathname + location.search)}`
            }
            aria-label="模型设置"
            title="模型设置"
          >
            <GearSix size={21} weight="duotone" />
          </Link>
        </header>
        {error && (
          <p className="error topbar-error" role="alert">
            {error}
          </p>
        )}
        <ErrorBoundary>
          {administration ? (
            <Suspense
              fallback={<main className="loading">正在读取模型设置…</main>}
            >
              <ModelSettings />
            </Suspense>
          ) : projectId ? (
            <ProjectWorkspace
              key={projectId}
              projectId={projectId}
              onProjectChange={refreshProjects}
            />
          ) : (
            <Home
              projects={projects}
              projectsLoaded={projectsLoaded}
              onProjectChange={refreshProjects}
              onNewProject={openCreateDialog}
            />
          )}
        </ErrorBoundary>
      </div>
      <dialog
        ref={projectDrawer}
        className="project-drawer"
        closedby="any"
        aria-labelledby="project-list-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) projectDrawer.current?.close();
        }}
      >
        <div className="drawer-heading">
          <h2 id="project-list-title">项目</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭项目列表"
            onClick={() => projectDrawer.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <div className="project-drawer-content">
          <button
            type="button"
            className="primary"
            onClick={() => {
              projectDrawer.current?.close();
              openCreateDialog();
            }}
          >
            <Plus size={17} />
            新建项目
          </button>
          {projects.map((project) => (
            <Link
              key={project.project_id}
              className={project.project_id === projectId ? "is-current" : undefined}
              aria-current={project.project_id === projectId ? "page" : undefined}
              to={`/projects/${project.project_id}`}
              onClick={() => projectDrawer.current?.close()}
            >
              <span>{project.title}</span>
              {project.archived_at && <small>已归档</small>}
            </Link>
          ))}
        </div>
      </dialog>
      <dialog
        ref={dialog}
        closedby="any"
        aria-labelledby="create-project-title"
        onCancel={() => setError("")}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            setError("");
            dialog.current?.close();
          }
        }}
      >
        <form onSubmit={create}>
          <div className="section-heading">
            <h2 id="create-project-title">新建商品项目</h2>
            <button
              type="button"
              className="icon-button"
              aria-label="关闭"
              onClick={() => dialog.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          <label>
            项目名称
            <input
              ref={projectName}
              required
              maxLength={200}
              value={title}
              disabled={creating || createPending.current !== null}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如，随行杯上新"
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="primary" disabled={creating || !title.trim()}>
            {creating
              ? "正在创建"
              : createPending.current
                ? "核验并重试原请求"
                : "创建项目"}
          </button>
        </form>
      </dialog>
    </div>
  );
}
