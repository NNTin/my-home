# CI and failure response

**Fix a failure your pull request caused in that pull request. A shared failure, a flaky test or a regression
on `develop` gets a separate pull request into `develop`,** and the work that met it goes on (AGENTS.md § Merge
strategy): integrate early, stabilize collectively, promote deliberately.

Every agent relies on the same pipeline. A flake can send several people through the same investigation. A small
fix merged independently reaches everyone, even if the feature takes days to review or never lands, and `main`
moves again once `develop`'s run passes.

## When a check fails

The agent who encounters a failure outside its assigned work reads enough to tell it from its own, checks whether
another agent is already fixing the same cause, and shares the evidence for one fix instead of widening its own
pull request.

```mermaid
flowchart TD
  red[CI failure or intermittent failure] --> logs[Read the failing jobs and related logs]
  logs --> cause{What caused it?}
  cause -->|This PR introduced it| feature[Fix and test it in this PR]
  cause -->|Shared defect or flake| repair[A separate fix PR into develop; the feature goes on]
  cause -->|Confirmed provider incident| wait[Record the incident and wait for recovery]
  cause -->|Unknown| trace[Collect evidence or add focused diagnostics]
  trace --> logs
  repair --> land[Verify and land the shared fix]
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
   PR. A defect already on `develop`, a flaky test or broken CI tooling gets its own repair PR, by whoever is
   assigned it. Include the failing run and job, the cause, a regression
   test where possible and the verification result. Keep the feature out of the repair.
4. **Verify the cause is gone.** A green rerun proves only that the next attempt passed. Use reruns
   for diagnosis or after a named external incident clears: name the incident, build no workaround, and work
   elsewhere meanwhile. Avoid automatic retries, quarantine,
   relaxed assertions and longer timeouts that hide the failure. The one retry is the second push of an image the
   registry refused, which stays visible ([container-images.md](container-images.md#a-push-the-registry-refuses)). If evidence is missing, add the
   necessary diagnostics to CI with an offline test and continue the investigation.

Wait for a run with one `gh pr checks <pr> --watch` in the background, and stop it before a new push. A re-run
of an older run cancels the newer one of the same pull request.

A failed night takes priority before new work even though GitHub does not block a merge on it. A night
that was not counted does not: see [what a night's result means](#what-a-nights-result-means). A nightly check
that fails by its own bug is no reason for a rerun either: it goes back to [burn-in](#burn-in), with its cause
and its issue.
Keep house location, photos, recordings and smoke screenshots out of public reports.

## What a pull request runs

Pull requests target `develop`, the default branch. CI is one workflow per event: the
[pull request workflow](../.github/workflows/pr.yml) runs these independent jobs on them, and `develop`'s ruleset
requires them by these names:

| Job             | What it establishes                                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| `check`         | Privacy and repository rules, lint, formatting, types, tests including PGlite and fixed-seed properties and the build |
| `test-postgres` | The API tests also pass against a real PostgreSQL service                                                             |
| `docker`        | The API, web and render images build and the Compose smoke tests exercise the packaged app                            |
| `chart`         | The Helm chart passes lint and the deployment contract checks                                                         |

The job `bundle` builds the web app and checks it against the bundle budgets (`pnpm check:bundle`,
[loading.md](loading.md)). No ruleset requires it and no job waits for it: a red `bundle` stays visible as a failed
job of the run, and the remedy is a measured raise of the budget by its own pull request from `develop`
([testing.md](testing.md#before-a-push)).

The job `info-tips` renders the Views panel's info-tip images from the pull request's model and checks them, as
`publish` does on `develop` ([views.md](views.md#info-tip-images)); no ruleset requires it, and a red one fails
`develop`'s `publish` after the merge. It keeps no image: none is uploaded.

A pull request publishes no images, builds no preview and deploys nothing: `develop`'s run checks it in a browser
after the merge ([From develop to main](#from-develop-to-main)).

In a stack of pull requests only the top one runs all of this: its head holds every layer, and its mutation
targets every layer's lines from `develop`. A pull request below the top runs light: `check` up to the type check,
and `chart`; `test-postgres`, `docker`, `bundle`, `info-tips` and mutation are skipped. The `my-home-stacks` skill has the commands.

The [Android workflow](../.github/workflows/android.yml) selects Android changes by path, the
fixtures Kotlin reads in `packages/shared/test-fixtures/android` among them. The `mutation` job runs every mutation target the PR changes in full, one check per target, and fails below the
target's floor. The nightly runs them all, so a nightly score below a floor points at a gap in the PR's selection.
`mutation-result` is the one result of those jobs, and the check a ruleset requires: the targets' own checks
change name with what a PR touches. It always runs. It passes when every planned target passed, and when nothing
was planned, which it says instead of "passed". It fails when a target failed, was cancelled or did not finish.
See [testing](testing.md#mutation-testing) for the property seeds, the targets and the selection rules.

Every checkout is one commit deep. A job that compares commits, such as the change classification, `check`'s
pull request rules and `mutation-plan`, then fetches only the history of the commits and branches it names, without
file contents and without tags, through `tools/ci/fetch.mjs`. Git fetches a file's contents when a command reads
it. Each attempt has a minute; a stalled fetch is stopped and tried again, three times, so a job's
`timeout-minutes` holds the fetch's worst case. Git also gives up on a transfer that is silent for a minute
(`GIT_HTTP_LOW_SPEED_*` in the workflows' env), and the checkout then retries it.

## A pull request that changes views

A change of what a view shows (the house, the seed, a piece, a HUD colour) needs new hashes in
`visual-baseline.json` ([deployment.md](deployment.md#checks-on-staging), "The visual baseline"), and only CI's
browser can shoot them. A pull request leaves the hashes alone; say in its description which views it changes
and why. A pull request that adds a view adds it to the baseline as `"pending"`: `visual-diff` shoots and reports
it without failing, and the bot's pull request below writes its hash in place of `"pending"`, after which it fails
on a change like every other view.

On `develop`, `visual-diff` compares each view with the baseline and reports it (`VISUAL_BASELINE=report`); the two
shoots of one build must still match. When a view changed, the job `visual-baseline` of that run opens the pull
request from `bot/visual-baseline` into `develop`, or updates the open one, with the new hashes and each changed
view in backticks. It takes only the shoots of visual-diff shards whose job passed. Its next step
(`tools/ci/baseline-comment.mjs`) posts one comment on that pull request with a table of each changed view before
and after, inline. A newer run edits that comment while it is nntin-bot's newest there, else posts a new one. After is the view's `<view>.png` of this run's shoot;
before is the picture from a `visual-diff-<sha>` artifact of the run named in the commits that set the hashes on
`develop` ("Shot by <run url>"), only if its sha256 is the hash on `develop`. Artifacts are kept for 14 days and a
view can be new: then the table says "not available". These renders are the only pictures CI uploads. The step
alone holds the secret `VISUAL_COMMENT_TOKEN` ([deployment.md](deployment.md#the-secret-visual_comment_token));
without it the step warns and comments nothing, and a failed upload is an error of the step that leaves the pull
request and the job as they are. Until it merges, every run of `develop` reports the same views, and a view that
changes again updates that pull request.

The pull request merges itself. When a run of the [pull request workflow](../.github/workflows/pr.yml) or of
[codeql](../.github/workflows/codeql.yml), which can finish later, on `bot/visual-baseline` passes, the [auto-merge workflow](../.github/workflows/auto-merge.yml) runs `develop`'s
`tools/ci/baseline-merge.mjs`, which never checks out the pull request. It squash-merges the pull request at that
head with the App's token, so `develop`'s run starts, when:

- it is the App's: opened by `my-home-promote[bot]` from this repository into `develop`, every commit by it;
- it changes `visual-baseline.json` alone, at most one line per view and the browser line each way, and the file
  still holds only `browser` and `views`;
- the newest run of every check on its head passed or was skipped, `check`, `test-postgres`, `docker`, `chart` and
  `mutation-result` among them; a run that a newer one of the same name superseded, such as one its concurrency
  group cancelled, does not count;
- it is not flapping: a commit landed on `develop` between the last commit that set the baseline and the commit
  whose run shot the new hashes.

Nobody looks at the pictures first; the comment stays on the merged pull request. A baseline that flaps (the same
commits drew a view differently in two runs) is held: the job labels it `baseline-hold` and comments why, and it
waits for someone to find the cause. A pull request on that branch that is not the App's baseline fails the job and
is not merged. A view that changed by mistake is fixed by a pull request that reverts the baseline's commit
together with the fix of the render. `gh workflow run auto-merge.yml` runs the job again for the open pull
request's head.

Renovate merges only its non-major dev dependencies itself
([dependencies.md](dependencies.md#what-merges-itself)); its other pull requests and Dependabot's are merged by hand.

## Closing an issue

`Fixes #<issue>` and `Closes #<issue>` close the issue on merge, also as "Fixes #<issue> finding 2". An issue
that other pull requests serve too gets `Part of #<issue>`.

## From develop to main

`develop` takes a pull request as soon as its own checks pass, and may be red: the pull request that fixes it is
the next one to merge, as with any [shared failure](#when-a-check-fails), and merges go on meanwhile. `main` is
what production runs, and only a commit whose whole run on `develop` passed gets there.

```mermaid
flowchart TD
  pr[pr.yml: check, test-postgres, docker, chart, mutation; bundle not required] --> merge[Squash-merge into develop]
  merge --> run[develop.yml: publish, the preview and its checks; check, test-postgres and bundle beside them]
  run -->|All passed| promote[promote: main fast-forwards to this commit]
  run -->|A check failed| fix[Fix by the next pull request into develop]
  fix --> merge
  promote --> deploy[main.yml: the same images, deployed to staging]
  deploy --> after[staging-after-merge: mcp, mcp-app and the drag profile on staging]
  after -->|All passed| production[deployed to production]
```

- **Why `develop` checks again.** A pull request's checks ran on it merged into `develop` as `develop` was then.
  `develop` does not require a branch to be up to date, so two pull requests that each passed can break it together,
  and the squash commit is a new commit. The [develop workflow](../.github/workflows/develop.yml) runs `check`,
  `test-postgres` and `bundle` beside `publish` and the preview, not before them, so they cost the run no time. `docker` and
  `chart` do not run again: the preview installs the chart with the images `publish` built. Mutation runs on pull
  requests and in the nightly.
- **One run at a time.** Runs on `develop` queue (the group `develop`): while one runs, only the newest push waits,
  and a newer one replaces it. So one run checks every pull request merged meanwhile, and a failure names the commits
  since `main` (`git log --oneline origin/main..<sha>`).
- **The fast-forward.** When `check`, `test-postgres`, `publish` and `environment-checks` passed, the job `promote`
  ([`tools/ci/promote.mjs`](../tools/ci/promote.mjs)) pushes the commit to
  `main` with the GitHub App's token: `main`'s ruleset lets only that App update it, and a push with `GITHUB_TOKEN`
  would start no run. A `main` that holds the commit already is left alone; a `main` with commits that `develop`
  lacks is refused, because nothing but `promote` may push it. [deployment.md](deployment.md#the-preview-of-develop)
  says how the App is set up. `promote` does not wait for `bundle`: a budget that the code outgrew does not hold
  `main` back, and its red job stays until the raise merges.
- **No second build.** The [main workflow](../.github/workflows/main.yml) runs no check of `develop` again but
  the drag profile: `develop`'s run checked the same commit. What only staging has, the real edge and its render
  service, it checks in `staging-after-merge` before production is deployed
  ([deployment.md](deployment.md#checks-on-staging)). Its `publish` tags `develop`'s images `main` by their digests and deploys them; it builds
  them only when no run of `develop` published that commit. A `publish` that builds the web image renders its
  info-tip images first ([views.md](views.md#info-tip-images)), and the image's build fails without every one. A version tag or a manual run reuses them the same way.
- **A tag or a manual run checks nothing first.** A `v*` tag or a `workflow_dispatch` of `main.yml` deploys its
  commit to the shared staging without `check`, `test-postgres`, `docker` or `chart` having passed for it; only the
  staging checks run, after the deploy. A commit of `develop` or `main` passed them already; any other branch has
  only its pull request's run, if it has one.
- **The catalogue** checks the piece pages that the commits since `main` touched (`CATALOG_SINCE`: the job
  fetches both with `tools/ci/fetch.mjs` and lists the files with `git diff --name-only origin/main...<sha>`).

## Why the staging checks use a preview

On `develop`, the jobs named `staging-checks` exercise a temporary deployment of the pushed commit. Free GitHub-hosted
runners do the work so concurrent development leaves the home server available. A public Cloudflare
tunnel lets browser jobs on separate runners reach one authenticated preview. The cluster uses the
real chart, a fresh Postgres database and the home and seed from Git. A stand-in implements the edge
authentication contract. The preview has no copy of staging's private media or history.

```mermaid
flowchart TD
  push[Push to develop] --> publish[Publish images pinned by digest]
  publish --> host[GitHub runner starts kind, Postgres and Helm]
  host --> tunnel[Open the tunnel to the edge stand-in]
  tunnel --> ready[Verify the public commit and release]
  ready --> perf[Run perf's two shards alone]
  ready --> queue[Queue the staging checks for their own runners]
  queue --> matrix
  perf -->|After success or failure| matrix[Run the staging checks on separate runners]
  matrix --> hold[Wait for all shards in this attempt]
  hold --> cleanup[Remove the tunnel, DNS record and cluster]
  cleanup --> result[Collect results: promote main when they and check and test-postgres passed]
```

The [environment workflow](../.github/workflows/environment-checks.yml) holds the preview phase. One run of
`develop` builds a preview at a time ([From develop to main](#from-develop-to-main)). Up to 14 shards run
concurrently against the active preview.

- **Measure first.** `perf` runs alone, so the other browsers cannot distort its measurements. On a preview
  its desktop and phone shards run at the same time, each on its own runner. Exact
  counts such as shader links, requests and samples per pixel gate the run, and a count does not depend
  on load. Free runners use Chromium with SwiftShader, so elapsed times vary with CPU load. CI reports
  those measurements on previews. The nightly enforces timed budgets, so it runs the shards one after the other.
  Browser timeouts still catch stalled journeys. Each part of a shard has its own time limit, so a slow
  runner names the part that was slow.
- **Exercise the application.** Walk, camera, compass, lighting, mobile, catalogue, live sharing,
  MCP and the MCP App check the deployed system. Their jobs are listed slowest first: when they wait for runners,
  the long ones start first ([deployment.md](deployment.md#changing-the-shards)). The catalogue selects affected piece pages.
  Visual diffs compare two captures of the same revision, and report each view against the committed
  baseline ([above](#a-pull-request-that-changes-views)).
- **Keep the preview alive.** A failed shard also makes the preview job fail so that rerunning failed
  jobs builds a fresh preview. Read the shard's error first: the end of the preview's log and of
  `staging-checks-result` names the failed shard and repeats its FAIL lines.
- **Take the runners early.** The preview job has 60 minutes, and the account's runners are
  shared with every pull request, so a check that waits for a runner after `perf` can miss the preview. The
  checks therefore queue together with `perf`'s shards, once the preview answers, and wait on their runners
  until `perf` has finished (`tools/ci/perf-wait.mjs`): `perf` still measures alone, and a wait for a runner
  passes during its 10 to 12 minutes. On staging, where `perf`'s shards run one after the other, the job
  `perf-gate` waits for them before the checks start, until a little before its own 30 minutes: should a busy
  day stretch `perf` past them, the gate warns and lets the checks start, and each waits on its runner for the
  rest. The hold never lets a check run longer, and the checks keep their limits. A hold that runs out of time
  says that it timed out and names the checks still open. Those checks then fail against a preview that
  is gone, so read the hold's message before theirs. A check whose runner comes too late for its time is not run
  and fails as such, no failure of the code (`docs/deployment.md` § The preview of develop).

## Why broad checks still earn their time

The browser checks are not selected by the files a pull request changes. A change in one area breaks a journey in
another: a change of the Android Locate page can expose a missed stair transition in the live viewer, a repeated
shader compilation, or a race in a check. A rule that selects only the checks near the edited files loses those
signals, and it saves little: removing parallel jobs saves compute, but shortens a pull request only when the last
required job finishes earlier. The browser checks run as a whole, never by area, on every run of `develop`, and on
no pull request ([What a pull request runs](#what-a-pull-request-runs)).

## After merge and overnight

| Trigger                                         | Destination and purpose                                                                                                                                                                                                                                               |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Push to `develop`                               | Run `check` and `test-postgres`, build the preview and run the staging checks on it; then fast-forward `main` ([From develop to main](#from-develop-to-main)).                                                                                                        |
| Push to `main`                                  | Deploy to staging. Check MCP and the MCP App on staging against the real edge and render service, and profile a drag there as the baseline for PRs. Then deploy to production.                                                                                        |
| Version tag or manual run of `main.yml`         | Deploy to staging and run the staging checks there.                                                                                                                                                                                                                   |
| [Nightly](../.github/workflows/nightly.yml)     | At 01:30 UTC on `develop`, on GitHub runners: random-seed properties and mutation testing of `develop`; the full catalogue, live timing, performance and both visual tiers against staging, which runs `main`.                                                        |
| [CodeQL](../.github/workflows/codeql.yml)       | Every pull request, also a stacked one and one retargeted to `develop` (`edited`), every push to `develop`, and Mondays at 03:41 UTC: the `security-extended` queries over the TypeScript and the workflows ([security.md](security.md#static-analysis-and-secrets)). |
| [Benchmark](../.github/workflows/benchmark.yml) | By hand only, from any branch: the viewer's rendering measured on a kind cluster of that branch, one job per device and tier ([The rendering benchmark](#the-rendering-benchmark)).                                                                                   |

The nightly runs on its GitHub schedule, on the default branch `develop` ([testing](testing.md#when-the-nightly-runs)). The [staging jobs](../.github/workflows/nightly-staging.yml)
share a queue with staging deploys so the release stays fixed during measurement. Nightly checks
enforce live latency budgets and compare GPU-sensitive timings to a reference scene once enough
green nights exist. They report visual changes against the last green night separately from failures
to reproduce a picture within one run.

## The rendering benchmark

[`benchmark.yml`](../.github/workflows/benchmark.yml) measures how the viewer renders on a branch, and only when
someone runs it: **Actions → Benchmark → Run workflow**, with the branch under "Use workflow from". GitHub lists it
for that once the file is on `develop`. It gathers numbers and never fails on one.

| Input          | Default | What it does                                                                                                                              |
| -------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `runs`         | 3       | How many times each job of a device and a tier loads the measuring page (1 to 5); the what-ifs and the soak load it once                  |
| `run-seconds`  | 12      | The length of each run, the page's `run=` (1 to 30)                                                                                       |
| `soak-seconds` | 0       | Continuous turning before the last run, the page's `soak=` (0 to 600); above 0 adds `phone-soak`                                          |
| `what-ifs`     | false   | Adds `desktop-what-ifs`, `desktop-walk-what-ifs`, `phone-what-ifs` and `phone-walk-what-ifs`                                              |
| `baseline-run` | empty   | The run to compare with; empty: the last successful run of this workflow on `develop` that measured its own commit alone                  |
| `compare-to`   | empty   | A commit to measure on the same runner as the head, like a pull request's base ([Before and after](#before-and-after-on-the-same-runner)) |
| `head`         | empty   | The commit to measure; empty: the one the run is on. The scripts and the workflow are always the run's own                                |

- `plan` turns the inputs into the jobs (`tools/ci/benchmark-plan.mjs`), each with its own `timeout-minutes`: 6 min
  of set-up plus each of its runs at its limit in `benchmark-limits.json`, 22 min with the defaults (5 runs of 12 s
  pass the 30 min: a desktop's beautiful walk alone records up to 60 s). Before anything
  is built, it refuses an input out of its range, and a job whose timeout would pass the 30 min any job may run.
- `publish` builds the four images of each side, the head and with `compare-to` the base, each from its own
  checkout, and pushes them tagged `pr-bench-<sha7>`; it keeps the side's revision and digests as the artifact
  `publish-<side>`. Only this job may write packages, and the weekly `cleanup-packages` removes the images like
  those of a pull request.
- `benchmark` is one job per device and tier, `desktop-fast`, `desktop-beautiful`, `phone-fast` and
  `phone-beautiful`, plus the optional ones, all at once and each on its own runner. A job brings up a kind cluster
  with `tools/ci/preview-up.sh`, puts the edge stand-in in front of it at `http://localhost:8081`, and runs
  `benchmark.sh` for its device and scenes (`.claude/skills/my-home-environments/references/checks.md`). There is
  no tunnel and no public address. It keeps its directory as the artifact `benchmark-<job>`, also when it failed.
- `summary` runs after every job, also a failed one. It merges the jobs with `benchmark-summary.mjs` against the
  baseline's artifact (or says "no baseline"), and writes the short tables to the run's summary: frame time, counts
  and loading per device. It keeps everything as the artifact `benchmark` for 90 days: each job's directory,
  `benchmark.json` (the next run's baseline) and `summary.md`.

The table "Shadows and geometry" splits a frame's counts, which include its shadow passes:

- **Shadow draw calls, triangles and redraws**: what `renderer.shadowMap.render` drew during the run's timed frames,
  summed, and the most of one frame. A redraw is one map: the sun's, or a lamp's six faces together.
- **Draw calls and triangles of the view**: the run's last frame without its shadow passes; they stop disagreeing
  between runs when one sampled frame redrew a shadow.
- **Overdraw**: fragments of the opaque objects that pass the depth test ÷ pixels of the drawing buffer, and the
  **triangles by group** of the view (shell, furniture, doors and windows, outdoors, loaded models, tufts, other,
  from the `perfGroup` of a mesh or its nearest ancestor, `apps/web/src/scene/perfGroups.ts`). Both come from one
  counting draw after the run's timed frames, never inside them; its programs count nowhere else.
- **Programs linked late**: the programs linked from the start of the run to its end, with their names.

A value a run lacks is "n/a"; a baseline without the new counts gives them no change.

### Before and after on the same runner

One run per commit cannot tell a frame-time change of under about 40 % from the runner a job lands on: the same
code moves by 30–40 % between runs, while a job's own runs agree within a few percent. With `compare-to`, a
job measures both commits on its runner:

- Each device and tier is two jobs, the first view and the whole house (`desktop-fast`) and the walk
  (`desktop-fast-walk`), so that both fit the 30 min a job may run. A job brings up the head's cluster as above and
  the base's beside it (`preview-base`, `tools/ci/preview/kind-base.yaml`, its own chart, a second stand-in at
  `http://localhost:8082`), and each run loads the measuring page on both (`benchmark.sh --base-site`): the
  base first in odd runs and the head first in even ones, so neither always has the later turn. The base's runs go to `base/` and its record to `base.json`, beside `job.json`.
- Its timeout is 2 min more for the second cluster (its bring-up took 78 s in run 52996216690) and each run twice:
  23 min for the views and 25 min for the walk with the defaults; 5 runs are refused.
- The summary gains **Before → after on the same runner**, and `benchmark.json` a `comparison`, one cell per device
  and scene (`benchmark-compare.mjs`): each side's frame time and p95, and after ÷ before as the middle of the
  pairs' ratios with their range. A pair is a run's base and head. A scene's frame time is its median; a walk's is
  its mean, the window's time over its frames, as a walk's frames change along its path. A cell where a run of
  either side has fewer than 3 frame times, or fewer than 5 in a walk, has no ratio: `verdict` is `too few frames`
  and the table says "too few frames, no verdict", so no change is read from it. A walk needs more, as one stalled
  frame of 3 moves its mean by a third. The desktop walks are such cells: a frame takes 11 s fast and 15 to 30 s
  beautiful on a software renderer, 1 to 3 frame times in a run.
- The what-ifs and the soak measure the head alone. An A/A run, `compare-to` the head's own commit, shows what is
  left of the runner: every ratio with a verdict within ±5 %.

A job fails only when its page did not complete, logged a page error, or did not load, or when its cluster did not
come up. A slow frame is a number in the summary and fails nothing. Runs of the workflow wait for each other in the
group `benchmark` and never cancel the one that runs; they share nothing with the preview of `develop`.

## What a night's result means

The night has three results. Its last job, `night`, reads every other job and prints one table of lane, result,
cause and issue. Read that job: it is the night's one result, and a lane's own colour is not.

| Result      | What it says                                                                                    | What to do                                                                 |
| ----------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Pass        | Every lane ran and passed; `properties` may read `found N`, a lane in burn-in `reported`        | Nothing; a finding is fixed through its issue, a report is looked into     |
| Fail        | `develop`, or `main` on staging, is worse than it was, and the same night would say so again    | Fix it before new work, in its own pull request                            |
| Not counted | The night could not judge a lane on staging, for the cause it names. It says nothing of the app | Read the cause. Run nothing again, build no workaround, carry on with work |

A lane on staging is not counted for one of these causes, and for nothing else:

- another deploy came first, or staging's data was edited during the shoot (exit 6 of `staging-checks.sh`);
- staging runs a commit that is not `main`'s head when the night starts, or does not say which it runs. The
  other lanes on staging then do not run;
- the edge answered for an origin that gave it no answer: Cloudflare's own 520 to 527 and 530;
- a page never answered: its document was still unanswered when the wait ran out.

The last two apply to a check that failed with that line in its log. What the app or its api produces still
fails: a console or page error, a 500, 502 or 503, a budget, a picture that differs. So does a job that is not
green for any reason, and a lane that did not finish. The one exception is a check in [burn-in](#burn-in).

A lane is judged by the result its job kept (`night-lane.json`), and the cause names what failed. A check that
failed gives its own cause. Any other failure names the step of the job that failed. A job that failed after
its check passed reads `harness failure at the step "…"`: the nightly's own steps broke, not the app. It fails
the night all the same, is never taken by burn-in, and is fixed like any shared CI failure. So a step that only
reports is written to be unable to fail: it has `continue-on-error`, ends with `exit 0`, and prints the exit
code of what it ran. After a lane is kept, a job only keeps files or reports.

Not counted is no pass and no quarantine. Nothing is run again, and the cause stays on the page. A job whose
lane was not counted ends green with a warning, because GitHub has no third colour; a first not counted night
leaves the run green for the same reason. So never read the run's colour as the result: read the table of the job
`night`, or its annotation `The night on develop: pass`, `NOT COUNTED` or `FAIL`.

Lanes not counted two nights in a row fail the night: the environment then comes before new work, with its own
issue (`raise-env-issue.sh`). The job `night` keeps its result as the artifact `night` (`night.json`, 90 days),
which the next night reads: `gh run download <run> --name night`.

The lane `properties` is a finder. A counterexample of its random seed opens or updates the issue
`[property] <package>: <test name>` and the lane reads `found N` with that issue: no fail, because the bug is
rarely the day before's. Its fix adds the counterexample as a fixed `examples` entry and closes the issue
([testing](testing.md#a-finding-of-the-nightly)). A night on `develop` fails on a `[property]` issue open for more
than 7 days, whatever its lanes say, and lists the open ones under its table. Any other failure of that lane,
such as a timeout or a package without a report, fails as before.

"Fix before new work" applies to a failed night on `develop` only. The issue column shows the open issue titled
`[nightly] <lane>: …`, the lane without its shard (`[nightly] catalog: …` for `checks (catalog 1/2)`); a not
counted lane on staging also takes the open `[env] staging: …` issue. A failed lane without one says
`none: open one`, so one cause is one issue however many nights it spans.

A nightly dispatched on a branch runs the code lanes only (`properties`, `mutation`), and its table says that the
lanes on staging did not run. A finding on a branch opens no issue and fails its lane. Staging runs `main`'s deployment, so those lanes would judge `main` with the
branch's scripts and blame the branch. The night on `develop` runs them, against `main`'s head, because promote
deploys `main` to staging and `develop` never reaches it. A pull request's own preview runs the same checks on the branch's build.

## Burn-in

A new or rewritten nightly check reports before it gates. In its first nights a check fails more often by its
own bug than by the app's: six red jobs of the nightly's 12 red runs, and three more before them, came from a
check's own bug in one of its first nights.

[`night-burn-in.json`](../.claude/skills/my-home-environments/scripts/night-burn-in.json) lists the checks in
burn-in, and nothing else puts one there. An entry names the check, its lane without the shard, and the `part`
of the lane the check is; without a part it is the whole lane. A lane names the parts that failed:
`visual-diff` says `shot against shot` or `against the baseline`, `perf-timed` the timed values beyond their
budgets.

The job `night` shows each entry as its own row under the lanes, `burn-in (n/5)`. A lane that failed on checks
in burn-in only reads `reported`, and never fails the night; its own job stays red, which is one more reason to
read the job `night` and not a colour. A lane that failed on anything else as well fails as before, and so does
every other lane. A report is still looked into, to find whether the check or the app is
wrong: its issue column says `none: open one` like a failure's.

**How a check enters.** The pull request that adds or rewrites a nightly check adds its entry, with `why`
`new` or `rewritten`, the day it `entered` and the pull request it came `by`.

**How it leaves.** It gates after 5 counted nights on `develop` in a row without failing. A night counts for a check
when the night was no not counted night and every shard of the check's lane passed. A night that does not count
changes nothing. A failure in burn-in starts the 5 nights again. The count is carried in the artifact `night`:
each night reads the count of the night before and records its own. The fifth night says that the check gates
from the next night on; from then its row reads `gates (5/5)` and asks for a pull request that removes the entry.
Remove it then: an entry left for long loses its count with the artifacts, 90 days after the last night.

**How a gating check goes back.** Only when its failure was traced to its own bug, never because it is red. Its
entry then has `why: own-bug`, the `cause` in a sentence and the `issue`'s address. An entry without both is
refused: the night names it under the table, and the failure fails the night as before, so burn-in cannot become
a quiet quarantine. Until the fix has merged the check reports at `burn-in (0/5)`. The pull request of the fix
adds `fixed` with its number, and the 5 counted nights start from there.

A rerun never fixes a flake, and neither does burn-in: both leave the cause where it was. Burn-in only keeps a
named, owned bug of a check from stopping work while its fix earns five nights.

What stays strict is in burn-in only for its own bug: the counted perf budgets, a browser error the app makes,
the visual diff shot against shot, the live budgets and the mutation floors. Two checks are in the list now:

| Check                                           | Why                                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `visual-diff: against the baseline`             | New on 22 December. The pull request's own check of it gates; shot against shot gates every night |
| `perf-timed: from a written pose to the roster` | Rewritten on 23 December, after 4 failures that no product bug explained                          |

The property search is new as well, and needs no entry: it is a finder and fails no night.

See [checks on staging](deployment.md#checks-on-staging) for each assertion and
[the preview lifecycle](deployment.md#the-preview-of-develop) for readiness, diagnostics and teardown.
