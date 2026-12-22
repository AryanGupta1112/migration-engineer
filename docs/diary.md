# Diary Android rehearsal

The reference is [BillTheFarmer/diary at e2c3686](https://github.com/BillTheFarmer/diary/tree/e2c3686bf505ae98ce45222874850869bac40410). Its 11 Java sources include the main activity, editor, settings, widgets and a support file provider. The candidate preserves the original Android project and uses Kotlin 2.2.21 with JVM target 11. Retain upstream notices and review the included GPL license before distributing the application.

## Autonomous run from Java

The dashboard uses [the Diary worker](../scripts/diary/run.mjs) for Java → Kotlin at this exact commit. **Run pilot** checks one fresh conversion. **Start migration** adds the extended comparison suite. Both clone from the selected local repository into a new directory, ignoring uncommitted files. Neither command reads the manually reviewed Kotlin tree.

Use Windows with Android Studio Narwhal 3 Feature Drop 2025.1.3 (build 251), its Java 21 runtime, SDK platform 35, a running English x86_64 AVD named `MigrationEngineerReview35` on `emulator-5554`, and [Tirion configured for Ollama](nightshift.md). The Studio bridge relies on version-specific Java PSI and Kotlin plugin APIs. Use only this disposable AVD. Installation replaces existing debug builds with the same application ID. Keep the device unlocked and other jobs stopped.

From the engine directory, after `npm ci`, use PowerShell. Skip cloning if the folder already exists at this revision.

~~~powershell
$source = "$env:LOCALAPPDATA\Cipher\Diary-source"
git clone https://github.com/BillTheFarmer/diary.git $source
git -C $source checkout --detach e2c3686bf505ae98ce45222874850869bac40410
$env:PORT = '4398'
$env:MIGRATION_DB = "$env:LOCALAPPDATA\Cipher\diary-controls.sqlite"
$env:SONAR_PROJECT_KEY = 'AryanGupta1112_migration-engineer'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
& "$env:ANDROID_HOME\platform-tools\adb.exe" devices
$source
npm run start:tirion
~~~

Open [Android migrations](http://127.0.0.1:4398/android-migrations) and enter the printed absolute path under **Repository folder**. Select **Java**, **Kotlin**, and the full SHA above under **Branch or commit**. Wait for **Diary detected**. Do not start a second server if this one is running.

Omega coordinates inspection, planning, migration and verification. The worker builds and tests Java first. Tirion translates AboutPreference. A headless Android Studio profile converts the other ten files, then the worker applies pinned interoperability rules and compiler diagnostics. AboutPreference has up to two repair attempts. The worker builds the APK, archives tracked source and reruns the emulator checks. Review generated code before distribution. This is version-specific automation and does not promise that a different commit will work.

The extended workload compares historical entry navigation and reading across 24 dates, two Markdown preferences, three layouts (plain, Markdown, both), and three content types. The 432 possible pairs include leap days, year boundaries and multilingual text. Each pair checks both builds against the expected result. Cipher stops after the pair crossing six hours from worker start, or inventory exhaustion. Failed comparisons remain in the report while later cases continue. A short or blocked run fails. To resume a failed extended comparison from the engine folder use `node scripts/diary/supervise.mjs --retry-checks - DIARY_FOLDER_NAME`. This preserves successful checks and previous active time. A manual restart is not uninterrupted evidence. There is no idle padding. A pilot cannot certify a six-hour capture.

Look in `%LOCALAPPDATA%\Cipher\diary-<UTC timestamp>` for the UTC event stream, compiler output, Tirion proposal, Omega checkpoints, source ZIP, debug APK and extended comparison JSON. The dashboard shows the latest run and exports individual logs. A completed core build can have a failed extended comparison. Inspect the final status before sharing. The separate recovery demonstration below does not resume a crashed extended run.

## Controlling a new dashboard run

Use **Pause** to finish the current operation and wait at a safe checkpoint. Keep the worker running. **Resume checkpoint** continues from there. **Stop migration** ends the run at a checkpoint and retains the files and log. Stopped runs are terminal. Closing the tab does not stop a worker.

The supervisor automatically restarts an unexpectedly exited worker once. If both processes exit, open the dashboard and use **Resume checkpoint** on the interrupted run. SQLite records completed baseline, proposal, package, emulator and comparison steps. Unfinished package assembly can rebuild in a fresh checkout. Each recovery starts a new Omega execution using the saved step results. Compilation failures and failed checks are recorded separately from worker crashes.

The active counter updates at checkpoints. Paused time and downtime do not count. User actions are timestamped, so keep the official unattended window free of manual interventions. Earlier runs without a control database cannot be resumed with these controls.

## Original conversion scope

Tirion generated the initial About preference. Android Studio's Java-to-Kotlin converter produced the other ten drafts. Compiler-driven repairs and manual edits addressed overrides, nullability, collections and Android callbacks. A save/reload check found a startup crash because Java's regex split was translated to Kotlin's literal split. Both date parsers were corrected. This is a reviewed conversion.

Cipher's generic Java → Kotlin model path separately segments single classes over 48,000 bytes up to 256 KiB. It keeps complete class members together, repeats imports and the class header, combines Kotlin imports and companion members, and checks method names and syntax. The main Diary class split into 12 requests in a planning check. Large individual members or complex top-level declarations can still block conversion. This check did not regenerate the full app through 12 model calls.

## Reproduce recovery using the reviewed files

Use the [Android prerequisites](android-emulator.md) on Windows. Run from the Cipher checkout after installing dependencies. Supply the trusted working tree containing the reviewed Kotlin files and updated build.gradle. Its Git HEAD must still be the pinned Java revision. A fresh upstream clone alone lacks the reviewed edits. To reconstruct the working tree, extract the reviewed source ZIP into a new folder, then clone the original repository separately, check out the pinned commit, and copy the Kotlin files and build.gradle over the clone. The worker removes corresponding Java files only in its own copy.

~~~powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$reviewed = Read-Host 'Absolute path of the reviewed working tree'
node scripts/diary-rehearsal.mjs --recovery-demo "$reviewed"
~~~

The local supervisor starts a real Omega workflow. After five reviewed files are applied, the worker records a planned interruption and exits with code 86. The supervisor starts another process. It resumes the graph from SQLite, compares completed Kotlin files with the reviewed input, applies files six through eleven and runs Gradle. Use `--reviewed` to skip the interruption. This focused demo exercises the planned checkpoint boundary. It does not simulate operating-system failure or automatically recover from every possible exit.

Use the printed folder name in the following command. Only use the dedicated **MigrationEngineerReview35** emulator on **emulator-5554** with no personal data. The check replaces the debug app, uses its private storage and restores its previous preferences on normal exit or a caught failure. Keep other Android jobs stopped. The UI test expects the English layout used in the rehearsal.

~~~powershell
$id = Read-Host 'Diary folder name beginning with diary-'
node scripts/checks/diary-emulator.mjs $id
$dir = Join-Path "$env:LOCALAPPDATA\Cipher" $id
Get-Content "$dir\events.jsonl" -Tail 12
~~~

Keep `source.zip`, `Diary-debug.apk`, `gradle.log`, `events.jsonl` and the SQLite checkpoints. Check the final emulator events separately from build completion. The log retains failed attempts. This check covers editor persistence, Settings and About. It does not certify calendars, widgets, backup, shared storage, media or every device configuration. A short reviewed replay cannot establish six hours of unattended migration.
