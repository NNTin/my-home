---
name: my-home-environments
description: >-
  Reach, test or check the deployed my-home environments, staging (home-staging.nntin.xyz) and production
  (home.nntin.xyz), behind authentik SSO. Use when calling their API or UI with curl or Playwright, checking
  which commit is deployed or whether a deploy is broken or stale, or raising an environment issue.
---

# my-home environments

| Environment | Base URL                         | Deployed from                                          | Data                                                                                          |
| ----------- | -------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| staging     | `https://home-staging.nntin.xyz` | every push to `main`, `v*` tags, dispatch; latest wins | home and seed synced from git (`home.json`, `home.seed.json`) on every deploy; photos persist |
| production  | `https://home.nntin.xyz`         | every push to `main`                                   | home and seed synced from git on every deploy; change only when asked to                      |

Both are behind authentik SSO. Agents exchange the **nntin-bot** GitHub token (`GH_TOKEN`, `GITHUB_TOKEN` or
`gh auth token`) at `POST <base>/agent-auth/token` for a per-host site token valid for 1 hour, sent as
`Authorization: Bearer`. A missing or expired token gets a **302 to `https://auth.nntin.xyz`**, not a 401.
`GET /api/health/live` is public and returns the deployed `commit`. Deploys are in `docs/deployment.md`.

**Homes come from git**: every deploy replaces the stored homes with the deployed commit's `data/homes` (the release
job's log names the uses that need attention afterwards). **Changing the house = a PR to `data/homes`**;
`PUT /api/homes/:id` and `POST /api/homes/import` are staging experiments, lost on the next deploy (`Warning`
header). **The seed comes from git too**: placements with their params, opening overrides and notes are
`data/homes/<home>.seed.json`, and every deploy makes the environment match the deployed commit's seed
([uses-and-seed.md](references/uses-and-seed.md#the-seed)).
The magnetic declination is a home setting that deploys keep:
`site-curl.sh <env> /api/homes/<home>/settings` (GET, or `-X PUT --json '{"version":N,"magneticDeclination":…|null}'`).

The scripts do all of this. Dependencies: `bash`, `curl`, `jq`, `gh`. Run them from the repository root.

**The browser checks run in CI on every push to `develop`,** not on a pull request: on a cluster of its own in the
runner, not on staging (`docs/deployment.md` § The preview of develop). The job `staging-checks` runs
`walk-smoke.sh`, `mobile-smoke.sh`, `catalog-smoke.sh` and `visual-diff.sh` (shot twice) through `staging-checks.sh`
(`docs/deployment.md` § Checks on staging). `mobile`, `catalog` and `visual-diff` run in shards, one job each
(`staging-checks (mobile 2/3)`); `staging-checks-result` is the one result. Do not run these four from your own
machine to verify a pull request: read the job of `develop`'s run instead.

- `gh pr checks <n> --repo NNTin/my-home`: staging-checks (walk), (camera), (compass), (light), (mobile 1/3) … (visual-diff 3/3), staging-checks-result
- `gh run view <run-id> --repo NNTin/my-home`: the summary: failed checks, the comparison table
- `gh run view <run-id> --repo NNTin/my-home --log --job <job-id> | grep -E '^.*(FAIL|skip) '`: one job's output
- `gh run download <run-id> --repo NNTin/my-home -n visual-diff-<full commit sha> --dir /tmp/vd`: the canvas shots, a folder per shard
- `gh run rerun <run-id> --repo NNTin/my-home --failed`: after "another deploy came first"

- "FAILED, the secret NNTIN_BOT_TOKEN is not set" (`staging-checks-result`; each shard says "skipped"): nothing
  was checked; tell the owner (`docs/deployment.md` § The secret `NNTIN_BOT_TOKEN` says how to set it).
- "answered 504 for the page" (or another status of 400 and above): staging itself failed that request; the
  view was not looked at. It is a matter for `env-status.sh`, not for the pull request's code.
- Cloudflare's own requests on the environment's host (`/cdn-cgi/*`, its analytics beacon, which GitHub's
  runners get on every page) are answered inside the browser by every script (`scripts/infrastructure.mjs`):
  they are no write and no error of the app. Every other write is still refused and reported.
- "where it stopped … this machine's Cloudflare location: DFW" under a failed request, and
  "edge … Cloudflare's location DFW" at the start of a check: the request got no answer from the network.
  Compare the location and the runner's region with the jobs that passed, and read Cloudflare's status
  page, before looking for a cause in the app (`docs/deployment.md` § Checks on staging).
- "still unanswered: 2" under a `page.goto` or `page.reload` that ran out (`explainLoads`,
  `scripts/browser.mjs`): a line for each request still open, with its type, method and path (and its host
  when it is not the environment's), how long it was open, and how far it got: not sent, sent with no answer,
  or an answer that started and never finished. Compare it with the preview's stand-in, whose arrivals and
  answers are in the artifact `preview-tunnel-<run>-<attempt>` (`docs/deployment.md` § The preview of
  develop): a request the stand-in answered or never got was held by the network, as above; one it got and
  did not answer is the app's.
- The scene's canvas is `SCENE` (`scripts/scene.mjs`), never a bare `canvas`: the HUD (Sakuga VFX) draws on
  canvases of its own, one over the page and one in a control's shadow root. A script waits for the loading
  screen to have gone (`loadingScreenGone`) before it shoots or pauses the page's clock.
- A script waits for a state the app publishes, never for a time: `scripts/waits.mjs` (`settled`, `saved`,
  `figureAt`, `sheetAt`, `mapIs`, …) and the named timeouts of `scripts/timeouts.mjs` (`MY_HOME_SLOW=2` for a slow
  machine). The states: `docs/published-states.md`.
- "another deploy came first" (exit 6): staging ran another commit before or after the check; run it again.
- "did not answer which commit it runs" (exit 6): its api or page gave no answer, also when asked again; run it again.
- "the placements, overrides or notes on staging were changed while the views were shot" (exit 6, `visual-diff`):
  someone edited them on staging between the two shoots (the owner works there). Not the code: run it again,
  and never "fix" it by importing the seed over their draft.
- For a before/after of a renderer change, download the artifact of `develop`'s run with the change and of a run on
  `main`'s tree and `visual-diff.sh compare` the two folders (it reads files only).
- By hand, the scripts are for debugging one failing check, and `screenshot.sh` for a render to show.

## Everyday recipes

With `S=.claude/skills/my-home-environments/scripts`:

- `$S/site-curl.sh staging /api/health/live`: the deployed `commit`
- `$S/site-curl.sh staging /api/homes`: GET, body on stdout
- `$S/env-status.sh all`: health, auth, deployed commit vs GitHub
- `$S/site-curl.sh staging /api/homes/<home>/diagnostics`: the AR walks and Locate runs the phone sent;
  `…/diagnostics/<id> > /tmp/<id>.zip` downloads one for `pnpm locate:replay --diagnostics` (`docs/diagnostics.md`)
- `$S/screenshot.sh staging --out /tmp/staging.png`: render the 3D viewer in headless Chromium
- `$S/screenshot.sh staging --path '/?focus=souterrain-kitchen-window&hints=off'`: frame a use
- `$S/status-publisher.sh staging`: the attic's CI board from `gh`, every 60 s
  (`docs/live.md` § Service status); `--once` for one round
- `$S/agent-publisher.sh staging`: the project's Orchestrator sessions as agents in the Agent HQ, read every 5 s,
  only slot, role and activity sent (`docs/live.md` § Agents from Orchestrator); `--dry-run` prints one round
- `$S/seed.sh staging export > data/homes/home.seed.json`: staging's placements, overrides, notes → git (a PR of your own entries)
- `$S/seed.sh staging diff`: drift between git's seed and staging (exit 5 on drift)
- `$S/visual-diff.sh baseline /tmp/vd/*/first`: the baseline's hashes from a run's artifact, downloaded as above
- `$S/raise-env-issue.sh --dry-run staging "health fails"`: what it would post; drop --dry-run to post

- `site-curl.sh <env> <path> [curl args...]`: checks once that the GitHub token is nntin-bot's, caches the site
  token per host (0600, `${XDG_RUNTIME_DIR:-$HOME/.cache}/my-home-agent-auth/`, refreshed 5 min early), never
  follows redirects, and on a 302 to auth.nntin.xyz exchanges again and retries once. Exits 22 on HTTP >= 400,
  1 when the request could not be made, 2 on usage errors; `-L`, `-f`, `-o`, `-D` and `-w` are rejected.
  `SITE_CURL_VERBOSE=1` prints the status.
  Exchange errors (401 `invalid_token`, 429 with `retry_after_seconds`, 502) end with a clear message; it never
  retries `invalid_token`.
- `with-site-token.sh <env> -- <command...>`: exports `SITE_TOKEN`, `SITE_BASE`, `SITE_HOST` and
  `SITE_TOKEN_EXPIRES_AT` to the command only, with at least 10 min of validity left.
- `env-status.sh [staging|production|all]`: OK, DEPLOYING, PENDING, CI_FAILED or BROKEN per environment (see
  below). Exit 4 when one is BROKEN; exit 1 when the check could not run (a refused or missing GitHub token,
  unexpected `gh` output, a crash), which says nothing about an environment. The output names what staging
  runs: `main`, a tag or a dispatch.

## References

- [checks.md](references/checks.md): every other script: `screenshot.sh`'s options and the named views,
  `visual-diff.sh`, each smoke, `perf-smoke.sh`, `staging-checks.sh`, the nightly's scripts, `raise-env-issue.sh`,
  and the rules for the scripts.
- [photos.md](references/photos.md): `photos.sh`, `photo-requests.sh`, `photos-copy.sh`.
- [uses-and-seed.md](references/uses-and-seed.md): `uses.sh` (placements, overrides, notes), `seed.sh`, test data.
- [mcp.md](references/mcp.md): `mcp.sh` and the OAuth way in.
- [playwright.md](references/playwright.md): a browser script of your own, and a local look at one view.

## Exit codes

Every command that has moved into the typed modules answers with these codes, and only these:

| Code | Meaning                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------- |
| 0    | done: the thing checked is fine                                                                                           |
| 1    | the check could not run (a crash, a missing tool, a refused token, an unexpected answer): no answer about the environment |
| 2    | wrong arguments                                                                                                           |
| 3    | the command declined to act                                                                                               |
| 4    | what was checked is bad: the environment is broken, or a generated image failed its check (and was deleted)               |
| 5    | what was compared differs                                                                                                 |
| 6    | what was checked was rejected: it changed under the check, or breaks a rule (a seed that fails the geometry check)        |
| 7    | the edge asks for a login                                                                                                 |
| 22   | the request was refused: HTTP 400 or more, or a tool error                                                                |
| 75   | blocked or capped for now: try again later                                                                                |

The table is `EXIT` in `src/exit.ts`; a test keeps the two equal. Those commands are `site-curl.sh`,
`with-site-token.sh` (or the code of its command), `env-status.sh`, `raise-env-issue.sh`, `photos.sh`,
`photo-requests.sh`, `photos-copy.sh`, `uses.sh`, `seed.sh`, `staging-checks.sh`, `visual-diff.sh`, `screenshot.sh`
the smokes' launchers (`walk`, `camera`, `compass`, `light`, `mobile`, `catalog`, `mcp-app`, and
`mcp-app-host.sh`; a smoke or `screenshot.sh` exits with its browser program's code), `mcp.sh`, and CI's
`chart-release.sh`, `wait-for-release.sh`, `visual-diff-shards.sh`, `staging-checks-result.sh` and `failed-checks.sh`.
Each smoke declares the
environments it runs on in `src/smokes/table.ts`: `catalog-smoke.sh` takes staging and the preview only. Wrong arguments, and a write refused for want of
`--allow-write`, are exit 2; an API answer of HTTP 400 or more is exit 22, and one of another shape than the
`@my-home/shared` schema is exit 1 naming the field. Their logic is
TypeScript under `src/` with unit tests beside it, run by `scripts/node.sh` with the workspace package
`.claude/skills`. The scripts need `pnpm install --frozen-lockfile --prefer-offline` first, and say so.

## When an environment is broken

Image builds and deploys take a while, so `env-status.sh` calls an environment BROKEN only when:

- it is down or unhealthy on every probe (4 probes over about 2 minutes, `ENV_STATUS_PROBES`,
  `ENV_STATUS_PROBE_INTERVAL`), or
- the CI publish job for the expected commit succeeded more than `STALE_MINUTES` (default 60) ago and
  `/api/health/live` still reports another commit. Expected: `main` HEAD for production; for staging the
  newest push to `main`, `v*` tag or dispatch whose publish succeeded.

Before that it reports DEPLOYING, even when the deploy job failed (the output names it). PENDING (image not
published yet) and CI_FAILED (publish failed) are CI problems: fix the code or CI, do not raise an environment
issue. Only on BROKEN run `raise-env-issue.sh <env> "<summary>"`; it comments on an existing open issue instead
of creating a duplicate.

## Rules

- Never print, log, commit or paste the GitHub token or the site token, including in issues, PR comments and
  test output. Never send either to any host other than api.github.com and the environment itself.
- Prefer staging for tests and experiments. Homes, placements, overrides and notes are replaced from git on every
  deploy, so keep nothing there you need later without exporting it; photos, photo requests and history are **not**
  reset, so write only what the task asks for: no test photos, uses or notes.
  Change production only when the task asks for it.
- Never use the browser login flow on auth.nntin.xyz. The token exchange is the only supported way for agents.
- Reuse the cached site token; exchanging per request hits the rate limit (30 per minute).
