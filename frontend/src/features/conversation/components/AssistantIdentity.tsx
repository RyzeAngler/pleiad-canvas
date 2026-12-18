import { Lightbulb } from "@phosphor-icons/react";

export function AssistantAvatar({ hero = false }: { hero?: boolean }) {
  return (
    <span className={`ai-avatar${hero ? " ai-avatar-hero" : ""}`} aria-hidden="true">
      <Lightbulb size={hero ? 28 : 18} weight="regular" />
    </span>
  );
}

export function ThinkingDots() {
  return (
    <span className="thinking-dots" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}
