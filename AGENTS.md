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
- `.claude/skills/`: `my-home-environments` (staging, production), `my-home-stacks`, `my-home-photo-modelling`, `my-home-ai-images`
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

## Merge strategy

Prioritize task completion over premature stabilization.

- `develop` is the integration branch, and pull requests target it. Agents may merge with minimal checks. Temporary
  instability and regressions are acceptable.
- Agents should focus on their assigned issue and avoid unrelated fixes or scope expansion. Regressions can be
  addressed separately on `develop`.
- `main` is the stable branch and is advanced from `develop` exclusively through fast-forward-only (`--ff-only`)
  merges once stability is verified (`docs/ci.md` § From develop to main).

**Integrate early, stabilize collectively, promote deliberately.**

## Pull requests and CI

- Stack a pull request on your own open one still in CI or review (`my-home-stacks`); start from `develop` when none is.
- Leave `visual-baseline.json` to the bot's pull request (`docs/ci.md` § A pull request that changes views).
- Write `Part of` for an issue other pull requests serve too: `Fixes` and `Closes` close it.
- Read CI, never repeat it: `gh pr checks`, `gh run view --job <id> --log-failed`; find the cause before a re-run.
- A failure of your own pull request is fixed in it; one on `develop`, a flake or a failed night gets its own.
- Read the staging checks of `develop`'s run with `docs/deployment.md` § Checks on staging.
- Add a check you need to CI, with an offline test, instead of running it by hand.

## Code

- Keep changes scoped; put the reason for a change in the pull request.
- Validate API requests and responses with the `@my-home/shared` schemas on both sides.
- Keep no backwards compatibility (old clients, old data shapes, old routes); a migration still never loses
  stored user data.
- Documents say what holds now, without history; after changing a heading, find what refers to it.

## House and data

- Refine the house and its furniture from photos, with `my-home-photo-modelling`; model only the souterrain inside.
- Add furniture and fixtures as catalogue types; put their placements, overrides and notes in the seed.
- Change the house or the seed only by a pull request to `data/homes`.

## Privacy

- Never write the house's address or location (coordinates, map links, tile ids, place names) in the repo or on GitHub.
- Name photos by id; never upload or commit one, a texture made from one, or any screenshot but the `visual-diff` renders CI uploads. An approved generated texture lives in the image store and loads at runtime, except a picture's artwork, which the owner approves and which is committed as an asset.
- Never print or paste a token; ask for a photo with `photo-requests.sh` instead of guessing.

## Environments

- Staging `https://home-staging.nntin.xyz` is shared; change production `https://home.nntin.xyz` only when asked.
- Reach both with the `my-home-environments` skill; raise an environment issue only as it says.

## Changing this file

- Adjust this file when the change is short and concise and helps every agent; say so in the description.
- Remove or correct a line that no longer holds.
- Never state a lint rule or what another check enforces here: its failure in CI is loud and blocks.
