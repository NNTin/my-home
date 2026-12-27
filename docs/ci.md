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
4. **Verify the cause is gone.** A green rerun proves only that the next attempt passed, so a rerun never
   closes a failure. Use reruns for diagnosis. Name an external cause (GitHub, Cloudflare) with its evidence:
   one that recurs still gets a fix in CI. Avoid automatic retries, quarantine,
   relaxed assertions and longer timeouts that hide the failure. If evidence is missing, add the
   necessary diagnostics to CI with an offline test and continue the investigation.

Wait for a run with one `gh pr checks <pr> --watch` in the background, and stop it before a new push. A re-run
of an older run cancels the newer one of the same pull request.

A failed night takes priority before new work even though GitHub does not block a merge on it. A night
that was not counted does not: see [what a night's result means](#what-a-nights-result-means). A nightly check
that fails by its own bug is no reason for a rerun either: it goes back to [burn-in](#burn-in), with its cause
and its issue.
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

A change of what a view shows (the house, the seed, a piece, a HUD colour) fails `visual-diff` once on purpose:
the baseline of hashes can only come from CI's browser.

1. Push once, with everything of [Before a push](testing.md#before-a-push) done. Only a run whose `check`,
   `test-postgres`, `docker` and `chart` pass builds the preview and shoots the views.
2. `visual-diff` fails and prints the lines to set. Set them in `visual-baseline.json`
   ([deployment.md](deployment.md#checks-on-staging), "The visual baseline"), name each changed view in backticks
   with its reason in the description, and push once more. Nothing else failed? Then change nothing else.
3. `main`'s baseline moved meanwhile, for a view of yours: merge `main`, take its baseline, and take your hashes
   from the next run. Hashes shot before that merge are wrong.

Two open pull requests that change the same views cannot both be right, so they go into one stack
(`my-home-stacks`): only the top carries the hashes, for every layer. Standalone, the orchestrator names the merge
order, and a pull request sets its hashes when it is next.

## Closing an issue

`Fixes #<issue>` and `Closes #<issue>` close the issue on merge, also as "Fixes #<issue> finding 2". An issue
that other pull requests serve too gets `Part of #<issue>`.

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
  Visual diffs compare two captures of the same revision, and each view with the committed baseline
  ([below](#a-pull-request-that-changes-views)).
- **Keep the preview alive.** A failed shard also makes the preview job fail so that rerunning failed
  jobs builds a fresh preview. Read the shard's error first: the end of the preview's log and of
  `staging-checks-result` names the failed shard and repeats its FAIL lines. The hold must account for the gap
  between `perf`'s shards finishing and GitHub listing the matrix jobs. Tearing down during that gap
  leaves every shard waiting for a DNS record that is already deleted. A hold that runs out of time
  says that it timed out and names the checks still open. Those checks then fail against a preview that
  is gone, so read the hold's message before theirs.

## Why broad checks still earn their time

The browser checks are not selected by the files a pull request changes. A change in one area breaks a journey in
another: a change of the Android Locate page can expose a missed stair transition in the live viewer, a repeated
shader compilation, or a race in a check. A rule that selects only the checks near the edited files loses those
signals, and it saves little: removing parallel jobs saves compute, but shortens a pull request only when the last
required job finishes earlier. The browser checks are skipped as a whole, never by area: for a pull request that
changes documentation alone ([deployment.md](deployment.md)), for one below the top of a stack, from a fork, and
in the merge queue ([What a pull request runs](#what-a-pull-request-runs)).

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

## What a night's result means

The night has three results. Its last job, `night`, reads every other job and prints one table of lane, result,
cause and issue. Read that job: it is the night's one result, and a lane's own colour is not.

| Result      | What it says                                                                                   | What to do                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Pass        | Every lane ran and passed; `properties` may read `found N`, a lane in burn-in `reported`       | Nothing; a finding is fixed through its issue, a report is looked into     |
| Fail        | `main` is worse than it was, and the same night would say so again                             | Fix it before new work, in its own pull request                            |
| Not counted | The night could not judge a lane on staging, for the cause it names. It says nothing of `main` | Read the cause. Run nothing again, build no workaround, carry on with work |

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
its check passed reads `harness failure at the step "…"`: the nightly's own steps broke, not `main`. It fails
the night all the same, is never taken by burn-in, and is fixed like any shared CI failure. So a step that only
reports is written to be unable to fail: it has `continue-on-error`, ends with `exit 0`, and prints the exit
code of what it ran. After a lane is kept, a job only keeps files or reports.

Not counted is no pass and no quarantine. Nothing is run again, and the cause stays on the page. A job whose
lane was not counted ends green with a warning, because GitHub has no third colour; a first not counted night
leaves the run green for the same reason. So never read the run's colour as the result. `nightly-on-nuc.sh`
does not: it prints `nightly pass`, `nightly not-counted` or `nightly fail`, and exits 0 only on a pass.

Lanes not counted two nights in a row fail the night: the environment then comes before new work, with its own
issue (`raise-env-issue.sh`). The job `night` keeps its result as the artifact `night` (`night.json`, 90 days),
which the next night and `nightly-on-nuc.sh` read: `gh run download <run> --name night`.

The lane `properties` is a finder. A counterexample of its random seed opens or updates the issue
`[property] <package>: <test name>` and the lane reads `found N` with that issue: no fail, because the bug is
rarely the day before's. Its fix adds the counterexample as a fixed `examples` entry and closes the issue
([testing](testing.md#a-finding-of-the-nightly)). A night on `main` fails on a `[property]` issue open for more
than 7 days, whatever its lanes say, and lists the open ones under its table. Any other failure of that lane,
such as a timeout or a package without a report, fails as before.

"Fix before new work" applies to a failed night on `main` only. The issue column shows the open issue titled
`[nightly] <lane>: …`, the lane without its shard (`[nightly] catalog: …` for `checks (catalog 1/2)`); a not
counted lane on staging also takes the open `[env] staging: …` issue. A failed lane without one says
`none: open one`, so one cause is one issue however many nights it spans.

A nightly dispatched on a branch runs the code lanes only (`properties`, `mutation`), and its table says that the
lanes on staging did not run. A finding on a branch opens no issue and fails its lane. Staging runs `main`'s deployment, so those lanes would judge `main` with the
branch's scripts and blame the branch. A pull request's own preview runs the same checks on the branch's build.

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

**How it leaves.** It gates after 5 counted nights on `main` in a row without failing. A night counts for a check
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
[the preview lifecycle](deployment.md#the-preview-of-a-pull-request) for readiness, diagnostics and teardown.
