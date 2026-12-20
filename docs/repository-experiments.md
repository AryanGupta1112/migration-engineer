# Public repository experiments

This ledger covers every public GitHub checkout recorded in the project experiments. The counts below are the files matched during planning for the specified route. Selected counts are planner suggestions, not completed conversions. The scale experiments used shallow checkouts and did not exercise the whole application for every repository.

| Repository and revision | Route | Matching / selected | What actually ran |
| --- | --- | ---: | --- |
| [visernic/viserCulator](https://github.com/visernic/viserCulator/tree/1208657061245589d926b0527c6bf5907ded1434) | TypeScript → JavaScript | 2 / 2 | Both files converted. The first build failed. The fixed retry installed, built and passed the calculator interaction. A later CLI run built and launched the candidate. |
| [angular/angular](https://github.com/angular/angular/tree/8fcdd696dbbdf86276eeb8afe25413fa11e76115) | Angular → React | 7,202 / 4,622 | Repository-wide planning and a component probe. Archive staging was fixed. The icon candidate installed and built, then failed the default visible-text launch check. |
| [mattermost/mattermost-mobile](https://github.com/mattermost/mattermost-mobile/tree/a0149149ea4370d45e0528041ebf844d70d83658) | React Native → Android | 3,807 / 2,187 | Repository-wide planning and a component translation. Windows archive extraction failed on a tracked symlink. Extraction passed after the fix. No full Android build or runtime pass was recorded. |
| [expressjs/express](https://github.com/expressjs/express/tree/43fca52d28a422c8be48fd489cbd4f2d6152bab6) | Express → Fastify | 142 / 54 | Partial conversion of `examples`. npm rejected the Handlebars version under the registry date constraint. A single-example retry reached install and failed. |
| [spring-projects/spring-petclinic](https://github.com/spring-projects/spring-petclinic/tree/3be767b4d6ebde5e331302c546d31a3e6884737c) | Java → Kotlin | 50 / 50 | The main class translated. Gradle compilation failed on unresolved Spring imports. The generated Gradle manifest lacked the Maven dependencies and the entry repair did not recover the build. |
| [android/nowinandroid](https://github.com/android/nowinandroid/tree/2982e63cb691ad49cd009aab43dc206fee6699c2) | Kotlin → Java | 310 / 310 | A ViewModel translated and extraction passed after the symlink fix. The JVM generator could not find a Java main entry. No Android application migration was verified. |
| [axios/axios](https://github.com/axios/axios/tree/d0b4227ce75fd93ff069aecda4b45361db4371cb) | JavaScript → TypeScript | 233 / 233 | Converted all 233 matching files and installed dependencies. Type checking failed in source, docs, and tooling. A bounded model repair did not recover the build. |
| [vuejs/core](https://github.com/vuejs/core/tree/c4718f17f1b168317f326c916419ca26696ffced) | Vue → React | 11 / 11 | A playground icon translated and built. Chromium reached the page, but the SVG-only output failed the visible-body-text check. An entry repair did not recover the check. |

## viserCulator full candidate

Dashboard run 4 hit TypeScript error `TS18003` because the migrated package still ran `tsc && vite build` after removing the TypeScript inputs. The engine now removes the leading compiler stage in this supported Vite build pattern when no implementation TypeScript files remain. Run 5 at the same commit compiled the two JavaScript sources, installed dependencies, built the site, and observed **2 + 3 = 5** in Chromium. It retained the **Needs verification** status for the rest of the app behavior.

Clone and detach at the observed commit:

```powershell
git clone https://github.com/visernic/viserCulator.git
git -C viserCulator checkout --detach 1208657061245589d926b0527c6bf5907ded1434
```

Save the following as `calculator-checks.json`:

```json
[
  {"action":"click","selector":"[data-number='2']"},
  {"action":"click","selector":"[data-operator='+']"},
  {"action":"click","selector":"[data-number='3']"},
  {"action":"click","selector":"[data-action='calculate']"},
  {"action":"expect","selector":"#current-operand","value":"5"}
]
```

Run from the engine checkout, with `--repo` pointing at the calculator clone:

```powershell
node cli.mjs run --from typescript --to javascript --repo ./viserCulator --revision 1208657061245589d926b0527c6bf5907ded1434 --checks ./calculator-checks.json --output ./calculator-candidate.zip --no-model --human
```

## Scale probe inputs

Repeat discovery with the repository and revision in the table. For a candidate probe, add the recorded entry or scope to the `run` command.

| Repository | Probe input |
| --- | --- |
| Angular | `--entry adev/shared-docs/components/algolia-icon/algolia-icon.component.ts` |
| Mattermost Mobile | `--entry app/components/custom_status/clear_button.tsx` |
| Express | `--scope examples`; later single-file probe `--entry examples/hello-world/index.js` |
| Spring Petclinic | `--entry src/main/java/org/springframework/samples/petclinic/PetClinicApplication.java` |
| Now in Android | `--entry app/src/main/kotlin/com/google/samples/apps/nowinandroid/MainActivityViewModel.kt` |
| Axios | Whole matching source set |
| Vue core | `--entry packages-private/sfc-playground/src/icons/Copy.vue` |

For example, these commands reproduce Angular planning and the component attempt:

```powershell
node cli.mjs plan --from angular --to react --repo ./angular --revision 8fcdd696dbbdf86276eeb8afe25413fa11e76115
node cli.mjs run --from angular --to react --repo ./angular --revision 8fcdd696dbbdf86276eeb8afe25413fa11e76115 --entry adev/shared-docs/components/algolia-icon/algolia-icon.component.ts --attempts 1 --budget 45 --human
```

Model output, installed registry versions and local toolchains can differ between runs. Keep the source commit, toolchain versions, selected files, stage output and runtime checks with any new result. Record an explicit missing result when a stage did not run.

## Local fixtures and one local app

**NotesApp** was tested from a local checkout at `99f9f9e984a1d4cec4a545106c4d0a7f1926b470`. Its Git config had no origin, so it is not counted as a public benchmark. React Native → Android failed at Kotlin compilation. The generated Activity called the wrong entry function, the source referenced a missing theme and preview dependency, and a JavaScript test was treated as a Compose file. There is no recorded successful retry for that commit.

The 258-file regression in [scale.test.mjs](../tests/scale.test.mjs) checks discovery, folder scope, and execution through 256 linked imports. Small [application fixtures](../scripts/checks/application-check.mjs) exercised all 34 registered directions in separate runs. React Native targets used Expo web. One React Native → Android fixture built and ran on an Android 35 emulator. These fixtures are distinct from the public experiments.
