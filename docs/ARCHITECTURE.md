# Pleiad Canvas architecture

Pleiad Canvas is a local workspace for creating product imagery, editable layouts, and e-commerce copy. This document describes the application shipped by this repository. See the [README](../README.md) for setup and model configuration.

## Level 1 · System context

```mermaid
flowchart LR
    creator["Creator<br/>[Person]<br/>Sets creative direction and reviews results"]
    canvas["Pleiad Canvas<br/>[Software system]<br/>Manages projects, creative work, and delivery"]
    providers["Configured model providers<br/>[External software systems]<br/>Text, vision, and image APIs"]
    keychain["macOS Keychain<br/>[External platform service]<br/>Stores API credentials"]

    creator -->|Uploads references, gives instructions, and exports work| canvas
    canvas -->|Sends model requests and capability probes| providers
    canvas -->|Stores and retrieves versioned API keys| keychain
```

The browser, application service, and workspace files live on the user's machine in the default deployment. Model requests and capability probes go to the configured providers. A request carries the prompt and any image data needed for that call.

## Level 2 · Containers

```mermaid
flowchart LR
    creator["Creator<br/>[Person]"]
    providers["Configured model providers<br/>[External software systems]"]
    keychain["macOS Keychain<br/>[External platform service]"]

    subgraph canvas["Pleiad Canvas"]
        web["Web app<br/>[Container · React and TypeScript]<br/>Conversation, project setup, review, and editing"]
        server["Application service<br/>[Container · FastAPI and Python]<br/>HTTP API, SSE, execution owner, and local rendering"]
        product[("Product store<br/>[Data store · SQLite]<br/>Product state, model configuration metadata, receipts, and events")]
        runtime[("Runtime stores<br/>[Data stores · SQLite]<br/>SDK sessions, run journals, and collaboration state")]
        content[("Content store<br/>[Data store · Local filesystem]<br/>SHA-256-addressed image and export bytes")]
    end

    creator -->|Uses| web
    web -->|HTTP and SSE| server
    server -->|Reads and writes records| product
    server -->|Persists SDK state| runtime
    server -->|Reads and writes content| content
    server -->|Calls model APIs| providers
    server -->|Resolves credentials| keychain
```

The SPA runs in the browser. FastAPI serves its built files and the API from the same origin, and runs the execution owner in the same process. A workspace lock allows one server process to own a workspace at a time. The default workspace is `data/` in a repository checkout and can be set with `CANVAS_DATA_DIR`.

`product.sqlite3` is authoritative for projects, messages, setup, clarification cards, asset versions, executions, and deliveries. It also holds model configuration metadata and references to Keychain credentials. The Pleiad SDK persists its own state in `sessions.sqlite3` and `collaboration.sqlite3`. Image and export bytes live under `content/sha256`. Product records refer to exact asset versions and content hashes.

## Level 3 · Application service components

```mermaid
flowchart TB
    web["Web app<br/>[Container]"]

    subgraph server["Application service"]
        api["HTTP transport<br/>[Component · FastAPI]"]
        commands["Workspace services<br/>[Component · Python]"]
        models["Model management<br/>[Component · Python]"]
        stream["Project stream<br/>[Component · Python and SSE]"]
        owner["Execution owner<br/>[Component · Python]"]
        coordinator["Coordinator and tools<br/>[Component · Python and Pleiad SDK]"]

        api -->|Commands and queries| commands
        api -->|Model settings| models
        api -->|Observe| stream
        api -.->|Wake after commit| owner
        owner -->|Start and recover| coordinator
        coordinator -->|Call workspace tools| commands
        coordinator -->|Resolve bindings| models
    end

    product[("Product store<br/>[Data store · SQLite]")]
    runtime[("Runtime stores<br/>[Data stores · SQLite]")]

    web -->|HTTP and SSE| api
    commands -->|Commit product state| product
    models -->|Save configurations| product
    owner -->|Read queue and settle runs| product
    stream -->|Read changes| product
    stream -->|Read run events| runtime
    coordinator -->|Persist SDK state| runtime
```

### Accepting and executing a turn

- A message command commits the user message, a queued execution, a receipt, and product events in one SQLite transaction. It captures the project setup, turn overrides, exact image references, and active model bindings. Retrying the same `command_id` with the same input returns the original receipt. Revision-checked commands reject stale updates.
- The execution owner schedules queued work and serializes conversation runs within each project. The coordinator starts an invocation in the project's main SDK session. Delegated text or vision work runs through the SDK collaboration scope in the same process. Canvas projects SDK work and run outcomes into product task and execution records.
- A clarification card uses a validated A2UI component catalog. An action checks the card revision and, when confirmed, commits the card status, a readable user message, relevant setup changes, and the next queued execution together. Sending a new composer message supersedes open cards in the same transaction.
- The browser loads a snapshot and subscribes to project changes and SDK activity over SSE. Reconnects resume from a cursor. If the replay window is unavailable, the browser reloads a snapshot. Observation is independent of execution and a disconnected browser can reconnect to work already owned by the server.

### Code entry points

| Area | Source |
| --- | --- |
| Application composition and ownership | [Startup](../apps/server/src/canvas/bootstrap/container.py), [execution owner](../apps/server/src/canvas/runtime/host.py) |
| Turn acceptance and clarifications | [Projects](../apps/server/src/canvas/application/projects/service.py), [clarifications](../apps/server/src/canvas/application/a2ui/service.py) |
| Session and specialist execution | [Coordinator](../apps/server/src/canvas/runtime/coordinator.py), [collaboration](../apps/server/src/canvas/runtime/collaboration.py) |
| Streaming and client contracts | [Project stream](../apps/server/src/canvas/streaming/projects.py), [web stream](../apps/web/src/shared/stream), [generated contracts](../apps/web/src/shared/api/generated) |
