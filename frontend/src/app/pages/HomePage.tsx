import type { Project } from "@/lib/api";
import type { CreditSummary } from "@/lib/domain/auth";
import { Launchpad } from "@/features/launchpad/components/Launchpad";
import { RecentProjects } from "@/features/projects/components/RecentProjects";

export function Home({
  projects,
  projectsLoaded,
  onProjectChange,
  credits,
  onCreditsChanged,
}: {
  projects: Project[];
  projectsLoaded: boolean;
  onProjectChange: () => Promise<void>;
  credits?: CreditSummary;
  onCreditsChanged?: () => Promise<void>;
}) {
  return (
    <main id="workspace" className="launchpad-home">
      <Launchpad
        onProjectChange={onProjectChange}
        credits={credits}
        onCreditsChanged={onCreditsChanged}
      />
      <RecentProjects projects={projects} loaded={projectsLoaded} />
    </main>
  );
}
