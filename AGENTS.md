# AGENTS.md

my-home: a 3D viewer for a home. pnpm monorepo, TypeScript (strict), Node 24.

## Layout

- `apps/web`: the Vite + React + `@react-three/fiber` viewer
- `apps/api`: Fastify + Drizzle; PGlite when `DATABASE_URL` is unset
- `apps/render`: the MCP App's 3D pictures; `apps/masks` (`docs/masks.md`); `apps/android` (`docs/android.md`)
- `packages/shared`: zod schemas and types for web and api
- `packages/sakuga-vfx`: the HUD; read its `AGENTS.md` before touching a HUD element
- `data/homes/`: `home.json` (the house) and `home.seed.json` (placements, overrides, notes)
- `docs/`: one document per area, the layers in `docs/architecture.md`, designs in `docs/design/`
- `.claude/skills/`: `my-home-environments` (staging, production, their checks), `my-home-stacks`,
  `my-home-photo-modelling` and `my-home-ai-images`
- `charts/my-home`: the Helm chart (`docs/deployment.md`)

## Commands

- `pnpm install --frozen-lockfile --prefer-offline`
- `pnpm lint`, `pnpm format`, `pnpm typecheck`
- One package's tests: `pnpm --filter @my-home/web exec vitest run <files>`

## Before a push

- Run the commit hook, `tsc` of each package you touched, and what `docs/testing.md` § Before a push lists for
  your change.
- Leave the whole `pnpm test`, `pnpm build`, `pnpm check:bundle`, Docker, real Postgres and browser runs to CI.
- Run one heavy command at a time, through `ao-heavy`.
- Collect your commits and push once: every push starts a run of about 13 minutes.

## Pull requests and CI

- Pull requests target `develop`; its run has the browser checks and fast-forwards `main` when all pass
  (`docs/ci.md` § From develop to main). A red `develop` is fixed by the next pull request.
- Stack a pull request on an open one still in CI or review (`my-home-stacks`); start from `develop` when none is.
- Leave `visual-baseline.json` to the bot's pull request (`docs/ci.md` § A pull request that changes views).
- Write `Part of` for an issue other pull requests serve too: `Fixes` and `Closes` close it.
- Read CI, never repeat it: `gh pr checks`, `gh run view --job <id> --log-failed`. Find the cause in the log
  before a change or a re-run.
- Fix a shared failure, a flake or a failed night first, in a separate PR (`docs/ci.md`).
- Read the staging checks of `develop`'s run with `docs/deployment.md` § Checks on staging: a browser error is root-caused and
  fixed, never deferred.
- Add a check you need to CI, with an offline test, instead of running it by hand.

## Code

- Keep changes scoped; put the reason for a change in the pull request.
- Validate API requests and responses with the `@my-home/shared` schemas on both sides.
- Keep no backwards compatibility (old clients, old data shapes, old routes); a migration still never loses
  stored user data.
- Documents say what holds now, without history; after changing a heading, find what refers to it.

## House and data

- Refine the house and its furniture from photos, with `my-home-photo-modelling`.
- Model only the souterrain apartment inside.
- Add furniture and fixtures as catalogue types; put their placements, overrides and notes in the seed.
- Change the house or the seed only by a pull request to `data/homes`.

## Privacy

- Never write the house's address or location (coordinates, map links, tile ids, place names) in the repo or on GitHub.
- Name photos by id; never upload or commit one, a texture made from one, or a screenshot.
- Never print or paste a token.
- Ask for a photo with `photo-requests.sh` instead of guessing.

## Environments

- Staging `https://home-staging.nntin.xyz` is shared; production `https://home.nntin.xyz` deploys from `main`:
  change it only when asked.
- Reach both with the `my-home-environments` skill; raise an environment issue only as it says.

## Changing this file

- Adjust this file when the change is short and concise and helps every agent; say so in the description.
- Remove or correct a line that no longer holds.
- Never state a lint rule or what another check enforces here: its failure in CI is loud and blocks.
