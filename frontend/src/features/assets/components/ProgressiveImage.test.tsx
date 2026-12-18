import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ProgressiveImage } from "@/features/assets/components/ProgressiveImage";

afterEach(cleanup);

it("transitions from loading to loaded and resets when the source changes", () => {
  const view = render(<ProgressiveImage src="/first.png" alt="预览图" />);
  const first = screen.getByAltText("预览图");
  expect(first.getAttribute("data-image-state")).toBe("loading");
  expect(screen.getByText("正在加载图片")).toBeTruthy();

  fireEvent.load(first);
  expect(first.getAttribute("data-image-state")).toBe("loaded");
  expect(screen.queryByText("正在加载图片")).toBeNull();

  view.rerender(<ProgressiveImage src="/second.png" alt="预览图" />);
  const second = screen.getByAltText("预览图");
  expect(second.getAttribute("data-image-state")).toBe("loading");
  fireEvent.error(second);
  expect(second.getAttribute("data-image-state")).toBe("error");
  expect(screen.getByRole("alert")).toHaveProperty(
    "textContent",
    "图片加载失败",
  );
});
