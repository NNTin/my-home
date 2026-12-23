# CI and failure response

**Investigate every CI failure immediately. Fix shared failures, including flaky tests, in a separate
pull request from `main`.** Give that fix priority over the feature that exposed it.

Every agent relies on the same pipeline. A flake can send several people through the same investigation
and tie up the preview queue with reruns. A small fix merged independently reaches everyone, even if the
feature takes days to review or never lands. That is what lets us ship many small PRs with confidence.

## When a check fails

The agent who encounters the failure starts the investigation, even when it falls outside the assigned
work. Check whether another agent is already fixing the same cause. Share the evidence and coordinate
one fix.

```mermaid
flowchart TD
  red[CI failure or intermittent failure] --> logs[Read the failing jobs and related logs]
  logs --> cause{What caused it?}
  cause -->|This PR introduced it| feature[Fix and test it in this PR]
  cause -->|Shared defect or flake| repair[Pause feature work and open a separate fix PR from main]
  cause -->|Confirmed provider incident| wait[Record the incident and wait for recovery]
  cause -->|Unknown| trace[Collect evidence or add focused diagnostics]
  trace --> logs
  repair --> land[Verify and land the shared fix first]
  land --> verify[Update affected branches and verify in CI]
  feature --> verify
  wait --> verify
```

1. **Read the original attempt.** Start with `gh pr checks <pr>`, `gh run view <run-id>` and
   `gh run view --job <job-id> --log-failed`. Read all relevant logs before a rerun, which can hide
   them until it finishes. Check warnings on jobs that finished in seconds. A skipped browser check
   gives no evidence about the app.
2. **Find the first cause.** A browser error needs investigation. Compare the failing request, browser
   state and preview logs across shards. Several red jobs can describe one incident. A timeout alone
   cannot establish a provider outage.
3. **Put the fix where it helps everyone.** A new regression in the proposed change belongs in that
   PR. If an unrelated change exposes a defect already on `main`, a flaky test or broken CI tooling,
   open the separate repair PR immediately. Include the failing run and job, the cause, a regression
   test where possible and the verification result. Keep the feature out of the repair.
4. **Verify the cause is gone.** A green rerun proves only that the next attempt passed. Use reruns
   for diagnosis or after a named external incident clears. Avoid automatic retries, quarantine,
   relaxed assertions and longer timeouts that hide the failure. If evidence is missing, add the
   necessary diagnostics to CI with an offline test and continue the investigation.

A red nightly takes priority before new work even though GitHub does not block a merge on it.
Keep house location, photos, recordings and smoke screenshots out of public reports.

## What a pull request runs

The [CI workflow](../.github/workflows/ci.yml) starts with independent jobs. Publication waits for
the change classification and the four checks below.

| Job             | What it establishes                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `check`         | Privacy and repository rules, lint, formatting, types, tests including PGlite and fixed-seed properties, build and bundle budgets |
| `test-postgres` | The API tests also pass against a real PostgreSQL service                                                                         |
| `docker`        | The API, web and render images build and the Compose smoke tests exercise the packaged app                                        |
| `chart`         | The Helm chart passes lint and the deployment contract checks                                                                     |

Documentation-only PRs still run these jobs. The base branch's allow-list skips publishing and the
preview only when every changed path qualifies. Forks are excluded from publication. Missing credentials
can also prevent a public preview, including on Dependabot PRs. Read the job summary.

In a stack of pull requests only the top one runs all of this: its head holds every layer, and its mutation
targets every layer's lines from `main`. A pull request below the top runs light: `check` up to the type check,
and `chart`; `test-postgres`, `docker`, mutation and the preview are skipped. A merge queue's `merge_group` runs
the four jobs in full on what lands, without a preview. The `my-home-stacks` skill has the commands.

The [Android workflow](../.github/workflows/android.yml) selects Android changes by path. The
`mutation` job runs every mutation target the PR changes in full, one check per target, and fails below the
target's floor. The nightly runs them all, so a nightly score below a floor points at a gap in the PR's selection.
See [testing](testing.md#mutation-testing) for the property seeds, the targets and the selection rules.

## Why the staging checks use a preview

On a PR, the jobs named `staging-checks` exercise a temporary deployment of that PR. Free GitHub-hosted
runners do the work so concurrent development leaves the home server available. A public Cloudflare
tunnel lets browser jobs on separate runners reach one authenticated preview. The cluster uses the
real chart, a fresh Postgres database and the home and seed from Git. A stand-in implements the edge
authentication contract. The preview has no copy of staging's private media or history.

```mermaid
flowchart TD
  push[Eligible PR push] --> checks[Check, Postgres, Docker and chart]
  checks --> publish[Publish images pinned by digest]
  publish --> queue[Wait for the shared preview slot]
  queue --> host[GitHub runner starts kind, Postgres and Helm]
  host --> tunnel[Open the tunnel to the edge stand-in]
  tunnel --> ready[Verify the public commit and release]
  ready --> perf[Run perf's two shards alone]
  perf -->|After success or failure| matrix[Run the staging checks on separate runners]
  matrix --> hold[Wait for all shards in this attempt]
  hold --> cleanup[Remove the tunnel, DNS record and cluster]
  cleanup --> result[Collect results and report the PR status]
```

The [environment workflow](../.github/workflows/environment-checks.yml) queues the preview phase
across PRs. A newer push cancels the previous run on that PR. Up to 14 shards run concurrently
against the active preview. Collect commits before pushing to avoid rebuilding it unnecessarily.

- **Measure first.** `perf` runs alone, so the other browsers cannot distort its measurements. On a PR
  its desktop and phone shards run at the same time, each on its own runner. Exact
  counts such as shader links, requests and samples per pixel gate the PR, and a count does not depend
  on load. Free runners use Chromium with SwiftShader, so elapsed times vary with CPU load. CI reports
  those measurements on PRs. The nightly enforces timed budgets, so it runs the shards one after the other.
  Browser timeouts still catch stalled journeys. Each part of a shard has its own time limit, so a slow
  runner names the part that was slow.
- **Exercise the application.** Walk, camera, compass, lighting, mobile, catalogue, live sharing,
  MCP and the MCP App check the deployed system. The catalogue selects affected piece pages.
  Visual diffs compare two captures of the same revision to detect inconsistent rendering.
- **Keep the preview alive.** A failed shard also makes the preview job fail so that rerunning failed
  jobs builds a fresh preview. Read the shard's error first: the end of the preview's log and of
  `staging-checks-result` names the failed shard and repeats its FAIL lines. The hold must account for the gap
  between `perf`'s shards finishing and GitHub listing the matrix jobs. Tearing down during that gap once
  left every shard waiting for a DNS record that had already been deleted. A hold that runs out of time
  says that it timed out and names the checks still open. Those checks then fail against a preview that
  is gone, so read the hold's message before theirs.

## Why broad checks still earn their time

An Android Locate change exposed a failure in a different journey. The live viewer missed a stair
transition, then another viewer failed to catch up on a rerun. The investigation uncovered repeated
shader compilation and races in the check. A rule selecting only checks near the edited files would
have lost both signals.

On 15 December 2026 we replayed the last 100 merged PRs.
We used the first attempt at each final head for timing and all 305 attempts for failure detection.
Of the 100 PRs, 95 had real previews. Four changed only documentation and one lacked credentials.

| Simulated selection                                                                              | Total elapsed time saved across 100 PRs | Runner-minutes saved | Failed shards omitted |
| ------------------------------------------------------------------------------------------------ | --------------------------------------: | -------------------: | --------------------: |
| Narrow checks for isolated changes, always keeping walk and MCP                                  |                                  96 min |                1,264 |                    11 |
| Also protect perf, live, visual diffs, lighting and catalogue, with full checks for live changes |                                  14 min |                  409 |                     0 |

These are estimates with the retained jobs' observed timings. Removing parallel jobs saves compute
but shortens a PR only when the last required job finishes earlier. The narrower policy hid every
failed shard on five attempts. The safer rules were tuned on this sample and still need independent
validation. Cache dependencies and browser binaries, and run the checks against the actual deployment.

## After merge and overnight

| Trigger                                     | Destination and purpose                                                                                                                                         |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Push to `main`                              | Deploy to production and staging. Check MCP and the MCP App on staging against the real edge and render service. Profile a drag there as the baseline for PRs.  |
| Version tag or manual CI dispatch           | Deploy to staging and run the staging checks there.                                                                                                             |
| [Nightly](../.github/workflows/nightly.yml) | Run random-seed properties and mutation testing on GitHub runners. Exercise the full catalogue, live timing, performance and both visual tiers against staging. |

The home server schedules the nightly inside its heavy-job slot. The [staging jobs](../.github/workflows/nightly-staging.yml)
share a queue with staging deploys so the release stays fixed during measurement. Nightly checks
enforce live latency budgets and compare GPU-sensitive timings to a reference scene once enough
green nights exist. They report visual changes against the last green night separately from failures
to reproduce a picture within one run.

See [checks on staging](deployment.md#checks-on-staging) for each assertion and
[the preview lifecycle](deployment.md#the-preview-of-a-pull-request) for readiness, diagnostics and teardown.
