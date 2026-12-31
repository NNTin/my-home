# my-home

A 3D viewer for a home: a React + three.js web app backed by a Fastify API and Postgres.

## Stack

| Area             | Choice                                                                |
| ---------------- | --------------------------------------------------------------------- |
| Language         | TypeScript (`strict`), Node 26 LTS (`.nvmrc`)                         |
| Package manager  | pnpm workspaces                                                       |
| Frontend         | Vite, React, `@react-three/fiber`, `@react-three/drei`                |
| Backend          | Fastify with `fastify-type-provider-zod`                              |
| Shared contracts | `packages/shared`: zod schemas and types                              |
| Database         | Postgres via Drizzle ORM and drizzle-kit migrations                   |
| Local / test DB  | PGlite when `DATABASE_URL` is unset, node-postgres when it is set     |
| Lint / format    | ESLint (flat config, typescript-eslint, react-hooks), Prettier        |
| Tests            | Vitest (web: jsdom + Testing Library; api: `fastify.inject` + PGlite) |
| Containers       | Multi-stage Dockerfiles, `docker-compose.yml`, images on GHCR         |

## Setup

Requirements: Node 26 (`nvm use`) and pnpm via Corepack, which Node 26 no longer bundles
(`npm install --global corepack`, then `corepack enable`). Docker is not needed.

```sh
pnpm install
cp .env.example .env
pnpm dev
```

Copying `.env.example` is optional: every variable has a default.

`pnpm dev` starts the api on <http://localhost:3000> and the web app on <http://localhost:5173>.
The Vite dev server proxies `/api` to the api (`API_URL`). On start-up the api applies migrations and,
outside production, seeds the home (`data/homes/home.json`). The page renders the home
loaded from the api (orbit with the mouse) with a panel for the per-level cutaway and visibility
toggles, and a **Furniture** panel to place, move and rotate the home's furniture.

A change of furniture in the viewer is saved at once to the environment's database, and `Ctrl+Z` undoes it
through its history. A change of the layout geometry is a **draft**: **Review changes** shows it before and after,
**Accept changes** saves it and **Reject changes** discards it. Saved is not the same as kept: a deployment makes
a Git-managed home's furniture match the seed in git again. Read
[what an edit saves](docs/furniture.md#what-an-edit-saves),
[what survives a deployment](docs/deployment.md#what-survives-a-deployment) and
[when camera data leaves the device](docs/photos.md#when-camera-data-leaves-the-device).

See [docs/home-model.md](docs/home-model.md) for the model and how to load other
homes, [docs/furniture.md](docs/furniture.md) for the furniture and its editor,
[docs/adding-piece-type.md](docs/adding-piece-type.md) to add a window, door or furniture type,
[docs/walking.md](docs/walking.md) for walking a figure through the home and taking photos with it,
[docs/photos.md](docs/photos.md) for how those photos and photo requests are stored,
[docs/mobile.md](docs/mobile.md) for the layout on a phone (top bar and sheet), and
[docs/graphics.md](docs/graphics.md) for the graphics settings a device keeps.

## Database

The api picks its driver from the environment:

- `DATABASE_URL` unset: [PGlite](https://pglite.dev), an in-process Postgres stored in
  `apps/api/.data/pglite` (`PGLITE_DIR`). Tests use `memory://`. PGlite allows one process per data
  directory, so stop `pnpm dev` before running `pnpm db:migrate` or `pnpm db:seed` against it.
- `DATABASE_URL` set: node-postgres against a real server (CI, Docker Compose).

Workflow for schema changes:

1. Edit `apps/api/src/db/schema.ts`.
2. `pnpm db:generate --name <change>` writes a SQL migration to `apps/api/drizzle/`; commit it.
3. `pnpm db:migrate` applies it (the server also migrates on start unless `MIGRATE_ON_START=false`).
4. `pnpm db:seed [file] [--replace]` loads a home file (default: `data/homes/home.json`); existing ids are
   kept unless `--replace` is given.

Photos are different: they live in the `media` schema with hand-written, expand-only migrations in
`apps/api/media-migrations/`, applied by the same `pnpm db:migrate`. Read
[docs/photos.md](docs/photos.md#migrations-expand-only) before changing it.

## Scripts

| Script                              | What it does                                   |
| ----------------------------------- | ---------------------------------------------- |
| `pnpm dev`                          | api and web dev servers in parallel            |
| `pnpm build`                        | bundle the api (esbuild) and build the web app |
| `pnpm lint`                         | ESLint over the whole repository               |
| `pnpm format` / `pnpm format:check` | Prettier write / check                         |
| `pnpm typecheck`                    | `tsc` in every package                         |
| `pnpm test`                         | Vitest in every package (api on PGlite)        |
| `pnpm db:generate`                  | generate a migration from the Drizzle schema   |
| `pnpm db:migrate` / `pnpm db:seed`  | apply migrations / load a home file            |
| `pnpm schema:generate`              | regenerate the home model JSON Schema          |
| `pnpm openapi:generate`             | regenerate the api's `apps/api/openapi.json`   |

`apps/api/openapi.json` is the OpenAPI 3.1 description of every api route: its parameters, body, responses
(including the shared error shapes) and the bearer authentication. It is generated from the routes' zod schemas
on an in-memory database and committed; a test in `apps/api` fails when a route or schema change leaves it stale.
Run `pnpm openapi:generate` after changing a route or a schema in `packages/shared`.

A pre-commit hook (husky + lint-staged) lints and formats staged files.

## Structure

```
apps/web/            Vite + React + R3F viewer
  src/builder/       pure home model -> render descriptors (no three.js)
  src/editor/        pure furniture logic: placement, snapping, collision, undo/redo
  src/catalog/       piece modules: how each window, door, gate and furniture type is drawn
  src/placements/    furniture persistence (per-item sync, offline queue), overrides, ?focus=
  src/scene/         R3F components drawing the descriptors and the furniture
  src/overlay/       HTML overlay (view controls, furniture panel; the phone's top bar and sheet)
  src/walk/          the virtual figure: walkable world, collision, controls, photo capture
  src/photos/        photo gallery, filters, trash, view cones and "view from here"
  nginx/             nginx config template for the container image
apps/api/            Fastify server
  src/routes/        route plugins (registered under /api)
  src/db/            Drizzle schema, driver switch, seed
  src/photos/        photo upload processing (metadata stripping, resizing)
  drizzle/           generated SQL migrations (committed)
  media-migrations/  hand-written, expand-only migrations of the media schema (photos)
  test/              Vitest + fastify.inject tests
apps/render/         the service that draws the MCP App's 3D pictures (docs/mcp.md)
apps/masks/          the service that makes a mask and an appearance vector of a crop (docs/masks.md)
apps/android/        the Android apps (docs/android.md)
packages/shared/     zod schemas and types used by web and api
  schema/            generated JSON Schema for home files
packages/sakuga-vfx/ the HUD's elements (its AGENTS.md)
data/homes/          home model documents (`home.json`, the house; `home.seed.json`, its furniture)
charts/my-home/      the Helm chart (docs/deployment.md)
docs/                project docs
docker-compose.yml   postgres + api + web
```

## Conventions

- TypeScript `strict` everywhere; shared compiler options in `tsconfig.base.json`.
- API contracts are zod schemas in `packages/shared`. The api uses them for request validation and
  response serialization; the web app parses responses with them.
- The folders of each package's `src` import each other in one direction; `pnpm lint` checks it
  ([`docs/architecture.md`](docs/architecture.md)).
- Routes live under `/api` so the web server can proxy one prefix.
- Configuration comes from environment variables validated with zod (`apps/api/src/core/config.ts`).
- Logs are structured JSON (pino); pretty-printed in an interactive dev terminal.
- api tests must pass on both PGlite and Postgres; web tests never need WebGL.
- Conventional commit messages. Agents run only the quick checks of their own change locally
  ([AGENTS.md](AGENTS.md#before-a-push)).

## Docker and CI

Local development needs no Docker. GitHub Actions checks the images, Compose, Postgres and Helm.
Each eligible pull request gets its own preview. A push to `main` deploys to production and staging.

See [CI and failure response](docs/ci.md) for the checks, their purpose and what to do when one fails,
[container images](docs/container-images.md) for names and tags, [deployment](docs/deployment.md)
for how a release reaches each environment, and [dependencies](docs/dependencies.md) for Renovate and Dependabot.
