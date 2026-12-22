# SonarQube Cloud

[Project dashboard](https://sonarcloud.io/project/overview?id=AryanGupta1112_migration-engineer) · [Main branch](https://sonarcloud.io/dashboard?id=AryanGupta1112_migration-engineer&branch=main) · [Workflow history](https://github.com/AryanGupta1112/migration-engineer/actions/workflows/sonar.yml)

Cipher runs locally. GitHub Actions checks the engine on SonarQube Cloud. The dashboard reads the latest main-branch result independently of the migration worker. A passing gate describes Cipher at the analyzed revision. It says nothing about an external repository, generated APK or individual migration.

## Read the gate locally

In the PowerShell window used to launch Cipher, set the public key before starting the server. If a migration is active, wait until it finishes before changing the server environment.

```powershell
$env:SONAR_PROJECT_KEY = 'AryanGupta1112_migration-engineer'
npm run start:tirion
```

For direct inference use `npm start` instead. Open [Android migrations](http://127.0.0.1:4317/android-migrations) and choose **Refresh gate** in the morning report. To check independently from another terminal, run

```powershell
Invoke-RestMethod 'http://127.0.0.1:4317/api/night-shift/sonar' |
    Select-Object status, link, conditions
```

Public results need no local token. GitHub Actions secrets and variables are unavailable to the local Node process. For private results, supply a read-authorized `SONAR_TOKEN` through a secure environment. Never paste credentials into documentation, browser settings or logs.

## Configure a fork

1. Import the repository into SonarQube Cloud and check that the main branch is named `main`. Disable **Automatic Analysis** under **Administration → Analysis Method** when using the CI scanner.
2. In GitHub **Settings → Secrets and variables → Actions**, add repository secret `SONAR_TOKEN` with analysis permission. Add repository variables `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY`. Use the fork's own keys. The upstream values are `aryangupta1112` and `AryanGupta1112_migration-engineer`.
3. Push to main or choose **Actions → Cipher quality gate → Run workflow** on main. The [workflow](../.github/workflows/sonar.yml) checks out full history and waits for the remote gate. Inspect the scanner log and compare its commit with the GitHub run.
4. Set the local key to the same project. Update upstream links and the README badge if publishing a fork.

[Scanner configuration](../sonar-project.properties) includes `src`, `scripts`, `server.mjs` and `vscode-extension` as source, with `tests` classified separately. The workflow runs the maintained Node test suite and imports its LCOV report. The Diary rehearsal/emulator scripts are excluded from line coverage because they require a local Android SDK, AVD, and device. The React migration monitor is also excluded from Node coverage because it requires browser execution. All remain included in static analysis. Run [local verification](../README.md#verification) separately for hardware and browser checks.

## Interpret results

| Result | Next step |
| --- | --- |
| `OK` | Confirm the analyzed commit matches the version under review. |
| `ERROR` | Review failed conditions in Cloud, fix the findings and scan the updated commit. |
| `NONE` | Check the branch and analysis history before claiming a pass. |
| Not configured | Set the project key in the server's launch environment. |
| Unavailable | Check connectivity and the project key. For HTTP 401 or 403, check access and token permissions. |

For a historical example, [GitHub run 50805275958](https://github.com/AryanGupta1112/migration-engineer/actions/runs/50805275958) passed after switching from automatic analysis to CI. Use the live dashboard for current status.
