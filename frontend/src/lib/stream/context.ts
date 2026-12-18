import { createContext } from "react";
import type { ProjectStore } from "@/lib/stream/project-store";

export const ProjectStreamContext = createContext<ProjectStore | null>(null);
