import { z } from "zod";

export function draftKey(projectId: string, field: string): string {
  return `canvas:${projectId}:${field}`;
}

export function loadLocal<T>(key: string, initial: T, schema: z.ZodType<T>): T {
  const raw = localStorage.getItem(key);
  return raw === null ? initial : schema.parse(JSON.parse(raw));
}
