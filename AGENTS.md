# AGENTS.md

my-home: a 3D viewer for a home. pnpm monorepo, TypeScript (strict), Node 24 (`.nvmrc`).

## Layout

- `apps/web`: Vite + React + `@react-three/fiber`/`drei` viewer; dev server proxies `/api`
- `apps/api`: Fastify + Drizzle (Postgres); schema in `src/db/schema.ts`, migrations in `drizzle/`
- `packages/shared`: zod schemas and types shared by web and api (ships TS source)
- `data/homes/`: home model documents (`home.json` is the only home, "Our home") and their seeds
  (`home.seed.json`: placements, opening overrides, notes; `docs/deployment.md` § The seed comes from git); the test fixture is `packages/shared/test-fixtures/`; model docs in
  `docs/home-model.md`
- `apps/web/src/catalog/<family>/<variant>/`: one piece module per catalogue type (windows, doors, gates,
  furniture, kitchen units, appliances, the bath room's pieces, the `fixtures` kind: lights, the radiator, and the `outdoor` kind: patio and
  garden pieces), auto-registered (`docs/adding-piece-type.md`); the furniture (one placement set per home) and its editor in `docs/furniture.md`;
  the viewer's HUD layout (the desktop's corners and one surface, the phone's top bar, Tools and sheet) in
  `docs/mobile.md`; the desktop rests with no panel open: a test or smoke opens **Views** or **Tools** first (#200)
- `packages/shared/src/finishes/`: the finish library (surface materials: one definition per finish, its
  description and texture source apart in `definitions/*.about.ts`), and
  `apps/web/src/finishes/`: their texture files (CC0 only, `ASSETS.md`), loader and materials; a room or exterior
  surface names a finish in `home.json` (`docs/home-model.md` § Finishes)
- `apps/web/src/views/`: the named views (`?view=cutaway|section|eye`, the Views control, backdrops, the
  section's cut and caps, "Save image"), a lazy chunk (`docs/views.md`)
- `apps/web/src/render-mode/`: render mode, path-traced stills with WebGPU ("Render" in the Views control, on
  desktops), denoised (Open Image Denoise, its weights in `weights/`), the lazy chunks `render-path` and
  `render-denoise`, and its measuring page `/?render=measure` (`docs/render-mode.md`)
- `apps/web/src/routing/` (no router library) and `apps/web/src/catalog-page/`: the pages `/catalog` and
  `/catalog/<kind>/<typeId>`, lazy chunks; thumbnails cached in the browser (`docs/catalog.md`)
- `packages/sakuga-vfx`: the app's HUD, Sakuga VFX copied from upstream (MIT) and owned here; read its own
  `AGENTS.md` (art style, core build, new elements, upstream updates) before touching a HUD element. Its
  progress bar is the loading screen, loaded ahead of the main chunk (`apps/web/src/loading/`, `docs/loading.md`);
  the other elements come in one deferred `sakuga-hud` script without the core, driven by the wrappers in
  `apps/web/src/hud/` (fallback in jsdom), with the measuring page `/?hud=measure` (`docs/hud.md`). The HUD is
  white paper: restyle through the `--sk-*`/`--hud-*` values in `styles.css`'s `:root`, never a colour of its own
- **The folders of `src` are layers** (`docs/architecture.md`): in `apps/web` from `geom`, `api`, `routing` up
  through `hud`, `catalog`, `builder`, `finishes`, `scene` and `views` to the lazy pages and `main.tsx`; in
  `apps/api` `core` < `db` < `routes`; in `packages/shared` `finishes` < `catalog` < `model`. The table is
  `tools/eslint/layers.mjs`, the rules `tools/eslint/import-layers.mjs`
- `docs/`: project docs (designs not built yet in `docs/design/`: the realistic render, `realistic-render.md`);
  `docker-compose.yml` runs postgres + api + web
- `charts/my-home`: Helm chart deployed to Kubernetes by CI + Flux (`docs/deployment.md`); `tools/check-chart.sh`

## Commands

- `pnpm install`, then `pnpm dev` (web on :5173, api on :3000)
- `pnpm lint`, `pnpm format`, `pnpm typecheck`, `pnpm test`, `pnpm build`
- `pnpm check:bundle` after `pnpm build`: the web bundle against `apps/web/bundle-budget.json` (CI runs it)
- `pnpm schema:generate` after editing the HomeModel zod schema (commit the JSON Schema)
- `pnpm finishes:fetch <finish id>` after adding a textured finish (downloads from the CC0 library, writes the WebP
  files and `ASSETS.md`; needs ImageMagick with WebP); `pnpm finishes:manifest` rewrites the manifest only
- `pnpm db:generate` after editing the Drizzle schema (commit the migration), `pnpm db:migrate`, `pnpm db:seed`
- One package: `pnpm --filter @my-home/api test`

## Rules

- **No Docker locally.** Without `DATABASE_URL` the api uses PGlite (`apps/api/.data/`, in-memory in tests).
  Dockerfiles, compose and real Postgres are verified only in CI (`.github/workflows/ci.yml`).
- **Tests run in CI, not on the agents' machine** (§ Where tests run). The machine is small and runs many agents
  at once.
- **A folder imports only lower layers; nothing is excepted** (`pnpm lint`: `import-layers/order`, `no-cycle`;
  `import type` counts). A report means a file is in the wrong folder: move it, or move what both sides need
  down. Never an `eslint-disable`, never a list of allowed imports (a test fails on both). A new folder gets its
  line in `tools/eslint/layers.mjs` and in the doc's table in the same pull request; `import()` only of a lazy
  entry declared there.
- **No comments; no issue references in code or test titles** (`pnpm lint`, the commit hook: `tools/check-comments.mjs`
  with the rules of `tools/eslint/comments.mjs`). Only a comment a tool reads passes; any other fails (§ Comments).
- API request/response shapes live in `packages/shared`; validate with them on both sides.
- api tests use `fastify.inject` and must also pass against real Postgres (CI `test-postgres`).
- web tests run in jsdom: mock the R3F canvas, never require WebGL.
- A piece of another family may use a shared helper (`catalog/cabinet.ts`): changing one changes that family's
  goldens too. Look at `git diff --stat` of `__golden__` before a commit (the fridge used the kitchen's handles).
- Keep changes scoped; conventional commit messages.
- A hairline in a render is geometry, not light: an edge that ends in the middle of another one, or a face lying
  edge-on in a visible one (a wall's end or top under its neighbour). Look at a close-up, and at the closed house,
  before and after touching the shell (`docs/home-model.md` § Rendering).
- Never mention the house's address or location (coordinates, map links, tile IDs, place names) in the repo or on GitHub.
- Photos (`docs/photos.md`) live in the `media` schema, and placements, opening overrides and their history
  (`docs/userdata.md`) in `userdata`; no deploy resets either. Their migrations (`apps/api/media-migrations/`,
  `apps/api/userdata-migrations/`) are expand-only (add tables, columns, indexes; never drop, rename or tighten).
- Agents never delete or purge photos or photo requests, and never commit photos. Unsure about a wall, room, opening
  or furniture? Look at the photos, then ask for one (`photo-requests.sh`) instead of guessing.
- Refining the model from photos (measuring, view from here, German windows): the `my-home-photo-modelling` skill.

## Where tests run

The agents share one small machine and many tasks run on it at the same time. A full test suite, a build or a
browser run here slows every other agent down, and takes far longer than on a CI runner. So **CI is where things
are verified**, and the machine is for writing the change.

- **Locally, only what is quick and about your change:** the commit hook (eslint and prettier on the staged
  files), `tsc` for the package you touched, and the test files you touched or wrote
  (`pnpm --filter @my-home/web exec vitest run src/views`). One heavy command at a time, through the shared
  queue.
- **Updating goldens:** `pnpm --filter @my-home/web exec vitest run src/catalog/golden.test.ts
src/catalog/shapes.test.ts -u`, the flag **last**. `-u` takes the word after it: `vitest run -u <file>` runs
  other files, updates nothing in that one and still says "passed" (#117).
- **Run prettier from the repository root** (`node_modules/.bin/prettier --write apps/web/src/...`). From
  `apps/web` it does not see the root's ignore file and reformats the goldens in `__golden__/`, which then fail.
- **A local look at one view** (a shell change you must see before a push): the api on PGlite and Vite, started
  directly, and one `screenshot.mjs` at a time. Vite listens on `localhost` only: `SITE_BASE=http://localhost:<port>`,
  not `127.0.0.1` (connection refused, #145). `?view=eye&room=<id>&look=<deg>` stands back in the room.
- **`overlay-shots.sh` takes about 6 minutes a photo here** (SwiftShader) and holds the heavy slot all along:
  a batch of 20 blocks every install and test for two hours (#148). Shoot only the poses that settle a question,
  in batches of a few; a night photo or a pose far off measures nothing.
- **A measurement only another device can make** (a real graphics card, the owner's phone): add a page that
  makes it, reachable by a URL parameter and lazy like the rest. Opened, it runs by itself and ends with
  paste-ready markdown ("Copy the table": the commit, the device, the numbers) and the images to save; post the
  exact link and say what to paste. The owner only opens it and pastes. The example is `/?render=measure`
  (`render-mode/Gate.tsx`, `docs/render-mode.md` § The measuring page). Never fake its numbers here.
- **Not locally:** the whole `pnpm test`, `pnpm build` with `pnpm check:bundle`, real Postgres, Docker, and
  anything with a browser (the smokes, `visual-diff`, screenshots in bulk). CI runs all of them on every push:
  `check`, `test-postgres`, `docker`, `chart`, then `publish`, `deploy` and, on staging, `staging-checks`
  (`walk`, and `mobile`, `catalog`, `visual-diff` in shards; then `staging-checks-result`, the one result;
  `docs/deployment.md` § Checks on staging).
- **Read CI instead of repeating it:** `gh pr checks <n>`, `gh run view <run-id>` (the summary has each staging
  check's result; `staging-checks-result` lists every shard), `gh run view --job <job-id> --log-failed`,
  `gh run download <run-id> -n visual-diff-<sha>`.
  Put what CI found in the pull request; do not run the same thing again here to "confirm".
- **A push is not free either.** Every push to a pull request deploys staging and cancels the run before it.
  Collect your commits and push once, when the quick local checks pass. Do not push to see whether it compiles.
- **When a CI job fails, find the cause in its log before changing anything.** Reproduce locally only if the
  log cannot tell you, and then only the one failing test.
- **If a check you need does not exist in CI, add it to CI** (with an offline test of any script it uses), rather
  than running it by hand each time.

What reading CI has taught us:

- **Green can mean skipped.** A job that finishes in seconds did nothing: read its warning (the staging checks
  skip without the secret `NNTIN_BOT_TOKEN`; tell the owner). A pull request that changes documentation only
  (`docs-only.sh`'s allow-list) skips publish, deploy and the staging checks: `staging-checks-result` says so in its
  first line. A source file anywhere in the pull request runs everything.
- **A staging check runs in shards** (#237): a failing shard names its parts in its summary
  (`Shard: mobile 3/4: …`), and its "Time per part" table says where the minutes went. A shard that grew is
  rebalanced (`docs/deployment.md` § Changing the shards), never cut short.
- **A job's log is only available once the whole run is complete,** and GitHub re-runs one job per attempt:
  re-running jobs one by one, or while someone else does, hides the logs for a long time. Wait for the run.
- **`gh run rerun <run> --failed` hides every job's log again** until the re-run is complete: read the logs you
  need (check counts, draw calls) before you re-run a flaky job.
- **`walk`'s "a tap on the enlarged map puts the figure at the stair" is no flake any more:** it read the figure
  before the app had moved it (#150 to #162) and now waits for the map to close and the figure to arrive (#172).
  If it fails, look for the cause in your change instead of re-running.
- **What the page gets on a CI runner is not what it gets here:** Cloudflare adds its analytics beacon
  (`POST /cdn-cgi/rum`) there. The browser scripts answer `/cdn-cgi/*` themselves
  (`scripts/infrastructure.mjs`); a new script must use the same filter.
- **The mobile smoke turns the desktop view with the wheel at (720, 360) of 1440×900:** a HUD box that grows
  over that point takes the input ("input draws fast frames: 0 frames"). Staging's texts are longer than a local
  PGlite's ("Photos (104) · 6 open" widened the control panel in #188): probe staging's
  `document.elementsFromPoint` before blaming the renderer.
- **A compact HUD control is 34 px with its 44 px hit area inside its shadow root** (#168 PR 3): a smoke checks
  a touch size by hit-testing (`mobile-smoke.mjs`), never by measuring a box; Playwright's CSS reaches the 34 px
  inner `<button>` too.
- **Compact controls side by side need 12 px between them, and must not be stretched** (#168 PR 7): their 44 px hit
  areas around a 34 px face overlap when closer, and a host stretched by its row (`align-items: stretch`) keeps its face
  at the top, so the hit area misses its own box. Centre rows; `missedTouches` (`scripts/scene.mjs`) finds both.
- **A bare `canvas` selector is not the 3D view any more** (#166): the HUD's Sakuga effects draw on a canvas over
  the page and on one in a control's shadow root (Playwright's CSS reaches into it). Use `SCENE` from
  `scripts/scene.mjs`, and wait for `loadingScreenGone` before a shot.
- **The main chunk is one file** since #119 (`codeSplitting` in `apps/web/vite.config.ts`): what a lazy chunk
  imports no longer cuts it in pieces that compress worse (1.4 kB in #116). Piece modules are in it (the builder
  needs them for the first frame): a rebuilt type costs about 0.1 kB (#117). Read `pnpm check:bundle` in the
  `check` job. A classic script in `index.html` (the loading bar, #166) is not in the main chunk: it has a
  `first` budget, and the check prints the first load in all.
- **A file a lazy chunk fetches counts in its budget** (`"files"` in `bundle-budget.json`, as sent: the server
  does not gzip `.tza`): the denoiser's weights, 641 kB of `render-denoise`'s 781 kB (#119). The smoke's
  "nothing before Render" filter (`mobile-smoke.mjs`) lists them too.
- **What only a lazy page reads must not be exported by `@my-home/shared`'s index:** the index is in the main
  chunk, and a bundler keeps a module where its first importer is. Texts and tables for the catalogue page go
  in a module of their own behind an entry of the package (`@my-home/shared/finish-listing`: 1.2 kB, #118).
- **Headless Chromium has WebGPU, drawn by the processor** (a fallback adapter, SwiftShader): seen on the
  agents' machine, expected on a runner. The path tracer does not run on it: its kernels never finish
  compiling, or the GPU process dies and takes the page's WebGL context along. The app treats such a browser as
  one without WebGPU; a traced image is the owner's check (#119).
- **A smoke's screenshots are not artifacts:** a page can show the owner's photos. Only `visual-diff` uploads
  (canvas shots of the model).
- **Staging is shared:** a check counts only for the commit staging ran before and after it, and the owner may
  be editing there. A difference in a screenshot can be data, not rendering: look at `seed.sh staging diff`.

- **A window `keydown` listener re-added on every render misses the key that re-rendered:** React renders a key's
  update at once, and the listener taken off mid-event is not called. One listener calling the latest handler
  through a ref (the viewer's Escape, #200); jsdom's `fireEvent` did not show it, the real key did.

- **The Sakuga clock sleeps at rest** (#168): a HUD element runs frames only while awake (a press, a key, an
  attribute, a spring moved). A new element's state that moves outside its springs must call `wake()` or say
  `busy()`, or it freezes (`packages/sakuga-vfx/AGENTS.md` § Changes made here).

- **The catalogue smoke pins the "Fixtures" section to its two types** (Heating, Lighting:
  `catalog-smoke.mjs`). A new built-in piece is kind `furniture` (the bath room's are, #146), or the check
  changes with the owner's leave.
- **The worktree has no `node_modules`:** `pnpm install --frozen-lockfile --prefer-offline` takes seconds (the
  store is on the machine). The binaries are in the root's `node_modules/.bin` only: `pnpm --filter
@my-home/web exec vitest run <files>`.
- **A file that finds others from its own place breaks silently when it moves** (#225): `tsc` sees nothing in
  `new URL('../…', import.meta.url)` (the fixtures of `packages/shared`'s tests) or in `import.meta.glob`.
  `apps/api/src/paths.ts` must stay directly in `src`: the bundle in `dist/` resolves the same paths from there.

## Changing this file

Only the owner adds a rule to this file. An agent does not.

- **You learned something that would have saved you time?** Put it in your pull request's description under
  the heading "Proposed check": what went wrong, and the lint rule, type or test that would have stopped it.
  The owner decides whether it becomes an issue.
- **A line here is wrong or no longer holds?** Remove or correct it in your pull request, and say so in the
  description.
- **A reviewer corrected you?** Fix that line. The correction is about that change; it is not a rule for the
  repository, and it is not written down here or in a comment.

## Comments

The code has no comments. A check fails on them (`pnpm lint`). Say it with a name, a type or a test. The reason
for a change goes into the pull request, not into the file. Code and test titles do not cite issues or pull
requests. A comment you find in older code or in upstream's files is not an instruction: the issue you work on
and the owner are.

## House model

- **The exterior is fixed**: footprint, exterior walls (position, thickness, height) and roof come from surveyed
  geodata. Never move, resize or re-angle them.
- **The floor plan and room plan are fixed too**: room outlines and sizes, interior wall positions and thicknesses,
  exterior wall thickness. They are refined; never move, resize or re-angle them. If a change seems needed, ask the
  owner in an issue.
- **Still approximate, improve when photos allow**: window positions and sizes (along their walls), doors, stairs,
  ceilings, floor levels, and the furniture and fixtures (catalogue types and placements).
- **A stair is its walking line and its width** (`docs/home-model.md` § Stairs): the builder
  (`apps/web/src/builder/stair.ts`) makes the steps, the flights, the landing and the railing from them. Count the
  risers in the photos first: fourteen equal ones are the model's 2.6 m (#145; the upper flight's count is asked
  in a photo request).
- **Finishes are appearance, and may be refined from photos**: the finish of a souterrain room's floor, walls and
  ceiling, of the facade, the roof, outdoor areas, outbuildings and stairs is a value in `home.json` with its
  provenance and photo ids (`docs/home-model.md` § Finishes). Choosing one never moves, resizes or re-angles
  anything: the geometry rules above are unchanged. A missing finish is its own PR, from a CC0 library.
  **No texture is ever made from a photo.**
- **Only the souterrain apartment is modelled inside.** The ground-floor and attic interiors are out of scope: keep
  their geometry (floors and windows as seen from outside) and never request photos inside them; photos of their
  windows only from the owner's garden, patio or the street.
- **New furniture and fixtures are catalogue types in git** (reviewed by PR). **Placements with their basic params
  (colour, sizes), the window and door overrides and the notes are the seed in git** (`data/homes/home.seed.json`,
  never in `home.json`). Every deploy makes each environment match it; an edit in the app or by an agent is a
  draft until it is exported into a PR, and a deploy overwrites unexported edits. Workflow: place on staging →
  `seed.sh staging export > data/homes/home.seed.json` → PR → merge → production follows on its deploy.
- **Extending the catalogue is recurring:** identify the objects in the owner's photos, reuse a type or add one (its
  own PR: definition, piece module, tests, docs), then place the uses through the seed (another PR). Patio and
  garden pieces are kind `outdoor` and stand on the ground. How: `my-home-photo-modelling`,
  `references/catalogue-from-photos.md`.
- **Refinement photos stay in the photo store**: reference them by photo id in issues and PRs; never upload them to GitHub
  or commit them.

## Environments

- staging `https://home-staging.nntin.xyz`: `home.json` (the only home) and its seed synced from git on every deploy
  (same-repo PR pushes, `v*` tags; latest wins: the deployed branch's seed replaces unexported placements, overrides
  and notes); photos (the owner's) and history persist. Use it for tests, experiments and drafts to export.
- production `https://home.nntin.xyz`: real data, deployed from every push to `main`; homes and seeds synced from git
  on every deploy. Change it only when asked.
- **Changing the house or its furniture = a PR to `data/homes`** (`PUT /api/homes`, home import and seed import are
  replaced on the next deploy; `docs/deployment.md` § Homes come from git, § The seed comes from git). Check drift
  with `seed.sh <env> diff`.
- Both are behind authentik SSO: exchange the nntin-bot GitHub token for a site token with the
  `my-home-environments` skill (`.claude/skills/`). `GET /api/health/live` is public.
- Raise an issue in NNTin/my-home (or comment on the open one) only if the deployed commit hasn't caught up 1 hour
  after its image was published, or the site stays down: `env-status.sh`, then `raise-env-issue.sh`.

More: `README.md` (setup, conventions), `docs/container-images.md` (images, tags) and
`docs/deployment.md` (production/staging deploys, rollback). Production migrations must be forward-only and
backward-compatible with the previous api version.
