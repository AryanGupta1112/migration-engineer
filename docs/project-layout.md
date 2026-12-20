# Working in the Cipher repository

Run commands from the directory containing [package.json](../package.json). Install dependencies once with `npm ci`. Use Node.js 24.

## Starting points

| Task | Start here | Follow the code |
| --- | --- | --- |
| Serve the dashboard | [server.mjs](../server.mjs) | [API features](../src/api) handle agent chat and the event journal. The server owns job state and HTTP endpoints. |
| Change a page | [App.jsx](../src/web/App.jsx) | [Components](../src/web/components) render the tabs. [Styles](../src/web/styles) contain the layout and theme. |
| Edit the portrait | [Intro.jsx](../src/web/intro/Intro.jsx) | [The worker](../src/web/intro/portrait.worker.js) samples the model. [The renderer](../src/web/intro/portrait.js) draws it. Assets live in [public/noa](../public/noa). |
| Add a dashboard URL | [routes.mjs](../src/shared/routes.mjs) | The app, Fastify and [Vite](../vite.config.mjs) share this table. Rebuild and check both navigation and a direct page reload. |
| Change command behavior | [cli.mjs](../cli.mjs) | The [terminal interface](../src/cli/terminal-ui.mjs) launches the same CLI. Preserve machine-readable JSON for scripts and VS Code. |
| Change the editor panel | [extension.cjs](../vscode-extension/extension.cjs) | [panel.cjs](../vscode-extension/panel.cjs) launches the CLI. Package the extension from its own folder using the [installation steps](../README.md). |

## Following a migration

1. [Migration adapters](../src/engine/migration-adapters.mjs) select a source and target. [Repository inspection](../src/engine/repository.mjs) reads the selected Git revision.
2. The [Express converter](../src/engine/express-to-fastify.mjs) handles supported Express shapes. Other adapters use [module migration](../src/engine/module-migration.mjs), [application assembly](../src/engine/assemble-application.mjs) and [target templates](../src/engine/target-templates.mjs).
3. [Runtime helpers](../src/runtime) manage candidate files, archives and subprocesses. [Agent modules](../src/agent) cover Ollama, compatible endpoints, automatic repairs and reviewed edits.
4. Dashboard runs use [workflow modules](../src/workflow) for execution, recovery and telemetry. See [architecture and API](architecture-and-api.md) for the HTTP surface and persistence model.

## Compatibility and data

Keep `server.mjs` and `cli.mjs` at the root. The npm executable and VS Code settings resolve the CLI there. The root files `application.mjs` and `omega-workflow.mjs` forward lazy imports from servers launched before the reorganization. Edit their implementations in `src/`.

The default SQLite database remains `runs.sqlite` beside the server. Checkpoint files use the same base path by default. Keep existing overrides for `MIGRATION_DB` and `MIGRATION_CHECKPOINT_DB`. Building replaces generated files in `dist/`. It does not migrate the database.

The [small Express fixture](../fixture/app.mjs) powers the bundled demo. The [multi-file example](../demo-repository) includes a deliberately unsupported file. Its demo script copies the example into temporary storage before exercising it.

## Checks

| Command | What it checks |
| --- | --- |
| `npm run build` | React imports, bundled worker, assets and route entry pages |
| `npm test` | Maintained API, workflow, converter, chat and process checks |
| `npm run demo` | Three HTTP comparisons on the small fixture |
| `npm run demo:repository` | Isolated install, build, lint, test, HTTP replay and archive inspection. A partial migration is expected. |
| `npm run test:scale` | Large synthetic repository and scoped discovery |
| `npm run check:browser` | Generated application browser interactions. Requires Playwright Chromium. |
| `node cli.mjs pairs --json` | Machine-readable adapter catalog |
| `node --test tests/server-recovery.test.mjs` | Targeted restart and checkpoint recovery |

Manual integration scripts are under [scripts/checks](../scripts/checks). See [troubleshooting](troubleshooting.md) for their toolchain and local inference requirements. The [historical project prompt](notes/remaining-project-prompt.txt) records earlier planning context.
