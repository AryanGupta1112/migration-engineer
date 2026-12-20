# Troubleshooting

| Symptom | What to check |
| --- | --- |
| Dashboard will not load | Run `npm start` from the engine checkout. Confirm the printed port, Node 24, and whether another process holds the port. |
| Plan is empty or rejects the path | Use an absolute local repository path in the dashboard. Check that the committed files match the source route. Check the revision and any folder scope or entry filter. |
| Planner exceeds the file or source limit | Select a buildable package or directory with **Source folder** or `--scope`. Inspect the new plan before starting. |
| Model is offline | Confirm Ollama is running and `ollama list` includes the configured name. Check the loopback port and saved dashboard settings. |
| Model output is incomplete or invalid | Review the failing file and context size. Reduce the scope, inspect the proposed changes, and use a smaller repair request. |
| npm install fails | Open the first failed command in **Project** or **Verification**. Distinguish unavailable packages, registry settings, and lockfile mismatches. |
| TypeScript build fails after migration | Inspect the changed scripts and TypeScript configuration. viserCulator's `TS18003` came from running `tsc` after the inputs were converted. Axios exposed separate type errors that require broader typing and tooling changes. |
| Gradle cannot resolve classes | Check JDK selection, dependency coordinates, repositories, and source sets. Spring Petclinic showed missing Maven dependency transfer. |
| No Android emulator | Start the emulator, wait for boot, and run `adb devices`. Select the intended serial with `MIGRATION_EMULATOR`. |
| Browser build passes but launch fails | Read page errors and the assertion details. An icon can render as SVG with no visible body text. Test an actual application interaction using configured browser steps. |
| Run stopped after restart | Choose **Resume** for an interrupted job. Use **Cipher Trace** to check its saved stage. Retry starts a fresh attempt. |
| VS Code command is missing | Install the VSIX or reload the VS Code window. Confirm the configured CLI path and Node on PATH. |
| Terminal command is missing | Run `node cli.mjs ui` from the engine folder, or run `npm link` and check your npm executable path. |

## Run local checks

```powershell
npm test
npm run build
npm run demo
npm run demo:repository
npm run check:browser
npm run test:scale
```

Run `node scripts/checks/application-check.mjs --all` to exercise the small direction fixtures with the necessary tools installed. Run `node scripts/checks/chat-edit-check.mjs` to exercise a candidate edit through Agent with local inference. These commands can start subprocesses and temporary servers. Some checks require npm packages, browser binaries, Gradle or Android tooling.

When reporting a failed migration, include the source and target, Git commit, scope, first failed command and its output, model and repair settings, and the check you expected to pass. Use the journal export for events. Avoid sharing credentials, private repository content, and private run databases.
