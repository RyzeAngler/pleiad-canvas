# Pleiad Canvas

**English** | [简体中文](README.zh-CN.md)

Pleiad Canvas is a local multi-agent workspace for creating e-commerce product imagery, editable typography layouts, and channel-ready copy with AI. Start from real product photos and structured brand guardrails, trace specialist agent grounding and visual QA in the conversation, fine-tune text layers without regenerating the base image, and export a production ZIP bundle. Built on the [Pleiad SDK](https://github.com/RyzeAngler/Pleiad).

## Demo

https://github.com/user-attachments/assets/8026b085-1fcf-4055-9466-2c0a10e58081

### End-to-End Result: Real Product Shot → Campaign Deliverables

<p align="center">
  <img width="1920" height="940" alt="Pleiad Canvas Before and After Showcase: smartphone product photo to editable e-commerce main image and Xiaohongshu cover" src="https://github.com/user-attachments/assets/eb3f5cda-19dc-439d-99b2-8fad20f66c3a" />
</p>

### Key Workflow Highlights

<table>
  <tr>
    <td width="50%">
      <img alt="Unified Launchpad with reference role badges and project guardrails" src="https://github.com/user-attachments/assets/c85247c2-d52a-4f3a-9fc3-f8c37d2a2313" />
      <br />
      <strong>1. Unified Launchpad & Brand Guardrails</strong> — Separate <em>Product</em> and <em>Style</em> references, pick a campaign recipe, and lock verified product facts and compliance bans upfront.
    </td>
    <td width="50%">
      <img alt="Visual grounding subagent extracting structured bottle anchors and whitespace rules" src="https://github.com/user-attachments/assets/fd24e7ec-b5d5-4919-86f0-942e765bc537" />
      <br />
      <strong>2. Visual Grounding Subagent</strong> — Extracts structured packaging anchors (amber glass profile, black ribbed screw cap—not a dropper), lighting cues, and safe text-overlay zones.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img alt="Visual QA subagent catching proportion drift and triggering regeneration before delivery" src="https://github.com/user-attachments/assets/7765d458-e62c-4ddc-8e08-ae182b89cf23" />
      <br />
      <strong>3. Autonomous Visual QA & Self-Correction</strong> — Independent review subagent flags first-pass proportion drift (<code>FAIL</code>), triggers base-image regeneration, and re-verifies before final delivery.
    </td>
    <td width="50%">
      <img alt="Non-destructive Pillow typography editor with live layer controls" src="https://github.com/user-attachments/assets/4ae39348-9139-4924-aa60-4c9388181033" />
      <br />
      <strong>4. Non-Destructive Typography Editor</strong> — Decouples text layers from generated backgrounds via deterministic Pillow rendering for instant font, color, alignment edits, undo, and ZIP export.
    </td>
  </tr>
</table>

## Get started

Use macOS, Python 3.12, `uv`, and Node.js 22 LTS (22.13 or later) or a newer LTS release with npm. Local setup has been tested on Apple Silicon. Model credentials are stored in macOS Keychain.

Clone the repository and run the setup commands.

```bash
git clone https://github.com/RyzeAngler/pleiad-canvas.git
cd pleiad-canvas
(cd backend && uv sync --locked)
npm --prefix frontend ci
npm --prefix frontend run build
(cd backend && uv run uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 10)
```

Open the [local workspace](http://127.0.0.1:8000).

### Configure models

Enter the service URL, exact model ID, and API key for each role you use. Run the checks for that role, then save and activate the configuration in [Model Settings](http://127.0.0.1:8000/admin/models).

| Role | Required capability |
| --- | --- |
| Text | Conversation and tool calling |
| Vision | Analysis of uploaded images |
| Image | Image generation, plus reference editing if you use it |

Text is required to start a conversation. Canvas supports OpenAI-compatible APIs and Volcengine Ark. Compatible endpoints need to implement the selected API and the capabilities for their role. Model checks and creative requests can incur provider charges.

## What you can do

- **Set up a product project.** Save original product photos, separate person and style references, verified product facts, brand restrictions, and creative defaults. Upload PNG, JPEG, or WebP images up to 25 MiB and 20 megapixels each.
- **Adjust each request.** Choose a person mode, target channels, text overlays, and aspect ratio in the composer. When the agent needs a decision, answer its clarification card or add a missing reference image in the same conversation.
- **Review the work.** Follow agent progress, inspect specialist results, and stop a running request when needed. Reference exact image versions and use point or region annotations to guide revisions.
- **Edit and export deliverables.** Revise publishing copy and edit text layers independently of the underlying artwork. Download a single PNG or a ZIP with rendered images, copy, and a manifest.

Project data and image files stay on disk in the repository's `data/` directory by default. Canvas sends the prompts and images needed for a model call to the configured provider. Set `CANVAS_DATA_DIR` to use another workspace. Each workspace supports one server process at a time.

## Architecture

```mermaid
flowchart LR
    subgraph Local["Local machine"]
        Browser["Browser<br/>React workspace"]
        App["FastAPI app<br/>Pleiad agents"]
        Data[("SQLite and local files")]
    end
    Models["Configured model APIs<br/>Text, vision, and image"]

    Browser -->|"HTTP/JSON"| App
    App -->|"Server-sent events"| Browser
    App <-->|"Read and write"| Data
    App -->|"Model requests"| Models
```

The application serves the built web interface in the default setup. The system and container views are in the [C4 architecture document](docs/ARCHITECTURE.md).

## Development

Keep the API on port 8000 and start Vite in a second terminal.

```bash
bash scripts/dev.sh
```

Vite runs at `http://127.0.0.1:5173` and proxies `/api` to FastAPI on port `8000`. API clients can read the CSRF token from `/api/v1/session` and pass it as `X-Canvas-CSRF` on write requests. See the [local API reference](http://127.0.0.1:8000/docs).

| Path | Contents |
| --- | --- |
| [`backend/src/app`](backend/src/app) | FastAPI (`main.py`, `core/`, `integrations/`, `agents/`, `domains/`), SQLite/PostgreSQL persistence, and Pillow rendering |
| [`backend/tests`](backend/tests) | Integration, unit, Polyfactory factories, golden fixtures, and evals |
| [`frontend/src`](frontend/src) | Feature-based React 19 + TypeScript workspace (`app/`, `client/`, `components/`, `hooks/`, `lib/`, `features/`) |
| [`frontend/src/client`](frontend/src/client) | Generated OpenAPI and event schemas and TypeScript types |
| [`contracts`](contracts) | Exported OpenAPI and runtime event JSON contracts |
| [`scripts`](scripts) | Automation scripts (`dev.sh`, `gen-client.sh`, `prestart.sh`) |
| [`perf`](perf) | Skewed dataset seeder and k6 load test suite |

Regenerate client contracts when HTTP or event models change.

```bash
bash scripts/gen-client.sh
```

Run the checks from the repository root.

```bash
(cd backend && uv run pytest -v && uv run ruff check src tests && uv run pyright)
(cd frontend && npm run lint && npm run typecheck && npm run contracts:check && npm test && npm run build)
```
