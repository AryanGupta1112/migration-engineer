# Android emulator and the AnkiDroid pilot

## Prepare a reproducible run

Use Windows, Git, [Tirion and Ollama](nightshift.md), Node.js 24, Android Studio with Java 21, the Android SDK and a dedicated x86_64 AVD. For combined verification name it **MigrationEngineerReview35** and start it as the only device on **emulator-5554**. Start with no AnkiDroid packages or personal data. The combined verifier checks both identifiers even if the dashboard has a custom AVD setting.

From the Cipher checkout, prepare a separate local clone once. If you already have a clone containing the pinned commit, set `$repo` to its absolute path and skip the clone command.

~~~powershell
$repo = Join-Path $HOME 'AnkiDroid-Cipher'
git clone https://github.com/ankidroid/Anki-Android.git $repo
$revision = 'b0e6cfe9a4771852b9d763ddf42e53341e02cce3'
git -C $repo rev-parse --verify "$revision^{commit}"
$env:CIPHER_ANKIDROID_SOURCE = $repo
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:MIGRATION_EMULATOR = 'emulator-5554'
$env:SONAR_PROJECT_KEY = 'AryanGupta1112_migration-engineer'
& "$env:JAVA_HOME\bin\java.exe" -version
$adb = "$env:ANDROID_HOME\platform-tools\adb.exe"
& $adb devices
& $adb -s emulator-5554 emu avd name
& $adb -s emulator-5554 shell pm list packages com.ichi2.anki
$repo
npm run start:tirion
~~~

Check the commit hash, Java version, device and AVD name. The package query should return no matches. Keep the source clone available through integration. Run only one server on port 4317.

## Website controls

In **Android migrations**, select the local repository option. Use the printed absolute path for the repository, **Java** for the source, **Kotlin** for the target and the full hash above for **Branch or commit**. Wait for **AnkiDroid detected**. If offered, **Use verified AnkiDroid revision** fills the hash. A different commit uses standard migration.

Run the smoke test first. Check both baseline and candidate evidence in **Morning report**. Only start the full migration when ready to reserve the emulator. For a combined deliverable, [schedule the separate worker](#combine-passing-changes) after starting the queue.

Open [Android migrations](http://127.0.0.1:4317/android-migrations) on the local Tirion server. **Run smoke test** exercises only the ANR activity. It deliberately freezes a separate test process. **Start migration** asks for confirmation and launches a separate worker. Keep Windows awake. Closing the tab leaves the worker running. Reopening the tab shows the latest queue. A worker crash is shown as interrupted. Choose **Resume checkpoint** after the old worker and pilot exit. Completed batches, verified time and finished pilot results are restored from the event ledger and work.json. An incomplete workspace is retained with an interrupted suffix. A matching baseline checkpoint restores its reports and JVM counts. The unfinished conversion restarts in a fresh checkout. A new queue starts from scratch.

For the same recovery in PowerShell use `node scripts/ankidroid-queue.mjs --resume $run`. The morning report shows results, test counts, repairs and failures, with a downloadable JSON copy.

### Monitoring and manual testing

The [SonarQube Cloud guide](sonarqube.md) explains **Refresh gate**. The page polls every 2.5 seconds for the latest 80 stage entries in the current batch and all batch results. The local evidence folder contains the full logs. The phone is read-only during web queue runs. Automatic tests install and uninstall APKs and may finish between screen refreshes. Check the XML reports for test outcomes.

When idle, **Open verified app** installs a retained successful debug APK on MigrationEngineerReview35. Use **Enable controls** to tap or swipe. **Remove preview** uninstalls this copy and deletes its app data. Configure another dedicated AVD with CIPHER_REVIEW_AVD. Set CIPHER_ANKIDROID_SOURCE before starting the server if your pinned baseline is elsewhere. The five Java sources are test code. This opens a single batch build. For the combined build use **Open final app on emulator**. Expand the phone to dock it beside the workspace, drag the divider to resize it and close the pane to return to the inline view.

Start a dedicated x86_64 Android Virtual Device from Android Studio, with no AnkiDroid installation or personal data. In Cipher, open **Verification**, select **Detect emulators**, then **Start preview**. The panel renders full-screen ADB captures inside a phone frame. It refreshes about every two seconds and releases the feed when you pause or leave the tab. Choose Enable controls to tap, swipe, or use Back, Home and Recent apps. Leave controls disabled while instrumentation is running. Use the emulator window for typing.

Set ANDROID_HOME to your Android SDK directory if adb is not on PATH. Only locally connected emulator serials are accepted by the preview endpoint. The existing generated Android candidate runner also uses SDK-based ADB discovery.

## Run the scoped pilot

The pilot pins AnkiDroid to b0e6cfe9a4771852b9d763ddf42e53341e02cce3. It builds the Play debug variant and runs its existing TestInputMethodControlTest against the baseline. After that passes, Omega asks Tirion to translate the Java test input method to Kotlin in a separate checkout and runs the same test again. The pilot preserves logs, the candidate checkout and Omega checkpoints at the supplied output path. Choose a new path for each run.

~~~powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA/Android/Sdk"
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
& "$env:ANDROID_HOME/platform-tools/adb.exe" devices
$env:MIGRATION_EMULATOR = 'emulator-5554'
node scripts/tirion.mjs --ankidroid "$env:TEMP/cipher-ankidroid-verification"
~~~

See [Tirion setup](nightshift.md) for the local coding model. The pinned Gradle wrapper requires a JetBrains Java 21 runtime. Allow the first Gradle build to provision its dependencies. The pilot uninstalls its debug app and test APK between checks, so use a dedicated emulator and avoid running other Android jobs on it.

This is one scoped migration, with a full application build as the gate. Start the six-hour Nightshift run only after baseline and candidate instrumentation results both pass and there is enough independent migration work queued for the unattended window.

## Unattended batch queue

The pinned commit has five Java files. The queue uses each as a separate batch. Two instrumented tests exercise Android test helpers. Three batches target JVM test sources or their helpers and run the relevant JVM test plus Android instrumentation as a smoke check. The queue has a second proposal attempt after a candidate failure. Review conversions of test code for equivalent assertions.

Save the passing manual pilot evidence from `%LOCALAPPDATA%\Cipher\ankidroid-pilot-evidence`. Its Kotlin file and tracked patch together describe the manually repaired candidate.

~~~powershell
# Run from the Cipher checkout after preparing the environment above.
$env:ANDROID_HOME = "$env:LOCALAPPDATA/Android/Sdk"
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:MIGRATION_EMULATOR = 'emulator-5554'
$env:CIPHER_ANKIDROID_SOURCE = $repo
$run = "$env:LOCALAPPDATA/Cipher/ankidroid-queue-$(Get-Date -Format yyyyMMdd-HHmmss)"
node scripts/ankidroid-queue.mjs --run $run
~~~

Use one dedicated emulator, leave the panel controls disabled, and keep the machine awake. The optional local source path avoids another network clone. Omit it to fetch the pinned commit from GitHub. Use `--smoke` in place of `--run` with a fresh output directory for the first queue batch. The website smoke test explicitly selects `anr-test-activity`. Prefer the website for combined builds because it supplies the selection metadata required by the integration worker.

The output directory contains `events.jsonl`, per-batch stage logs and build logs, checkpoint databases, candidate workspaces, and `summary.json`. Follow the log with `Get-Content "$run/events.jsonl" -Wait` in another PowerShell window. Completed runs record whether real batch work reached six hours. Only the elapsed time of passed batches counts toward the target. Cipher stops after the batch crossing six hours, after three consecutive blocked batches, or on exhaustion. Blocked batches or insufficient duration make the full command exit nonzero. There is no idle padding. The queue does not prove six hours until measured.

### Extra migration work

The two Java client tests stay in place so Java interoperability is still tested. Their Kotlin equivalents run alongside them. The rest of the queue targets distinct Kotlin test files from the same commit. Plain JUnit 4 tests move to Jupiter, including setup and teardown. Eligible Hamcrest scalar comparisons move to Kotlin test assertions. Each batch starts from the pinned revision independently. The independent results become inputs to the optional combined build below.

Tirion receives the relevant lines, with the proposed replacements checked against deterministic rules. The strategy identifies a rule-based fallback when the proposal is unusable. Each batch builds the app, runs the selected JVM class and emulator smoke test on baseline and candidate, and compares JVM test counts. Successful extra batches in full mode keep original.kt, migrated.kt, reports, logs and checkpoints and discard the two disposable build trees. Keep sufficient free space for failed batches and the first five workspaces.

To isolate a single batch, use a fresh folder with this command after setting the environment above.

~~~powershell
node scripts/ankidroid-queue.mjs --batch "$env:TEMP/cipher-single-$(Get-Date -Format yyyyMMdd-HHmmss)" anr-test-activity
~~~

Find batch names in scripts/checks/ankidroid-batches.json. Additional tests use test-001 onward in scripts/checks/ankidroid-tests.json order. Regenerate the latter only from the pinned clean checkout with `node scripts/checks/ankidroid-tests.mjs $env:CIPHER_ANKIDROID_SOURCE`. Discovery syntax-checks edits. Runtime results are recorded separately.

### Input method repair and evidence

For the pinned input-method batch, Cipher configures the candidate AndroidTest Kotlin compiler to omit generated null assertions because the standalone service process lacks the Kotlin runtime. This affects all AndroidTest sources in the candidate AnkiDroid module. Production compilation is unchanged.

After two failed Tirion attempts, including timeouts, the runner can reuse the manually repaired Kotlin source from `%LOCALAPPDATA%\Cipher\ankidroid-pilot-evidence\TestInputMethod.kt`. The local file must match the pinned SHA-256. It is not bundled. Without it, failed proposals leave the batch blocked. Cipher builds and tests the replacement in the candidate workspace. Check `results[].strategy` in `summary.json` before reporting a pass. A reviewed fallback pass demonstrates replay of a human repair. It does not demonstrate autonomous code generation. Inspect `proposal-*.kt`, `failure-*.txt` and the numbered Gradle logs in the batch folder.

## Combine passing changes

The full website queue records its selection in `selection.json`. The integration panel monitors a separate process. **Start that process once** if the panel says **No integration scheduled** and you want combined output. Skip this step for single checks. Do not launch another worker if one is already waiting or building.

Open a second PowerShell window in the Cipher checkout. Copy the full queue folder from **Local logs and evidence** when prompted. Use the original queue directory, without a suffix or enclosing quotes.

~~~powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$run = Read-Host 'Full queue directory'
Get-Content (Join-Path $run 'selection.json')
node scripts/ankidroid-combine.mjs --wait "$run"
~~~

Keep the window open. The worker checks for `queue-finished` every 30 seconds before using Gradle or the emulator. If scheduling for the first time after completion, use `--build` instead of `--wait`. For a read-only plan use `--inspect`. The worker creates a new sibling directory named after the queue with `-combined` appended. An existing output directory prevents a fresh build. Preserve its logs and confirm the worker has exited before moving it aside for a deliberate retry.

| Panel or file | What it establishes |
| --- | --- |
| Queue time remaining | Estimate based on completed batches. Final integration takes additional time. |
| Eligible batches and changes merged | Only passing changes are considered. The worker rejects overlapping targets, inconsistent baselines and conflicting Gradle edits. |
| `plan.json`, `project/` | Selected tests and files, plus a separate checkout with a local commit per change. |
| `integration.log`, `gradle.log` | Integration stages and combined build diagnostics. Check these if the panel says **Stopped**. |
| `source.zip` | Combined source archived before verification. Availability alone does not establish a passing build. |
| `verified.apk` | Play debug x86_64 APK copied after the combined build and selected test counts pass. |

Once **Verified** appears, download the APK and ZIP. Choose **Open final app on emulator**, confirm installation, start preview and enable controls. Remove the preview before another automated run. The application includes the integrated test migrations. Test-only edits can leave the installed UI identical to the baseline. A verified subset does not establish that all 150 batches ran or that all production code was converted.

### Review evidence

In a separate terminal set `$run` to the queue folder as above. The following commands only read results.

~~~powershell
Get-Content (Join-Path $run 'events.jsonl') -Tail 10
if (Test-Path (Join-Path $run 'summary.json')) {
    $summary = Get-Content (Join-Path $run 'summary.json') -Raw | ConvertFrom-Json
    $summary | Select-Object passedMs, requiredMs, metDuration
    $summary.results | Format-Table name, status, strategy, message
}
~~~

Check blocked batches separately from `metDuration`. Keep the downloaded morning report, event ledger, individual XML reports and combined logs together. Test counts can include repeated executions of the same smoke test. Review paths and source permissions before sharing any evidence.
