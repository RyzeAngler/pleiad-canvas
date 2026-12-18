# AGENTS.md

Project-level collaboration contract and execution guide for Coding Agents working in **Pleiad Canvas** (a Python + React Polyglot Monorepo template pilot).

## 1. Tech Stack & Architecture
- **Backend**: Python 3.12+, FastAPI, Pydantic v2, dual SQLite (`sqlite3`) / PostgreSQL (`psycopg`) persistence with a transactional event journal, `uv`, Ruff, Pyright, Pytest, Polyfactory, `respx`, Testcontainers, `allure-pytest`.
- **Frontend**: React 19, TypeScript 5.9, Vite 7, React Router 7, Zod, `@phosphor-icons/react`, `npm`, `openapi-typescript`, ESLint, Vitest, Playwright, `allure-playwright`.
- **Contracts, Perf & Reporting**: `contracts/openapi.json` & `contracts/events.schema.json`, `k6` (with Web Dashboard HTML export), unified Allure HTML dashboard in `reports/allure-html/`.
- **Layout**: Single-repo Polyglot Monorepo (`backend/`, `frontend/`, `contracts/`, `scripts/`, `docker/`, `perf/`).

## 2. Repository Map & Dependency Boundaries

| Path | Responsibility | Forbidden | Allowed Dependencies |
| :--- | :--- | :--- | :--- |
| `contracts/` | `openapi.json` & `events.schema.json` API/event contract source of truth | Runtime code, temporary drafts | None (exported from FastAPI & Pydantic) |
| `backend/src/app/core/` | App settings (`config.py`), DI (`container.py`), auth/CSRF (`security.py`, `middleware.py`), typed errors (`exceptions.py`, `error_schemas.py`), SPA static serving (`frontend.py`, `frontend_router.py`), DB protocols (`db/`) | Domain rules, prompt copy, third-party model adapters | Stdlib, FastAPI, Pydantic, DB drivers |
| `backend/src/app/integrations/` | Thin external service & OS I/O boundaries (`probes.py`, `credentials.py`, `storage.py`, `imaging.py`, `llm.py`) | FastAPI routers, repository/SQL mutations, domain orchestration | `core/`, HTTP clients (`httpx`), OS/Pillow/model SDKs |
| `backend/src/app/agents/` | Multi-agent coordinator runtime (`runtime/`), prompts (`prompts.py`), tool bindings (`tools/`) | HTTP transport concerns, direct DB engine setup | `core/`, `integrations/`, `domains/` |
| `backend/src/app/domains/<domain>/` | Domain-cohesive `router.py`, `service.py`, `models.py`, `schemas.py`, `repository.py` (`system`, `projects`, `assets`, `conversations`, `deliveries`, `model_settings`, `events`) | Cross-domain spaghetti, putting SQL or business rules inside `router.py` | `core/`, `integrations/`, same-domain modules |
| `frontend/src/app/` | App shell, routing, providers, multi-feature workspace composition (`workspace/`) | Inline data-fetching wrappers bypassing `@/lib/api` | `@/client`, `@/components`, `@/hooks`, `@/lib`, `@/features/*` public exports |
| `frontend/src/client/` | Auto-generated OpenAPI TS types, JSON schemas, and event types | **Any manual edit** (always regenerate via `bash scripts/gen-client.sh`) | None |
| `frontend/src/features/<feature>/` | Feature-vertical UI, hooks, and domain models (`a2ui`, `agent-tasks`, `assets`, `auth`, `conversation`, `deliveries`, `landing`, `launchpad`, `model-settings`, `project-setup`, `projects`), exporting public API via `index.ts` | Importing from sibling `@/features/*` (enforced by ESLint `no-restricted-imports` in `frontend/eslint.config.js`) or deep `../../` relative imports | `@/client`, `@/components`, `@/hooks`, `@/lib`, `@/styles` |
| `frontend/src/{components,hooks,lib,styles}/` | Cross-feature UI primitives, generic hooks, API/SSE clients & pure helpers, design tokens (`styles/tokens.css`) | Reverse imports from `@/features/*` | Self, `@/client`, npm libraries |

## 3. Architecture & Engineering Invariants
1. **Contract Single Source of Truth**: Treat `contracts/openapi.json` and `contracts/events.schema.json` as authoritative. Never hand-edit `frontend/src/client/`; regenerate after any backend route or schema change and verify with `npm run contracts:check`.
2. **Thin Routers, Cohesive Domains**: FastAPI `router.py` files only validate input, inject dependencies, delegate to `service.py`, and map typed domain exceptions. All business logic, CAS optimistic revision checks (`409 Conflict`), idempotency guarantees, and transactional DB/event-journal operations belong in `service.py` / `repository.py`.
3. **Dual-Database Protocol Discipline**: Access SQLite/PostgreSQL strictly through `Engine` / `Connection` (`backend/src/app/core/db/`). Never mock `Database`, `Connection`, or repositories in tests, and always enforce SQL query bounds (`InstrumentedEngine`).
4. **No Utility Dumping Grounds**: Never create generic `utils.py` or `helpers.py` files. Put domain logic inside its `domains/<domain>/` or `features/<feature>/`, and shared cross-cutting primitives inside `backend/src/app/core/` or `frontend/src/lib/`.
5. **Unidirectional Frontend Imports**: Sibling `features/*` must never import one another. Always use `@/*` path aliases, lift shared UI to `components/`, shared hooks to `hooks/`, shared domain logic to `lib/`, and compose multiple features only inside `frontend/src/app/`. Keep UI state transitions free of effects that wipe error alerts prematurely.
6. **Security & Environment Isolation**:
   - Preserve Origin allowlisting, CSRF header checks (`X-Canvas-CSRF`), and RBAC auth gates. Never commit API keys, session secrets, or personal data.
   - In automated tests, headless servers, and Playwright/k6 runs, always set `CANVAS_CREDENTIAL_BACKEND=file` (with an isolated `CANVAS_DATA_DIR` / `tmp_path`) so runs never access or mutate macOS Keychain.

## 4. Standard Change Playbooks
- **Modifying a Backend API Route or Schema**:
  1. Edit `schemas.py` / `models.py` / `service.py` / `router.py` inside `backend/src/app/domains/<domain>/`.
  2. Run `bash scripts/gen-client.sh` to export updated `contracts/` schemas and regenerate `frontend/src/client/`.
  3. Update frontend callers in `@/lib/` or `@/features/<feature>/` and verify with `npm run contracts:check && npm run typecheck`.
  4. Add or update a real-DB integration test in `backend/tests/integration/` (using Polyfactory factories and SQL query assertions).
- **Adding a New Backend Domain or Frontend Feature**:
  - **Backend**: Create `backend/src/app/domains/<new_domain>/` (`router.py`, `service.py`, `schemas.py`, plus `models.py` / `repository.py` as needed), register its router in `backend/src/app/main.py`, and add factories in `backend/tests/factories/`.
  - **Frontend**: Create `frontend/src/features/<new-feature>/` (`components/`, `hooks/`, `model/`, and a strict `index.ts` barrel), add `<new-feature>` to `FEATURES` in `frontend/eslint.config.js`, and wire it into `frontend/src/app/`.

## 5. Common Commands
- **Local Full-Stack Dev**: `bash scripts/dev.sh`
- **Prestart DB & Workspace Check**: `bash scripts/prestart.sh`
- **Sync OpenAPI & Event Contracts**: `bash scripts/gen-client.sh`
- **Backend Lint, Types & Tests**:
  `cd backend && uv run ruff check src tests && uv run pyright && uv run pytest --alluredir=../reports/allure-results -v`
- **Frontend Lint, Types, Contracts, Unit Tests & Build**:
  `cd frontend && npm run lint && npm run typecheck && npm run contracts:check && npm test && npm run build`
- **Frontend E2E (Playwright → Allure)**:
  `cd frontend && npm run test:e2e`
- **Unified Allure Report**:
  `frontend/node_modules/.bin/allure generate reports/allure-results -o reports/allure-html --clean`
- **Perf Seed & k6 Load Test**:
  `backend/.venv/bin/python perf/seed_perf_data.py` and `K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_EXPORT=reports/k6-report.html k6 run perf/load_test.js`

## 6. Governance References & Definition of Done
- **UI/UX Specification**: Follow `DESIGN.md` for tokens (`frontend/src/styles/tokens.css`), layout rules, accessibility, animation reduction, and Chinese user-facing copy.
- **Testing & Metrics Gate**: Follow `TESTING_GUIDELINES.md` for real-DB testing, `respx` HTTP-boundary isolation, Polyfactory deterministic seeds, SQL query assertions, E2E scope, Allure attachments, and k6 thresholds.
- **Architecture Deep Dive**: See `docs/ARCHITECTURE.md` for domain design background.
- **Definition of Done**: Before reporting any change complete, execute all relevant checks above, confirm zero lint/type/contract errors, verify SQL counts and failure-branch coverage on changed endpoints, and report exact commands run, pass/fail totals, and generated report paths (`reports/allure-html/index.html`, `reports/k6-report.html` when applicable).
