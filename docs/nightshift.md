# Night Shift with Tirion and Omega

[WeMakeDevs Night Shift](https://www.wemakedevs.org/hackathons/nightshift) distinguishes building the project with Sonar's Tirion from running agents on Future AGI's Omega. A runtime integration alone cannot establish who built the software.

## Run locally

Install Node 24, Git, [Ollama](https://ollama.com/) and the [Tirion CLI](https://github.com/tirioncode/tirion). In the project directory run:

~~~powershell
npm ci
ollama pull qwen2.5-coder:7b
ollama list
tirion --version
~~~

For a normal CLI installation, configure Tirion with a local Ollama profile. Follow the [local model guide](https://www.tirioncode.com/docs/local-models/). An example user settings file for the tested model follows. Merge with existing settings rather than replacing them.

~~~toml
[provider_profiles.ollama]
authentication = { primary = { source = "none" } }

[model_profiles.local]
provider_profile = "ollama"
base_model = "qwen2.5-coder:7b"

[roles]
build = "local"
~~~

For a custom executable set `CIPHER_TIRION_BIN` to the absolute executable path. The launcher also recognizes the private Windows installation at `%LOCALAPPDATA%\Programs\Cipher-Tirion\0.5.0.983\tirion.exe` and uses `%LOCALAPPDATA%\Cipher\tirion` for its dedicated Tirion home. The tested version is 0.5.0.983. The executable and personal settings are outside Git.

~~~powershell
npm run check:tirion
npm run start:tirion
~~~

The first command creates a disposable Git repository, forces model-assisted Express conversion, checks for a real Tirion session and Omega checkpoints, verifies the original file is unchanged, and compares the candidate with a baseline HTTP request. It removes its temporary fixture and ZIP. The second command starts the dashboard. Stop any previous server on the same port first. For a separate test instance set a different PORT and MIGRATION_DB before starting.

Visit Settings to confirm the coding agent, then start a repository migration with model assistance enabled. Select Tirion in the Journal event filter to see session IDs and timings for proposals made during Omega execution. The bundled demo and deterministic transforms can finish without a model call. The coding agent is selected at startup. Keep that configuration on restart. The ordinary `npm start` path keeps direct inference by default.

## Execution and privacy

Omega runs the migration graph. When the engine requests a model-generated conversion, a repair or a reviewed file edit, [the adapter](../src/agent/tirion.mjs) invokes [Tirion headless](https://www.tirioncode.com/docs/automation/) with stdin, Ask mode, manual access, offline mode and fail-on-ask. It uses a fresh directory, caps the prompt, output, time and number of requests, and never runs a shell command supplied by the model. Tirion may retain prompts, code and diagnostics in local session storage. Use trusted repositories. Ordinary conversation continues through the dashboard's selected model provider.

The CLI proposes content. Cipher applies its existing syntax checks, candidate edit policy, builds and configured verification. Errors do not trigger a silent fallback to another coding agent. A completed Tirion session only means an answer was returned. An Omega execution can also finish successfully while recording a blocked migration. Always inspect the candidate outcome.

## Evidence and limits

Codex built the initial application and the adapter wiring. Tirion running Qwen through Ollama drafted response parsing logic and test cases that were reviewed and corrected, and generated candidate code in a live Omega workflow. The supplied smoke check exercises one small Express fixture. It does not demonstrate six hours of autonomous operation.

### Submission evidence

Check the [event rules](https://www.wemakedevs.org/hackathons/nightshift) before submitting. The organizers require Tirion as the main development tool. Share the development history above with them and confirm eligibility before relying on the runtime integration.

- Link the [public source](https://github.com/AryanGupta1112/migration-engineer), exact Git commit and [main quality gate](sonarqube.md). Record the scan for the submitted commit.
- Save actual Tirion development sessions and Omega execution evidence. Identify deterministic edits, model proposals and reviewed fallbacks separately.
- Capture an uninterrupted six-hour autonomous window with timestamps, no operator input and real work. Preserve the [queue logs and report](android-emulator.md#combine-passing-changes). A resumed queue can accumulate six hours across interruptions. Its counter alone cannot establish uninterrupted operation.
- Demonstrate a separate mid-job interruption and recovery. Show the last completed batch before stopping the worker, then the restored checkpoint and next unfinished work after resume. Closing the browser leaves the worker running.
- Record a demo of up to three minutes showing development, agent execution, recovery and the actual output. Complete the event feedback form. Remove personal paths, tokens and private source from shared evidence.

Cipher does not submit entries or enforce event eligibility.

### Recording and artifact checklist

Use [Android migrations](http://127.0.0.1:4317/android-migrations) → **Download timestamped logs** and choose the run by folder ID. The JSONL file merges queue and stage events in UTC order. Ordinary migrations have **Journal → Export JSON**. Retain raw Gradle outputs separately. Review logs for local paths and sensitive content before sharing.

| Demo time | Evidence to show |
| --- | --- |
| 0:00–0:35 | Original problem, committed source and a real Tirion development session |
| 0:35–1:10 | Omega stages, live work and timestamps from the unattended job |
| 1:10–1:50 | [Recovery rehearsal](diary.md), worker exit, restored checkpoint and the next file |
| 1:50–2:35 | Candidate installation, saved entry after restart, report and limitations |
| 2:35–3:00 | Repository, matching SonarQube result, log download and outstanding risks |

Keep the recovery video and unattended evidence distinct. Never concatenate rehearsals, count waiting on a person as autonomous work or treat an old passing scan as proof for a new commit. Before the [event deadline](https://www.wemakedevs.org/hackathons/nightshift), verify all shared links while signed out and complete the organizer's feedback form.
