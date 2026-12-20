# Migration and verification

## Choose the boundary

A run starts from a Git commit, branch, or tag in a local checkout. Commit the source you want to migrate before inspecting it. Use **Source folder** or `--scope` for a package or source subtree. A scope limits source discovery. It does not change the dependency installation root or automatically make a workspace package standalone. An entry filter limits discovery to one file. **Application root** selects the entry from the converted files in the dashboard.

The planner reads committed blobs in batches and accepts up to 12,000 matching files. Source and archive limits still apply. Large projects should move in buildable slices. A matching file is a discovery result. A selected file is eligible for an attempt. Neither count tells you how much of the application can run.

## Read the result

1. Inspect the plan and review skipped and unsupported files.
2. Run the migration against the pinned commit. Keep the build and runtime evidence.
3. Review the output ZIP, manifest, lockfile, build config and code diffs before using the candidate.
4. Recreate environment-specific services and extend checks against behavior important to the project.

**Passed** indicates that the route reported success for the checks configured on that run. **Needs verification** often means an experimental candidate built or launched with a limited smoke check. **Partial** means the scope, omitted files or failed translations leave part of the migration incomplete. **Failed** identifies a stage that did not complete successfully. **Blocked** means no usable conversion could be produced. Read the per-stage records to distinguish a build failure from a verification failure.

## Browser actions

Save ordered actions in a JSON file and pass it with `--checks`, or enter the array under **Browser actions after launch**. The actions share one browser page.

```json
[
  {"action":"fill","selector":"input","value":"Ada"},
  {"action":"click","selector":"button"},
  {"action":"expect","selector":"output","value":"Hello Ada"}
]
```

The text assertion checks that a matching element contains the supplied text. It is useful for observable behavior but does not check exact text, visual parity, or accessibility. Browser routes can also check text on the launched page. For CLI targets, the engine can compare expected text with process output.

## HTTP replay

For Fastify targets, provide up to 25 HTTP scenarios. Examples:

```json
[
  {"method":"GET","path":"/health"},
  {"method":"POST","path":"/items","headers":{"content-type":"application/json"},"body":{"name":"sample"}}
]
```

Replay compares response status, selected headers and parsed bodies for supported server exports. Baseline and candidate run in extracted workspaces. Cookies across requests, streaming callbacks and nondeterministic-field normalization are outside the current replay contract. Use disposable data because configured requests can mutate application state.

## Model repairs

The automatic project repair loop can list candidate paths, read source slices, and propose exact replacements, creation, moves or deletions. An npm or Gradle failure can trigger repair. The runner bounds time and attempts, rejects paths outside the candidate and links, and protects active entry and build files from deletion or moves. It records diffs and reruns the build. Successful builds proceed to runtime checks where configured.

The Agent tab's **Edit candidate** path is separate. Choose one converted file and describe the change or ask for a repair. Review the diff, then choose **Apply and verify in new run**. This reconstructs a child candidate at the original Git commit and reruns its checks. Keep the source repository available. The parent result and archive remain available for comparison.

## Recover a run

Pause takes effect at a safe stage boundary. Resume continues a paused run or recovers an interrupted job from checkpoints. A build interrupted before its checkpoint may rerun in a fresh temporary directory. Cancel signals active work. Retry creates a fresh attempt, and Clear removes the saved job and its retained artifacts. Store a downloaded ZIP elsewhere if you need permanent retention.
