# <img src="vscode-extension/cipher.svg" width="38" alt=""> Cipher

[![Cipher quality gate](https://github.com/AryanGupta1112/migration-engineer/actions/workflows/sonar.yml/badge.svg?branch=main)](https://github.com/AryanGupta1112/migration-engineer/actions/workflows/sonar.yml) · [SonarQube Cloud dashboard](https://sonarcloud.io/project/overview?id=AryanGupta1112_migration-engineer) · [Documentation](docs/README.md)

Cipher is a local migration agent. It turns a committed Git revision into a separate candidate project. Inspect the migration plan, build the candidate with its target toolchain, and review the results and downloadable ZIP in a web dashboard, terminal, or VS Code.

Cipher registers 34 directions across languages, server frameworks, web frameworks, and mobile targets. Express → Fastify has the established converter. Most other routes are experimental. A successful build or smoke check verifies only the exercised behavior. See [technology coverage](docs/technology-coverage.md) and the [public repository experiments](docs/repository-experiments.md) for concrete results.

## Night Shift

Open [Android migrations](http://127.0.0.1:4317/android-migrations) for a single AnkiDroid check or the six-hour worklist, live Gradle and coding events, and the emulator preview. Follow the [dedicated Android setup](docs/android-emulator.md) first. The queue checks test-code changes independently. To produce one combined source ZIP and a verified x86_64 debug APK, [schedule the integration worker](docs/android-emulator.md#combine-passing-changes) separately. It includes only passing batches. Production features remain unchanged.

Cipher supports [Tirion and Omega](docs/nightshift.md) with local Ollama inference. After setup, run `npm run check:tirion` to exercise a real migration and `npm run start:tirion` to launch the dashboard with Tirion coding proposals. Deterministic conversions and ordinary chat keep their existing paths.

Development disclosure: Codex was the primary development tool for the original implementation. Tirion contributed parser and test drafts and ran model-assisted candidate conversion. See the guide for evidence and outstanding event requirements.

## Install the engine

All four interfaces use the same engine checkout and dependencies. Install **Node.js 24** and **Git**. The repository is public. The examples below use PowerShell.

```powershell
node --version
git --version
git clone https://github.com/AryanGupta1112/migration-engineer.git
cd migration-engineer
npm ci
npm run demo
```

The bundled demo replays three HTTP requests against Express and Fastify. It needs no model. Install additional tools based on your migration:

| You want to use | Setup |
| --- | --- |
| AI conversion, repair, or Cipher chat | Install and start Ollama. Run `ollama pull qwen2.5-coder:7b` and confirm the model with `ollama list`. |
| Browser verification | Run `npx playwright install chromium` from the engine checkout. |
| Java or Kotlin builds | Install a compatible JDK and Gradle. See [toolchain configuration](docs/getting-started.md). |
| Android builds and runtime checks | Install the Android SDK and `adb`. Boot an emulator before running a native runtime check. |
| VS Code | Install VS Code and ensure `code --version` works in your terminal before installing the extension. |

## Choose an interface

| Interface | Use it for |
| --- | --- |
| [Browser dashboard](#browser-dashboard) | Saved runs, editable plans, diffs, Cipher chat, and verification history |
| [Guided terminal](#guided-terminal) | Interactive setup with keyboard controls and live progress |
| [Scriptable CLI](#scriptable-cli) | Repeatable commands, JSON output, and automation |
| [VS Code extension](#vs-code-extension) | Plan, run, and review a migration in the editor |

### Browser dashboard

The Cipher portrait at `/` uses WebGL 2. Bookmark `/overview` to skip it, or open any tab directly, such as `/migrations`, `/agent`, or `/agent-trace`. Move the pointer or drag to steer the light. Click, tap, or press **Enter** to open Cipher Overview, including while the model is loading. The portrait, fonts, and renderer are served locally. Reduced motion skips assembly and stops the automatic movement.


1. From the engine checkout, run `npm start`. Keep that terminal open while using the dashboard.
2. Open [http://127.0.0.1:4317](http://127.0.0.1:4317). Go to **Migrations** and select **Local repository**.
3. Enter the absolute path to the repository you want to migrate. Choose the source and target technologies and a Git revision. Use `HEAD` for its current committed revision.
4. Choose **Inspect revision** and review the proposed files. Optionally choose an application root and enter browser or HTTP verification steps appropriate to the target.
5. Choose **Run migration**. Open **Verification** or **Journal** for command output. Use **Candidate ZIP** in the run inspector or **Download ZIP** in **Project** to save the candidate.

Use **Settings** to check Ollama health or configure a local OpenAI-compatible gateway. Use **Ask Cipher** to discuss a saved run or review a proposed candidate edit. See [migration and verification](docs/migration-and-verification.md) for selecting scope, writing checks, and recovering interrupted runs.

### Guided terminal

Run this from the engine checkout after `npm ci`:

```powershell
node cli.mjs ui
```

To start the wizard directly from the source repository, link the executable once from the engine checkout:

```powershell
npm link
cd C:\projects\my-app
migration-engineer ui
```

Use the arrow keys and Enter to select the source, target, and action. Press `/` to filter a menu. Press Esc in menus or type `/back` in a text field to revisit a step. Choose the repository, revision, scope, optional ZIP destination and verification JSON, then review the settings before starting. Results and the candidate ZIP location appear in the terminal.

### Scriptable CLI

The CLI is ready after `npm ci`. The commands below run from the engine checkout. If you used `npm link`, replace `node cli.mjs` with `migration-engineer` and run from any directory.

```powershell
node cli.mjs pairs
node cli.mjs plan --from typescript --to javascript --repo C:\projects\my-app --revision HEAD --human
node cli.mjs run --from typescript --to javascript --repo C:\projects\my-app --revision HEAD --output candidate.zip --no-model --human
```

Omit `--human` for JSON results on stdout and progress on stderr. Use `--checks checks.json` to run verification, `--scope src` to limit discovery to a folder, or `--entry src/main.ts` to select one source file. The repository root still supplies the build context. Use an unused filename for `--output`, or omit it to keep the generated ZIP at the path reported by the CLI. CLI and VS Code runs call the engine directly. Saved runs in the web dashboard come from its API.

### VS Code extension

The extension uses the engine installed above. Build and install the VSIX from the engine checkout:

```powershell
cd vscode-extension
npx @vscode/vsce package --allow-missing-repository --skip-license --out ../migration-engineer.vsix
cd ..
code --install-extension migration-engineer.vsix
```

You can also install the resulting file using **Extensions: Install from VSIX…** in VS Code.

1. Open the **source repository** in VS Code with **File → Open Folder**.
2. Press **Ctrl+Shift+P** and run **Cipher: Open Panel**. Select the source workspace folder if prompted.
3. On first use, enter the absolute path to the engine's `cli.mjs`, for example `C:\projects\migration-engineer\cli.mjs`. This is the file in your **engine checkout**.
4. Choose a pair and revision. Click **Inspect plan** to see the files. Attach a verification JSON file if needed.
5. Click **Run migration**, choose a ZIP destination, and follow the build and runtime results in the panel.

If the command is missing after installation, run **Developer: Reload Window**. You can also use **Cipher: Plan migration** and **Cipher: Run migration** to launch VS Code tasks. See the [extension guide](vscode-extension/README.md).

## What you get

- A per-file plan, conversion diffs, project and dependency changes, logs, and verification outcomes.
- A ZIP with the generated target project, including useful partial candidates when available.
- Bounded automatic repairs that can inspect and edit multiple candidate files after supported build failures.
- A Cipher conversation for run questions and reviewed edits that produce a separate candidate.
- Saved dashboard history with pause, resume, retry, and an exportable journal.

The dashboard is a local service. Build and test commands can execute repository scripts. Use trusted inputs and inspect candidates before adopting them.

## Project layout

The [source guide](docs/project-layout.md) maps each interface to its implementation and lists the checks to run after a change.

| Directory | Contents |
| --- | --- |
| `src/web/` | React dashboard, WebGL intro and styles |
| `src/api/`, `src/cli/`, `src/shared/` | HTTP features, terminal UI and dashboard routes |
| `src/engine/`, `src/agent/` | Migration adapters, application assembly, model clients and repairs |
| `src/runtime/`, `src/workflow/` | Candidate isolation, subprocesses, checkpointing and telemetry |
| `scripts/`, `tests/` | Demos, manual checks and automated regressions |
| `fixture/`, `demo-repository/` | Single-file and multi-file Express examples |
| `public/`, `vscode-extension/` | Locally served assets and the standalone VS Code extension |


## Verification

Run these from the engine checkout with Node.js 24. Use a disposable environment for unfamiliar projects because repository scripts run with your account's permissions.

| Command | What it checks |
| --- | --- |
| `npm run build` | Production dashboard bundle |
| `npm test` | Core migration, repair, API, recovery, Tirion adapter and queue tests |
| `npm run test:scale` | Larger repository fixture |
| `npm run check:browser` | Dashboard flow with Playwright |
| `npm run check:tirion` | Live Tirion and Omega fixture after model setup |

GitHub Actions runs the [SonarQube quality gate](docs/sonarqube.md) on pushes to main. Run the checks above separately. A green scan does not establish Android runtime behavior.

## Documentation

- [Android setup, recovery, combined APK and source ZIP](docs/android-emulator.md)
- [Tirion, Omega and Night Shift evidence](docs/nightshift.md)
- [SonarQube setup and troubleshooting](docs/sonarqube.md)

- [Documentation index](docs/README.md)
- [Getting started and toolchains](docs/getting-started.md)
- [Migration, verification, and repair](docs/migration-and-verification.md)
- [Technology coverage and limitations](docs/technology-coverage.md)
- [Public repositories tested and how to reproduce the runs](docs/repository-experiments.md)
- [Architecture, configuration, and API](docs/architecture-and-api.md)
- [Troubleshooting and test commands](docs/troubleshooting.md)

The viserCulator candidate built and passed a real calculator interaction. A separate 258-file fixture verified a chain of 256 imports. The larger repository experiments exposed gaps in Maven dependency migration, Android Gradle assembly, and project-wide typing. The [experiment ledger](docs/repository-experiments.md) records the exact revisions and which stages passed, failed, or were not reached.

## December 22 Express migration run

The [timestamped log](runs/2026-12-22-express/events.jsonl) covers 09:14–15:14 UTC. Of five new Express examples, web-service passed migration verification. Hello-world, route-map, params and resource were blocked. The worker compared web-service and the previously verified downloads candidate against their Express originals for the remainder of the run. All 1,526 HTTP comparisons matched on status and body. See the [morning report](runs/2026-12-22-express/report.json) for the exact timestamps and outcomes.
