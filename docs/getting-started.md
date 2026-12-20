# Getting started

## Install

Use Node.js 24 and Git. Run the commands from the Migration Engineer checkout. Ollama is needed for model-assisted routes or repair. The bundled Express demo and deterministic compiler routes can run without it.

```powershell
npm ci
npm run demo
npm start
```

Open [the dashboard](http://127.0.0.1:4317). The API binds to loopback. Use the bundled demo to check the environment, then select **Migrations → Local repository** to try a committed project. Run `npm run demo:repository` for a multi-file Express example with one intentionally unsupported route.

Install a browser for browser verification with `npx playwright install chromium` if needed. The application runner also tries Microsoft Edge if Chromium cannot launch. Java and Kotlin builds need a compatible JDK and Gradle. Android builds also need the SDK and `adb`; runtime checks require an already booted emulator. Set `MIGRATION_EMULATOR` to a specific serial when needed. Set `MIGRATION_JAVA_HOME` or `GRADLE_HOME` if the runner selects the wrong toolchain. Expo web has its own npm dependencies and checks the web bundle.

## Dashboard

- **Overview** shows recent runs and model health. **Migrations** is where you inspect and start a run.
- **Files**, **Project**, and **Dependencies** show conversion decisions, candidate files, build commands, and package changes.
- **Verification**, **Agent Trace**, **Activity**, and **Journal** show test outcomes, checkpoints, current activity, and searchable records. **Compare** compares saved runs.
- **Agent** supports general chat and context for a selected run. **Settings** controls local inference and repair budgets.

## Terminal and scripting

Run `node cli.mjs ui` for the guided terminal interface, or use `npm link` once and run `migration-engineer ui`. Use arrows and Enter in menus, `/` to filter, and `/back` in text prompts. `NO_COLOR=1` disables color and `MIGRATION_REDUCE_MOTION=1` disables the animated cat. The review screen shows the selected revision, scope and runtime settings.

```powershell
node cli.mjs pairs --json
node cli.mjs plan --from typescript --to javascript --repo C:\projects\example --revision HEAD
node cli.mjs run --from typescript --to javascript --repo C:\projects\example --scope src --output example-candidate.zip --human --no-model
```

Use `--entry` for one committed file, `--scope` for a folder, `--checks` for a JSON verification file, and `--expected` for expected runtime text. `--attempts` and `--budget` limit repair. The CLI prints a JSON result by default, with progress on stderr. `--human` switches to readable tables and summaries. Failed, blocked and partial runs return a nonzero exit code. Choose an unused destination for `--output`.

## VS Code

The [extension source](../vscode-extension/) is included. If you have a VSIX, run `code --install-extension migration-engineer.vsix`. To package a local copy:

```powershell
cd vscode-extension
npx @vscode/vsce package --allow-missing-repository --skip-license
```

Open your Git project in VS Code and run **Migration Engineer: Open Panel** from the Command Palette. On first use, point it at the absolute path to the engine's `cli.mjs`. Choose the pair, revision, and optional verification file, then inspect the plan or run and save a ZIP. **Plan migration** and **Run migration** also work as standalone commands through the task terminal.

## Local model setup

```powershell
ollama pull qwen2.5-coder:7b
ollama list
```

Ollama must be running. Check **Settings** in the dashboard. The defaults are `http://127.0.0.1:11434` and `qwen2.5-coder:7b`. An OpenAI-compatible loopback gateway such as LiteLLM can be selected in Settings or configured with `MIGRATION_MODEL_BASE_URL`, `MIGRATION_MODEL`, and optionally `MIGRATION_MODEL_KEY`. Export environment variables before starting the server or CLI. Saved dashboard preferences can override environment defaults on subsequent starts. Gateway credentials belong in the environment.
