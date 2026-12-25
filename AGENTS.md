# AGENTS.md

my-home: a 3D viewer for a home. pnpm monorepo, TypeScript (strict), Node 24.

## Layout

- `apps/web`: the Vite + React + `@react-three/fiber` viewer
- `apps/api`: Fastify + Drizzle; PGlite when `DATABASE_URL` is unset
- `apps/render`: the MCP App's 3D pictures; `apps/masks` (`docs/masks.md`); `apps/android`: the Android apps (`docs/android.md`)
- `packages/shared`: zod schemas and types for web and api
- `packages/sakuga-vfx`: the HUD; read its `AGENTS.md` before touching a HUD element
- `data/homes/`: `home.json` (the house) and `home.seed.json` (placements, overrides, notes)
- `docs/`: one document per area, the layers in `docs/architecture.md`, designs built and planned in `docs/design/`
- `.claude/skills/`: `my-home-environments` (staging, production, staging checks), `my-home-stacks`,
  `my-home-photo-modelling` (photos, measuring, the catalogue from photos) and `my-home-ai-images` (Codex images)
- `charts/my-home`: the Helm chart (`docs/deployment.md`)

## Commands

- `pnpm install --frozen-lockfile --prefer-offline`, then `pnpm dev`
- `pnpm lint`, `pnpm format`, `pnpm typecheck`
- One package's tests: `pnpm --filter @my-home/web exec vitest run <files>`
- Goldens: `pnpm goldens:update`

## This machine

- Run locally only the commit hook, `tsc` of the package you touched and the test files you touched.
- Leave the whole `pnpm test`, `pnpm build`, `pnpm check:bundle`, Docker, real Postgres and browser runs to CI.
- Run one heavy command at a time, through the shared queue.
- Start a dev server directly through its node entry.
- Shoot overlays a few poses at a time.
- For a measurement only another device can make, add a lazy page that prints paste-ready markdown, like
  `/?render=measure`; never fake its numbers.

## CI

- Read CI instead of repeating it: `gh pr checks`, `gh run view`, `gh run view --job <id> --log-failed`.
- Find a failure's cause in its log before changing anything; read every log you need before a re-run.
- Fix shared CI failures, including flakes, immediately in a separate PR (`docs/ci.md`). A rerun never fixes a flake.
- A cause at GitHub or Cloudflare (outage, incident, region): name it, wait or re-run, build no workaround, work elsewhere meanwhile.
- Open pull requests from `main`; stack one awaiting another's CI.
- Collect your commits and push once: every push to a pull request builds its own preview.
- Treat a job that finished in seconds as skipped: read its warning.
- Add a check you need to CI, with an offline test, instead of running it by hand.
- Read the staging checks with `docs/deployment.md` § Checks on staging: a browser error is root-caused and fixed, never patched or deferred.
- Fix a red nightly (`nightly.yml`) before new work.

## Code

- Keep changes scoped; put the reason for a change in the pull request.
- Validate API requests and responses with the `@my-home/shared` schemas on both sides.
- Keep what only a lazy page reads out of `@my-home/shared`'s index.
- Keep no backwards compatibility or legacy behaviour (old clients, old data shapes, old routes): a change may break what ran before a deploy.

## House and data

- Refine windows, doors, stairs, ceilings, floor levels, finishes and furniture from photos, with
  `my-home-photo-modelling`.
- Model only the souterrain apartment inside.
- Add furniture and fixtures as catalogue types; put their placements, overrides and notes in the seed.
- Change the house or the seed only by a pull request to `data/homes`.
- Commit a model's optimised GLB (`docs/models.md`), never its source.
- Never commit a texture made from a photo: an approved generated texture lives in the image store and is loaded
  at runtime.
- A migration may break the previous api, but never loses stored user data: migrate the data, don't drop it.

## Photos and privacy

- Never write the house's address or location (coordinates, map links, tile ids, place names) in the repo or on GitHub.
- Name photos by id; never upload one, nor a smoke's screenshot.
- Ask for a photo with `photo-requests.sh` instead of guessing.

## Environments

- Staging `https://home-staging.nntin.xyz` is shared; production `https://home.nntin.xyz` deploys from `main`:
  change it only when asked.
- Reach both with the `my-home-environments` skill; raise an environment issue only as it says.

## Changing this file

- Adjust this file when the change is short and concise and helps every agent; say so in the description.
- Remove or correct a line that no longer holds.
- Never state a lint rule or what another check enforces here: its failure in CI is loud and blocks.
