import { beforeEach, describe, expect, it, vi } from "vitest";
import { write } from "@/lib/api";
import { uploadReference } from "@/lib/domain/assets";
import { createLaunchOperation, executeLaunch, operationSchema, persistOperation } from "@/features/launchpad/model/launch-operation";
import { emptyLaunchpad, type LaunchpadAsset } from "@/features/launchpad/model/launchpad-draft";

vi.mock("@/lib/api", async (original) => ({ ...await original<object>(), write: vi.fn() }));
vi.mock("@/lib/domain/assets", async (original) => ({ ...await original<object>(), uploadReference: vi.fn() }));
const writeMock = vi.mocked(write);
const uploadMock = vi.mocked(uploadReference);
const receipt = (result: Record<string, string>) => ({ command_id: "command", duplicate: false, event_sequence: 1, result });
const assets = (): LaunchpadAsset[] => ["product", "style", "person"].map((role) => ({
  id: role, role: role as LaunchpadAsset["role"], file: new File([role], `${role}.png`, { type: "image/png" }),
}));
beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks();
  writeMock.mockImplementation(async (pending) => receipt(pending.path === "/projects" ? { project_id: "target" } : {}));
  uploadMock.mockImplementation(async (_project, _file, role) => ({ ...receipt({}), result: { asset_version: { asset_version_id: `uploaded-${role}` } } }));
});
describe("launch operation", () => {
  it("uploads all three roles then saves classified setup before message with all attachments and turn overrides", async () => {
    const state = emptyLaunchpad(); state.text = "需求"; state.aspectRatio = "3:4";
    state.settings.default_channels = ["xiaohongshu"]; state.settings.default_person_mode = "model_with_face";
    const files = assets(); const operation = createLaunchOperation(state, files, true);
    const order: string[] = [];
    writeMock.mockImplementation(async (pending) => { order.push(pending.path); return receipt(pending.path === "/projects" ? { project_id: "target" } : {}); });
    uploadMock.mockImplementation(async (_target, _file, role) => {
      order.push(role); return { ...receipt({}), result: { asset_version: { asset_version_id: `uploaded-${role}` } } };
    });
    expect(await executeLaunch(operation, files, () => persistOperation(operation))).toBe("target");
    expect(order).toEqual(["/projects", "product", "style", "person", "/projects/target/setup", "/projects/target/messages"]);
    expect(uploadMock.mock.calls.map((call) => call[2])).toEqual(["product", "style", "person"]);
    const setup = writeMock.mock.calls[1][0].body;
    expect(setup).toMatchObject({ product_reference_ids: ["uploaded-product"], style_reference_ids: ["uploaded-style"], person_reference_ids: ["uploaded-person"], method: "PUT", expected_revision: 0 });
    expect(writeMock.mock.calls[2][0].body).toMatchObject({ attachment_version_ids: ["uploaded-product", "uploaded-style", "uploaded-person"],
      turn_overrides: { aspect_ratio: "3:4", person_mode: "model_with_face", channels: ["xiaohongshu"], text_overlay_preference: "auto" } });
    expect(operationSchema.parse(JSON.parse(localStorage.getItem("canvas:home-create")!)).target).toBe("target");
  });
  it("create-only persists setup but skips initial messages", async () => {
    const state = emptyLaunchpad(); state.settings.brand_constraints = "不虚构";
    await executeLaunch(createLaunchOperation(state, [], false), [], vi.fn());
    expect(writeMock.mock.calls.map(([pending]) => pending.path)).toEqual(["/projects", "/projects/target/setup"]);
  });
  it("text-only skips setup when there are no settings", async () => {
    const state = emptyLaunchpad(); state.text = "创作";
    await executeLaunch(createLaunchOperation(state, [], true), [], vi.fn());
    expect(writeMock.mock.calls.map(([pending]) => pending.path)).toEqual(["/projects", "/projects/target/messages"]);
  });
  it("does not send a message after failed setup and reuses target uploads and setup command", async () => {
    const files = assets(); const operation = createLaunchOperation(emptyLaunchpad(), files, true);
    writeMock.mockImplementationOnce(async () => receipt({ project_id: "target" })).mockRejectedValueOnce(new Error("network"));
    await expect(executeLaunch(operation, files, vi.fn())).rejects.toThrow("network");
    expect(writeMock.mock.calls.map(([pending]) => pending.path)).toEqual(["/projects", "/projects/target/setup"]);
    const command = operation.setup!.body.command_id;
    await executeLaunch(operation, files, vi.fn());
    expect(writeMock.mock.calls.filter(([pending]) => pending.path === "/projects")).toHaveLength(1);
    expect(uploadMock).toHaveBeenCalledTimes(3);
    expect(writeMock.mock.calls.filter(([pending]) => pending.path.endsWith("/setup")).map(([pending]) => pending.body.command_id)).toEqual([command, command]);
  });
  it("recovers an unknown creation response only with the same command", async () => {
    const operation = createLaunchOperation(emptyLaunchpad(), [], false);
    writeMock.mockRejectedValueOnce(new Error("lost response"));
    await expect(executeLaunch(operation, [], vi.fn())).rejects.toThrow("lost response");
    const restored = operationSchema.parse(JSON.parse(JSON.stringify(operation)));
    await executeLaunch(restored, [], vi.fn());
    expect(writeMock.mock.calls[0][0]).toEqual(writeMock.mock.calls[1][0]);
  });
  it("retries partial upload with the same command and never reuploads completed roles", async () => {
    const files = assets(); const operation = createLaunchOperation(emptyLaunchpad(), files, true);
    uploadMock.mockResolvedValueOnce({ ...receipt({}), result: { asset_version: { asset_version_id: "uploaded-product" } } }).mockRejectedValueOnce(new Error("upload lost"));
    await expect(executeLaunch(operation, files, vi.fn())).rejects.toThrow("upload lost");
    await executeLaunch(operation, files, vi.fn());
    expect(uploadMock.mock.calls.map((call) => call[2])).toEqual(["product", "style", "style", "person"]);
    expect(uploadMock.mock.calls[1][3]).toBe(uploadMock.mock.calls[2][3]);
    expect(writeMock.mock.calls.filter(([pending]) => pending.path === "/projects")).toHaveLength(1);
  });
  it("does not pretend File bytes survived refresh", async () => {
    const operation = createLaunchOperation(emptyLaunchpad(), assets(), true); operation.target = "target";
    const restored = operationSchema.parse(JSON.parse(JSON.stringify(operation)));
    await expect(executeLaunch(restored, [], vi.fn())).rejects.toThrow("重新选择尚未上传的文件");
    expect(writeMock).not.toHaveBeenCalled(); expect(uploadMock).not.toHaveBeenCalled();
  });
  it("retries message failure with an unchanged command payload and without recreating", async () => {
    const state = emptyLaunchpad(); state.text = "需求";
    const operation = createLaunchOperation(state, [], true);
    writeMock.mockResolvedValueOnce(receipt({ project_id: "target" })).mockRejectedValueOnce(new Error("message lost"));
    await expect(executeLaunch(operation, [], vi.fn())).rejects.toThrow("message lost");
    await executeLaunch(operation, [], vi.fn());
    expect(writeMock.mock.calls[1][0]).toEqual(writeMock.mock.calls[2][0]);
    expect(writeMock.mock.calls.filter(([pending]) => pending.path === "/projects")).toHaveLength(1);
  });
});
