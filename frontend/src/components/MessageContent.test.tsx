import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MessageContent } from "@/components/MessageContent";

afterEach(cleanup);

it("renders model markdown without executing HTML, unsafe links or external image requests", () => {
  const { container } = render(<MessageContent text={'### 商品方案\n\n**红色杯子**\n\n|风格|背景|\n|---|---|\n|简洁|浅蓝|\n\n[危险](javascript:alert(1))\n\n![图](https://external.example/tracker.png)\n\n<script>alert(1)</script>'} />);
  expect(screen.getByRole("heading", { name: "商品方案" })).toBeTruthy();
  expect(container.querySelector("strong")?.textContent).toBe("红色杯子");
  expect(screen.getByRole("table")).toBeTruthy();
  expect(container.querySelector('a')?.getAttribute('href')).not.toContain("javascript:");
  expect(container.querySelector("script, img")).toBe(null);
});
