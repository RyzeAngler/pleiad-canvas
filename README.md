# Pleiad Canvas

Pleiad Canvas is a local workspace for creating product imagery, editable layouts, and e-commerce copy with AI. Start with product photos and a brief, review the results in the conversation, and export the finished images and copy. The app is built on the [Pleiad SDK](https://github.com/RyzeAngler/Pleiad).

## Get started

Use macOS, Python 3.12, `uv`, and Node.js 22 LTS (22.13 or later) or a newer LTS release with npm. Local setup has been tested on Apple Silicon. Model credentials are stored in macOS Keychain.

Clone the repository and run the setup commands.

```bash
git clone https://github.com/RyzeAngler/pleiad-canvas.git
cd pleiad-canvas
uv sync --locked
npm --prefix apps/web ci
npm --prefix apps/web run build
uv run uvicorn canvas.bootstrap.app:create_app --factory --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 10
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
npm --prefix apps/web run dev
```

Use the local URL printed by Vite. It proxies `/api` to FastAPI. API clients can read the CSRF token from `/api/v1/session` and pass it as `X-Canvas-CSRF` on write requests. See the [local API reference](http://127.0.0.1:8000/docs).

| Path | Contents |
| --- | --- |
| [`apps/server/src/canvas`](apps/server/src/canvas) | FastAPI, the Pleiad agent runtime, SQLite persistence, and Pillow rendering |
| [`apps/server/tests`](apps/server/tests) | Backend and API tests |
| [`apps/web/src`](apps/web/src) | React and TypeScript workspace, with server-sent events for project updates and agent activity |
| [`apps/web/src/shared/api/generated`](apps/web/src/shared/api/generated) | Generated OpenAPI and event schemas and TypeScript types |

Regenerate client contracts when HTTP or event models change.

```bash
npm --prefix apps/web run contracts:generate
```

Run the checks from the repository root.

```bash
uv run pytest -q
uv run ruff check apps/server/src apps/server/tests
uv run ruff format --check apps/server/src apps/server/tests
uv run pyright
npm --prefix apps/web run contracts:check
npm --prefix apps/web test
npm --prefix apps/web run lint
npm --prefix apps/web run build
```
