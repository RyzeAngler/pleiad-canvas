import { createContext } from "react";
import type { ProjectStore } from "./project-store";

export const ProjectStreamContext = createContext<ProjectStore | null>(null);
