import { lazy, Suspense, useRef } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Sparkle, FolderSimple, GearSix, Plus } from "@phosphor-icons/react";
import { useProjectCatalog } from "../features/projects/hooks/useProjectCatalog";
import { ProjectTitleEditor } from "../features/projects/components/ProjectTitleEditor";
import { ProjectSwitcherDrawer } from "../features/projects/components/ProjectSwitcherDrawer";
import { ErrorBoundary } from "../shared/ui/ErrorBoundary";
import { ProjectWorkspace } from "../pages/ProjectPage";
import { Home } from "../pages/HomePage";

const ModelSettings = lazy(() => import("../features/model-settings/components/ModelSettings").then((module) => ({ default: module.ModelSettings })));

export function App() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const administration = location.pathname === "/admin/models";
  const projectDrawer = useRef<HTMLDialogElement>(null);
  const { projects, projectsLoaded, error, refreshProjects, renameProject } = useProjectCatalog();
  const project = projects.find((item) => item.project_id === projectId);
  function newCreation() {
    navigate("/", { state: { focusLaunchpad: crypto.randomUUID() } });
  }
  return <div className="app">
    <a className="skip" href="#workspace">跳到对话</a>
    <div className="shell">
      <header className="topbar">
        <div className="brand-group">
          <Link to="/" className="wordmark" aria-label="首页"><span className="brand-symbol" aria-hidden="true"><Sparkle size={20} weight="fill" /></span><span>Pleiad Canvas</span></Link>
          <span className="header-divider" />
          <button type="button" className="icon-button project-trigger" aria-label="项目" title="切换项目" onClick={() => projectDrawer.current?.showModal()}><FolderSimple size={21} weight="duotone" /></button>
        </div>
        {project ? <ProjectTitleEditor key={project.project_id} project={project} onRename={renameProject} /> : <span />}
        <div className="project-topbar-actions">
          {projectId && <button type="button" className="topbar-new-button" onClick={newCreation}><Plus size={14} />新创作</button>}
          <Link className="icon-button settings-trigger" to={administration ? location.pathname + location.search : `/admin/models?returnTo=${encodeURIComponent(location.pathname + location.search)}`} aria-label="模型设置" title="模型设置"><GearSix size={21} weight="duotone" /></Link>
        </div>
      </header>
      {error && <p className="error topbar-error" role="alert">{error}</p>}
      <ErrorBoundary>
        {administration ? <Suspense fallback={<main className="loading">正在读取模型设置…</main>}><ModelSettings /></Suspense> : projectId ?
          <ProjectWorkspace key={projectId} projectId={projectId} onProjectChange={refreshProjects} /> :
          <Home projects={projects} projectsLoaded={projectsLoaded} onProjectChange={refreshProjects} />}
      </ErrorBoundary>
    </div>
    <ProjectSwitcherDrawer dialogRef={projectDrawer} projects={projects} currentId={projectId} onNew={newCreation} />
  </div>;
}
