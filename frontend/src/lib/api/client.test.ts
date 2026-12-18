import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { write } from "@/lib/api/commands";
import { writeModel } from "@/features/model-settings/api";
afterEach(() => vi.unstubAllGlobals());
it("reports project and model command failures through the same HTTP error contract", async () => {
  const fetchMock = vi.fn((path: string) => Promise.resolve(new Response(JSON.stringify(path.endsWith("/session")
    ? {csrf_token: "token"}
    : {error: {code: "revision_conflict", message: "内容已更新"}}), {status: path.endsWith("/session") ? 200 : 409})));
  vi.stubGlobal("fetch", fetchMock);
  const project = write({path: "/projects/project_a", body: {command_id: "one", method: "PATCH"}});
  await expect(project).rejects.toBeInstanceOf(ApiError);
  await expect(project).rejects.toMatchObject({status: 409, code: "revision_conflict", message: "内容已更新"});
  const model = writeModel("/admin/models/text/drafts", {command_id: "two"});
  await expect(model).rejects.toBeInstanceOf(ApiError);
  await expect(model).rejects.toMatchObject({status: 409, code: "revision_conflict", message: "内容已更新"});
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
    "/api/v1/session", "/api/v1/projects/project_a", "/api/v1/session", "/api/v1/admin/models/text/drafts",
  ]);
});

it("wraps non-JSON HTTP gateway failures in ApiError instead of throwing SyntaxError", async () => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(new Response("<html>502 Bad Gateway</html>", { status: 502 })),
  );
  vi.stubGlobal("fetch", fetchMock);
  const { read } = await import("./client");
  await expect(read("/projects")).rejects.toMatchObject({
    status: 502,
    code: "http_error",
  });
});
