import { describe, expect, it } from "vitest";
import type { ModelConfiguration, ModelSlot } from "@/features/model-settings/api";
import { isActivatableDraft } from "@/features/model-settings/model/form";

function configuration(id: string): ModelConfiguration {
  return {
    configuration_id: id,
    configuration_number: 1,
    role: "text",
    api_type: "openai_chat_completions",
    base_url: "https://text.example/v1",
    model_name: "text-model",
    timeout_seconds: 120,
    text_options: { max_output_tokens: 2048 },
    image_options: null,
    api_key_set: true,
    binding_fingerprint: "text-binding",
    created_at: "2026-11-26T00:00:00Z",
  };
}

function slot(overrides: Partial<ModelSlot> = {}): ModelSlot {
  return {
    role: "text",
    revision: 2,
    draft: null,
    active: null,
    tests: [],
    ...overrides,
  };
}

describe("isActivatableDraft", () => {
  it("requires a draft that differs from the active configuration", () => {
    const active = configuration("text-active");
    expect(isActivatableDraft(slot())).toBe(false);
    expect(isActivatableDraft(slot({ active, draft: active }))).toBe(false);
  });

  it("requires every role check to pass for the exact draft", () => {
    const draft = configuration("text-draft");
    const tested = slot({
      draft,
      tests: [
        {
          test_id: "test_1",
          configuration_id: draft.configuration_id,
          role: "text",
          state: "passed",
          checks: [
            { name: "conversation", state: "passed" },
            { name: "tool_calling", state: "passed" },
          ],
          provider_calls: 2,
          preview_ids: [],
          error: null,
          binding_fingerprint: "text-binding",
          adapter_version: 1,
          max_provider_calls: 2,
          can_retry_preview: false,
          created_at: "2026-11-26T00:00:00Z",
        },
      ],
    });

    expect(isActivatableDraft(tested)).toBe(true);
    expect(
      isActivatableDraft({
        ...tested,
        tests: [
          {
            ...tested.tests[0],
            checks: [{ name: "conversation", state: "passed" }],
          },
        ],
      }),
    ).toBe(false);
  });
});
