# TESTING_GUIDELINES.md — Full-Stack Automated Testing & Metrics Gate

> **For Coding Agents**: This specification is mandatory for all feature work, API/schema changes, refactors, and bug fixes. Follow every rule, directory path, metric threshold, and reporting gate strictly.

---

## 1. Core Principles & Hard Prohibitions

The goal of this test suite is **not** vanity unit-test coverage—it is to **verify end-to-end full-stack integration correctness, catch database/API performance regressions early, and produce both executive summaries and drill-down diagnostics**.

1. **Never Mock the Database Layer**: Integration tests must run against a real database—never mock `Database`, `Engine`, `Connection`, or repositories. Default runs use per-test isolated temporary SQLite databases; PostgreSQL coverage runs against real containers via `Testcontainers`.
2. **Isolate Only External Network Boundaries**: Mock/intercept only uncontrollable third-party HTTP services (LLM chat/image APIs, provider capability probes) at the `backend/src/app/integrations/` boundary using `respx` paired with deterministic snapshots in `backend/tests/fixtures/`. Always set `CANVAS_CREDENTIAL_BACKEND=file` with an isolated data directory so automated runs never touch macOS Keychain.
3. **No Hand-Written Mega Payload Dicts**: Generate domain models and request payloads via `Polyfactory` (`CanvasModelFactory` subclasses in `backend/tests/factories/`), seeded deterministically via `seed_all(42)` in `backend/tests/conftest.py` for CI reproducibility.
4. **Enforce SQL Count & Latency Assertions**: Every core read/list/aggregate integration test must run through `InstrumentedEngine` to capture executed SQL statements and timings, asserting query ceilings to block N+1 regressions.
5. **Strict Contract Synchronization**: Any backend route, status code, Pydantic schema, or event change must be followed by `bash scripts/gen-client.sh`, `npm run contracts:check`, and `npm run typecheck`.
6. **Attach Drill-Down Artifacts to Allure**: Every HTTP request executed via `ApiClient`—pass or fail—must automatically attach `request_payload.json`, `response_body.json`, and `executed_sql.txt` to `reports/allure-results/`, merged with Playwright E2E results into `reports/allure-html/`.

---

## 2. Mandatory Tooling & Directory Layout

### 2.1 Tooling Stack

* **Backend Integration & Factories**: `pytest`, `pytest-asyncio`, `httpx` (`ASGITransport`), `polyfactory`, `testcontainers` (`postgres`), `respx`, `allure-pytest`
* **Backend Static Gates**: `ruff`, `pyright`
* **API & Event Contracts**: `contracts/openapi.json`, `contracts/events.schema.json`, `openapi-typescript`, `scripts/gen-client.sh`, `frontend/scripts/generate-contracts.mjs`
* **Frontend Unit & E2E**: `vitest`, `@testing-library/react`, `@playwright/test`, `allure-playwright`, `eslint`
* **Load & Performance Testing**: `k6` (with built-in Web Dashboard HTML export to `reports/k6-report.html`)
* **Unified Reporting**: `frontend/node_modules/.bin/allure` (pure-Node Allure 3 CLI compiling unified `reports/allure-html/`)

### 2.2 Standard Directory Structure

Place all new tests, factories, fixtures, and perf scripts in their canonical locations:

```text
pleiad-canvas/
├── backend/
│   └── tests/
│       ├── conftest.py                  # Real DB isolation, InstrumentedEngine, ApiClient, Allure hooks
│       ├── factories/                   # Polyfactory factories split by domain (seed_all(42))
│       ├── fixtures/                    # Golden binary fixtures & external HTTP snapshots
│       ├── integration/                 # Core API + real DB integration tests (primary layer)
│       ├── unit/                        # Pure algorithmic / domain-rule unit tests (zero DB/network I/O)
│       └── evals/                       # Prompt & multi-agent eval scripts (decoupled from pytest CI)
├── contracts/
│   ├── openapi.json                     # Authoritative HTTP OpenAPI schema exported from FastAPI
│   └── events.schema.json               # Authoritative SSE event schema
├── frontend/
│   ├── src/
│   │   ├── client/                      # Auto-generated TS types & JSON schemas (never hand-edit)
│   │   └── **/*.test.ts(x)              # Vitest component, hook, and state-logic unit tests
│   └── e2e/                             # Playwright end-to-end tests (3–5 core user flows only)
├── perf/
│   ├── seed_perf_data.py                # High-volume skewed dataset seeder (5% hot / 50% records)
│   └── load_test.js                     # k6 load profile & hard pass/fail thresholds
└── reports/                             # Gitignored report outputs
    ├── allure-results/                  # Shared raw results written by pytest & Playwright
    ├── allure-html/                     # Generated static Allure overview + per-test drill-down
    └── k6-report.html                   # Exported k6 Web Dashboard HTML report
```

---

## 3. Tiered Implementation Rules

### 3.1 Backend Integration Tests & Factories (`backend/tests/`)

1. **Real Database & Environment Isolation**
   * Isolate each test in its own temporary SQLite file and `ContentStore` under `tmp_path`, paired with `CANVAS_CREDENTIAL_BACKEND=file`.
   * Keep PostgreSQL parity verified in `backend/tests/integration/test_postgres_integration.py` via `Testcontainers` (explicitly skipped when Docker daemon is unavailable locally).
   * Drive the real FastAPI ASGI stack via `httpx.AsyncClient(transport=ASGITransport(app=app))` wrapped by `ApiClient` in `conftest.py`, exercising real middleware, Origin/CSRF validation, RBAC auth, and typed exception mapping.

2. **Polyfactory Payloads & Mandatory Failure-Branch Coverage**
   * Create `CanvasModelFactory` subclasses in `backend/tests/factories/` for domain models and request schemas; reset seeds via `seed_all(42)` in `conftest.py`.
   * Beyond the happy path, every endpoint family must test: **empty/missing states, invalid types or boundary values (`422`), missing auth/CSRF or insufficient role (`401` / `403`), missing resources (`404`), and CAS optimistic-locking conflicts (`409`)** on revisioned writes.

3. **SQL Counting & Allure Attachments (Mandatory)**
   * `InstrumentedEngine` / `InstrumentedConnection` intercepts real `execute` / `insert_identity` calls to record `SQLRecord` entries (statement, parameters, duration, read/write flag).
   * Assert SQL query upper bounds on core endpoints (default ceilings: **detail endpoints `<= 3` SQL, paginated lists `<= 5` SQL, aggregate/summary endpoints `O(1)` constant SQL**).
   * `ApiClient` attaches three files per request to Allure regardless of outcome:
     * `request_payload.json` (method, URL, sanitized headers, payload)
     * `response_body.json` (HTTP status and response payload)
     * `executed_sql.txt` (total query count, aggregate DB time, and statement-by-statement breakdown)

### 3.2 Backend Pure Unit Tests & Agent Evals (`unit/` & `evals/`)

* `backend/tests/unit/`: Restricted to pure domain calculations, text/Markdown AST projections, and validation rules with zero DB or network dependencies.
* `backend/tests/evals/`: Live prompt and multi-agent evaluations run separately from standard `pytest` so CI remains deterministic and free of paid-API dependencies.

### 3.3 Contract Sync & Frontend Unit Tests (`contracts/` & `frontend/src/`)

After any backend route, response schema, or event schema change:

1. Run `bash scripts/gen-client.sh` to export `contracts/openapi.json` and `contracts/events.schema.json` directly from Python (`create_app().openapi()`) without starting a live server, and regenerate `frontend/src/client/`.
2. Run `cd frontend && npm run lint && npm run typecheck && npm run contracts:check && npm test && npm run build` to verify zero lint/type errors, zero contract drift, and passing Vitest suites.

### 3.4 End-to-End Core User Flows (`frontend/e2e/`)

1. **Disciplined Scope**: Maintain only **3–5 high-value end-to-end flows** (`auth-and-rbac.spec.ts`, `project-lifecycle.spec.ts`, `upload-and-setup.spec.ts`, `error-states.spec.ts`). Do not add E2E tests for static styling or minor copy tweaks.
2. **Resilient Selectors & Deterministic Waits**: Use `getByRole`, `getByLabel`, or explicit `data-testid`. Never use brittle deep CSS/XPath selectors and **never use `page.waitForTimeout(...)`**.
3. **Unified Reporting & Isolated Server**: [frontend/playwright.config.ts](frontend/playwright.config.ts) writes `allure-playwright` output to `../reports/allure-results`, retains `trace: "retain-on-failure"` and `screenshot: "only-on-failure"`, and boots an isolated backend via `webServer` (`CANVAS_DATA_DIR=/tmp/pleiad-canvas-e2e`, `CANVAS_CREDENTIAL_BACKEND=file`).

### 3.5 Load Testing & Performance Gates (`perf/`)

Whenever modifying high-traffic read endpoints, pagination, indexing, or storage hot paths:

1. **Skewed Production-Like Seeding**: Run `perf/seed_perf_data.py` to populate realistic volume (e.g., 200 projects and 12,000+ records) with deliberate **hot-key skew (5% hot projects owning ~50% of records and ~67% of read traffic)** so empty-table runs never hide slow queries.
2. **Hard k6 Thresholds**: [perf/load_test.js](perf/load_test.js) must enforce failing exit codes when SLOs regress:

```javascript
export const options = {
  stages: [
    { duration: "30s", target: 20 },
    { duration: "1m", target: 50 },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],                // Error rate must remain below 1%
    http_req_duration: ["p(95)<250", "p(99)<500"], // P95 < 250ms, P99 < 500ms
  },
};
```

---

## 4. Standard Verification & Report Commands

Run this pipeline locally or in CI for full-stack acceptance:

```bash
# 1. Clean prior Allure results and run backend lint, typecheck, and real-DB tests
rm -rf reports/allure-results && mkdir -p reports/allure-results
(cd backend && uv run --no-sync ruff check src tests && uv run --no-sync pyright && uv run --no-sync pytest --alluredir=../reports/allure-results -v)

# 2. Sync OpenAPI/event contracts and run frontend lint, typecheck, unit tests, and build
bash scripts/gen-client.sh
(cd frontend && npm run lint && npm run typecheck && npm run contracts:check && npm test && npm run build)

# 3. Run Playwright E2E core flows (merged into reports/allure-results)
(cd frontend && npm run test:e2e)

# 4. Generate unified Allure HTML overview + per-test drill-down report
frontend/node_modules/.bin/allure generate reports/allure-results -o reports/allure-html --clean
# Interactive local preview: frontend/node_modules/.bin/allure open reports/allure-html

# 5. (When perf/query paths change) Seed skewed dataset and run k6 with HTML export
backend/.venv/bin/python perf/seed_perf_data.py --data-dir /tmp/pleiad-canvas-perf --manifest perf/perf_seed_manifest.json
K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_EXPORT=reports/k6-report.html k6 run perf/load_test.js
```

---

## 5. Agent Definition of Done (DoD)

Before claiming any task complete, agents **must execute the relevant verification commands after the final edit** and report:

1. **Scope & Coverage**: Endpoints, models, Polyfactory factories, and integration/unit/E2E tests added or updated.
2. **Execution Summary**: Exact pass/fail/skip totals (with skip reasons) for `ruff`, `pyright`, `pytest`, `eslint`, `tsc`, `contracts:check`, `vitest`, `build`, and `playwright`.
3. **Metrics Verification**: Observed SQL query counts on modified endpoints (confirming no N+1 regressions) and failure-branch coverage (`401`/`403`/`404`/`409`/`422`); if `k6` ran, include RPS, error rate, P95, and P99.
4. **Report Artifacts**: Confirmation that `reports/allure-html/index.html` (and `reports/k6-report.html` when applicable) were generated cleanly.
