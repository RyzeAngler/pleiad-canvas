import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const allureResultsDir = path.join(repoRoot, "reports", "allure-results");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [
    ["list"],
    ["allure-playwright", { resultsDir: allureResultsDir }],
  ],
  use: {
    baseURL: "http://127.0.0.1:18765",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command:
      "rm -rf /tmp/pleiad-canvas-e2e && mkdir -p /tmp/pleiad-canvas-e2e && " +
      [
        "CANVAS_DATA_DIR=/tmp/pleiad-canvas-e2e",
        "CANVAS_AUTH_ENABLED=true",
        "CANVAS_CREDENTIAL_BACKEND=file",
        "CANVAS_ADMIN_USERNAME=admin",
        "CANVAS_ADMIN_PASSWORD=e2e-admin-pass",
        "CANVAS_GUEST_USERNAME=guest",
        "CANVAS_GUEST_PASSWORD=e2e-guest-pass",
        "CANVAS_GUEST_CREDITS=30",
        "CANVAS_SESSION_SECRET=e2e-session-secret-0123456789",
        "../backend/.venv/bin/uvicorn app.main:create_app --factory --host 127.0.0.1 --port 18765",
      ].join(" "),
    url: "http://127.0.0.1:18765/api/v1/health",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
