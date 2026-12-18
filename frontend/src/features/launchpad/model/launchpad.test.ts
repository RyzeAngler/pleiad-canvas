import { beforeEach, describe, expect, it } from "vitest";
import { countConfiguredSettings, cycleAssetRole, emptyLaunchpad, restoreLaunchpad, validateAssetBatch } from "@/features/launchpad/model/launchpad-draft";
import { LAUNCH_RECIPES } from "@/features/launchpad/model/recipes";

beforeEach(() => localStorage.clear());
describe("launchpad model", () => {
  it("declares four complete real recipes with all creative controls", () => {
    expect(LAUNCH_RECIPES).toHaveLength(4);
    expect(new Set(LAUNCH_RECIPES.map((recipe) => recipe.id)).size).toBe(4);
    for (const recipe of LAUNCH_RECIPES) {
      expect(recipe.prompt.length).toBeGreaterThan(40);
      expect(recipe.defaultPrompt.length).toBeGreaterThan(20);
      expect(recipe).toHaveProperty("channels");
      expect(recipe).toHaveProperty("aspectRatio");
      expect(recipe).toHaveProperty("textOverlay");
      expect(recipe.icon).toBeTruthy();
    }
    expect(LAUNCH_RECIPES[3].prompt).toContain("不生成图片");
    expect(LAUNCH_RECIPES[2].channels).toEqual(["ecommerce_main", "xiaohongshu"]);
  });
  it("cycles product style person without losing the role", () => {
    expect(cycleAssetRole("product")).toBe("style");
    expect(cycleAssetRole("style")).toBe("person");
    expect(cycleAssetRole("person")).toBe("product");
  });
  it.each(["image/png", "image/jpeg", "image/webp"])("accepts %s and the exact 25 MiB boundary", (type) => {
    const file = new File(["image"], "image", { type });
    Object.defineProperty(file, "size", { value: 25 * 1024 * 1024 });
    expect(validateAssetBatch([], [file], "product")).toBeNull();
  });
  it("rejects unsupported formats and oversized files atomically", () => {
    expect(validateAssetBatch([], [new File(["gif"], "a.gif", { type: "image/gif" })], "product")).toContain("PNG");
    const large = new File([], "large.png", { type: "image/png" });
    Object.defineProperty(large, "size", { value: 25 * 1024 * 1024 + 1 });
    expect(validateAssetBatch([], [large], "style")).toContain("25 MiB");
  });
  it.each([ ["product", 6], ["style", 4], ["person", 4] ] as const)("enforces %s capacity %s", (role, limit) => {
    const file = new File(["x"], "a.png", { type: "image/png" });
    expect(validateAssetBatch(Array.from({ length: limit - 1 }, () => ({ role })), [file], role)).toBeNull();
    expect(validateAssetBatch(Array.from({ length: limit }, () => ({ role })), [file], role)).toContain(String(limit));
    expect(validateAssetBatch([{ role: role === "style" ? "product" : "style" }], [], role)).toBeNull();
  });
  it("counts only configured values and migrates the old home text", () => {
    localStorage.setItem("canvas:home", JSON.stringify({ text: "旧需求", projectId: null }));
    const restored = restoreLaunchpad();
    expect(restored.state.text).toBe("旧需求");
    expect(restored.state.settings.default_channels).toEqual([]);
    const state = emptyLaunchpad();
    expect(countConfiguredSettings(state)).toBe(0);
    state.settings.default_prompt = "窗光";
    state.aspectRatio = "3:4";
    expect(countConfiguredSettings(state)).toBe(2);
  });
  it("recovers safely from malformed local data", () => {
    localStorage.setItem("canvas:home", "{bad");
    expect(restoreLaunchpad().state).toEqual(emptyLaunchpad());
    expect(restoreLaunchpad().warning).toContain("无法读取");
  });
});
