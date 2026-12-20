# Migration Engineer

Migrate a committed repository into a separate candidate project. Inspect the migration plan, build the candidate with its target toolchain, and review the results and downloadable ZIP in a web dashboard, terminal, or VS Code.

Migration Engineer registers 34 directions across languages, server frameworks, web frameworks, and mobile targets. Express → Fastify has the established converter. Most other routes are experimental. A successful build or smoke check verifies only the exercised behavior. See [technology coverage](docs/technology-coverage.md) and the [public repository experiments](docs/repository-experiments.md) for concrete results.

## Quick start

Use Node.js 24 and Git. Clone this private repository from an account with access, then run:

```powershell
npm ci
npm run demo
npm start
```

Open [http://127.0.0.1:4317](http://127.0.0.1:4317), go to **Migrations**, and choose a committed local repository. Inspect the plan, select files, and configure checks. The original checkout is read at its Git revision, and the generated files are written into a candidate workspace.

For AI-assisted conversion or repair, start Ollama and run `ollama pull qwen2.5-coder:7b`. For browser verification, run `npx playwright install chromium` if needed. JVM and Android targets need additional toolchains described in [Getting started](docs/getting-started.md).

## Choose an interface

| Interface | Entry point |
| --- | --- |
| Dashboard | `npm start`, then open [the dashboard](http://127.0.0.1:4317) |
| Guided terminal | `node cli.mjs ui`, or `migration-engineer ui` after `npm link` |
| Scripts and CI | `node cli.mjs pairs`, `node cli.mjs plan`, or `node cli.mjs run` |
| VS Code | Install the [extension](vscode-extension/README.md) and run **Migration Engineer: Open Panel** |

```powershell
node cli.mjs plan --from typescript --to javascript --repo C:\projects\my-app
node cli.mjs run --from typescript --to javascript --repo C:\projects\my-app --output candidate.zip --no-model --human
```

For a larger checkout, start with a source folder or `--scope`. A scope limits which files are selected. The repository root still supplies the build context.

## What you get

- A per-file plan, conversion diffs, project and dependency changes, logs, and verification outcomes.
- A ZIP with the generated target project, including useful partial candidates when available.
- Bounded automatic repairs that can inspect and edit multiple candidate files after supported build failures.
- An Agent conversation for run questions and reviewed edits that produce a separate candidate.
- Saved dashboard history with pause, resume, retry, and an exportable journal.

The dashboard is a local service. Build and test commands can execute repository scripts. Use trusted inputs and inspect candidates before adopting them.

## Documentation

- [Documentation index](docs/README.md)
- [Getting started and toolchains](docs/getting-started.md)
- [Migration, verification, and repair](docs/migration-and-verification.md)
- [Technology coverage and limitations](docs/technology-coverage.md)
- [Public repositories tested and how to reproduce the runs](docs/repository-experiments.md)
- [Architecture, configuration, and API](docs/architecture-and-api.md)
- [Troubleshooting and test commands](docs/troubleshooting.md)

The viserCulator candidate built and passed a real calculator interaction. A separate 258-file fixture verified a chain of 256 imports. The larger repository experiments exposed gaps in Maven dependency migration, Android Gradle assembly, and project-wide typing. The [experiment ledger](docs/repository-experiments.md) records the exact revisions and which stages passed, failed, or were not reached.
