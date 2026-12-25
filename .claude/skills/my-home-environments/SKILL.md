---
name: my-home-environments
description: >-
  Reach, test or check the deployed my-home environments, staging (home-staging.nntin.xyz) and production
  (home.nntin.xyz), behind authentik SSO. Use when calling their API or UI with curl or Playwright, checking
  which commit is deployed or whether a deploy is broken or stale, or raising an environment issue.
---

# my-home environments

| Environment | Base URL                         | Deployed from                                         | Data                                                                                          |
| ----------- | -------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| staging     | `https://home-staging.nntin.xyz` | same-repo PR pushes, `v*` tags, dispatch; latest wins | home and seed synced from git (`home.json`, `home.seed.json`) on every deploy; photos persist |
| production  | `https://home.nntin.xyz`         | every push to `main`                                  | home and seed synced from git on every deploy; change only when asked to                      |

Both are behind authentik SSO. Agents exchange the **nntin-bot** GitHub token (`GH_TOKEN`, `GITHUB_TOKEN` or
`gh auth token`) at `POST <base>/agent-auth/token` for a per-host site token valid for 1 hour, sent as
`Authorization: Bearer`. A missing or expired token gets a **302 to `https://auth.nntin.xyz`**, not a 401.
`GET /api/health/live` is public and returns the deployed `commit`. Deploys are in `docs/deployment.md`.

**Homes come from git**: every deploy replaces the stored homes with the deployed commit's `data/homes` (the release
job's log names the uses that need attention afterwards). **Changing the house = a PR to `data/homes`**;
`PUT /api/homes/:id` and `POST /api/homes/import` are staging experiments, lost on the next deploy (`Warning`
header). **The seed comes from git too**: placements with their params, opening overrides and notes are
`data/homes/<home>.seed.json`, and every deploy makes the environment match the deployed commit's seed (§ The seed).
The magnetic declination is a home setting that deploys keep:
`site-curl.sh <env> /api/homes/<home>/settings` (GET, or `-X PUT --json '{"version":N,"magneticDeclination":…|null}'`).

The scripts below do all of this. Dependencies: `bash`, `curl`, `jq`, `gh`. Run them from the repository root.

**A pull request's browser checks run in CI,** on a cluster of its own in the runner, not on staging
(`docs/deployment.md` § The preview of a pull request). The job `staging-checks` runs
`walk-smoke.sh`, `mobile-smoke.sh`, `catalog-smoke.sh` and `visual-diff.sh` (shot twice) through `staging-checks.sh`
(`docs/deployment.md` § Checks on staging). `light`, `mobile`, `catalog` and `visual-diff` run in shards, one job each
(`staging-checks (mobile 2/4)`); `staging-checks-result` is the one result. Do not run these four from your own
machine to verify a pull request: read the job instead.

- `gh pr checks <n> --repo NNTin/my-home`: staging-checks (walk), (camera), (compass), (light 1/2), (mobile 1/4) … (visual-diff 4/4), staging-checks-result
- `gh run view <run-id> --repo NNTin/my-home`: the summary: failed checks, the comparison table
- `gh run view <run-id> --repo NNTin/my-home --log --job <job-id> | grep -E '^.*(FAIL|skip) '`: one job's output
- `gh run download <run-id> --repo NNTin/my-home -n visual-diff-<full commit sha> --dir /tmp/vd`: the canvas shots, a folder per shard
- `gh run rerun <run-id> --repo NNTin/my-home --failed`: after "another deploy came first"

- "FAILED, the secret NNTIN_BOT_TOKEN is not set" (`staging-checks-result`; each shard says "skipped"): nothing
  was checked; tell the owner (the same section says how to set it). A Dependabot pull request, which gets no
  secrets, says "skipped" and passes.
- "answered 504 for the page" (or another status of 400 and above): staging itself failed that request; the
  view was not looked at. It is a matter for `env-status.sh`, not for the pull request's code.
- Cloudflare's own requests on the environment's host (`/cdn-cgi/*`, its analytics beacon, which GitHub's
  runners get on every page) are answered inside the browser by every script (`scripts/infrastructure.mjs`):
  they are no write and no error of the app. Every other write is still refused and reported.
- "where it stopped … this machine's Cloudflare location: DFW" under a failed request, and
  "edge … Cloudflare's location DFW" at the start of a check: the request got no answer from the network.
  Compare the location and the runner's region with the jobs that passed, and read Cloudflare's status
  page, before looking for a cause in the app (`docs/deployment.md` § Checks on staging).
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
- For a before/after of a renderer change, download the artifact of the pull request's run and of a run on
  `main`'s tree and `visual-diff.sh compare` the two folders (it reads files only).
- By hand, the scripts are for debugging one failing check, and `screenshot.sh` for a render to show.

## Quick start

With `S=.claude/skills/my-home-environments/scripts`:

- `$S/site-curl.sh staging /api/homes`: GET, body on stdout
- `$S/screenshot.sh staging --path '/?focus=souterrain-kitchen-window&hints=off'`: frame a use
- `$S/env-status.sh all`: health, auth, deployed commit vs GitHub
- `$S/screenshot.sh staging --out /tmp/staging.png`: render the 3D viewer in headless Chromium
- `$S/screenshot.sh staging --click-if-present .hud-level-trigger --click 'role=radio[name="Souterrain"s]' --drag -300,0`
- `$S/screenshot.sh staging --viewport 390x844 --path '/?walk=first' --pad 0,-44,3m`: walk 3 m, then shoot
- `$S/screenshot.sh staging --viewport 390x844 --touch --path '/?panel=furniture'`: phone layout, a panel open
- `$S/screenshot.sh staging --canvas --out /tmp/view.png`: the 3D canvas only, no UI text
- `$S/screenshot.sh staging --canvas --path '/?view=cutaway&hints=off'`: a named view (docs/views.md): cutaway, section, eye
- `$S/visual-diff.sh staging shoot --out /tmp/vd-main`: 8 fixed canvas views + manifest (commit)
- `$S/visual-diff.sh compare /tmp/vd-main /tmp/vd-pr`: identical, or differing pixels + diff PNGs
- `$S/walk-smoke.sh staging`: phone-sized smoke test of walk mode
- `$S/mobile-smoke.sh staging`: phone layout: top bar, sheet, levels, furniture, walk
- `$S/catalog-smoke.sh staging`: /catalog and every piece page: 3D, cm, section, playground, uses (the editor and history, Save and Place answered in the browser)
- `$S/screenshot.sh staging --viewport 390x844 --touch --path '/catalog'`: the catalogue on a phone
- `$S/compass-smoke.sh staging`: Sensors / Manual camera modes, mocked sensor events
- `$S/camera-smoke.sh staging`: taking a photo with a fake camera, uploads checked
- `$S/light-smoke.sh staging`: the light while walking through an inner door and out of the apartment
- `$S/mcp-app-smoke.sh staging`: the MCP App's viewer in a frame that plays the AI client's host
- `$S/mcp-app-host.sh staging --room Kitchen`: one HTML file to look at that viewer in a browser
- `$S/live-smoke.sh staging`: the live pose feed through the proxy, then two walkers and a late viewer in three browsers
- `$S/perf-smoke.sh staging [--shard I/N]`: the counted budgets of `perf-budgets.json`, exactly, and the timed values as medians
- `$S/nightly-timed.sh --log perf-1.log --log perf-2.log --history nights/`: a night's timed values against `nightly-budgets.json`
- `$S/night.sh lane 'checks (live)' --check live --dir staging-checks --out lane.json`: a check's result for the night: pass, fail or not counted
- `$S/with-site-token.sh staging -- node e2e.mjs`: SITE_TOKEN and SITE_BASE for the child only
- `$S/raise-env-issue.sh --dry-run staging "health fails"`: what it would post; drop --dry-run to post
- `$S/photos.sh staging list --room souterrain-kitchen`: the owner's photos with their poses
- `$S/photo-requests.sh staging create --room souterrain-kitchen --reason "Which wall has the window?"`
- `$S/uses.sh staging whoami`: the actor recorded for the agent token: agent
- `$S/uses.sh staging list --status needs-attention`: where-used, with problems
- `$S/seed.sh staging export > data/homes/home.seed.json`: staging's placements, overrides, notes → git (a PR)
- `$S/seed.sh staging diff`: drift between git's seed and staging (exit 5 on drift)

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
- `screenshot.sh <env> [--path /?home=...] [--out file.png] [--viewport WxH] [--touch]`: waits for the canvas and the
  settled view (on other pages than `/`, such as `/catalog`, for the heading and every image and thumbnail in view), then runs any `--click <playwright selector>` and `--drag DX,DY` (pixels from
  the canvas centre, orbits the camera) in the given order, and prints the final host, status and console/page errors. It runs in the
  shared `ao-heavy` queue when available. In walk mode (`--path '/?walk=first'` or `'/?walk=third'`, see
  `docs/walking.md`), `--pad DX,DY,AMOUNT` holds the movement pad deflected (up to 44 px; negative DY walks
  forward, negative DX turns left) and `--key KEY,AMOUNT` holds a key, each until the figure has walked or turned
  AMOUNT (`3m`, `90deg`) and stands still: the same pose on every machine. `--touch` emulates a phone (touch screen,
  coarse pointer); the phone layout (`docs/mobile.md`) also shows without it at phone sizes such as 390x844 or
  844x390, and `--path '/?panel=view|furniture|photos|requests&sheet=half|full'` opens a panel of its sheet.
  Add `&hints=off` there, or the first-run hints cover the foot of the view in every fresh browser.
- Every shot of the viewer **waits for the settled frame** (`canvas[data-frame="settled"]`: the last frame is
  drawn and nothing asks for another) after the load and after each action, and with `quality=auto` or
  `quality=beautiful` in `--path` also for the beautiful tier (`data-tier="beautiful"`), which arrives with a
  lazy chunk. Under software rendering a beautiful frame takes many seconds, and the viewer **steps down** to a
  faster setting by itself: add `&stepdown=off` to shoot the tier you asked for.
- **Named views** (`docs/views.md`) open by URL: `?view=cutaway&level=<levelId>` (the isometric cutaway),
  `?view=section&look=north|east|south|west&at=<m>` (the cross-section: where the camera looks, and the cut's
  distance from the building's near face) and
  `?view=eye&room=<roomId>&look=<degrees>` (eye level in a room, degrees clockwise from plan north);
  `?backdrop=sky|studio-light|studio-dark` chooses the backdrop for a visit. They combine with `?quality=`. A
  shot waits until the view has opened (it comes with a lazy chunk) and settled.
- `screenshot.sh --canvas` shoots only the 3D canvas: every other element is hidden and the shot is clipped to
  the canvas, so UI text (photo count, room names, panels) cannot make two shots differ. With a `--drag`, page
  time is paused before the first drag (Playwright's fake clock) and each action is followed by four frames of
  6 s: the orbit damps by the frame time, so from the second frame on the rest of the coast is applied at once and
  the view stops where the drag ends, whatever frame time the app measured before it, in four frames on any renderer.
- `visual-diff.sh <env> shoot --out DIR [--only VIEW]...`: pixel-exact visual regression of the 3D view,
  read-only. Shoots canvas-only screenshots of fixed views (desktop 1280x800: `default`, the cutaways
  `souterrain`, `ground-floor` and `first-floor`, `orbit-180` (`--drag 600,0`), `steep` (`--drag 0,250`, from above),
  phone 390x844: `phone`; all with `hints=off&quality=fast`; then, with `stepdown=off`, the tiers
  (`default-beautiful`, `walk-fast`: walk mode's first room at eye level, `phone-auto`: the refined frame) and the
  named views in both tiers (`cutaway-fast`, `cutaway-beautiful`: `?view=cutaway`; `section-fast`,
  `section-beautiful`: `?view=section`; `eye-fast`, `eye-beautiful`: `?view=eye` in the kitchen)) into `DIR/<view>.png` plus `DIR/manifest.json`
  (deployed commit, view arguments, sha256). It reads the deployed commit before and after and fails if a
  deploy happened in between. `visual-diff.sh compare DIR_A DIR_B` prints a Markdown table per view:
  identical (same sha256) or the number of differing pixels, how many of them differ by more than 2 levels of
  255 in a channel, the largest difference, and `DIR_B/diff-<view>.png` (those larger differences red, the smaller
  ones, which are rounding, amber, over a faded copy of A), decoded in headless Chromium. Exit 0 all identical, 5 some differ, 1 on an error.
  `visual-diff.sh baseline DIR...` writes the known-good hashes (`scripts/visual-baseline.json`, with the browser
  they were shot in) from shoots' manifests, e.g. every shard's `first/` of a run's artifact: hashes only, no
  screenshot is committed.
  Two shoots of the same commit are byte-identical, so a renderer refactor is checked by shooting `main` and
  the PR's branch on staging (dispatch it there, `docs/deployment.md` § Deploy something to staging; shared: do
  both in one go and re-shoot if another deploy lands in between).
- `mobile-smoke.sh <env> [--out file.png] [--home ID]`: the phone layout at 390x844 and 844x390 with touch: the
  3D view is clear of the top bar and the sheet, the first-run hints are dismissed, a tap opens and closes each
  panel, a full sheet has nothing drawn over it and no label broken inside a word and every field 44 px high (`full-sheet.mjs`), a fresh visit is in **view mode** (a drag moves nothing) until **Edit** is pressed, the level switcher cuts the building away, a furniture item is placed and then dragged, rotated,
  long-pressed, duplicated and deleted with real touch events, walk mode is entered and left, its Requests list and options cover no control and close by ✕ and Escape (`walk-requests.mjs`), and held across
  the sheet is at the side. Furniture edits stay in a draft until accepted from the side-by-side 3D review.
  It also counts WebGL draw calls (nothing is drawn while nothing moves, a finger
  or "Reset view" draws again), checks the canvas' pixel ratio (at most 1.5), that every control has a name,
  and that the web app manifest and its icons are served, and that there is no layout manager. The View panel's
  **Quality** control has its three named values and remembers the chosen one. Then the frame loop
  (`docs/mobile.md` § Battery and heat), in a phone's and in a desktop's (1440x900) context of their own, read from
  `?perf=1` (`window.__myHomePerf()`): for each of `?quality=fast|auto|beautiful` (with `stepdown=off`) the view
  settles (`canvas[data-frame="settled"]`) in its tier (fast, or beautiful for `auto` and `beautiful`) and then
  draws nothing; finish textures, held back in a context of their own until the first frames are drawn, are
  asked for in one size (512 px on the phone, 1024 px with roughness maps on the desktop), leave the view unsettled
  until they are here, and compile no shader when they arrive; `auto` rests on a refined frame, and after input draws fast frames and exactly one more refined
  frame; the Quality control switches fast → beautiful → fast without compiling a shader; and a moving frame of the first view and of the whole
  house is within the draw-call budget (150 and 250 on a phone, 250 and 400 on a desktop) and compiles no
  shader. For every setting lamps are lit, at most 6 on a phone and 12 on a desktop, and 1 light casts a shadow on
  a phone (the sun) and 5 on a desktop; then the figure walks (`?walk=first`) until the lamp pool has moved to
  other lamps (a phone), and the shader program count and the compile counter are what they were. The readout's
  **Copy** is clicked once per device at rest: the clipboard holds the markdown table (commit, mode, viewport,
  browser, this device's budgets), the button says "Copied", nothing is drawn, and the copied idle count is 0; the
  table is printed, to paste into a pull request.
  Then the **named views**
  (`docs/views.md`), on a phone and on a desktop: `?view=cutaway` and `?view=eye` open from their links, settle,
  keep their address and show no room names, the cutaway opens with **Apartment focus** on and Space switches it off and on (the address follows), and "Free" and "Cutaway" switch back and forth without a compile; `?view=section` stays within the whole house's draw-call budget,
  also with its cut moved by the slider (the address follows), and switching it off ("Free") and on again
  compiles no shader; and **Save image** downloads `my-home-section-<date>-<time>.png` at twice the canvas size
  with `quality=fast` in the address, after which the canvas has its own size again.
  Then **render mode** (`docs/render-mode.md`): "Render" is in the Views
  control on a desktop and not on a phone, its chunk `render-path` is not asked for before the press, and after
  it a browser without a graphics card for WebGPU (a runner, the agents' machine) shows "This browser cannot
  make path-traced renders", downloads nothing and keeps its tier and view. Then **signed out**, on a phone and on
  a desktop, against the real sign-on: a page whose api requests go without the site token (the session expired
  before the api answered) says "Signed out" with **Sign in again** and links no manifest, and on the viewer and
  the catalogue the notice covers no header (`.page-header`, the title, the search field, the top bar), no raw
  request line is on screen (`signed-out-look.mjs`: "API error", "GET /api/…", "failed: …" are behind "Details")
  and the page is on paper; signed in, "Views" and
  "Reset view" are both visible and Chrome finds the manifest (`Page.getAppManifest`); hidden, the page links no
  manifest; shown again without the token, it says it is signed out, the browser finds no manifest, and it asks
  nothing but `/api/whoami` (no polling, no refetch); shown again with the token, the notice goes and the
  manifest is back. A redirect to the sign-on that the browser blocks (CORS, `net::ERR_FAILED`) is a console error
  and fails the part. The smoke answers layout proposals and decisions inside the browser and merges accepted
  placements into subsequent reads. It refuses other writes.
- `catalog-smoke.sh <staging|preview> [--out file.png] [--home ID]`: the catalogue pages (`docs/catalog.md`) at 1440x900 and
  at 390x844 with touch. The control-panel or top-bar entry opens `/catalog`; both kinds are shown, every card
  has its number of uses, the finishes are listed (each textured one with a CC0 source), thumbnails are rendered
  and kept in the Cache Storage, and search filters. A card
  opens its piece page, and the back button returns to `/catalog`, then to `/`. A deep link to
  `/catalog/furniture/furniture.bed` loads in a fresh browser and survives a reload. It also checks: no console
  or page errors, every control and link has a name, and on the phone one column, touch targets of at least
  44 px, a sticky header, and no sideways scrolling upright or across (844x390). Every type's piece page draws in
  3D with dimension labels in cm, openings have a section (frame and glass rectangles where glazed), the
  playground changes the bed's colour and width live (and refuses 500 cm), a colour typed into the hutch's
  colour wheel colours its LED strip and the light it casts (a hue key steps it on), and on the phone the inspector takes
  40 % of the height upright and stays usable across. In the viewer, `/?focus=<a window of the home>` selects it
  (the chip shows its name and links its piece page) and an unknown id says "Not found in this home".
  The kitchen, corridor and fixture types are all listed, **Fixtures** is a section of its own (Heating,
  Lighting), and each of their piece pages is under its kind, says how the piece is mounted and offers **Place**
  only when it stands on the floor; a desktop screenshot of each (`<out>-<family>-<variant>.png`).
  The patio and garden types (kind `outdoor`) are a section of their own, **Outdoor**, and
  each of their piece pages is under `/catalog/outdoor/`, says it stands on the ground outside and offers no
  **Place**, not even in edit mode; a build without outdoor types skips this.
  The piece page's uses: where-used of `door.interior` in the first home (the count equals the catalogue's, every
  use links to `?focus=`); a casement window's editor opens through `#use=` (on the desktop its **Save** sends the
  edit, which the browser answers with an error: nothing is stored) and its history opens read-only; and
  **Place** on the bed's page with its POST answered inside the browser (no placement is created), ending on
  `/?home=<that home>&focus=…&panel=furniture`. Screenshots: `<out>` (desktop), `<out>-phone.png`, and
  `<out>-{window,window-section,door,bed,focus,uses,history,place}.png`,
  `<out>-{bed,bed-across,focus,uses,history,place}-phone.png`. Every write is refused or answered inside the browser
  ("nothing was written": no smoke writes on a deployed environment). `screenshot.sh --path '/catalog'`
  shoots the catalogue too: off `/` it waits for the page's heading instead of the canvas (the thumbnails
  are waited for).
- `light-smoke.sh <env> [--shard I/N]`: the light while walking, in first person at the fast tier. It reads the
  home, finds an inner door and the apartment's door to the outside (`brightness.mjs`) and starts the figure
  through a walk session in the browser's storage. At 390x844 (touch) it starts 0.35 m in front of each door, is
  pushed gently to 0.3 m past it and back through it, in strides of 4 cm within 0.1 m of the door and 12 cm
  elsewhere (so a walk has at most 21 stops); at
  1280x720 it takes one stride through the door (a desktop stop takes 20 to 90 s in CI, a phone stop 3 to 18 s). At every stop it waits for the settled view, shoots the scene's canvas alone and takes
  the mean brightness of its pixels (0 to 1). No stop may be more than 0.25 m from the one before, and between
  two stops the brightness may change by at most 0.02 plus 1 a metre: walking toward a door changes the picture
  by how far one walked, a light that switches does not shrink with the step. The sun, the environment and the
  exposure of `?perf=1` must be the same at every stop, with no light at the eye. It prints every stop. Its
  four parts (a device and a door each) run in two shards in CI. Read-only.
- `compass-smoke.sh <env> [--out file.png]`: the camera modes of walk mode (Sensors / Manual) at 390x844 with
  **mocked** orientation events (Android absolute alpha and the iOS `webkitCompassHeading` path). Manual mode
  ignores the events and turns by drag and ▲; Sensor mode turns and tilts the figure with the mocked phone (north
  crossed smoothly, landscape compensated, the compass rose turns), ignores every drag, hides ▲▼ and sidesteps
  with the pad; a refusal or silence falls back to Manual, the mode survives a reload, and a captured photo
  carries the sensor snapshot. Read-only: the upload is intercepted in the browser and nothing is stored. A real
  phone is still needed for the checklist in `docs/walking.md`.
- `mcp-app-smoke.sh <env> [--out file.png]`: the MCP App, the viewer of the apartment an AI client shows in its
  chat (`docs/mcp.md` § The app), without an AI client. It reads the tool list and the viewer's HTML from the
  environment and plays the host with the host page of the checkout (`apps/web/src/mcp-app/host/host.js`): the
  HTML in a sandboxed frame on an origin of its own, under the policy of a resource that declares nothing, with
  the input and result of a real `show_home` for the kitchen, and the view's tool calls passed on with the key.
  At 1000x800 and at 390x844 with touch it passes when the picture settles on the kitchen and its pixels vary,
  the buttons fit, a finger on the phone's inline picture scrolls (nothing holds the touch) while a mouse turns
  it, a press on another room focuses it and tells the model, the view asked the host for the scene only,
  teardown lets the picture go, and **the frame made no request**; a blocked request is a console error and
  fails it like any other. Read-only: it makes an access key of one hour named `mcp-app-smoke.sh` and revokes
  it, also when a step fails.
- `live-smoke.sh <env>`: the live pose feed (`docs/live.md`) through the edge and the web's API proxy. Without
  a browser first: it takes a lease for one `synthetic` person, writes five poses and needs each to reach the
  event stream on its own (it prints each delay as a timed line), then the entity must expire and the stream
  say so; the stream never carries the lease, its secret or a user name. Then three
  browsers: A walks on a phone and shares its position, B watches in Orbit and sees A after a move,
  pass a doorway, turn, snap on a Move on the map and follow the stair; B walks and shares too and each sees the
  other once, never itself; a late joiner C sees both; stopping, sharing again, cut writes, a reloaded viewer
  and a dropped connection leave no duplicate or lingering marker. Nothing stored changes. Every
  other browser check gets an empty feed from `infrastructure.mjs`, so the test figures never draw into their
  pictures.
- `nightly-timed.sh --log FILE... [--history DIR] [--record FILE] [--lane NAME --out FILE]`: the nightly's judge of the timed lines a
  check printed. An absolute budget of `scripts/nightly-budgets.json` holds a time to its milliseconds. A relative
  one divides a time bound to the GPU by the reference scene of the same log (each perf shard times its own), and compares it with the median of
  the green nights in DIR, recording only until there are enough of them. `--record` writes the night's values.
  `--lane NAME --out FILE` writes the failed values as the parts of the night's lane.
- `night.sh <staging|lane|after|properties|summary>`: the nightly's three results. `staging` compares what staging runs with
  `main`'s head. `lane` turns one `staging-checks.sh` run (its `<check>.result.json` and log) into pass, fail or
  not counted: exit 6, the edge's own 520 to 527 and 530, or a page whose document never answered are not
  counted, each with its cause; anything the app produces fails. `properties` is the property search as a
  finder: a fast-check counterexample opens or comments on the issue `[property] <package>: <test>` and the
  lane reads `found N`; any other failure fails (`docs/testing.md` § A finding of the nightly). `summary` is the
  job `night`: one table of
  lane, result, cause and issue from every job of the run, failing on any failed lane, on lanes not counted
  two nights in a row and on a `[property]` issue open past `limitDays` of `scripts/night-findings.json`, and kept as the artifact `night` (`gh run download <run> --name night`). A check
  listed in `scripts/night-burn-in.json` reports instead of failing, as `burn-in (n/5)`, until it has had 5
  counted nights on `main` in a row without failing (`docs/ci.md` § Burn-in). Read a night
  there, not from the run's colour (`docs/ci.md` § What a night's result means).
- `perf-smoke.sh <env>`: the viewer's counted budgets, each to equal its entry of `scripts/perf-budgets.json`
  exactly, and its timed values, printed as medians and never failing. A phone and then a desktop open the
  first home in the fast tier at a fixed time, alone in one browser: CI runs its two shards (`1/2` the desktop,
  `2/2` the phone, each with the reference scene) before the other checks start, both at once on a pull request's
  preview and one after the other on staging and in the night. Each part (a device, the reference) has its own
  time limit in `scripts/perf-limits.json`; one that runs over stops the check and names the part and its step.
  `PERF_ONLY=drag` runs the drag profile below alone, on both devices: CI does that on staging after a merge.
  Counted: the lamps lit and the lights with a shadow in the first view; over five nudges, the most samples per
  pixel a fast frame drew into, the shader programs linked and the requests made; on the desktop, the programs
  linked when a live marker leaves and another comes back. Its live moves (`perf-live.mjs`) are timed
  one by one on a settled view, each with a line that says when the pose reached a reader without a page, the
  page's stream and its roster, and the page's longest task: a late roster behind an early reader is the page. A changed budget is changed in that file, in the
  same pull request, with its reason. The job's summary tables both. Last, each device drags the first floor item
  by id that the path can move (a counter hemmed in by a wall and a fridge cannot) along a fixed diagonal 60-step path through `?perf=1`'s `window.__myHomeDrag`, five runs after a warm-up, each with
  a control of as many frames without a drag (the phone with its CPU 4x slower): `drag` lines and a summary table
  give drag events, committed updates, world rebuilds, the static and dynamic rebuild, the collision checks, frame
  intervals, and the go or no-go for reusing the static walking world (a tenth of a 60 Hz frame). A drag must link
  no shader program: the calls of `linkProgram` during the drag are counted, so a program released and another
  linked in one drag still counts.
- `mcp-app-host.sh <env> [--room <name or id>] [--out file.html]`: for a person, the same host page as one
  HTML file to open in a desktop browser. Everything is read when the script runs and written into the file:
  the page holds no key and asks the environment nothing. The file holds the apartment's geometry, so it goes
  to the temp directory (readable by its owner only) and is refused inside the repository.
- `camera-smoke.sh <env> [--out file.png]`: taking a photo in walk mode at 390x844 with touch and Chromium's
  **fake** camera: the camera inside the page (viewfinder, shutter, sheet, save), the fallback to the camera app
  and the gallery when the camera is refused, and walk mode coming back at the same pose with a "take it again"
  message after a reload while the camera app was open. Each upload is parsed and checked (a `meta` JSON with a
  valid pose and a JPEG `image`) and answered in the browser, and so is the model render that follows each
  photo (it names the photo and its pose). Last it opens the measurement page
  (`/?android=measure`) and runs its check without AR: the home as Locate shows it in AR, drawn as Walk does on
  a plain canvas. Read-only: nothing is stored.
- `walk-smoke.sh <env> [--out file.png]`: opens walk mode at 390x844 with touch, pushes the pad and checks that
  the figure walks, turns and stops, that the controls and the minimap fit without overlapping, that the
  minimap tracks the figure, that the pad walks it from the Bath room door to the toilet, and, after putting
  the figure at the stair from the enlarged map, that the pad walks it up and the minimap switches level; and
  in `auto` walking draws fast frames and one beautiful frame follows when the figure stops; and held sideways
  (844x390) the `?perf=1` readout starts folded, covers no
  walk control folded or open, and its Copy answers a tap; nothing may log an error. Read-only. Playwright is a dependency of the workspace
  package `@my-home/skills` (`pnpm install`; its version is the one in `pnpm-lock.yaml`), Chromium is in
  `~/.cache/ms-playwright`; `screenshot.sh --check` installs Chromium if missing and verifies a headless launch, and
  stops with one line when the package is not installed.
- `staging-checks.sh <walk|camera|compass|light|mobile|catalog|visual-diff|mcp|mcp-app|live> <commit> [--out DIR] [--shard I/N]`: what CI's `staging-checks`
  job runs. One check, or one shard of it (`--shard`; the scripts take it too: `parts.mjs` splits the parts, balanced
  by their measured seconds in `shard-weights.json`, every part in exactly one shard), counted only if staging ran `<commit>` (full sha) before and after it (exit 6 otherwise). `visual-diff`
  shoots every view twice and fails if any view differs, or if a view's hash is not the baseline's
  (`scripts/visual-baseline.json`; a baseline for another browser is named and not judged); it is not counted either when the seed
  export of staging changed between the shoots. Appends a Markdown result (with the shard's parts and the time
  of each part) to `GITHUB_STEP_SUMMARY` when set. `staging-checks-result.sh` is the last job's: every shard passed,
  or why nothing was checked; when one did not pass, its summary and the end of its log name each such shard with
  its FAIL lines, read from the shard's job log. `failed-checks.sh` prints the same at the end of the `preview` job. `docs-only.sh <base> <head>` (or `--event <path>`, CI's pull request event, which
  judges the top of a stack, or a stackless one based on another branch, against `main`; or `--files`, the paths on stdin): whether a pull request
  changes documentation only, so CI skips its deploy and browser checks (`docs/deployment.md`).
- `raise-env-issue.sh [--dry-run] [--force] <env> <summary> [details-file]`: refuses (exit 3) unless
  `env-status.sh`'s check reports BROKEN (a check that could not run is a refusal too); then comments on the open `environment`-labelled issue titled
  `[env] <env>: ...`, or creates one (and the label). `--force` is for a human override only.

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
`docs-only.sh` is one file without a dependency (`src/client/docs-only.ts`, run by Node alone), because CI runs the
base's copy before anything is installed; it keeps its own contract: 0 documentation only, 1 anything else. Each smoke declares the
environments it runs on in `src/smokes/table.ts`: `catalog-smoke.sh` takes staging and the preview only. Wrong arguments, and a write refused for want of
`--allow-write`, are exit 2; an API answer of HTTP 400 or more is exit 22, and one of another shape than the
`@my-home/shared` schema is exit 1 naming the field. Their logic is
TypeScript under `src/` with unit tests beside it, run by `scripts/node.sh` with the workspace package
`.claude/skills`. The scripts need `pnpm install --frozen-lockfile --prefer-offline` first, and say so.

### The rules for the scripts

Errors in `pnpm lint` and `pnpm typecheck`, so in the commit hook and in CI's `check` job. The ESLint rules are in
`tools/eslint/skills/`, one file and one test per rule; each test fails on a past mistake and passes on its fix.

| Rule                                          | Where                                                               | Fails                                                                                                                                                                                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tools/check-shell.mjs`                       | every `.sh` under a skill's `scripts/` and `tools/`                 | more than 15 lines, `jq`, `IFS=`, `read -r` of more than one field, `awk`, `sed -n`, parsed `curl` output; a DELETE not on placements or notes, a `/purge` or `trash/empty` route, also in every other file of a skill's `scripts/` and `src/` that ESLint does not read |
| `skills/no-process-exit`                      | the skills' `src/`                                                  | `process.exit(`: return the outcome, and `run()` in `src/exit.ts` sets the exit code                                                                                                                                                                                     |
| `skills/json-through-client`                  | the skills' `src/` but `src/client/`                                | `JSON.parse`: use `jsonOf(schema, text)` in `src/client/json.ts`, or `ghJson`                                                                                                                                                                                            |
| `skills/io-through-client`                    | the skills' `src/` but `src/client/`                                | `fetch(` and `child_process`: use the client in `src/client/`                                                                                                                                                                                                            |
| `skills/no-photo-delete`                      | the skills' `src/` and browser scripts                              | a request that deletes a photo or a photo request, a `/purge` route, emptying the trash                                                                                                                                                                                  |
| `skills/no-disable`                           | the same                                                            | an `eslint-disable` of one of these                                                                                                                                                                                                                                      |
| `no-floating-promises`, `no-misused-promises` | the skills' `src/` (`eslint.types.config.js`)                       | a promise nobody waits for; an `async` function where none is expected                                                                                                                                                                                                   |
| `tsc -p tools`, `tsc` of `.claude/skills`     | `tools/**/*.mjs` that start with `// @ts-check`, the skills' `src/` | a type error                                                                                                                                                                                                                                                             |

`src/skill-docs.test.ts` runs every script that a skill's `SKILL.md` or references name with `--help`.

## Photos and photo requests

The owner photographs the real home from a known pose in the model (`docs/photos.md`). Use the photos when
refining the model, and **ask for a photo instead of guessing** when unsure about a wall, room, opening or
furniture. `--home` defaults to the first home.
To measure from photos (calibrating the camera, scale references, overlay screenshots at each pose), see
[my-home-photo-modelling](../my-home-photo-modelling/SKILL.md).

- `photos.sh <env> list [filters]`: metadata as JSON, newest first. Filters: `--room ID`, `--level ID`,
  `--near X,Z,RADIUS` (metres on the plan), `--tag TAG`, `--request ID`, `--since TIME`, `--until TIME`,
  `--subject use:<useId>|type:<typeId>` (photos linked to that use or type; each photo lists its `subjects` with
  their name and `current`/`missing` status).
- `photos.sh <env> get <photo-id>`: one photo's metadata (pose, captured room, note, tags, sensor snapshot).
- `photos.sh <env> sensors <photo-id>`: whether the photo's heading was measured by the phone's compass or
  set by hand, with the raw sensor values. Trust a measured heading more, but mind its accuracy.
- `photos.sh <env> download [--dir DIR] [--thumbnail] <photo-id>... | [filters]`: saves `<id>.webp` and
  `<id>.json`. Use a temp or artifact directory, **never the repository**.
- `photos.sh <env> annotate <photo-id> [--note TEXT] [--tag TAG]... [--subject S]... [--no-subject S]...`: record
  what the photo shows; `--subject use:<id>` or `type:<id>` links it to a use or type, `--no-subject` unlinks.
- `photo-requests.sh <env> create --reason TEXT [--room ID] [--at X,Z] [--level ID] [--heading-deg DEG | --yaw RAD]
[--pitch RAD] [--subject use:<id>|type:<id>]`: ask the owner for a photo: where to stand, which way to look
  (degrees clockwise from plan north, `-z`) and what you need to see. The owner sees it on the phone as a target
  marker. With `--subject use:<id>`, `--room`/`--at` are optional: the server puts the request in the use's first
  room. The photo that answers it is linked to the subject.
- `photo-requests.sh <env> list [--status open|fulfilled|cancelled|all]`, `get <id>`,
  `close <id> [--photo PHOTO_ID]` (fulfilled by that photo; without `--photo`, cancelled).
- `photos-copy.sh <from-env> <to-env> [--since TIME] [--no-generated] [--dry-run]`: copies photos, and the
  images generated from them, between the environments' separate stores, for example `staging production`. Only
  when the owner asks; run `--dry-run` first. It skips what the destination already has (also in its trash) and
  never changes the source. A generated image is copied after its sources, keeps its id, and arrives as pending:
  the owner approves it again there. One whose source is not on the destination is listed as skipped; a rejected
  one is not copied; the usage-limit block and the recorded calls never are.

**Never delete or purge photos or photo requests.** There is no script for it on purpose: deleting is the
owner's action in the app. The only exception is test data you uploaded yourself in the same task. Photos
survive staging redeploys, so anything you upload stays until it is deleted.

## Uses, placements and colours

A **use** is one piece in a home: an opening, roof window or gate from git (`data/homes/`), or a furniture
**placement** stored in the database (`docs/userdata.md`). Uses keep the basic parameters they change (colours,
some sizes, within the type's limits), and every change is recorded in the use's history with its actor and can
be undone. Placements, overrides and notes come from the **seed in git** (§ The seed): an edit on an environment is
a **draft** until it is exported into a pull request, and the next deploy (a merge to `main`, a tag or a dispatch, on staging) overwrites
it. So agents edit them on **staging** and export; production follows on the merge's deploy (edit production only
when asked, and export that too).

The viewer's furniture **is** the home's placement set (one per home, no named layouts; `docs/furniture.md`), and
opening overrides render in the house: a change made here shows up in the viewer (when its tab becomes visible
again). `/?home=<id>&focus=<useId>` frames and selects a use, e.g. to screenshot an override:
`screenshot.sh staging --path '/?focus=<useId>&hints=off'`.

The **piece page** of a type (`/catalog/<kind>/<typeId>`, `docs/catalog.md`) lists every use in the environment
with its overrides, history (with one-click Undo), photos, notes and photo requests, and edits each use's basic
parameters. To point the owner at one use in an issue or PR, link its row:
`https://home-staging.nntin.xyz/catalog/openings/window.casement#use=souterrain-kitchen-window`
(`#use=<useId>` opens and scrolls to it; `?home=` picks the home when ids repeat). The old layouts API is gone
(`/api/homes/<id>/layouts` is a 404): furniture is placements (`docs/furniture.md`).

- `uses.sh <env> whoami`: the actor the api records for this token (`agent`, source `identity` on deployed hosts).
- `uses.sh <env> types`: the catalogue types with their parameters (tier `basic` = changeable per use, limits).
- `uses.sh <env> list [--type TYPEID] [--status ok|needs-attention] [--include removed]`: where-used. Git uses
  with their overrides, placements, and orphans (an override whose opening left git, a placement whose type,
  level or room is gone) with `problems`.
- `uses.sh <env> place --type furniture.bed --level ID --at X,Z [--rotation-deg D] [--mount M] [--elevation-cm CM]
[--param k=v]... [--name TEXT]`: the server picks the id (`<apartment>-<type>-<n>`, never reused), the name
  ("Bedroom · Bed") and the room. `--mount floor|wall|ceiling` and `--elevation-cm` (the bottom's height above the
  floor) default to the type's; a wall piece's back must touch a wall face (else it needs attention: "hangs on no
  wall"), a ceiling piece hangs at the ceiling over it. `move <id> [--at X,Z] [--rotation-deg D] [--mount M]
[--elevation-cm CM]` changes any of them.
- `uses.sh <env> set <useId> --param k=v [--param k=v]... [--clear k]...`: a placement's params or an opening's
  override (colours `#rrggbb`, lengths in metres). `move <id> --at X,Z [--rotation-deg D]`, `rename <id> TEXT`.
- `uses.sh <env> remove|restore <placementId>`: to the trash (purged with its history after 30 days) and back.
- `uses.sh <env> history <useId>`, `uses.sh <env> undo <useId> <entryId>`: undo is field by field; it refuses
  (409) when a field changed again later or the entry was already undone. An undo can itself be undone.

Every write reads the current version first; a 409 means someone changed the use in between: list again.

Notes (free text, `docs/userdata.md` § Notes; ids with a `.` are types, others uses of `--home`):

- `uses.sh <env> notes <useId|typeId>`: oldest first. Type notes are environment-wide.
- `uses.sh <env> note-add <useId|typeId> TEXT`, `note-edit <noteId> TEXT`, `note-delete <noteId>` (soft). Notes have
  no history or undo. Notes are the owner's: write one only when asked. `note-delete` deletes notes only, **never photos**.

### The seed

`data/homes/<home>.seed.json` (`home.seed.json` for "Our home") holds the home's active placements with their
basic params, the opening overrides and the notes (on its uses and on types), in a canonical format: sorted by
id, fixed key order, so a diff shows only what changed. CI validates it against the catalogue and the home's
opening ids. Not in it: history, issued ids, photos, photo requests and the home settings (the declination).

Every deploy's release job makes the environment match the seed of the deployed commit, in one transaction:
missing placements are created with the seed's ids (never re-issued), changed ones are updated, a seed placement
in the trash is restored, and **active placements that are not in the seed go to the trash** (restorable for 30
days); overrides are set or emptied; notes are created, overwritten or soft-deleted. Every placement and override
change is in the use's history as actor `system` named `seed` and can be undone until the next deploy. An unchanged seed
changes nothing. Photos and their links survive, as ids are stable.

- `seed.sh <env> export`: the environment's state as a seed file, on stdout. The workflow: **place on staging →
  `seed.sh staging export > data/homes/home.seed.json` → PR → merge → production follows on its deploy.** Export
  right after placing: staging is shared, and a deploy of another branch replaces unexported edits with that
  branch's seed. Rebase first, so the export does not undo another merged PR's seed (review the diff).
  It then checks the geometry of what it exported against `data/homes/<home>.json` (`docs/furniture.md` § The
  geometry check) and prints each finding on stderr: exit 6 when a placement cannot stand where it is (in a wall, in
  another piece, on no wall), exit 1 when the check cannot run. Move it on staging and export again; never edit the
  JSON around the check. `--unchecked` is for a reader that only compares the text (`staging-checks.sh`).
- `seed.sh <env> diff [--file PATH]`: a unified diff from git's seed (`-`) to the environment (`+`); exit 0 none,
  5 drift. After a deploy it is empty; anything else is an unexported edit (or a deploy of another branch).
- `seed.sh <env> --allow-write import [--file PATH]`: applies a seed now, as a deploy would (`PUT
/api/homes/<home>/seed`, history by `system` named `seed import by <who>`). Only when the owner asks;
  the next deploy applies git's seed again.

### Test data

There is no test home on a deployed environment: **never write test data there** (the mock home is gone). Every
browser smoke is read-only: it refuses writes, or answers them inside the browser. `uses.sh` refuses its write
commands without `--allow-write`, which is for a change the owner asked for in "Our home", never for a test. API
write tests run in CI (the unit tests on PGlite or the CI Postgres, and the docker job's place → set → history →
undo → remove round trip on a throwaway stack).

## MCP

Both environments have MCP on and answer questions about the home
over the Model Context Protocol at `POST /api/mcp` (`docs/mcp.md`). Two ways in:

- **`scripts/mcp.sh`**, for a script or a quick question. It creates an access key of one hour named `mcp.sh`
  (scope `home:read`) through the edge, caches it beside the site token (0600) and calls the endpoint with it:

  ```sh
  scripts/mcp.sh staging tools | jq -r '.[].name'
  scripts/mcp.sh staging call get_home
  scripts/mcp.sh staging call list_furniture '{"query":"fridge"}' | jq '.items[] | {name, roomId, position}'
  scripts/mcp.sh staging call get_room '{"roomId":"souterrain-kitchen"}' | jq '.walls'
  scripts/mcp.sh staging revoke
  ```

  A tool error (an unknown id, an invalid argument) is on stderr with exit 22. Exit 7 means the edge asks for a
  login on `/api/mcp`: its exception is lost, and nothing here can change that (raise an environment issue). The keys show in
  the app's AI access tab as "mcp.sh", granted by nntin-bot, and expire by themselves; `revoke` ends one early.
  `key` prints the key for another program: never write it into a file of the repository or a log.

- **OAuth, like a person**, for an agent that has an MCP client: in Claude Code
  `claude mcp add --transport http --scope user my-home-staging https://home-staging.nntin.xyz/api/mcp`, then
  `/mcp` and "Authenticate". The consent page is behind the edge's sign-in.

The tools only read. A key is a write to the environment's `access` schema, not to the home: it is not test data,
and the check that makes one (`mcp.sh staging check`, the staging check `mcp`) revokes it again, also when it
fails. It deletes nothing: the revoked row stays in AI access until the api purges it. In CI it runs with
`MCP_EDGE: required`: a login on `/api/mcp` fails it (`docs/mcp.md` § For agents). The staging check `mcp-app` and
`mcp-app-host.sh` make a key of their own name in the same way and revoke it.

## Playwright

Attach the token only to requests for the environment's own host. Never use `extraHTTPHeaders`: it sends the
token to every third-party host the page loads from. Chromium here needs `--no-sandbox` and SwiftShader for WebGL.

**Every browser script of every skill launches Chromium with `launch()` of `scripts/browser.mjs`** (a test fails a
script that requires Playwright or launches Chromium itself). It watches every page of every context and, when
the browser closes, prints `ok` or `FAIL` for "no console, page or request errors in the browser" with each error's
message, source and page, and a check that passed exits 1 when there was one (`docs/deployment.md` § Checks on
staging). A smoke that answers a request with a failure on purpose calls `browser.answeredWithFailure(url)`.

Run it as `with-site-token.sh staging -- node e2e.mjs`:

```js
import { chromium } from 'playwright';

const { SITE_BASE, SITE_HOST, SITE_TOKEN } = process.env;
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({ baseURL: SITE_BASE });
await context.route('**/*', (route) => {
  const request = route.request();
  if (new URL(request.url()).host !== SITE_HOST) return route.continue();
  return route.continue({
    headers: { ...request.headers(), authorization: `Bearer ${SITE_TOKEN}` },
  });
});
const page = await context.newPage();
await page.goto('/');
```

A local look at one view (a shell change you must see before a push): start the api on PGlite and Vite directly
through their node entries, outside the heavy queue, and run one `screenshot.mjs` at a time with
`SITE_BASE=http://localhost:<port>` (the scripts refuse `127.0.0.1`: Vite listens on `localhost` only).
`?view=eye&room=<id>&look=<deg>` stands back in the room.

- The api: `cd apps/api && NODE_ENV=development PORT=<p> node node_modules/tsx/dist/cli.mjs src/server.ts 9>&-`;
  Vite: `cd apps/web && API_URL=http://localhost:<p> node node_modules/vite/bin/vite.js --port <q> --strictPort 9>&-`.
  Stop both when done, each by its own process, never by a name pattern: other sessions run the same commands.
- The local api starts with the house and **no placements**. Apply the checkout's seed as a deploy would:
  `curl -X PUT -H 'content-type: application/json' --data-binary @data/homes/home.seed.json
http://localhost:<q>/api/homes/home/seed`. It has no photos, so `overlay-shots.sh` cannot run against it.
- `screenshot.mjs` takes its arguments by position: `SITE_BASE=http://localhost:<q> SITE_HOST=localhost:<q>
SITE_TOKEN=local ao-heavy node scripts/screenshot.mjs <out.png> '<path>' <width> <height> '[]' '' canvas`
  (the actions as JSON, then `touch` or `''`, then `canvas` or `''`). `/?focus=<use id>&hints=off` frames one piece.

## When an environment is broken

Image builds and deploys take a while, so `env-status.sh` calls an environment BROKEN only when:

- it is down or unhealthy on every probe (4 probes over about 2 minutes, `ENV_STATUS_PROBES`,
  `ENV_STATUS_PROBE_INTERVAL`), or
- the CI publish job for the expected commit succeeded more than `STALE_MINUTES` (default 60) ago and
  `/api/health/live` still reports another commit. Expected: `main` HEAD for production; for staging the
  newest same-repo PR push, `v*` tag or dispatch whose publish succeeded.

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
