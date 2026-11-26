import type { Project } from "../shared/api/index";
import { Launchpad } from "../features/launchpad/components/Launchpad";
import { RecentProjects } from "../features/projects/components/RecentProjects";

export function Home({ projects, projectsLoaded, onProjectChange }: {
  projects: Project[]; projectsLoaded: boolean; onProjectChange: () => Promise<void>;
}) {
  return <main id="workspace" className="launchpad-home">
    <Launchpad onProjectChange={onProjectChange} />
    <RecentProjects projects={projects} loaded={projectsLoaded} />
  </main>;
}
