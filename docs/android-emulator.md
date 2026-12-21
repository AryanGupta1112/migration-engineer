# Android emulator and the AnkiDroid pilot

## Website controls

Open [Android migrations](http://127.0.0.1:4317/android-migrations) on the local Tirion server. **Run smoke test** exercises only the ANR activity. It deliberately freezes a separate test process. **Start migration** asks for confirmation and launches a separate worker. Keep Windows awake. Closing the tab leaves the worker running. Reopening the tab shows the latest queue. A worker crash is shown as interrupted. Choose **Resume checkpoint** after the old worker and pilot exit. Completed batches, verified time and finished pilot results are restored from the event ledger and work.json. An incomplete workspace is retained with an interrupted suffix. A matching baseline checkpoint restores its reports and JVM counts. The unfinished conversion restarts in a fresh checkout. A new queue starts from scratch.

For the same recovery in PowerShell use `node scripts/ankidroid-queue.mjs --resume $run`. The morning report shows results, test counts, repairs and failures, with a downloadable JSON copy.

### SonarQube Cloud

Import the Cipher repository into SonarQube Cloud. Set the GitHub Actions secret SONAR_TOKEN and variables SONAR_ORGANIZATION and SONAR_PROJECT_KEY. Push the workflow to main and run Cipher quality gate. For the dashboard set SONAR_PROJECT_KEY and, for private access, SONAR_TOKEN in the server environment before startup. Refresh gate reads the Cloud main branch status. This scan covers Cipher, not the external AnkiDroid workspaces.

The page polls every 2.5 seconds for the latest 80 stage entries in the current batch and all batch results. The local evidence folder contains the full logs. The phone is read-only during web queue runs. Automatic tests install and uninstall APKs and may finish between screen refreshes. Check the XML reports for test outcomes.

When idle, **Open verified app** installs a retained successful debug APK on MigrationEngineerReview35. Use **Enable controls** to tap or swipe. **Remove preview** uninstalls this copy and deletes its app data. Configure another dedicated AVD with CIPHER_REVIEW_AVD. Set CIPHER_ANKIDROID_SOURCE before starting the server if your pinned baseline is elsewhere. The five Java sources are test code. The preview is a single debug app with unchanged production features.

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
Set-Location C:\Users\Lenovo\nightshift-agent\migration-engineer
$env:ANDROID_HOME = "$env:LOCALAPPDATA/Android/Sdk"
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:MIGRATION_EMULATOR = 'emulator-5554'
$env:CIPHER_ANKIDROID_SOURCE = "$env:TEMP/cipher-anki-verified-pilot/baseline"
$run = "$env:LOCALAPPDATA/Cipher/ankidroid-queue-$(Get-Date -Format yyyyMMdd-HHmmss)"
node scripts/ankidroid-queue.mjs --run $run
~~~

Use one dedicated emulator, leave the panel controls disabled, and keep the machine awake. The optional local source path avoids another network clone. Omit it to fetch the pinned commit from GitHub. Use `--smoke` in place of `--run` and a fresh output directory to exercise one batch.

The output directory contains `events.jsonl`, per-batch stage logs and build logs, checkpoint databases, candidate workspaces, and `summary.json`. Follow the log with `Get-Content "$run/events.jsonl" -Wait` in another PowerShell window. Completed runs record whether real batch work reached six hours. Only the elapsed time of passed batches counts toward the target. Cipher stops after the batch crossing six hours, after three consecutive blocked batches, or on exhaustion. Blocked batches or insufficient duration make the full command exit nonzero. There is no idle padding. The queue does not prove six hours until measured.

### Extra migration work

The two Java client tests stay in place so Java interoperability is still tested. Their Kotlin equivalents run alongside them. The rest of the queue targets distinct Kotlin test files from the same commit. Plain JUnit 4 tests move to Jupiter, including setup and teardown. Eligible Hamcrest scalar comparisons move to Kotlin test assertions. Each batch starts from the pinned revision independently. This produces separate reviewable changes rather than one cumulative branch.

Tirion receives the relevant lines, with the proposed replacements checked against deterministic rules. The strategy identifies a rule-based fallback when the proposal is unusable. Each batch builds the app, runs the selected JVM class and emulator smoke test on baseline and candidate, and compares JVM test counts. Successful extra batches in full mode keep original.kt, migrated.kt, reports, logs and checkpoints and discard the two disposable build trees. Keep sufficient free space for failed batches and the first five workspaces.

To isolate a single batch, use a fresh folder with this command after setting the environment above.

~~~powershell
node scripts/ankidroid-queue.mjs --batch "$env:TEMP/cipher-single-$(Get-Date -Format yyyyMMdd-HHmmss)" anr-test-activity
~~~

Find batch names in scripts/checks/ankidroid-batches.json. Additional tests use test-001 onward in scripts/checks/ankidroid-tests.json order. Regenerate the latter only from the pinned clean checkout with `node scripts/checks/ankidroid-tests.mjs $env:CIPHER_ANKIDROID_SOURCE`. Discovery syntax-checks edits. Runtime results are recorded separately.

### Input method repair and evidence

For the pinned input-method batch, Cipher configures the candidate AndroidTest Kotlin compiler to omit generated null assertions because the standalone service process lacks the Kotlin runtime. This affects all AndroidTest sources in the candidate AnkiDroid module. Production compilation is unchanged.

After two failed Tirion attempts, including timeouts, the runner can reuse the manually repaired Kotlin source from `%LOCALAPPDATA%\Cipher\ankidroid-pilot-evidence\TestInputMethod.kt`. The local file must match the pinned SHA-256. It is not bundled. Without it, failed proposals leave the batch blocked. Cipher builds and tests the replacement in the candidate workspace. Check `results[].strategy` in `summary.json` before reporting a pass. A reviewed fallback pass demonstrates replay of a human repair. It does not demonstrate autonomous code generation. Inspect `proposal-*.kt`, `failure-*.txt` and the numbered Gradle logs in the batch folder.
