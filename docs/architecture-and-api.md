# Architecture and API

The dashboard and terminal use the same migration adapters. The dashboard submits jobs to the Fastify API and persists them in SQLite. The CLI calls adapters directly and reports progress through stderr. The VS Code extension launches the CLI and renders plans and outcomes. Direct CLI runs do not create dashboard jobs.

```mermaid
flowchart LR
  UI[Dashboard] --> API[Fastify API]
  API --> OM[Omega workflow]
  OM --> LG[LangGraph checkpoints]
  CLI[CLI and terminal UI] --> A[Migration adapters]
  VS[VS Code] --> CLI
  LG --> A
  A --> G[Committed Git source]
  A --> C[Temporary candidate]
  C --> V[Build and runtime checks]
  V --> R[Repair]
  R --> C
  API --> DB[(SQLite job records)]
```

## Components

| Code | Responsibility |
| --- | --- |
| [server.mjs](../server.mjs) | Job lifecycle, HTTP endpoints, settings, dashboard assets and event stream |
| [langgraph-workflow.mjs](../src/workflow/langgraph-workflow.mjs) and [omega-workflow.mjs](../src/workflow/omega-workflow.mjs) | Graph stages, checkpoint persistence and recovery |
| [migration-adapters.mjs](../src/engine/migration-adapters.mjs) | Pair registration, planning and adapter dispatch |
| [repository.mjs](../src/engine/repository.mjs) and [express-to-fastify.mjs](../src/engine/express-to-fastify.mjs) | Git inspection, backend conversion, project verification and HTTP comparison |
| [module-migration.mjs](../src/engine/module-migration.mjs), [assemble-application.mjs](../src/engine/assemble-application.mjs), [target-templates.mjs](../src/engine/target-templates.mjs) | Module translation, generated manifests, candidate structure and runtime checks |
| [candidate-workspace.mjs](../src/runtime/candidate-workspace.mjs) and [subprocess.mjs](../src/runtime/subprocess.mjs) | Workspace and archive lifecycle, process output, cancellation and timeouts |
| [project-repair.mjs](../src/agent/project-repair.mjs) and [candidate-edits.mjs](../src/agent/candidate-edits.mjs) | Automatic project edits and user-reviewed child candidates |
| [agent-chat.mjs](../src/api/agent-chat.mjs) and [journal.mjs](../src/api/journal.mjs) | Conversation persistence and searchable event records |

Git is read at the resolved commit. Tree inventory and content loading are separate so batches can read known blob IDs and reject oversized content before loading. Temporary tar staging avoids holding the repository archive in memory. Candidate writes are checked against a workspace root. Repository symlinks are omitted and recorded where applicable. A retained ZIP is an artifact referenced by the run, not a second Git branch.

Omega runs an outer workflow that delegates to LangGraph. LangGraph saves stage results in SQLite. The conversion stage can perform the actual build and repairs before the later verification and repair nodes summarize those outcomes. An interrupted in-flight stage can therefore repeat in a new candidate workspace. Job metadata, conversation entries, and the journal live in the application database.

## Configuration and persistence

| Setting | Default or meaning |
| --- | --- |
| `PORT` | Dashboard and API port, default 4317 |
| `MIGRATION_DB` | Job and conversation SQLite database, default `runs.sqlite` near the server |
| `MIGRATION_CHECKPOINT_DB` | LangGraph checkpoint database, default `<MIGRATION_DB>.langgraph.sqlite` |
| `<checkpoint path>.omega.sqlite` | Omega checkpoint records |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | Local inference configuration |
| `MIGRATION_MODEL_BASE_URL`, `MIGRATION_MODEL`, `MIGRATION_MODEL_KEY` | Local OpenAI-compatible gateway settings |
| `MIGRATION_REPAIR_ATTEMPTS`, `MIGRATION_REPAIR_BUDGET_SECONDS` | Initial repair defaults for a fresh server database |
| `MIGRATION_TELEMETRY=1`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | Optional Langfuse stage telemetry |

Telemetry is opt-in. Stage spans omit source and raw prompts. The journal bounds event details and redacts sensitive fields, but captured build output and run settings can still contain project information. Use test data in runtime scenarios. Do not commit local databases, archives, or secrets.

## Local HTTP endpoints

| Method and path | Use |
| --- | --- |
| GET `/api/health`, `/api/migrations/catalog` | Model health and supported migration pairs |
| GET, PUT `/api/settings` | Read or update local model and repair preferences |
| POST `/api/plan` | Resolve a revision and return an editable plan |
| POST, GET `/api/runs` | Create a run or list recent runs |
| GET `/api/runs/:id` | Read a saved result |
| GET `/api/runs/:id/events` | Server-sent run updates |
| GET `/api/runs/:id/trace`, `/journal` under that run | Checkpoints and journal events |
| GET `/api/runs/:id/output`, `/archive` under that run | Main output or candidate ZIP |
| POST `/api/runs/:id/pause`, `/resume`, `/cancel`, `/retry` under that run | Run controls |
| DELETE `/api/runs/:id` | Clear a saved run |
| GET, POST, DELETE `/api/chat/:thread` | Conversation history, message, or clear |
| POST `/api/chat/:thread/stop`, `/apply/:proposal` under that thread | Stop a reply or build a reviewed edit |

A repository run body includes `directory`, `revision`, `sourceTechnology`, and `targetTechnology`. Optional fields include `scope`, `entry`, `selectedFiles`, `appRoot`, `useModel`, `expectedText`, `browserSteps`, and `scenarios`, depending on the target. An empty run body starts the bundled demo. A successful creation returns an ID. The current dashboard worker handles one active migration at a time.

The API is designed for local use. The temporary directory constrains engine writes but does not sandbox child processes. Install, build and test commands execute repository scripts with the account's privileges. Use trusted inputs and a disposable runtime environment for unfamiliar repositories.

## Android queue and integration API

The browser route is `/android-migrations`. The local server retains the `/api/night-shift` namespace. The Android batch ledger is separate from regular migration IDs. See [Android operations](android-emulator.md) for worker startup and recovery.

| Endpoint | Purpose |
| --- | --- |
| GET `/api/night-shift` | Latest queue snapshot, available preview and worker status |
| GET `/api/night-shift/report` | Morning report with per-batch tests and repairs |
| GET `/api/night-shift/sonar` | [Cloud gate](sonarqube.md) for Cipher main |
| POST `/api/night-shift/:action` | Identify the selected revision, check, start, resume, preview or remove |
| GET `/api/integration/:queue/status` | Combined progress, log and available artifact sizes |
| GET `/api/integration/:queue/zip` or `/api/integration/:queue/apk` | Download an available artifact. Unavailable items return 404. |
| POST `/api/integration/:queue/open` | Install and launch the verified combined APK on the dedicated emulator |

Use the queue directory name (for example `ankidroid-queue-20261221074516772`) without the absolute path or `-combined` suffix. The status endpoint reads local files and does not launch the integration process. Use the dashboard for mutations. It supplies origin checks, action headers and confirmation prompts. Opening the final app requires a loopback dashboard origin on port 4317.

## Add an adapter

Register a stable source and target in the catalog and implement `inspect`, `plan`, `migrate`, and `verify` as required by the adapter registry. Reuse the committed-source reader, candidate workspace, and process runner. Include a fixture with a meaningful assertion, plus a known unsupported case. Record actual target build and runtime evidence before expanding a support claim.
