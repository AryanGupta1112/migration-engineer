# Migration Engineer for VS Code

Run **Migration Engineer: Open Panel** for the editor interface. Choose a pair and revision, inspect the file plan, then run and save a candidate ZIP. The panel shows runtime results and process output. Use **Choose verification JSON** to attach checks.

In an interactive terminal, run `migration-engineer ui` for guided setup. Running `migration-engineer` with no arguments also opens the terminal interface. The `plan` and `run` commands still support scripting.

Use the arrow keys to navigate and press `/` to filter a list. The review screen shows your selections before starting. Set `MIGRATION_REDUCE_MOTION=1` for a stationary cat or `NO_COLOR=1` to disable colors.

Open a Git repository as a workspace folder. Run **Migration Engineer: Plan migration** or **Migration Engineer: Run migration** from the Command Palette. Choose a migration pair and committed revision. The first use asks for the absolute path to the installed engine's cli.mjs. The engine requires Node.js 24, Git, and its npm dependencies.

The run command writes a ZIP to the chosen location and shows progress, build output and runtime results in the VS Code task terminal. You can supply a JSON file with browser steps or HTTP scenarios. Model-assisted conversion and repair use Ollama by default or the engine's configured OpenAI-compatible endpoint. Builds run in a candidate directory and can execute project scripts. Use repositories you trust.

From the engine directory, run `npm link` to make the executable available in your terminal.

```powershell
migration-engineer pairs
migration-engineer plan --from typescript --to javascript --repo .
migration-engineer run --from typescript --to javascript --repo . --output candidate.zip
```

Use `--checks checks.json` to replay runtime checks, `--attempts 4 --budget 240` to configure repair, and `--no-model` for conversion without model calls. The model can propose edits to existing candidate files using build diagnostics. Each accepted edit is followed by another build and the configured runtime checks.

