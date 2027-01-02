# The scripts and the checks

Every script of the `my-home-environments` skill beside the everyday ones of its [SKILL.md](../SKILL.md).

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
- `$S/compass-smoke.sh staging`: Sensors / By hand camera modes, mocked sensor events
- `$S/camera-smoke.sh staging`: taking a photo with a fake camera, uploads checked
- `$S/light-smoke.sh staging`: the light while walking through an inner door and out of the apartment, at noon and at dusk
- `$S/mcp-app-smoke.sh staging`: the MCP App's viewer in a frame that plays the AI client's host
- `$S/mcp-app-host.sh staging --room Kitchen`: one HTML file to look at that viewer in a browser
- `$S/live-smoke.sh staging`: the live pose feed through the proxy, then two walkers and a late viewer in three browsers
- `$S/perf-smoke.sh staging [--shard I/N]`: the counted budgets of `perf-budgets.json`, exactly, and the timed values as medians
- `PREVIEW_BASE=http://localhost:8081 $S/benchmark.sh preview --device phone --scenes fast-first,fast-house,fast-walk --out bench/`: one benchmark job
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
  `section-beautiful`: `?view=section`; `eye-fast`, `eye-beautiful`: `?view=eye` in the kitchen; `interior-beautiful`: `eye-beautiful` with `preset=interior`; `person-ada`: `/catalog/people/ada` at the idle clip's first frame)) into `DIR/<view>.png` plus `DIR/manifest.json`
  (deployed commit, view arguments, sha256). It reads the deployed commit before and after and fails if a
  deploy happened in between. It shoots with `SCREENSHOT_STORED=none` (`scripts/stored-content.mjs`): the image
  store lists nothing, its files answer 404 and the photo requests are empty, as on a preview, so every environment draws the same picture. `visual-diff.sh compare DIR_A DIR_B` prints a Markdown table per view:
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
  and that the web app manifest and its icons are served, and that there is no layout manager. The Views panel's
  **Quality** control has its three named values and remembers the chosen one. The frame loop's and the named views'
  pages below run on Chrome's own frames and timers, only their date fixed (`mobilePage` of `scripts/smoke-page.mjs`),
  so a tap's wait for a stable target waits on the app's frames. Then the frame loop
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
  table is printed, to paste into a pull request. The table holds its fixed rows, a row per loaded model and, on a
  build with the move counters, the report's own rows "GPU time of a frame, by kind" and "Last move" once each,
  and no other line (`perf-copy.mjs`; the web's `perfReport.test.ts` runs the same rule on the app's copy).
  Then the **named views**
  (`docs/views.md`), on a phone and on a desktop: `?view=cutaway` and `?view=eye` open from their links, settle,
  keep their address and show no room names, the cutaway has no focus switch and no `apartment=` in its address, the level button moves the cutaway to another level (the address follows) and "Free" then "Cutaway" opens on that level again, and "Free" and "Cutaway" switch back and forth without a compile (the cutaway opened again after eye level prints a trace of leaving that page: the longest task, what the GPU process did meanwhile and what its longest span held, such as destroying the old page's WebGL context); `?view=section` stays within the whole house's draw-call budget,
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
  The kitchen, corridor and fixture types are all listed. **Fixtures** and **Outdoor** are sections of their own,
  each with exactly the catalogue's types of its kind (`fixtures`, `outdoor`), grouped by category in the page's
  order (read from `/api/catalog/types`, `catalog-sections.mjs`). The listed kitchen, corridor and
  fixture types' piece pages are under their kind, say how the piece is mounted and offer **Place** only when it stands on the floor; a desktop screenshot of each
  (`<out>-<family>-<variant>.png`). Each patio and garden type's piece page is under `/catalog/outdoor/`, says it
  stands on the ground outside and offers no **Place**, not even in edit mode; a build without outdoor types skips
  this.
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
  through a walk session in the browser's storage. At 390x844 (touch) and at 1280x720 it starts 0.35 m in front of
  each door and is pushed gently to 0.3 m past it, the phone also back through it, in strides of 4 cm within 0.1 m
  of the door (the phone) and 12 cm elsewhere (a desktop stop takes 20 to 90 s in CI, a phone stop 3 to 18 s). It
  walks at noon (minute 780 of a June day) and at dusk (minute 1170 of 20 March, the lamps dominant). The page
  (`?perf=1`) reads every frame it draws in its own frame callback, its mean brightness (0 to 1) and its mean
  linear light, whether it was drawn while moving and where (`apps/web/src/scene/frameSampler.ts`); no screenshot
  is taken. At every stop it waits for the settled view. Limits: no stop more than 0.25 m from the one before;
  between two stops the brightness changes by at most 0.02 plus 1 a metre; between any two stops the light changes
  by at most 0.05 plus 0.5 stops a metre (so coming back to a place with another light fails too); after a stride
  the settled frame is within 3 % of the last frame drawn while moving at the same pose (within 2 cm). The sun,
  the environment and the exposure of `?perf=1` must be the same at every stop, with no light at the eye. A limit
  is blocking or reported by `BLOCKING` in `brightness.mjs`: a reported one that is out of range prints `over`
  (listed in the job's summary) and the check still passes. It prints every stop; a stride that ended quiet (the
  figure stood still for 1.5 s of walking and 3 frames with the pad held, a frame counting as at most the 0.25 s
  the app walks in one) also says where the pad was pressed and last pushed from its centre, how many pushes it
  got, how far the figure turned, and for how many frames and how much walking it did not move. Its eight parts (a device, a door
  and a time each) walk again with `?preset=interior` (`/interior` parts), where every limit is reported; with
  the two poses, the eighteen run in six shards in CI. Read-only.
- `compass-smoke.sh <env> [--out file.png]`: the camera modes of walk mode (Sensors / By hand) at 390x844 with
  **mocked** orientation events (Android absolute alpha and the iOS `webkitCompassHeading` path). By hand
  ignores the events and turns by drag and ▲; Sensor mode turns and tilts the figure with the mocked phone (north
  crossed smoothly, landscape compensated, the compass rose turns), ignores every drag, hides ▲▼ and sidesteps
  with the pad; a refusal or silence falls back to By hand, the mode survives a reload, and a captured photo
  carries the sensor snapshot. Its mocked phone streams before Sensors is tapped, as a real one does, so the app's 2 s fallback for silence only fires where the smoke tests it; a wait that ends shows the view's notice and the events sent. Read-only: the upload is intercepted in the browser and nothing is stored. A real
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
  and a dropped connection leave no duplicate or lingering marker. A's walk again prints a trace of leaving its
  page (as the cutaway opened again after eye level does), so a document that never loads shows whether the
  old page's WebGL context held the renderer. Nothing stored changes. Every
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
  counted nights on `develop` in a row without failing (`docs/ci.md` § Burn-in). Read a night
  there, not from the run's colour (`docs/ci.md` § What a night's result means).
- `benchmark.sh <env> --device desktop|phone --scenes <id,...> --out DIR [--job NAME] [--runs N] [--run-seconds S]
[--soak-seconds S] [--base-site ORIGIN]`: one job of the rendering benchmark: one device, the scenes of one tier or the what-ifs or the
  soak. One browser, set up as the perf check's, draws the reference scene, opens `/?perf=measure&scenes=...`
  `--runs` times (default 3), each in a fresh context of the device of `scripts/perf-plan.mjs` at the viewer's fixed
  date, and draws the reference scene again. It writes the page's JSON and table of each run (`run-<n>.json`,
  `run-<n>.md`), both reference draws with their medians (`reference.json`) and `job.json` to `DIR`: the job as
  `benchmark-summary.mjs` reads it, its `runs` the complete ones, `failed` the others with what went wrong, and
  `errors` every problem and page error. It fails only for a table incomplete for its scenes
  (`perf-measure-table.mjs`), a page error or a page that did not load or finish, never for a number. A run has a
  limit from `scripts/benchmark-limits.json` (per load, per run, a walk's longest record, and the soak); one that runs over is named with its
  scenes and the page's status. With `--base-site`, the origin of a second site (the commit to compare with), each
  run opens both in the same browser, the base first in odd runs and the environment's first in even ones; the base's runs go to `DIR/base/` and its
  record to `DIR/base.json`, which `benchmark-compare.mjs` pairs with `job.json` (`docs/ci.md` § Before and after
  on the same runner).
- `perf-smoke.sh <env>`: the viewer's counted budgets, each to equal its entry of `scripts/perf-budgets.json`
  exactly, and its timed values, printed as medians and never failing. A phone and then a desktop open the
  first home in the fast tier at a fixed date, on Chrome's own frames and timers (`viewerPage` of `scripts/perf-plan.mjs`), alone in one browser: CI runs its two shards (`1/2` the desktop,
  `2/2` the phone, each with the reference scene) before the other checks start, both at once on a pull request's
  preview and one after the other on staging and in the night. Last, after its reference scene, the phone's shard opens the measuring page
  `/?perf=measure` once with runs of 2 s (the part `measure`) and checks only that its table is complete: every
  heading, row and cell, a value the browser cannot give as "not available". Each part (a device, the reference, the measure page) has its own
  time limit in `scripts/perf-limits.json`; one that runs over stops the check and names the part and its step. The check logs the runner (CPUs, model, memory) first, and each status of the measure page with the seconds since it opened, so its stop names the run.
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
  linked in one drag still counts. No drag may wait for the GPU behind frames at rest: by `?perf=1`'s moves,
  each drag's first frame is held for the GPU only while a frame of a move (the drag before's) is on it; the
  `drag` lines give the GPU time of a frame of each kind while dragging, and a build without the moves skips this.
- `node $S/benchmark-summary.mjs --jobs DIR --out DIR --commit SHA --branch NAME [--baseline FILE] [--baseline-run ID]`:
  the rendering benchmark's jobs (every `job.json` under `--jobs`) merged into `benchmark.json`, and its short
  `summary.md`. Per device × scene, the median across runs of each run's median, p95, worst and GPU median, with
  their range, each also divided by the job's reference scene time; the counts against the `BUDGETS` of
  `apps/web/src/quality/budgets.ts`, a disagreement of the runs shown as a range. Against a baseline
  `benchmark.json`: the change of the median and p95 ÷ reference in %, the counts exactly, "new" for a scene it
  lacks; "no baseline" when the file is missing. A `job.json` is `{ job, device, scenes, inputs: { runs, runSeconds,
soakSeconds }, commit, reference: { beforeMs, afterMs }, runs: [{ context, kept }], errors }`, `kept` the
  measuring page's `PerfKept` of one run.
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
  in `auto` walking draws fast frames and one beautiful frame follows when the figure stops (the walk starts as
  soon as the view is settled, as a person's would). By `?perf=1`'s moves, the walk's first frame is drawn fast
  and held for the GPU only while a frame of a move is on it, and every mark after it is fast; a build without
  the moves is checked by its marks alone, a fast frame while walking and no beautiful one after it. The check
  prints each mark's count, when the first fast frame came, what held the frames, the walk's frames, held
  frames and compiles, the last still's time, the GPU time of a frame of each kind and the walk's moves
  (`walk-tiers.mjs`, `move-counters.mjs`); and held sideways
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
  or why nothing was checked; a shard of the preview not run for want of a runner in time fails it, said apart
  from the FAIL lines of the shards that ran; when one did not pass, its summary and the end of its log name each such shard with
  its FAIL lines, read from the shard's job log. `failed-checks.sh` prints the same at the end of the `preview` job.
- `raise-env-issue.sh [--dry-run] [--force] <env> <summary> [details-file]`: refuses (exit 3) unless
  `env-status.sh`'s check reports BROKEN (a check that could not run is a refusal too); then comments on the open `environment`-labelled issue titled
  `[env] <env>: ...`, or creates one (and the label). `--force` is for a human override only.

## The rules for the scripts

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
