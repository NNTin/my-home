# AGENTS.md

my-home: a 3D viewer for a home. pnpm monorepo, TypeScript (strict), Node 24.

## Layout

- `apps/web`: the Vite + React + `@react-three/fiber` viewer
- `apps/api`: Fastify + Drizzle; PGlite when `DATABASE_URL` is unset
- `packages/shared`: zod schemas and types for web and api
- `packages/sakuga-vfx`: the HUD; read its `AGENTS.md` before touching a HUD element
- `data/homes/`: `home.json` (the house) and `home.seed.json` (placements, overrides, notes)
- `docs/`: one document per area, the layers in `docs/architecture.md`, designs not built yet in `docs/design/`
- `.claude/skills/`: `my-home-environments` (staging, production, staging checks) and
  `my-home-photo-modelling` (photos, measuring, the catalogue from photos)
- `charts/my-home`: the Helm chart (`docs/deployment.md`)

## Commands

- `pnpm install --frozen-lockfile --prefer-offline`, then `pnpm dev`
- `pnpm lint`, `pnpm format`, `pnpm typecheck`
- One package's tests: `pnpm --filter @my-home/web exec vitest run <files>`
- Goldens: `pnpm --filter @my-home/web exec vitest run src/catalog/golden.test.ts src/catalog/shapes.test.ts -u`,
  the flag last
- After a schema change: `pnpm schema:generate` (HomeModel), `pnpm db:generate` (Drizzle); commit what they write
- Run prettier from the repository root.

## This machine

- Run locally only the commit hook, `tsc` of the package you touched and the test files you touched.
- Leave the whole `pnpm test`, `pnpm build`, `pnpm check:bundle`, Docker, real Postgres and browser runs to CI.
- Run one heavy command at a time, through the shared queue.
- Start a dev server directly through its node entry; reach Vite on `localhost`, not `127.0.0.1`.
- Shoot overlays a few poses at a time.
- For a measurement only another device can make, add a lazy page that prints paste-ready markdown, like
  `/?render=measure`; never fake its numbers.

## CI

- Read CI instead of repeating it: `gh pr checks`, `gh run view`, `gh run view --job <id> --log-failed`.
- Find a failure's cause in its log before changing anything; read every log you need before a re-run.
- Collect your commits and push once: every push to a pull request deploys the shared staging.
- Treat a job that finished in seconds as skipped: read its warning.
- Add a check you need to CI, with an offline test, instead of running it by hand.
- Read the staging checks with `docs/deployment.md` § Checks on staging.

## Code

- Keep changes scoped; write conventional commit messages.
- Fix a lint report by moving code, never by a disable comment or an allow list.
- Put the reason for a change in the pull request, not in the code.
- Put API request and response shapes in `packages/shared` and validate with them on both sides.
- Test the api with `fastify.inject`, on PGlite and on real Postgres.
- Run web tests in jsdom with the R3F canvas mocked; never require WebGL.
- Read `git diff --stat` of `__golden__` before a commit.
- Restyle the HUD only through the `--sk-*` and `--hud-*` values in `styles.css`'s `:root`.
- Keep what only a lazy page reads out of `@my-home/shared`'s index.

## House and data

- Never move, resize or re-angle the exterior, the floor plan or the room plan; ask the owner when one looks wrong.
- Refine windows, doors, stairs, ceilings, floor levels, finishes and furniture from photos, with
  `my-home-photo-modelling`.
- Model only the souterrain apartment inside.
- Add furniture and fixtures as catalogue types; put their placements, overrides and notes in the seed.
- Change the house or the seed only by a pull request to `data/homes`.
- Use only CC0 textures; never make one from a photo.
- Keep `media` and `userdata` migrations expand-only, and every migration compatible with the previous api.

## Photos and privacy

- Never write the house's address or location (coordinates, map links, tile ids, place names) in the repo or on GitHub.
- Never delete or purge photos or photo requests.
- Name photos by id; never commit or upload one, nor a smoke's screenshot.
- Ask for a photo with `photo-requests.sh` instead of guessing.

## Environments

- Staging `https://home-staging.nntin.xyz` is shared; production `https://home.nntin.xyz` deploys from `main`:
  change it only when asked.
- Reach both with the `my-home-environments` skill; raise an environment issue only as it says.

## Changing this file

- Only the owner adds a rule here: propose one under "Proposed check" in your pull request's description.
- Remove or correct a line that no longer holds, and say so in the description.
- Do not repeat here what a check enforces: its error message teaches it.
