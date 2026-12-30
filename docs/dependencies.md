# Dependencies

**Dependabot opens the security updates, Renovate every other update.** Both target `develop`, and no update has
two pull requests: `tools/ci/check-dependency-bots.mjs` (part of `pnpm lint`) fails when one of them is set up to
open what the other opens.

| Bot        | Configuration            | Opens                                                                             |
| ---------- | ------------------------ | --------------------------------------------------------------------------------- |
| Dependabot | `.github/dependabot.yml` | security updates from GitHub's alerts: npm (pnpm), GitHub Actions, Gradle         |
| Renovate   | `renovate.json`          | version updates: npm (pnpm), Node, GitHub Actions, Docker, Helm, Gradle, CI tools |

## Why the security updates are Dependabot's

The alerts come from GitHub's dependency graph and advisory database, and Dependabot raises a fix the moment an
alert opens, also for a version younger than Renovate's release age. Renovate's own security pull requests would
need the same alerts and open the same bump again, so `vulnerabilityAlerts` and `osvVulnerabilityAlerts` are off.
Every entry of `dependabot.yml` has `open-pull-requests-limit: 0`, which stops its version updates and keeps its
settings for the security updates: the label `dependencies`, a conventional title (`fix(deps): …`,
`ci(deps): …`) and one group, so one pull request per ecosystem carries all its fixes. An entry has no
`target-branch`: the security updates go to the default branch, `develop`. When Renovate's update later includes
the same version, Dependabot closes its pull request.

## When Dependabot cannot lift a fix

Dependabot cannot raise a transitive package whose parent's range keeps it on a vulnerable version; the alert then
says "cannot update to a non-vulnerable version". Such an alert is fixed by a pull request into `develop`, in this
order:

1. **The lockfile**, when the parent's range already allows a fixed version (`pnpm update -r --depth Infinity
<package>`).
2. **The parent**, when a release of it takes a fixed version: bump it in `package.json`.
3. **An override** in `pnpm-workspace.yaml`, scoped to the parent and to the vulnerable versions
   (such as `'typed-rest-client>qs@<6.16.1': ^6.17.1`), when no release of the parent does. Before it is
   added, the parent's use of the package is checked against the fixed version's API.

An override is removed in the pull request that bumps its parent to a release taking a fixed version: its range
then matches nothing, and Renovate opens that bump. `pnpm why -r <package>` shows which parent still holds a
version below the range. The overrides that hold now:

| Override                                     | Why                                                                         |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| `'@stryker-mutator/core>minimatch@<11.0.10'` | Stryker (10.3.0 too) takes `~10.2.4`; no 10.x is patched                    |
| `'typed-rest-client>qs@<6.16.1'`             | `typed-rest-client` 2.3 pins 6.15.1, and Stryker takes `~2.3.0`             |
| `'@esbuild-kit/core-utils>esbuild'`          | `@esbuild-kit/core-utils` (below `drizzle-kit`) takes a patched-out esbuild |

## What Renovate opens, and when

Every pull request runs the whole pipeline and every merge a run of `develop` with its staging checks
([ci.md](ci.md#what-a-pull-request-runs)), so Renovate opens few pull requests and holds many updates in each:

- **One window a week**, Monday 00:00–06:00 Europe/Berlin. The Gradle group and the lockfile maintenance come on
  the first day of a month.
- **At most three open pull requests, two new ones an hour.** A pull request is rebased only when it conflicts,
  not every time `develop` moves.
- **A release is three days old** before Renovate proposes it (`minimumReleaseAge`, with `internalChecksFilter:
strict` it opens no branch earlier). pnpm itself refuses a package younger than its own minimum release age,
  which would fail the lockfile update of a younger one.
- **A major update waits for approval** on the dependency dashboard, the issue "chore(deps): the dependency
  dashboard". Ticking its box opens the pull request.
- **Groups**: the runtime dependencies (non-major); the dev dependencies (non-major); the dev dependencies below
  1.0, whose minor can break; three.js (`three`, `@types/three`, `three-*`, `n8ao`); `@react-three`; vite and
  vitest; drizzle and the database drivers; fastify; the MCP SDK; playwright and playwright-core, which must
  match; pnpm; the Node.js major (the images' `node`, `.nvmrc` and `@types/node` together); PostgreSQL in Compose,
  the workflows' services and the preview; the GitHub Actions, with Helm's `version` of `azure/setup-helm`; the container
  images; Android (Gradle); Helm charts; the CI tools.
  The monorepos Renovate knows (React, Stryker, typescript-eslint and others) stay together inside each.
- Each update bumps the range in `package.json` and the lockfile, which Renovate writes with the pnpm of
  `packageManager` and deduplicates, so `pnpm install --frozen-lockfile` holds on its branch.
- Actions stay pinned by their commit SHA with the version in a comment; images get their digest.
- `engines`, the overrides of `pnpm-workspace.yaml` and the images this repository publishes
  (`ghcr.io/nntin/*`) are left alone: an override is removed when its parent catches up, never bumped.
- The CI tools are the validators below, versions in `pr.yml` that a custom manager reads, the preview's kind
  node and the BuildKit image of `docker/setup-buildx-action`. The kind node stays on the Kubernetes minor the server runs
  (RKE2 1.36, the charts' `kubeVersion` `<1.37`): `allowedVersions` holds it below 1.37.0 until the server, the
  charts and `tools/check-chart.mjs` move together. PGlite, the api's database in tests and local development, follows
  production's Postgres major in the same way: `allowedVersions` holds `@electric-sql/pglite` below 0.6.0, the
  first release on PostgreSQL 19, until lair moves production to 19. A tool downloaded with a SHA-256 beside its version (cloudflared, ktlint,
  build-tools, cosign) is updated by hand, since a bot would change the version and not the checksum.

## Images from Docker Hub

Every image from Docker Hub that CI pulls (the Dockerfiles' frontend in `# syntax=` and their bases, the Postgres of the workflows' services, of
Compose and of the preview, the kind node, BuildKit) comes from `mirror.gcr.io`, Google's mirror of Docker Hub, as
`mirror.gcr.io/library/postgres:18.6-trixie@sha256:…`. Docker Hub limits anonymous pulls per address, and the
addresses of GitHub's runners are shared: a pull refused with 429 left the preview's cluster without its
Postgres. The mirror serves the same digests without that limit and needs no credentials. `registryAliases` maps
`mirror.gcr.io` to `docker.io`, so Renovate looks the tags and digests up on Docker Hub and writes them back
behind the mirror's name; its package rules name the images as `docker.io/library/…`.
`tools/ci/check-image-sources.mjs` (part of `pnpm lint`) fails when an image of a workflow, the preview,
Compose, a chart's values or a Dockerfile comes from Docker Hub or from a registry other than `ghcr.io` and
`mirror.gcr.io`, or when an image this repository does not publish has no digest.

## What merges itself

Only the group "dev dependencies (non-major)": a minor or patch of a devDependency at 1.0 or later, outside the
named groups. Renovate squash-merges it when every check on its head passed. The check refuses automerge on a
rule that does not name its update types, that names a major, or that names more than `devDependencies`. Every
other pull request, every runtime dependency and every major is merged by an agent or the owner after reading
it. A Gradle update whose artifacts are new to `apps/android/gradle/verification-metadata.xml` fails the Android
build until the metadata is committed ([android.md](android.md#dependencies)).

## Validating the configurations

A pull request that changes `renovate.json` or `.github/dependabot.yml` runs both validators in `check`:
`renovate-config-validator --strict --no-global` and `check-jsonschema --builtin-schema vendor.dependabot`, each
pinned to one version that Renovate updates. The first runs in Renovate's image, pinned by tag and digest: `npx`
would resolve Renovate's whole dependency tree on every run, and a release of one of its dependencies that is
published in parts fails that resolution. Locally, through the heavy queue:

```sh
ao-heavy npx --yes --package renovate@45.58.0 -- renovate-config-validator --strict --no-global renovate.json
ao-heavy uv tool run check-jsonschema@0.40.0 --builtin-schema vendor.dependabot .github/dependabot.yml
```

## What only the owner sets

Renovate runs as the Renovate GitHub App on this repository. Dependabot's alerts, its security updates and the
dependency graph are switches in the repository's settings (Security → Advanced Security). Without the app
nothing reads `renovate.json`; without the switches Dependabot opens nothing.
