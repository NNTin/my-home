# Deployment

my-home runs on the home Kubernetes cluster (RKE2 on the NUC, Flux GitOps in
[NNTin/lair.nntin.xyz](https://github.com/NNTin/lair.nntin.xyz)). Every green build is deployed automatically:

| Environment | URL                            | Deployed from                                    | Database                                                                                                                                       |
| ----------- | ------------------------------ | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| production  | https://home.nntin.xyz         | every push to `main` (only `promote` pushes it)  | persistent, backed up daily; homes and their seeds synced from git (`home.json`, `home.seed.json`) on every deploy                             |
| staging     | https://home-staging.nntin.xyz | every push to `main`, `v*` tags, manual dispatch | `public` reset, `home.json` and its seed synced from git on every deploy, the retired `mock-home` purged; photos, settings and history persist |
| preview     | one address per CI run         | every push to `develop`                          | a Postgres in the runner, empty until the chart's hook syncs `home.json` and its seed; gone with the run                                       |

Staging is one shared environment: the latest deploy replaces whatever ran there before. `develop` is not
deployed there: its checks run on a cluster of its own, in the runner
([§ The preview of develop](#the-preview-of-develop)), and a pull request is not deployed at all. Both hosts are behind
Authentik single sign-on (`auth.nntin.xyz`); only the public paths of [security.md](security.md#the-public-paths) are
not: `GET /api/health/live`, so CI can see which commit runs, and the MCP endpoint with its OAuth paths.

```mermaid
flowchart LR
  dev[develop.yml: push to develop] --> pub[publish: images :sha-* :develop]
  dev --> ci[check, test-postgres]
  pub --> pre[preview job<br/>kind cluster in the runner]
  pre -->|every check passed| promote[promote: main fast-forwards]
  ci -->|passed| promote
  main[main.yml: push to main by promote] --> reuse[publish: develop's images tagged :main]
  tag[main.yml: v* tag / dispatch] --> reuse
  reuse --> dep[deploy job<br/>one per environment]
  dep -->|chart 0.1.0-main.N| ghcr[(GHCR)]
  dep -->|chart 0.1.0-staging.N| ghcr
  ghcr -->|Flux, every 2 min| prod[production]
  ghcr -->|Flux, every 2 min| stg[staging]
  dep -.->|polls /api/health/live| prod
  dep -.->|polls /api/health/live| stg
  pre -->|Cloudflare tunnel| checks[the browser checks]
```

## How a deploy happens

1. `publish` pushes the api, web, render and masks images (tags in [container-images.md](container-images.md#triggers-and-tags)).
2. `deploy (staging)` deploys staging, in the GitHub environment of that name, from `main`, a tag or a dispatch.
   From `main`, `deploy (production)` follows only once `staging-after-merge` passed on staging for the same
   commit ([Checks on staging](#checks-on-staging)); a tag or a dispatch deploys staging alone. Both run the
   action [`.github/actions/deploy`](../.github/actions/deploy/action.yml). `develop` has no deploy: the job
   `preview` installs the same chart in its own cluster. A pull request publishes nothing.
   - It stamps the image digests and the environment's name into `charts/my-home` and pushes chart
     `0.1.0-main.<run id>` or `0.1.0-staging.<run id>` to `oci://ghcr.io/nntin/charts`. The chart's values hold what
     differs between the two (`api.publicOrigin`, `api.mcp.enabled`, `api.mcp.app.enabled`, `render.enabled`, `masks.enabled`), keyed by that name: a change to one of
     them is a pull request here.
   - The environment allows one deploy at a time. If a newer build arrives while one is still waiting, the newer
     one replaces it.
3. Flux follows each chart channel and upgrades the release. Before any new pod receives traffic, the chart's
   pre-deploy hook runs `node dist/release.js` on both environments:
   1. it reads and validates every home file it is going to sync and its seed (`<home>.seed.json`, against the
      home and the catalogue); an invalid one fails the job **before anything is written**, Helm aborts the
      upgrade and the old pods keep serving;
   2. staging only (`RESET_PUBLIC=true`, guarded by `ALLOW_DATABASE_RESET=true`): it drops the `public` and
      `drizzle` schemas (the homes and their migration journal);
   3. it migrates `public`, `media`, `userdata` and `access`;
   4. it syncs Git-managed homes from git and restores app-managed layouts from `userdata` (see
      [Homes come from git](#homes-come-from-git));
   5. it makes each Git-managed home's placements, opening overrides and notes match its seed (see
      [The seed comes from git](#the-seed-comes-from-git)).

   It never touches the `media` schema and, in `userdata`, only what the seed holds: **photos, photo requests,
   home settings, history and issued ids survive every deploy**, whichever branch is deployed
   ([photos.md](photos.md#persistence), [userdata.md](userdata.md#persistence)). App-managed layouts,
   their proposals and their home-scoped userdata survive the reset and sync.

4. `deploy` waits until `https://<host>/api/health/live` reports the commit **and** the release of the chart it
   pushed (`wait-for-release.sh`). The commit alone would pass at once for a commit the environment already
   runs, with Flux not yet having rolled anything out. Where a render service is set, the answer also states it
   (`render`: `starting` or `ready`), and `deploy` waits for `ready`: the api asks the render service's `/health`
   for its release, and only the render pod of the api's own release counts. Then GitHub marks the deployment
   successful and the previous deployment of that environment inactive.

Production always runs the immutable images of one commit. The chart pins them by digest, and the api reports the
commit as `commit` in `/api/health/live`.

The chart version is `0.1.0-<channel>.<run id>`: Flux only follows tags of that shape and takes the highest. A run id
grows across every workflow of the repository, so a chart of `main.yml` sorts above the older ones of `ci.yml`, whose
run numbers it would restart. A rerun of a whole run keeps its id and pushes the same version again and, as the
newest chart, only takes over while no later run has published one. Every deploy stamps `deploy: <run id>.<attempt>` into the chart's annotations, so every push has its own chart digest, and Flux
reports the release as the version plus the first 12 hex digits of that digest (`0.1.0-staging.595+51c71a2e5d00`).
The chart gives it to the api and the web pod as `APP_RELEASE` (`release` in `/api/health/live`, the page
`/release.txt`); `chart-release.sh` reads the digest from the push, so `deploy` and the checks know the release to
wait for.

`tools/ci/chart-push.mjs` pushes the chart, in `deploy` and in the Android distribution's release
(`.github/workflows/android.yml`). GHCR can take a chart's blobs and manifest and then not find the manifest to tag
it (`failed to perform "Tag" on destination: sha256:…: not found`); such an error, a 5xx, a 429, a reset or a
timeout is tried again, 4 attempts in all with 5, 10 and 20 s between them, and the same `.tgz` names the same
digest each time. A refusal (401, 403) fails at once. The script prints only the output of the push that succeeded,
and fails the step with the last error when no attempt did.

### What an upgrade asks of the namespace

A namespace's ResourceQuota counts the requests of every pod in it, and during an upgrade the old and the new
pods run side by side. The api and the web each add one pod while they roll (one replica, the default surge);
before that, the hook Job of the upgrade runs beside the pods of the old release. A pod the quota refuses is
never created, the rollout does not progress, and `deploy` reports "did not roll out release … within 900 s"
with nothing in its own log to say why.

| Moment                              | Production  | Staging (masks on) |
| ----------------------------------- | ----------- | ------------------ |
| the pods as they run                | 85m, 368Mi  | 135m, 618Mi        |
| the hook Job beside them            | 110m, 464Mi | 160m, 714Mi        |
| while the Deployments roll          | 120m, 480Mi | 170m, 730Mi        |
| the budget of `upgrade-budget.json` | 150m, 512Mi | 170m, 730Mi        |

- **The render pod is replaced, not doubled** (`maxSurge: 0`, `maxUnavailable: 1`): it requests more memory
  than the api and the web together, and with a surge an upgrade asked for 170m and 736Mi. While its pod
  restarts, a capture is answered as the error it is without the render service; the viewer and the api are
  not affected. The api of a release therefore answers before its render service does, which is why `deploy`
  waits for both (step 4): a check that starts after `deploy` finds the pictures there.
- **The masks service runs on staging only** ([masks.md](masks.md)). It adds 50m and 250Mi to every moment, so a
  staging upgrade asks 170m and 730Mi, inside staging's quota of 300m and 1Gi. Production's quota (300m, 768Mi)
  would leave 38Mi during an upgrade: switch masks on there only together with a larger production quota and
  budget. The limits grow by 1Gi where it runs.
- **The budget is stated per environment** in `charts/my-home/ci/upgrade-budget.json`, and
  `tools/check-chart.sh` fails a chart whose upgrade asks for more (`tools/chart-upgrade-requests.mjs` sums it
  from the rendered chart and names each part). The budget is what this chart may ask, not the quota: other
  pods of the namespace need their share. Raise it only together with the quota on the cluster.
- The limits are not in the budget. A quota that also caps limits meets the same moments: 2112Mi of memory
  limits as the pods run, 2368Mi with the hook Job, 2688Mi while the Deployments roll.

## The Android apps

The Android apps are not part of a deploy. A web deploy reaches an installed app as it reaches a browser. An
APK is released by a tag of its own, signed in the GitHub environment of its app, and the distribution service
that serves the apps' asset-link statements has its own chart and image ([android.md](android.md)). Because the
signing job runs in the `staging` or `production` environment, a release also shows in that environment's list
of deployments, with its `android-…` tag as the ref.

## Homes come from git

`data/homes/*.json` in the deployed commit is the default source of the house structure. To change
a Git-managed home permanently, open a pull request to `data/homes`. Edits through `PUT /api/homes/:id`
or `POST /api/homes/import` are replaced on the next deploy (the api says so in a `Warning` header).
An owner can opt a home into app-managed layouts when accepting its first geometry proposal. The
deployed app then uses the accepted model in `userdata.layout_heads`, including when the release job
rebuilds the public homes table. The whole-home write endpoints (`PUT /api/homes/:id`, `POST /api/homes/import`) return a conflict for these homes.
**Return to the git layout** in Edit layout ends this: the home follows `data/homes` and its seed again from the
next deploy on, and at once in the app.
See [Layout revisions](userdata.md#layout-revisions) for the review flow.

### What survives a deployment

A home is **Git-managed** until an owner accepts a geometry change with **Save layout revisions in the app for this
home** ticked; then it is **app-managed**. That decides what the next release does with what was saved:

| Saved on the environment                                  | House structure after the release     | The home's placements, opening overrides and notes after the release |
| --------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------- |
| nothing; the home is Git-managed                          | `data/homes/<home>.json`              | match `<home>.seed.json`                                             |
| an accepted furniture-only change, Git-managed home       | `data/homes/<home>.json`              | match `<home>.seed.json`: the accepted change is replaced            |
| an accepted geometry change, with the opt-in              | the accepted revision, not git's file | as they are in the database; the seed is not applied                 |
| an accepted furniture-only change, app-managed home       | the accepted revision, not git's file | as they are in the database; the seed is not applied                 |
| **Return to the git layout**, after any of the two before | `data/homes/<home>.json`, at once     | unchanged until the next release, which makes them match the seed    |

So for an app-managed home a pull request to `data/homes` changes nothing on that environment until the home is
returned to git. For a Git-managed home it is the only way to keep a change. Photos, photo requests, history and
home settings survive in every row.

### Local startup is not a release

`pnpm dev` runs no release job. With `SEED_ON_START` (on by default in development) the api inserts
`data/homes/home.json` if the database has no home of that id, and leaves an existing one alone: a changed file is
not picked up (`pnpm db:seed --replace` loads it) and `home.seed.json` is not applied. The sync described on this
page is `dist/release.js`, which the chart's hook runs on every Helm release.

### How the homes are synced

- **What is synced:** the chart value `homes.files` (`HOME_FILES`). By default both environments sync only `home.json`; an explicit `homes.files` overrides it.
  Without `HOME_FILES`, `dist/release.js` syncs every `data/homes/*.json`, `home.json` first.
- **How:** all files are validated first, then every home is inserted or replaced in **one transaction**
  (`created_at` is kept; a home equal to the stored one is left `unchanged`). The log reads
  `release: home "home" replaced, 0 uses need attention`.
- **Homes not in git** (an agent's import on staging) are left alone, with a warning in the log. Nothing is ever
  deleted, except a home named in `PURGE_HOMES` (the chart value `homes.purge`; staging defaults to `mock-home`, the
  retired test home; production to nothing): its stored home and its `userdata` rows (placements, overrides, notes,
  history, settings, imports and layout revisions) go in one transaction. The release refuses a home that is
  in the synced files. Photos and photo requests are never deleted: the log only lists them.
- **What survives:** everything in `media` (photos and photo requests) and the home settings
  (`userdata.home_settings`: the magnetic declination entered in walk mode, an overlay on git's value with history
  and undo, [userdata.md](userdata.md)). Git-managed placements, opening overrides and notes follow the seed.
- **A use whose opening disappears from git** (an override on a removed window) is never deleted. It shows as
  `needs-attention` ("not in the home model") in where-used, and the release log counts and names it. Its notes and
  photo links stay and resolve as `missing`.
- **Photos are untouched**: a photo whose room disappears shows the room as no longer in the model.
- House-data pull requests change the golden draw list of `home.json`: run
  `pnpm goldens:update` and commit the updated snapshot with the data change.

## The seed comes from git

`data/homes/<home>.seed.json` next to each home file (`home.seed.json`) is the source of how the catalogue is
used in the home. For Git-managed homes, each deploy makes their placements, overrides and notes
match the deployed commit's seed. Export in-app changes to a pull request to keep them across deploys.
The release skips home-scoped seed sync for app-managed homes.

- **What is in it:** the active placements (id, type, name, level, position, rotation, mounting and elevation
  when not on the floor at 0, basic params; the room follows from the position), the opening overrides (window and door basic params, with the use's type) and the
  notes on the home's uses and on types (id, subject, text, who and when). The schema is `HomeSeed` in
  `packages/shared/src/model/home-seed.ts`; the file is canonical (sorted by id, fixed key order, params by key), so a
  diff shows only what changed. CI checks it against the catalogue (every type exists and is placeable, params are
  valid basic params) and the home (every level, opening id and note subject exists), and that it is canonical.
- **What is not:** history, issued ids, photos, photo requests and their links, the trash, and the home
  settings. The declination stays a per-environment setting (it is a calibration of one phone's compass, not
  furniture); to make it the house's value, put it into `home.json`'s `building.magneticDeclination` by PR.
- **How:** after the homes, in **one transaction** (`apps/api/src/db/seed-sync.ts`):
  - placements: a missing one is created with the seed's id, a changed one updated, one in the trash restored,
    and an active placement not in the seed moved to the trash (restorable for 30 days, then purged as usual);
  - every seed id is added to `issued_ids`, so the app never hands it out again; new placements continue the
    numbering (`souterrain-tall-cabinet-2`);
  - opening overrides: set to the seed's params; one not in the seed is emptied (the row and its history stay);
  - notes: created with the seed's id, overwritten, or soft-deleted. Type notes are environment-wide: the union of
    the synced seeds' type notes, the same in every seed that holds one. A note id stays with its home (or with
    the types), deleted or not: a seed that takes another home's note id, or a type note's for a use note or
    back, fails with that id (step 1 for two seed files, the import with 409) and changes nothing.
  - Every placement and override change is a history row by actor `system` named **`seed`** (`actorName`; an existing actor, so the previous api version reads it), so it shows in the use's history and
    can be undone until the next deploy (notes have no history; the release log names them). The log reads
    `release: home "home" seed applied: placements created 1 (…); moved to the trash 1 (…)`.
- **Idempotent:** an unchanged seed changes nothing and writes no history (`release: home "home" seed unchanged`).
- **Untouched:** photos, photo requests, their links to uses and notes (the ids are stable), history, the home
  settings, other homes. A home without a seed file keeps its `userdata` as it is (a warning in the log).
- **Staging is shared:** it follows the seed of whichever branch was deployed last. A branch from before someone
  else's seed change trashes that change's new placements until a newer branch deploys; nothing is lost (trash
  and history). Rebase before exporting, and export right after placing.

**Changing the furniture = a pull request to the seed.** Place, move or set on staging (the app or `uses.sh`), then
`seed.sh staging export > data/homes/home.seed.json` (skill `my-home-environments`) and open a PR. The merge
deploys the seed to staging and to production; from the branch, `seed.sh staging diff` stays empty meanwhile.
The export checks the geometry of what it wrote ([furniture.md](furniture.md#the-geometry-check)) and exits 6 when a
placement cannot stand where it is; CI's `check` job and the commit hook run the same check on `data/homes`.
`GET /api/homes/:homeId/seed` is the export (the file's exact text), `PUT /api/homes/:homeId/seed` an import (as a
deploy would, history by `system` named `seed import by <who>`, a `Warning` header: the next deploy applies git's
seed). A rollback deploys the older commit's seed too (§ Roll back production).

## What runs on staging

- Staging runs `main`, or the tag or branch that was dispatched last. A pull request is never deployed there.
- All deployments: the repository's **Environments** page (`staging`, `production`), or
  `gh api repos/NNTin/my-home/deployments?environment=staging --jq '.[0] | {ref, sha, created_at}'`.
- The running commit: `curl -s https://home-staging.nntin.xyz/api/health/live`.

## Checks on staging

The CI job **`staging-checks`** runs the browser checks in headless Chromium, the long ones in shards on several
runners (below). For a push to `develop` it runs them on its preview (`CHECK_ENV=preview`, next section); after a tag or a dispatch is deployed to staging, on staging. The checks and their counting are the
same on both; the table names them as on staging. After a push to `main` three things run on staging, in the
job `staging-after-merge`: `mcp`, which asks the real edge what the preview's stand-in can only imitate,
`mcp-app`, whose 3D pictures staging's own render service draws on staging's own machine, and `perf`'s drag
profile alone (`PERF_ONLY=drag`, both devices, in the browser the job already has), so every commit of `main`
leaves a drag profile to compare a preview's with. Production is deployed only after this job passed: a commit
that fails on staging leaves production on the commit before, and the red run of `main` is fixed at once by a
pull request into `develop`, whose promotion deploys both.

### What runs where, and what fails what

A run of `develop` is held by what it can state without luck: logic, counts, journeys. Times bound to a graphics card
are only reported there, because software rendering on a shared runner cannot state them; the nightly holds them,
against its own past.

| Kind                                  | Examples                                                                                                                                                                                         | Pull request                                                                                           | Nightly on staging                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Logic                                 | the live roster and the marker's lifecycle, draw calls per view on a WebGL stub, the frame governor, panels and sheets                                                                           | vitest in `check`: fails                                                                               | —                                                                                                                               |
| Properties                            | every `*.property.test.ts`                                                                                                                                                                       | a fixed seed, 100 runs (20 on PGlite): fails                                                           | a new seed, 1000 runs (200 on PGlite, `properties`): fails                                                                      |
| Journeys in a browser                 | layout at 390 px, touch, roles and names, requests through the edge, no browser error                                                                                                            | the staging checks on the preview: fail                                                                | `live` and the full catalogue: fail                                                                                             |
| Counted budgets                       | samples per pixel, lamps and shadows, programs linked, requests, `Viewer` renders, houses built, the cold start's order, the catalogue's cold load without the 3D packages (`perf-budgets.json`) | `perf`, alone and first: fails on any change                                                           | fails                                                                                                                           |
| Timed, not bound to the graphics card | a write reaching a viewer, an idle entity expiring, the catalogue's first thumbnail with all cached                                                                                              | reported in the summary                                                                                | fails beyond its milliseconds (`nightly-budgets.json`)                                                                          |
| Timed, bound to the graphics card     | the first view, an input to a settled view, a frame, the catalogue's first thumbnail cold, the front effects layer's paints at 4x CPU                                                            | reported in the summary                                                                                | divided by the reference scene, fails beyond 1.5 times the median of the last green nights; only recorded until 14 green nights |
| Absolute frame times                  | a frame within a phone's budget                                                                                                                                                                  | not measured                                                                                           | not measured: the owner's measure pages on a real device                                                                        |
| Pixels                                | `visual-diff`: every view shot twice, and against the baseline                                                                                                                                   | shot against shot, or a shot against the baseline, fails (until the nightly has been green for a week) | every view in both tiers: shot against shot fails; against the last green night, reported                                       |
| Piece pages                           | the 3D page of each catalogue type                                                                                                                                                               | the pages the pull request touched                                                                     | every one                                                                                                                       |
| Mutation                              | StrykerJS on the audited targets ([`testing.md`](testing.md#mutation-testing))                                                                                                                   | the changed lines, reported; a lowered floor fails `check`                                             | every target; floors held from 2026-12-27                                                                                       |
| After the merge                       | `mcp`, `mcp-app` and the drag profile on staging (`staging-after-merge`); production waits for them                                                                                              | —                                                                                                      | —                                                                                                                               |

A failed night blocks no pull request, merge or deploy; it is read the next morning and fixed before new work. A
night that could not judge staging is not counted, which is neither a pass nor a failure
([`ci.md`](ci.md#what-a-nights-result-means)). No check is retried on its own and none is quarantined: a re-run is
a step of a diagnosis, never the fix.

### The checks

| Check         | Runs                                                 | Passes when                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `walk`        | `walk-smoke.sh staging`                              | the smoke passes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `camera`      | `camera-smoke.sh staging`                            | the smoke passes: a photo with a fake camera in walk mode, the camera app's fallback, each shot's photo and then its model render, a reload, and the measurement page's check of the home's view without AR; nothing is stored                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `compass`     | `compass-smoke.sh staging`                           | the smoke passes: Sensors and By hand with mocked sensor events, the iOS permission path, a reload; nothing is stored                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `light`       | `light-smoke.sh staging`                             | the smoke passes: walking through an inner door and out of the apartment at noon and at dusk, the picture's brightness and the light state, and the calibration pose (photo `31ca7d51`'s place and heading, minutes 720 and 1170) with and without eye adaptation (`?adapt=off`), its mean grey printed; and the walk out of the apartment at dusk again with `?adapt=off`, reported only; the limits `BLOCKING` in `brightness.mjs` leaves out print `over` and pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `mobile`      | `mobile-smoke.sh staging`                            | the smoke passes: phone layout, frame loop, budgets, named views, section, "Save image", "Render" without a graphics card, signed out                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `catalog`     | `catalog-smoke.sh staging`                           | the smoke passes: the catalogue, thumbnails, sections, playground, and the piece pages in 3D: on a pull request only those it touched (`src/checks/touched.ts`: a piece's folder, a family's shared file, a definitions file; every piece when code all piece pages share changed), every one on staging and in the nightly                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `mcp`         | `mcp.sh staging check`                               | the edge lets `/api/mcp` through for every method, the tool list is the commit's contract golden, `get_home` answers; a login there fails it (`MCP_EDGE: required`, `docs/mcp.md`); with the MCP App the list is both goldens and the viewer, `show_home` and `get_viewer_scene` answer, and a list without the app fails (`MCP_APP: required`), as one without the 3D pictures does (`MCP_RENDER: required`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `mcp-app`     | `mcp-app-smoke.sh staging`                           | the MCP App's viewer, read from the environment, in a sandboxed frame that plays the AI client's host, at a desktop's and a phone's size: it settles on the kitchen with a picture whose pixels vary, a room button moves it and tells the model, a finger scrolls past the phone's inline picture, teardown lets the picture go, and the frame makes no request; the captures: the drawn plan, and each 3D picture of the render service within its time; the picture view shows a capture's picture (`docs/mcp.md`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `live`        | `live-smoke.sh staging`                              | the live feed through the edge and the web's API proxy: each write reaches a viewer and an idle entity expires and is announced; then A shares on a phone and B sees it, A's walk reaches B, a map Move leaves the phone's view in place, stopping removes the marker, cut writes resume and show, and a dropped connection removes the marker; last, a live agent of its own stands at the Reception's wait spot, walks to the Office's farthest desk once the agent nav is built (`data-app-nav`) and walks out through the Reception when its lease expires, read from its name's `data-state` in Walk. Each of those times is a timed line, reported in the summary and never failing a pull request. The marker's lifecycle (once, never itself, after a reload, on another level) is tested in vitest (`docs/live.md`)                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `perf`        | `perf-smoke.sh staging`                              | every counted budget of `scripts/perf-budgets.json` equals its measured value exactly, on a phone and a desktop: samples per pixel of a fast frame, lamps lit and lights with a shadow in the first view, houses built by loading the page, programs linked, requests made and `Viewer` renders made by moving the view, programs linked by a live marker that comes back, the order of the cold start (`docs/loading.md`), programs linked and requests made when petting an actor and sending it for a walk (`docs/models.md`; in every check the pets are held at rest unless sent), programs linked and requests made by turning a selected camera on a desktop (`docs/cameras.md`) and, before that, the requests made by opening the tools menu (its Android app and AI access), the catalogue's cold load, and on a phone the programs linked by the measure page's light what-ifs; its timed values, among them the first frame after each of those light changes, the catalogue's first thumbnail cold and with its scripts and thumbnails cached on a phone whose page runs 4x slower (Chromium throttles no worker), and the time `Paint` takes on the HUD's effects layer (`canvas.sakuga-fx`) in a traced cold start on that phone, are printed as medians and never fail it |
| `visual-diff` | `visual-diff.sh staging shoot`, twice, and `compare` | every view is byte-identical in both shoots, and its sha256 is the baseline's (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

Every assertion of these scripts has a row in `src/checks/inventory.json` of the `my-home-environments` skill,
with the home it runs in; a test fails on one that has none.

- Each is `staging-checks.sh <check> <commit>` of the `my-home-environments` skill. All are read-only; `live`
  and `perf` write only to the api's in-memory live feed, and every other check gets an empty feed in its browser.
- **`perf` runs first, alone.** Its two shards, `staging-checks (perf 1/2)` (the desktop) and `(perf 2/2)` (the
  phone), start once the preview answers, and the other checks wait for both and then run whatever their result,
  so it never measures the load they make. On a preview the checks start with them and wait on their own runners
  (`tools/ci/perf-wait.mjs`); on staging the job `perf-gate` waits before the checks start, for at most 28
  minutes, and a check that starts after it gave up waits for the rest on its own runner. On a preview the two run at once, each in its own
  browser on its own runner: what gates a run of `develop` is counted, and a count does not depend on load. Only
  the desktop's first viewer, which shares a marker, reads the real live feed; the phone's and both drag
  profiles get the empty feed of the other checks, so one shard's marker never draws into the other. On
  staging and in the night, whose timed budgets do, they run one after the other. Each part of a shard has its
  own time limit (`scripts/perf-limits.json`: the desktop 560 s, the phone 440 s, the reference 30 s, 1.7 times
  what a usual runner takes; the measure page 610 s, sized the same way); a part that runs over stops the check, named with the step it was in. The check's first line names the runner (its CPUs, their model, its memory), and the measure part logs each run of the page with the seconds since it opened, so a stop names the run. Last, after
  its reference scene, the phone's shard runs the measuring page `/?perf=measure` once, with runs of 2 s and every
  scene but `walk-what-ifs`: its
  table must be complete, the programs its light what-ifs link are counted, and the first frame after each
  light change is timed (`docs/mobile.md` § Battery and heat). Each shard ends with the
  reference scene, so a time bound to the GPU is judged against its own runner. A counted budget
  is exact: a change in either direction fails, and the budget is changed in `perf-budgets.json` in the same pull
  request, with its reason. A timed value (the first view, an input to a settled view, a marker drawn, a pose in
  the roster) is the median of its samples and only reported. The job's summary tables both. A check prints
  its lines as they come, so a job that is stopped shows how far it got.
- **Playwright is a dependency of the workspace package `@my-home/skills`**, pinned in `pnpm-lock.yaml`
  (Renovate raises its updates, [dependencies.md](dependencies.md)); a version change is a lockfile change only. A browser shard gets it from the
  `pnpm install` of the `skills` action, and caches Chromium (`~/.cache/ms-playwright`) with `actions/cache`, keyed
  on the runner's OS and the installed Playwright version: a hit downloads no browser, a miss downloads it once
  and saves it. Agents use the same package after `pnpm install`. A missing package or browser stops
  `screenshot.sh --check` with one line. The one external call left is `playwright install-deps chromium` (apt),
  which runs only when the headless launch fails.
- **A deployment shows no browser error.** Every browser check launches Chromium through the skill's
  `scripts/browser.mjs`, which watches every page of every context: a console error, a page error (an uncaught
  exception or an unhandled rejection) or a failed request fails the check, on a phone and on a desktop, and the
  log names each one with its message, its source (the script and line, or the request's url) and the page. A
  check that answers a request with a failure on purpose names that url (`answeredWithFailure`), and only the
  browser's report of that status for that url is not counted; a request the browser cancels because its page
  went away or the app aborted it (`net::ERR_ABORTED`) is not a failure. An error found here is root-caused and
  fixed, in the app or in the check, never hidden or deferred.
  For a request the network never answered (a timeout, a reset, a failed handshake, a name that did not
  resolve), the log adds "where it stopped": the last phase the browser recorded for the request, and what
  `curl` got from the same origin's `/api/health/live` at that moment (the addresses it tried and the one it
  connected to, the times of the name lookup, the connection, TLS and the first byte, Cloudflare's ray). If
  `curl` stopped too, the phase it stopped in is the place to look; if `curl` was answered, the cause is in
  what only the browser does. `mcp.sh` prints the same addresses for a request of its own that failed. Of
  `curl`'s verbose log only those lines are shown: the rest holds the request's headers.
- **A check counts only when the api and the page both run the commit.** The api states its commit in
  `/api/health/live`, the web image in `/commit.txt` (both from the chart's `appVersion`). The two deployments
  roll one after the other, so for a while after `deploy` has seen the api's commit the page of the build
  before is still served, and requests through the restarting web pod fail. The job also gets the release of the chart
  `deploy` pushed (`STAGING_RELEASE`), and "runs" then means that release too, in the api's `release` and the
  page's `/release.txt`: a deploy of a commit staging already runs (a rerun of the whole run, a pull request
  closed and opened again) is a rollout of its own. Before a check the script waits until both state the commit
  and the release, at most 60 tries 5 s apart (`STAGING_SETTLE_TRIES`, `STAGING_SETTLE_SLEEP`); after the
  check it reads both once more.
- **Signed out means no token and no cookie.** The sign-on in front of the site answers a request without a
  sign-in with a redirect and a cookie of its own, and now and then it takes that cookie for a sign-in once a
  request with the token has carried it. The smoke's signed-out part therefore sends every request to staging
  from a client that keeps no cookie and hands the browser the answer without `set-cookie`
  (`answerWithoutCookies` in `signed-out-proxy.mjs`); it checks that no request without a sign-in was answered as
  signed in. Like a browser, that client asks once more for a GET or HEAD whose connection was reset
  (`ECONNRESET`, `UND_ERR_SOCKET`, `EPIPE`); on any other failure it aborts the request, and the check names the
  cause.
- **Shards:** `light` (6), `mobile` (3), `catalog` (2) and `visual-diff` (3) run in shards, one runner each, so the
  run is as long as its longest shard: `staging-checks (mobile 2/3)` runs part of the check's parts with
  `--shard 2/3`.
  `parts.mjs` splits them by their measured seconds (`shard-weights.json`, refreshed from a run's "Time per part"
  tables); every part is in exactly one shard, and a `visual-diff` shard shoots its views twice on the same
  runner. Each shard reads the commit before and after it (and `visual-diff`'s the seed export), on its own. On a
  preview, `light`'s shards start after `perf` and must end before the preview's hold does: each weighs at most
  400 s, so a runner that takes 2.4 times as long still fits.
- **One result:** the job `staging-checks-result` needs every shard and fails if one failed, was cancelled or
  was skipped though staging was deployed; its summary lists every shard with its conclusion. When one did not pass,
  the summary and the last lines of the log of `staging-checks-result` and of `preview` name each such shard and its
  FAIL lines, read from that shard's job log (`failed-checks.sh`); tokens and encoded data are cut out. It says "not run"
  for a push to `main` or a fork's pull request and "skipped" for any other pull request, never "passed"; without the secret
  it fails (below).
- **Results:** the run's summary page has a section per check (the smoke's failed checks, or the comparison
  table, the shard's parts and the time of each part); the full output is the job's log. `visual-diff` uploads
  its two sets of canvas shots and the table as the artifact `visual-diff-<commit>` (kept 14 days), one folder
  per shard (`visual-diff-<commit>-shard-2-of-3/first`, `/second`, `/compare.md`): renders of the model only, no
  UI and no photo. `staging-checks-result` merges the shards' artifacts and deletes them; after a rerun of the
  failed jobs it merges only the shards that ran again, as `visual-diff-<commit>-attempt-<n>`, and nothing when
  none did (`visual-diff-shards.sh`), so the rerun works. The screenshots of the smokes are not uploaded: a piece page can show a photo.
- **Staging is shared and the latest deploy wins.** A check on staging counts only if staging ran the commit before and
  after it. If another deploy came first, the job fails and says so: run it again once the commit is deployed
  (`gh run rerun <run-id> --failed`, or push again).
- Cloudflare adds its analytics beacon (`POST /cdn-cgi/rum`) to pages it serves to GitHub's runners. The
  scripts answer `/cdn-cgi/*` inside the browser: it is no write to my-home and no error of the page.
- **Which of Cloudflare's locations serves the runner** is in every check's log
  (`edge  preview is served to this machine by Cloudflare's location DFW`, read from `/cdn-cgi/trace`), and
  again in "where it stopped". GitHub picks a runner's region for each job, and with it the location. When a
  request gets no answer, compare the locations and regions of the jobs that failed with those that passed,
  and read Cloudflare's status page for that location: a check that fails for this reason still fails, with
  its cause named, and is run again.
- **The visual baseline.** Two shoots of one build agree even when the build draws the wrong picture (a build that drew
  the phone without sunlight passed every pull request for a day), so every view's sha256 in the first shoot must also equal the
  known-good hash in `.claude/skills/my-home-environments/scripts/visual-baseline.json`. It holds hashes only, no
  screenshot, and the browser they were shot in (`chromium <version>`, printed by each shot). The hashes of a
  browser hold across runners and commits (the same 16 hashes on every pull request's run for a day, until a fix
  changed the phone's), but a new Chromium (a Playwright update) or its SwiftShader can change every one: a
  shoot in another browser is then named once ("the baseline is for another browser, update it", a warning) and no
  view is judged, while the two shoots are still compared. On `develop` a view unlike its baseline is reported, not
  failed (`VISUAL_BASELINE=report`), and the job `visual-baseline` writes the new hashes with
  `visual-diff.sh baseline <every shard's first/>` into the pull request from `bot/visual-baseline`
  ([ci.md](ci.md#a-pull-request-that-changes-views)), whose description names each changed view in backticks, which
  `check` holds (`tools/goldens/check-named.mjs`). A new browser comes the same way, after the Playwright update
  merges.
  A view only the nightly shoots (a fast view's beautiful twin) is reported, not judged.
- **The data on staging is shared too.** `visual-diff` also counts only if the placements, overrides and notes
  (the seed export) were the same before and after its two shoots: when someone moves a piece of furniture on
  staging meanwhile, the shoots show different data, and the job says "not counted", not "failed". Run it again.
- **The image store and the photo requests are left out.** `visual-diff` shoots with `SCREENSHOT_STORED=none`:
  the image store's list is empty, each generated file (`/api/generated-images/<id>/texture`, `/image`,
  `/thumbnail`) answers 404 and the list of photo requests is empty, as on a pull request's preview, whose database
  is new. Staging's store holds the seed's textures (a rug, the curtains) and its open requests draw cameras in
  walk mode, so without this staging's shots of a commit differ from the baseline that `develop`'s preview shot of
  the same commit. Other checks see the store: the `mobile` check `textures` asks that each seed texture the store
  serves is loaded and arrives as an image, and `walk-requests` that Walk draws a camera at each open request with a
  spot (`window.__myHomeRequestMarkers`).
- A pull request from a fork is not deployed and so not checked.
- **Agents do not run these checks from their own machine** for a pull request: they read the job
  (`gh pr checks <n>`, `gh run view <run-id>`, `gh run download <run-id> -n visual-diff-<commit>`). The scripts
  stay usable by hand for debugging one failing check.
- **A job's log is there only once the whole run is complete,** and GitHub re-runs one job per attempt:
  re-running jobs one by one, or while someone else does, hides the logs for a long time.
  `gh run rerun <run-id> --failed` hides every job's log again until the re-run is complete: read the logs you
  need first.

### Measuring a performance change

Measure before and after on the same journey and device. `perf-smoke.sh <env>` of the `my-home-environments`
skill prints the counted budgets and the timed values as medians; with `PERF_ONLY=drag` it runs its drag profile
alone, a furniture drag on a desktop and on a phone (390x844, its CPU 4 times slower). CI holds both sides
already: `staging-after-merge` of each commit of `main` prints `main`'s drag profile, and the `perf` shards of
`develop`'s run print each merged commit's (a pull request's run has no browser checks). A script of your own gets a page's main-thread profile from
`cpuProfile` and `longTasks` of the skill's `scripts/page-profile.mjs`.

This machine and CI's runners have no GPU (SwiftShader), so compare main-thread time, counts and bytes, never a
time bound to the GPU. Take a few short profiles, one at a time, into a private temp dir, and delete them
afterwards.

Keep a gain with an offline test or a counted budget in `perf-budgets.json`, with its reason in the pull request.

### The nightly checks

The workflow `nightly.yml` runs every night on `develop`, on its GitHub schedule
([`testing.md`](testing.md#when-the-nightly-runs)), and on a dispatch by hand. It checks staging when staging runs
`main`'s head that night, since promote deploys `main` to staging and `develop` never reaches it (the job `staging`
reads its commit and release and compares the commit with `main`'s head; on
another commit the lanes on staging are not counted and do not run. Every check counts only if staging ran that
commit and release before and after). A dispatch on a branch runs `properties` and `mutation` only. A night can
still meet a merge that deploys. So the checks on staging
(`nightly-staging.yml`) and the deploy to staging take one concurrency group, `staging`, and queue in it: a deploy
waits for the night's checks on staging, and the night waits for a deploy that runs (`tools/ci/check-staging-lock.mjs`
holds the two groups equal). `properties` and `mutation` stay outside it, and the night blocks no pull request; a
failed night is read the next morning and fixed before new work. The last job, `night`, gives the night its one
result, pass, fail or not counted, from every job and the lane each job on staging kept (`night.sh`;
[`ci.md`](ci.md#what-a-nights-result-means)).

- **`perf` first, alone**, then its timed values judged by `nightly-timed.sh` against `scripts/nightly-budgets.json`.
  A time not bound to the GPU (a write reaching a viewer, an entity expiring) must stay within its milliseconds.
  A time bound to the GPU (a first view, an input to a settled view, a frame) is divided by the reference scene
  `perf` times in the same run, a fixed WebGL workload independent of the app. It is then compared with the median
  of the last green nights, and fails beyond 1.5 times that median. Until 14 green nights are there it is only
  recorded; the tolerance is tightened from those numbers. A timed value in neither list fails the night. Each
  night keeps its values as the artifact `nightly-timed`, for 30 days.
- **`live`**, whose latencies are held to their milliseconds here, where a pull request only reports them. One
  beyond its budget fails the lane, which names it.
- **The full catalogue**, every piece page, in two shards.
- **`visual-diff` of every view in both tiers** (`VISUAL_DIFF_VIEWS=all-tiers`: each view pinned to the fast tier
  is shot in the beautiful tier too), in four shards. Shot against shot fails as on a pull request. The shots are
  judged against the baseline of the commit staging runs (`main`'s head), not `develop`'s
  (`tools/ci/night-baseline.mjs`). A commit that changes a view gets its hashes from `develop`'s own run of it,
  in the bot's pull request that merges after it ([ci.md](ci.md#a-pull-request-that-changes-views)), so the
  file at the commit itself can be one merge behind. The night takes the head of `bot/visual-baseline` when the
  run it names shot that commit, else `develop`'s merge of that shoot, else the file after the baseline commits
  that follow the commit up to the first other change, else the file at the commit. It never takes a shoot of
  another commit, so a view staging draws differently still fails. The night's summary names the file's commit
  and why, and warns when `bot/visual-baseline` holds an unmerged shoot of another commit. Each shard
  also compares its first shoot with the last green night's (`visual-diff.sh compare --common --report`), and reports in
  its summary which views changed, never failing: a changed picture is a change to look at, not an error. A
  night it cannot be compared with, such as one whose manifest has another shape or another browser, reads
  `not comparable: <why>`. The shots stay for 30 days as `nightly-shots-<n>`.
- **`properties`**, which needs no staging: every vitest suite with `PROPERTY_SEED=random`, a new seed and ten times
  the runs of a pull request. A failed property's seed, path and counterexample go into the summary
  ([`testing.md`](testing.md)).
- **`mutation`**, which needs no staging either: StrykerJS on the audited targets, one matrix entry per target, two
  at a time, two workers each and at most 30 minutes, the api targets against a Postgres service. Each target's
  score and surviving mutants go into the summary, and a score below its floor fails
  ([`testing.md`](testing.md#mutation-testing)).

`visual-diff` still runs on pull requests until the nightly has been green for a week; then it leaves them.

### Changing the shards

The run is as long as its longest shard (about 6 minutes after the deploy). Every job of every workflow has
`timeout-minutes` of at most 30 and is aborted after that; `pnpm lint` fails on a job without one
(`tools/ci/check-timeouts.mjs`). The exceptions are `${{ matrix.timeout }}` from a matrix whose plan keeps it
within 30, as the rendering benchmark's (`docs/ci.md` § The rendering benchmark), and the job `preview`'s 60 minutes
(§ The preview of develop). A job near the limit is made faster or split, never given more time. When a shard
grows:

1. Read the shard's "Time per part" table in its summary (every `staging-checks` job has one): the part that grew.
2. Refresh `shard-weights.json` from that run's tables. A new part (a new piece type, a new view) weighs the median
   until then; nothing is left out. This stays a step by hand, for `perf` too: its two parts get a shard each
   whatever they weigh, a part's time differs twofold between runners, and a weight that changed on its own
   could swap which shard is the desktop's.
3. More shards: renumber all of a check's rows in the matrix of `environment-checks.yml` to the new `n`. Catalog from 3 to 4
   shards is `1/4`, `2/4`, `3/4` and `4/4`: every split changes with `n`. Each job pays about a minute of start-up;
   the account runs 20 jobs at once.
4. Keep the matrix slowest first. Every check is an `include` row with its `seconds`: the mean of its job's time
   over recent runs of `develop`, refreshed with the weights. The account's 20 runners are shared with every pull
   request's CI and with the owner's other repositories. On a busy day the rows wait for a runner and start in
   their order, over 10 minutes or more; they queue while `perf` runs, so most of that wait passes before they
   may start. Started first, the long rows finish inside the preview's hold. `tools/ci/preview-scripts.test.mjs`
   holds the order, each check once and each shard complete. A row that gets its runner too late for its
   `seconds` times 1.5 is not run, and fails as such (below).
5. A part that alone takes too long is split in its script (`PARTS` in `mobile-smoke.mjs`, the parts of
   `catalog-smoke.mjs`, the views of `visual-diff.sh`), never shortened: no check is dropped, sampled or loosened.
6. Prove that every check still runs once: with `CHECK_NAMES=<file>` a smoke writes each check's result and name
   (`staging-checks.sh` keeps them in `<out>/<check>.names`). The names of all shards together must equal those of
   one unsharded run of the same commit (for example with a temporary matrix row per check and a names artifact).
   `tests/parts.test.sh` checks the split itself.

### The secret `NNTIN_BOT_TOKEN`

Staging is behind SSO, and the preview's stand-in asks for the same. The checks pass it as agents do: a GitHub token of the **nntin-bot** account is exchanged
at `POST /agent-auth/token` for a site token (the skill's `site-curl.sh`). CI needs that GitHub token as the
repository secret `NNTIN_BOT_TOKEN`; the workflow's own `GITHUB_TOKEN` belongs to another account and is
refused. Without the secret every staging-checks job passes with a warning and checks nothing, and
`staging-checks-result` fails ("FAILED, the secret NNTIN_BOT_TOKEN is not set").

To set it (the owner, once, and again when the token expires):

1. Sign in to GitHub as **nntin-bot** and create a personal access token (classic) under
   Settings → Developer settings → Personal access tokens, **without any scope**, with an expiry. The scripts
   and the exchange only ask GitHub who the token belongs to.
2. In NNTin/my-home: Settings → Secrets and variables → Actions → New repository secret, name
   `NNTIN_BOT_TOKEN`, value the token. Or `gh secret set NNTIN_BOT_TOKEN --repo NNTin/my-home` and paste it.
3. Re-run the failed jobs of the last run of `develop`.

The token is given to the one step that runs the check, never printed (the scripts redact it), and is not
available to pull requests from forks or from Dependabot.

### The secret `VISUAL_COMMENT_TOKEN`

The job `visual-baseline` shows each changed view before and after in a comment on the pull request from
`bot/visual-baseline` ([ci.md](ci.md#a-pull-request-that-changes-views)), uploading the pictures with
`gh pr comment --attach`. GitHub refuses that upload with the App's token and with `GITHUB_TOKEN` (cli/cli#14309),
so the comment step alone takes the repository secret `VISUAL_COMMENT_TOKEN`: a personal access token (classic)
of **nntin-bot** with the scope `public_repo` and an expiry; nntin-bot needs write access to this repository. The
App still pushes the branch and opens the pull request, so that CI starts. `NNTIN_BOT_TOKEN` keeps no scope.
Without the secret the step warns and comments nothing; the pull request is the same.

To set it (the owner, once, and again when the token expires): as **nntin-bot**, Settings → Developer settings →
Personal access tokens → Tokens (classic), scope `public_repo`, then
`gh secret set VISUAL_COMMENT_TOKEN --repo NNTin/my-home` and paste it.

## The preview of develop

Every push to `develop` gets a Kubernetes cluster of its own for its checks, in the runner of the job
**`preview`**. Runs of `develop` go one at a time ([ci.md](ci.md#from-develop-to-main)), so one preview runs at a
time. It holds its place through teardown and runs up to 14 shards at once. The preview can use up to 15 runners
during those checks, including the runner hosting kind, and 17 while `perf`'s two shards run and the 14 wait on
theirs.

1. `tools/ci/preview-tunnel.mjs open` creates a Cloudflare tunnel and a proxied DNS record for the run's host,
   `home-pr-<run id>-<attempt>.nntin.xyz`, before anything else: the shards wait for that record.
2. `tools/ci/preview-up.sh` creates a [kind](https://kind.sigs.k8s.io/) cluster, a Postgres in it, and installs
   `charts/my-home` with the images the run published, stamped as `deploy` stamps it for staging (environment
   `staging`, its public origin the run's host, the release `0.1.0-preview.<run>.<attempt>`). The chart's own
   hook migrates the database and syncs `home.json` and its seed. There is no Flux: Helm installs the chart.
   The kind node and the Postgres come from `mirror.gcr.io` by digest, never from Docker Hub, whose limit on
   anonymous pulls the shared runners' addresses reach ([dependencies.md](dependencies.md#images-from-docker-hub)).
3. `tools/ci/edge-stand-in.mjs` runs in the runner in front of the web service and keeps the contract of the
   real edge: `POST /agent-auth/token` exchanges the **nntin-bot** GitHub token for a site token (it asks GitHub
   whose token it is), a request with the site token reaches the app as that account with the bot's groups (`EDGE_AGENT_GROUPS`), the public paths
   of [security.md](security.md#the-public-paths), each by its exact path, go through untouched, and every
   other request without a sign-in is redirected to the sign-on. It keeps no cookie. The job then asks it what a
   check would: the commit, the release, a redirect without a sign-in, the home with one.
4. `cloudflared` connects the tunnel to the stand-in over HTTP/2 (`--protocol http2`, not its default QUIC:
   under the load of all shards, requests piled up on one QUIC connection and never reached the stand-in),
   and the job waits for its `/ready` to say it is connected. The DNS record is a proxied CNAME to `<tunnel id>.cfargotunnel.com`, so there is nothing to
   propagate: the host answers as soon as the tunnel is connected. The job then sees it answer as this commit
   and release (`preview-wait.sh`) and writes how long that took after the cluster was ready
   (`preview/cluster-ready-to-public`, in its log and summary).
   **No check starts before the preview answers.** The shards (`staging-checks`, with `CHECK_ENV=preview` and
   `PREVIEW_HOST`) need the job `preview-ready`, which runs the same `preview-wait.sh`: the DNS record (asked of
   the zone's own nameservers, found through Cloudflare's resolver over HTTPS: a resolver asked before the record
   exists remembers the missing name for the zone's negative TTL, longer than the wait), then the api's
   commit and release in `/api/health/live`, 15 times in a row (a tunnel a few seconds old answers from one of
   Cloudflare's locations while another still answers 530), then the page's in `/commit.txt` and `/release.txt`, each a poll
   under one deadline. Each shard runs the same wait once more from its own runner, the one whose browser loads
   the pages, and then reads the commit and the release before and after itself, as on staging.
5. `preview-hold.sh` keeps the job until the last shard of this run attempt has finished, then the tunnel, its
   DNS record and the cluster are destroyed, also when the job failed or was cancelled.
6. The preview lives no longer than its job's 60 minutes, whatever the queue for runners. So each shard first
   runs `preview-hold.sh --fits <its seconds>`: when less of the `preview` job is left than its `seconds` times
   1.5, or the job has ended, the shard's check is not run and its step "Not run, no time left on the preview for
   this check" fails, saying that no runner came before the preview's time ran out and that it is no failure of
   the code. The hold does not time out for shards that never got a runner: at its end it names them and fails
   (exit 3), so that "Re-run failed jobs" builds the preview again for them. `staging-checks-result` fails on a
   shard not run, with its own message and the seconds each waited for a runner, apart from the FAIL lines of the
   shards that ran: a run of `develop` with a check not run is never green, so it never reaches `main`.

- **Re-run failed jobs works.** When a shard does not pass, the `preview` job fails with it (the hold's exit 3),
  so "Re-run failed jobs" runs it again together with the shards, on a new host (the attempt is in its name).
  The shards of a re-run start at once, since `preview-ready` passed before: each waits for the new host's DNS
  record and then, as on staging, for the commit and the release. `preview-hold.sh` counts only the shards that
  ran in its own attempt: GitHub lists the others too, as finished. `staging-checks-result` judges the preview
  by whether it was built (the job's output `built`), not by the job's result, so a failed shard reads "FAILED"
  and not "the deploy did not happen".
- **Every run of `develop` gets its preview.** The job `preview-head` lets a push through. For a pull request's
  run (`workflow_dispatch` of a branch has none either) it asks GitHub for the head (`pulls/<n>`, `head.sha`) and
  fails a superseded commit, should a pull request ever publish again.
- **A newer push to `develop` waits for the run before it** and replaces a push that waits already. The shards
  run with `!cancelled()`, not `always()`: a job that runs "always" ignores a cancel.
- **60 minutes at most.** The `preview` job alone has 60 minutes (`LONGER` in `tools/ci/check-timeouts.mjs`): the
  preview lives as long as its job, and its checks queue for the account's runners, shared with every pull
  request. The worst queue measured is 25 minutes (run 53190005172), the slowest shard takes up to 14 and the
  cluster is up about 3 minutes after the job starts: 42 minutes, and 60 leave a queue of about 40. `preview-hold.sh`
  holds until that limit, less 2 minutes to take the preview down, counted from the job's own start as GitHub lists
  it, and returns as soon as the last check has finished, so a day without a queue costs nothing more. The checks
  queue for their runners once the preview answers, together with `perf`'s shards, and wait on them until those
  have finished. A check that started and does not finish in time times the hold out: the slowest check is then
  made faster or split into more shards (§ Changing the shards), never given more time. A hold that timed out says
  so, in its error and in the job's last step, and names the checks that were still open: the preview is destroyed
  under them, so what they report afterwards is the missing preview.
- **What differs from staging:** the edge is the stand-in, not Authentik (so `staging-after-merge` asks the
  real one after the merge); the runner is faster than staging's machine (so the same job takes the 3D
  pictures there); the database is new and holds no photo, no generated image and no history; the
  cluster is one kind node. The api runs as environment `staging`. Up to 14 shards load the one preview at
  once, so `preview-up.mjs` lifts the CPU limits of the api to 2 cores and of the web to 1 (`PREVIEW_CPU`).
  With the chart's 0.5 and 0.2 cores, the api spent about 19 s of a run throttled.
- **What it prints at the end:** each request to the app that took 5 s or more, failed, or was given up after
  1 s (the stand-in's `edge.log`). It also prints the pods' restarts and the latest events, the web's and the
  api's `cpu.stat` (time throttled), and the api's slowest requests by path (`tools/ci/api-log-summary.mjs`).
  **The tunnel:** cloudflared runs at debug level, where it logs every request and answer with its tunnel
  connection (`connIndex`; this version logs no ray), and the stand-in writes every request's arrival
  (`EDGE_ARRIVALS`). `tools/ci/tunnel-log.mjs` prints, per connection, the requests, the answers and the most
  waiting at once; every window in which a connection had requests waiting and answered nothing for 5 s or more;
  and the requests that reached cloudflared but not the stand-in within 3 s, with cloudflared's metrics. A request
  that stalls is then placed: before cloudflared, inside it, or behind it, and on which connection. The debug log
  can hold headers and tokens: it is never printed and is deleted; the artifact `preview-tunnel-<run>-<attempt>`
  (14 days) keeps only times, connections, methods, statuses and paths, the stand-in's arrivals and the metrics.
- **Data:** only what git has. Nothing comes from staging or production.
- **What it needs** (the owner, once): the repository secret `CLOUDFLARE_API_TOKEN`, an API token with
  Account → Cloudflare Tunnel → Edit and, on the host's zone, Zone → Zone → Read and Zone → DNS → Edit. The
  script asks the token for the zone and the account of the host (the variables `CLOUDFLARE_ACCOUNT_ID` and
  `CLOUDFLARE_ZONE_ID`, both set, name them instead). The host is `home-pr-<run id>-<attempt>.nntin.xyz`: one
  level under the domain, which Cloudflare's universal certificate covers. The variable `PREVIEW_HOST_SUFFIX`
  replaces `.nntin.xyz`; a suffix with a further level (`.ci.<domain>`) needs an advanced certificate.
  Without the secret the `preview` job still builds the cluster and asks it through the stand-in, but opens no
  tunnel; the shards pass with a warning and check nothing, and `staging-checks-result` fails ("the secret
  CLOUDFLARE_API_TOKEN is not set").
- **Left behind:** a run that is killed before its last step leaves its tunnel and record. The next run's
  `preview-tunnel.mjs sweep` deletes every preview tunnel older than an hour with its record.
- **The App** (the owner, once): a GitHub App of the owner's account, installed on this repository alone, with no
  webhook and the repository permissions Contents, Pull requests and Workflows (read and write; Workflows because a
  fast-forward can carry `.github/workflows/` changes). Its client ID is the variable `PROMOTE_APP_CLIENT_ID`, a
  private key of it the secret `PROMOTE_APP_PRIVATE_KEY`; `promote`, `visual-baseline` and `auto-merge.yml` take their
  token from them, and fail without them, so `main` does not move and the baseline's pull request does not merge. `develop` is the default branch, whose ruleset requires
  `check`, `test-postgres`, `docker` and `chart`; the ruleset of `main` restricts updates and lets only the App
  bypass it.
- **By hand:** `PREVIEW_HOST=<host> site-curl.sh preview /api/homes` and the smokes take `preview` as their
  environment while the run's `preview` job is alive; the host is in that job's summary. On the runner of a cluster
  itself, `PREVIEW_BASE=http://localhost:8081` points `preview` at the edge stand-in instead of a public host.

## Deploy something to staging

- **Reset staging to `main`**: `gh workflow run main.yml -R NNTin/my-home --ref main`.
- **A branch or tag without a pull request**: `gh workflow run main.yml -R NNTin/my-home --ref <branch-or-tag>`.
  It checks nothing first: it deploys the images `develop`'s run built for that commit, or builds them.
- **A pull request from a fork** is built and tested, but never published or deployed. A maintainer who has
  reviewed it can push the branch to this repository and dispatch it (or open a same-repo pull request).

## Roll back production

Production follows the newest `0.1.0-main.*` chart. To roll back, pin it to the chart of an earlier green `main`
run. Find the chart version in the run's `deploy (production)` summary ("Published my-home 0.1.0-main.N"), or list them with
`gh api /users/NNTin/packages/container/charts%2Fmy-home/versions --jq '.[].metadata.container.tags[]'`.

In NNTin/lair.nntin.xyz `clusters/nuc/my-home/production/release.yaml`, replace the `semver`/`semverFilter` lines of
`OCIRepository my-home-release` with `tag: 0.1.0-main.<N>`, then commit and push to `develop`. Flux rolls back within
minutes. While pinned, merges to `main` do not deploy. To resume, restore the two lines. See
[lair's runbook](https://github.com/NNTin/lair.nntin.xyz/blob/develop/docs/my-home/deployment.md) for the exact
commands.

Rollbacks never undo migrations. Production migrations are **forward-only**. A migration may break the previous
api version, but it never loses stored user data: it migrates the data instead of dropping it.

A release reads everything the release before stored. `packages/shared/test-fixtures/previous-version.json` lists,
for each enum that a row stores, the values the releases so far have written, and
`packages/shared/src/model/previous-version.test.ts` fails when one of them leaves its enum: a value that rows
hold is migrated to a new one by a migration, never dropped from the enum alone. A release may write a value
the release before cannot read.

A rollback deploys the older commit's `data/homes` and its seed too: its release job syncs those files.

## Databases and backups

Production and staging each have their own PostgreSQL and credentials, in separate namespaces; staging pods cannot
reach the production database. Both run PostgreSQL 18.6 (`postgres:18.6-trixie`, provisioned in lair); CI's
`test-postgres`, the nightly's api targets, Compose and the preview run the same image by digest, so the api is
tested against the server production runs. A major version moves in lair first, by a planned upgrade of the stored
data, and only then here. Production is dumped daily (`pg_dump`, 14 days kept). Backup and restore steps are
in [lair's runbook](https://github.com/NNTin/lair.nntin.xyz/blob/develop/docs/my-home/deployment.md#backups-and-restore).

### The api's access to the backup Jobs

Agent HQ's backup shelf shows staging's last nightly backup, which the api reads from the Jobs of lair's CronJob
`postgres-backup` in its own namespace ([live.md](live.md#service-status)). Where `api.agentHqLive` is on and the
environment is not production (staging), the chart renders, in the release's namespace:

- a ServiceAccount `<release>-api`, which mounts its token in no pod by itself;
- a Role `<release>-backup-jobs-reader` with `get` and `list` on `batch` `jobs` only: no Pods, logs, Secrets or
  writes, and nothing outside the namespace;
- a RoleBinding of that Role to the ServiceAccount.

The api Deployment runs as that ServiceAccount and mounts its token (`automountServiceAccountToken: true`), and gets
`BACKUP_JOBS=true`; every other pod mounts none. Production renders none of this and keeps the default
ServiceAccount unmounted, whatever `api.agentHqLive.production` says. `tools/check-chart.sh` holds all of it. Flux's
helm-controller deploys the chart with its own ClusterRole binding, so it creates the Role and the RoleBinding with
the release; lair's policies limit ingress only, so the api reaches the Kubernetes API.

### Photos: what the databases must provide

The **staging database is not throwaway**: its `media` schema holds the
owner's photos, which exist nowhere else until they are copied to production. The databases are provisioned in
NNTin/lair.nntin.xyz; this repository only states what it needs from both of them:

| Requirement       | Production and staging                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Storage           | PostgreSQL data on a persistent volume that survives pod restarts and redeploys                                                                                                            |
| Schema to keep    | `media` (tables `photos`, `photo_blobs`, `photo_thumbnails`, `photo_requests`, `photo_subjects`, `photo_ingests`, `schema_migrations`)                                                     |
| Schema to keep    | `userdata` (tables `placements`, `opening_overrides`, `history`, `issued_ids`, `notes`, `home_settings`, `imports`, `placement_commands`, `schema_migrations`); must be kept and backed up |
| Schema to keep    | `access` (tables `clients`, `grants`, `tokens`, `pending`, `events`, `schema_migrations`): the access an environment has issued to AI clients; kept and backed up                          |
| Schema, no backup | `diagnostics` (tables `runs`, `run_blobs`, `schema_migrations`): AR diagnostics runs, at most 30 per home for 30 days ([diagnostics.md](diagnostics.md)); not in the dump                  |
| Expected size     | about 1 MB per photo; plan for 2,000 photos: **2 GiB of data, at least 5 GiB volume** per database                                                                                         |
| Backup            | daily `pg_dump` in custom format that includes the `media`, `userdata` and `access` schemas, 14 days kept                                                                                  |
| Restore           | restoring one schema must be possible: `pg_restore --schema=media`, `pg_restore --schema=userdata`, `pg_restore --schema=access`                                                           |
| Database role     | may create the `media`, `userdata` and `access` schemas (`CREATE` on the database), as it recreates `public` on staging                                                                    |
| Request size      | the ingress in front of the web container accepts request bodies of at least 32 MB (photo uploads)                                                                                         |

`userdata` is small (one row per placement, per overridden opening and per change; a few MB at most). Production's
full dump includes it. Staging's dump does not: staging's `userdata` is test data that a database loss would take
with it.

`access` is small too (one row per connection or key, and per token of one). It holds only hashes of tokens, never
a token. Each environment has its own: nothing is copied between them, and a deploy never resets it. A staging
dump should include it for the same reason as `userdata`; a lost `access` schema means every AI client connects
again.

A staging backup may leave out `public` and `drizzle`: they are recreated by every deploy. Production's `public`
holds only what git restores on every deploy (the homes). The api's memory limit
is 512Mi (`charts/my-home/values.yaml`) because it decodes one full-size photo at a time.
