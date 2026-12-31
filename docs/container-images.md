# Container images

Four images are built from the Dockerfiles in this repository (build context: the repository root).

| Image                          | Dockerfile               | Contents                                                                                                         |
| ------------------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `ghcr.io/nntin/my-home-api`    | `apps/api/Dockerfile`    | Bundled Fastify server on `node:24-slim`, port 3000                                                              |
| `ghcr.io/nntin/my-home-web`    | `apps/web/Dockerfile`    | Static web build on unprivileged nginx, port 8080, proxies `/api` to the api                                     |
| `ghcr.io/nntin/my-home-render` | `apps/render/Dockerfile` | The render service on `node:24-slim` with Playwright's headless Chromium, port 3100; no viewer and no home in it |
| `ghcr.io/nntin/my-home-masks`  | `apps/masks/Dockerfile`  | The masks service with its two models on `node:24-slim`, port 3200 ([masks.md](masks.md))                        |

## Triggers and tags

Images are built and pushed by the `publish` job of `.github/workflows/develop.yml` on a push to `develop`, beside
`check` and `test-postgres`. The `publish` job of `.github/workflows/main.yml` tags those images by their digests and
builds them only when no run of `develop` built that commit. Every published build is then deployed (see
[deployment.md](deployment.md)). A pull request publishes nothing.

| Event                          | Tags pushed                | Deployed to            |
| ------------------------------ | -------------------------- | ---------------------- |
| Push to `develop`              | `:develop`, `:sha-<short>` | its run's preview      |
| Push to `main`                 | `:main`, `:sha-<short>`    | production and staging |
| Push of a `v*` tag             | `:vX.Y.Z`                  | staging                |
| `v*` tag on a commit in `main` | additionally `:latest`     |                        |
| Manual run of `main.yml`       | `:sha-<short>`             | staging                |
| Pull request                   | nothing; built and tested  | nothing                |

- `:main` always points at the newest `main` build; `:sha-<short>` pins one specific commit.
- Old pull request images are deleted weekly by
  `.github/workflows/cleanup-packages.yml` (older than 14 days, the newest 10 are kept).
- Version tags follow semver (`v1.2.3`). A tag pushed from a branch other than `main` gets only
  `:vX.Y.Z`, never `:latest`.
- Deployments never use a tag: the chart that CI publishes pins the images by digest.
- The packages are private. The cluster pulls them with a read-only credential.

## A push the registry refuses

Every image CI pushes to GHCR goes through the action
[`.github/actions/push-image`](../.github/actions/push-image/action.yml): `docker/build-push-action` with the
build cache, and one more push 30 seconds later when the first one fails. GHCR can refuse a manifest for a blob
the same push uploaded a moment before ("blob unknown to registry"); the second push, from the build cache, finds
the blob there. A second failure fails the job. The first one stays visible: a warning "Push refused" on the run
and a line in its summary. No workflow pushes with `docker/build-push-action` itself
(`tools/ci/image-pushes.test.mjs`).

## Runtime configuration

api (environment variables, validated at start-up):

| Variable                        | Default              | Notes                                                                                                                                                                    |
| ------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                  | unset                | Postgres connection string; when unset PGlite is used                                                                                                                    |
| `PORT` / `HOST`                 | `3000` / `0.0.0.0`   |                                                                                                                                                                          |
| `LOG_LEVEL`                     | `info`               | pino level                                                                                                                                                               |
| `MIGRATE_ON_START`              | `true`               | apply Drizzle migrations before listening                                                                                                                                |
| `APP_COMMIT`                    | unset                | release commit, reported by `GET /api/health/live`                                                                                                                       |
| `APP_RELEASE`                   | unset                | chart version, reported as `release` by `GET /api/health/live`                                                                                                           |
| `SEED_ON_START`                 | `false` in the image | insert sample data when the table is empty                                                                                                                               |
| `ALLOW_DATABASE_RESET`          | `false`              | lets `node dist/reset.js` drop the homes, never photos or userdata (staging only)                                                                                        |
| `RESET_PUBLIC`                  | `false`              | `node dist/release.js` drops `public` first; needs `ALLOW_DATABASE_RESET` (staging only)                                                                                 |
| `ALLOW_NO_IDENTITY`             | `false`              | `true` serves `signed-in` routes without an identity, for a stack without an edge (`docker-compose.yml`); refused in staging and production ([security.md](security.md)) |
| `HOME_FILES`                    | unset                | `data/homes` files `dist/release.js` syncs (comma-separated); unset: all, `home.json` first                                                                              |
| `PHOTO_MAX_UPLOAD_BYTES`        | `26214400`           | largest accepted photo upload (25 MB)                                                                                                                                    |
| `PHOTO_TRASH_RETENTION_DAYS`    | `30`                 | days a deleted photo stays in the trash before it is purged                                                                                                              |
| `USERDATA_TRASH_RETENTION_DAYS` | `30`                 | days a removed furniture placement stays in the trash (purged with its history)                                                                                          |
| `DIAGNOSTICS_MAX_UPLOAD_BYTES`  | `31457280`           | largest accepted AR diagnostics run (30 MiB, `docs/diagnostics.md`)                                                                                                      |
| `DIAGNOSTICS_RETENTION_DAYS`    | `30`                 | days an AR diagnostics run is kept                                                                                                                                       |
| `DIAGNOSTICS_MOST_RUNS`         | `30`                 | AR diagnostics runs kept per home; the oldest goes first                                                                                                                 |
| `AGENT_USERNAMES`               | `nntin-bot`          | SSO usernames (comma-separated) recorded as `agent` (chart: `api.agentUsernames`)                                                                                        |
| `API_REQUIRED_GROUPS`           | unset                | the authentik groups (comma-separated) a signed-in identity must be in one of (chart: `api.requiredGroups`); unset checks none ([security.md](security.md))              |
| `MCP_ENABLED`                   | `false` in the image | the OAuth, access and discovery routes exist (chart: `api.mcp.enabled.<environment>`)                                                                                    |
| `PUBLIC_ORIGIN`                 | unset                | the environment's origin: OAuth issuer and MCP resource; required with `MCP_ENABLED`                                                                                     |
| `ENVIRONMENT_NAME`              | `development`        | `staging` or `production`, as the chart was stamped (`environment`)                                                                                                      |
| `RENDER_URL`                    | unset                | the render service, for the 3D pictures of the MCP App (chart: `render.enabled.<environment>`)                                                                           |
| `MASKS_URL`                     | unset                | the masks service, for a pet's mask and vector (chart: `masks.enabled.<environment>`)                                                                                    |
| `AGENT_HQ_LIVE`                 | `false`              | the api's service probes and its synthetic agent in the live feed (chart: `api.agentHqLive.<environment>`)                                                               |
| `WEB_URL`                       | unset                | the web server, probed with `AGENT_HQ_LIVE` (chart: the release's web service)                                                                                           |
| `BACKUP_JOBS`                   | `false`              | with `AGENT_HQ_LIVE`, the api reads the backup Jobs of its namespace (chart: staging, never production)                                                                  |

render: `PORT` (`3100`), `HOST` and `APP_RELEASE` (the chart version, stated by its `GET /health`) only. It needs a writable `/tmp` (the browser's profile) and nothing else:
the root file system is read-only in the chart and in `docker-compose.yml`.

masks: `PORT` (`3200`), `HOST`, `MODELS_DIR` and `THREADS` (`2`). It writes nothing. `ORT_DISABLE_TELEMETRY=1` is set in the
image, and the service does not start its models without it.

`docker-compose.yml` sets `SEED_ON_START=true` so the demo stack shows data, and `MCP_ENABLED=true` with
`PUBLIC_ORIGIN=http://localhost:8080` so the smoke test reaches the authorization server through nginx, and
`RENDER_URL` with the `render` service so it takes the 3D pictures through the real image. That is
for demo and smoke-test use only; leave them unset for real deployments.

Migrations can also run as a separate step, for example as a Kubernetes init container or job. The chart's
pre-deploy hook runs `node dist/release.js` instead, which also syncs `data/homes` ([deployment.md](deployment.md)):

```sh
docker run --rm -e DATABASE_URL=... -e MIGRATE_ON_START=false ghcr.io/nntin/my-home-api:main node dist/migrate.js
docker run --rm -e DATABASE_URL=... -e HOME_FILES=home.json ghcr.io/nntin/my-home-api:main node dist/release.js
```

web: `API_UPSTREAM` (default `http://api:3000`) is the address nginx proxies `/api/` to. `APP_COMMIT` (default
empty; the chart sets it, as for the api) is what `GET /commit.txt` answers: the commit the page was deployed
for (`docs/deployment.md` § Checks on staging). `APP_RELEASE` (default empty) is what `GET /release.txt` answers: the chart
version.

Both images define a `HEALTHCHECK` (`GET /api/health` for the api, `GET /` for web).

api health endpoints:

| Endpoint               | Checks database  | Use                                                                                                                                                      |
| ---------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`      | yes (503 if not) | readiness: take the pod out of rotation                                                                                                                  |
| `GET /api/health/live` | no               | liveness; reports `commit` and `release`, and with `RENDER_URL` set whether the render service of that release answers (`render`: `ready` or `starting`) |

## Running with Compose

`docker-compose.yml` runs `postgres`, `api` and `web` with healthchecks and `depends_on`, and
publishes the web app on `http://localhost:${WEB_PORT:-8080}`.

Published images (`IMAGE_TAG` defaults to `main`):

```sh
docker compose pull
docker compose up -d --no-build
IMAGE_TAG=v1.2.3 docker compose up -d --no-build
```

Built from the working tree instead:

```sh
docker compose up -d --build
```

Then `curl http://localhost:8080/api/health`; `docker compose down -v` stops the stack and deletes the
database volume.

If the GHCR packages are private, log in first: `echo $TOKEN | docker login ghcr.io -u <user> --password-stdin`.
