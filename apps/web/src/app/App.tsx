import { lazy, Suspense, useRef } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { FolderSimple, GearSix, Plus } from "@phosphor-icons/react";
import { BrandMark } from "../shared/ui/BrandMark";
import { useSession } from "../features/auth/useSession";
import { AccountMenu } from "../features/auth/components/AccountMenu";
import { LandingPage } from "../features/landing/components/LandingPage";
import { modelReturnPath } from "../features/model-settings/api";
import { useProjectCatalog } from "../features/projects/hooks/useProjectCatalog";
import { ProjectTitleEditor } from "../features/projects/components/ProjectTitleEditor";
import { ProjectSwitcherDrawer } from "../features/projects/components/ProjectSwitcherDrawer";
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
  const session = useSession();
  const administration = location.pathname === "/admin/models";
  const introRoute = location.pathname === "/intro";
  const projectDrawer = useRef<HTMLDialogElement>(null);

  const canAccessWorkspace = !session.loading && (!session.authEnabled || session.authenticated);
  const { projects, projectsLoaded, error, refreshProjects, renameProject } =
    useProjectCatalog(canAccessWorkspace && !introRoute);

  const permissions = session.user?.permissions;
  const canViewModels = permissions?.can_view_models ?? true;
  const canManageModels = permissions?.can_manage_models ?? true;
  const credits = session.user?.credits;

  async function refreshWorkspace() {
    try {
      await refreshProjects();
    } finally {
      await session.refreshCredits();
    }
  }

  async function handleLogin(username: string, password: string) {
    const user = await session.login(username, password);
    if (introRoute) {
      navigate("/", { replace: true });
    }
    return user;
  }

  async function handleLogout() {
    navigate("/", { replace: true });
    await session.logout();
  }

  function newCreation() {
    navigate("/", { state: { focusLaunchpad: crypto.randomUUID() } });
  }

  if (session.loading) {
    return (
      <div className="app">
        <main className="loading" id="workspace">
          正在载入 Pleiad Canvas…
        </main>
      </div>
    );
  }

  if (introRoute || (session.authEnabled && !session.authenticated)) {
    const requestedProtectedRoute = !introRoute && location.pathname !== "/";
    return (
      <LandingPage
        authenticated={session.authenticated}
        user={session.user}
        initialLoginOpen={requestedProtectedRoute && !session.authenticated}
        loginNotice={
          requestedProtectedRoute && !session.authenticated
            ? "请登录对应权限账号后继续访问工作台。"
            : session.error || undefined
        }
        onLogin={handleLogin}
        onEnterWorkspace={() => navigate("/")}
      />
    );
  }

  const project = projects.find((item) => item.project_id === projectId);

  return (
    <div className="app">
      <a className="skip" href="#workspace">
        跳到对话
      </a>
      <div className="shell">
        <header className="topbar">
          <div className="brand-group">
            <Link to="/" className="wordmark" aria-label="首页">
              <span className="brand-symbol" aria-hidden="true">
                <BrandMark size={32} />
              </span>
              <span>Pleiad Canvas</span>
            </Link>
            <span className="header-divider" />
            <button
              type="button"
              className="icon-button project-trigger"
              aria-label="项目"
              title="切换项目"
              onClick={() => projectDrawer.current?.showModal()}
            >
              <FolderSimple size={21} weight="duotone" />
            </button>
          </div>
          {project ? (
            <ProjectTitleEditor
              key={project.project_id}
              project={project}
              onRename={renameProject}
            />
          ) : (
            <span />
          )}
          <div className="project-topbar-actions">
            {projectId && (
              <button type="button" className="topbar-new-button" onClick={newCreation}>
                <Plus size={14} />
                新创作
              </button>
            )}
            {canViewModels && (
              <Link
                className={`icon-button settings-trigger${administration ? " is-active" : ""}`}
                to={
                  administration
                    ? modelReturnPath(new URLSearchParams(location.search).get("returnTo"))
                    : `/admin/models?returnTo=${encodeURIComponent(location.pathname + location.search)}`
                }
                aria-label="模型设置"
                aria-current={administration ? "page" : undefined}
                title={administration ? "关闭模型设置" : "模型设置"}
              >
                <GearSix size={21} weight="duotone" />
              </Link>
            )}
            {session.authEnabled && session.user && (
              <>
                {credits && !credits.unlimited && credits.total !== null && credits.remaining !== null && (
                  <span
                    className={`topbar-credit-pill ${
                      credits.remaining < credits.cost_turn
                        ? "is-rose"
                        : credits.remaining <= credits.cost_image
                          ? "is-amber"
                          : "is-violet"
                    }`}
                  >
                    剩余 {credits.remaining} / {credits.total} 积分
                  </span>
                )}
                <AccountMenu
                  user={session.user}
                  onOpenLanding={() => navigate("/intro")}
                  onRefreshCredits={session.refreshCredits}
                  onLogout={handleLogout}
                />
              </>
            )}
          </div>
        </header>
        {error && (
          <p className="error topbar-error" role="alert">
            {error}
          </p>
        )}
        <ErrorBoundary>
          {administration ? (
            <Suspense fallback={<main className="loading">正在读取模型设置…</main>}>
              <ModelSettings readOnly={!canManageModels} />
            </Suspense>
          ) : projectId ? (
            <ProjectWorkspace
              key={projectId}
              projectId={projectId}
              onProjectChange={refreshWorkspace}
              credits={credits}
              onCreditsChanged={session.refreshCredits}
            />
          ) : (
            <Home
              projects={projects}
              projectsLoaded={projectsLoaded}
              onProjectChange={refreshWorkspace}
              credits={credits}
              onCreditsChanged={session.refreshCredits}
            />
          )}
        </ErrorBoundary>
      </div>
      <ProjectSwitcherDrawer
        dialogRef={projectDrawer}
        projects={projects}
        currentId={projectId}
        onNew={newCreation}
      />
    </div>
  );
}
