# Who may call a route

A request reaches the api through three parts. Each one decides on its own whether the request may pass:

1. **The edge** (Traefik and authentik forward-auth, in
   [NNTin/lair.nntin.xyz](https://github.com/NNTin/lair.nntin.xyz)). It signs every request in, except on the
   public paths below. It sets `X-Authentik-Username` and the other identity headers. On a public path it
   removes the ones a client sent.
2. **The web image** (`apps/web/nginx`). It sends `/api/` and `/.well-known/oauth-` on to the api, and nothing else.
3. **The api.** Every route it serves has an entry in
   [`apps/api/route-access.json`](../apps/api/route-access.json), and the api enforces that entry.

## The public paths

These paths are the only ones the edge serves without a sign-in, each by its exact path. The real edge's
HTTPRoutes, the preview's stand-in (`tools/ci/edge-stand-in.mjs`, `PUBLIC_PATHS`) and this table list the same
paths. `tools/security/edge-paths.test.mjs` fails when the table, the stand-in and the `public` and `bearer`
entries of the manifest differ.

| Path                                            | Access   | What it is                                                   |
| ----------------------------------------------- | -------- | ------------------------------------------------------------ |
| `/api/health/live`                              | `public` | the commit and the release, for CI after a deploy            |
| `/api/mcp`                                      | `bearer` | the MCP endpoint ([mcp.md](mcp.md)); it wants a bearer token |
| `/api/oauth/token`                              | `public` | OAuth tokens for an AI client                                |
| `/api/oauth/register`                           | `public` | OAuth client registration                                    |
| `/.well-known/oauth-protected-resource`         | `public` | OAuth discovery (RFC 9728)                                   |
| `/.well-known/oauth-protected-resource/api/mcp` | `public` | the same, for the MCP endpoint                               |
| `/.well-known/oauth-authorization-server`       | `public` | OAuth discovery (RFC 8414)                                   |

A public path reads a body of 16 KB at most (`PUBLIC_BODY_BYTES`, `/api/mcp` 256 KB). Registration and the
token endpoint are limited per client address, which is `CF-Connecting-IP` (Cloudflare sets it on every request
that reaches the edge), or the connection's address without one.

The edge's own paths (`/agent-auth/`, `/outpost.goauthentik.io/`) never reach the web image.

## The route manifest

`apps/api/route-access.json` maps `"METHOD /path"` to an entry. `ALL` stands for a route of every method (a
public path). `HEAD` follows `GET`.

| `access`    | Who may call it                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------ |
| `public`    | anyone: the route is a public path of the edge                                                   |
| `bearer`    | anyone the edge lets through; the route asks for a bearer token itself                           |
| `probe`     | the kubelet's probes, without an identity; behind the edge for everyone else (`GET /api/health`) |
| `signed-in` | a signed-in identity: the owner or an agent                                                      |
| `owner`     | a signed-in identity that is not an agent (`AGENT_USERNAMES`)                                    |

- **A route without an entry does not start.** Registering it throws `The route … is not in
apps/api/route-access.json`, so the api does not boot, and every api test fails with that message.
- **An entry without a route fails** `apps/api/test/route-access.test.ts`.
- **In the production image a `signed-in` or `owner` route refuses a request without `X-Authentik-Username`**
  with a 403, before it reads the body. The edge always sends that header, so only a request that bypassed the
  edge is refused. `docker-compose.yml`, a stack without an edge, sets `ALLOW_NO_IDENTITY=true`. The api refuses
  to start with it in staging or production. Outside the production image (development, tests) a request
  without an identity is the owner, as `resolveActor` says.
- **The identity is in a group the site admits.** With `API_REQUIRED_GROUPS` (comma-separated; the chart's
  `api.requiredGroups`: `authentik Admins,my-home-users`, the groups lair binds to both applications), a
  `signed-in` or `owner` route refuses an identity whose `X-Authentik-Groups` (the edge joins them with `|`)
  names none of them, with a 403. A request without an identity is left to the rule above. Without the
  variable (`docker-compose.yml`, development, tests) no group is checked.
- **A change comes from the site itself.** In the production image a `signed-in` or `owner` route with
  `POST`, `PUT`, `PATCH` or `DELETE` refuses a request whose `Sec-Fetch-Site` is not `same-origin` (or `none`),
  or whose `Origin` is not `PUBLIC_ORIGIN`. A request without either, such as curl or an agent's script, is
  served.
- **An `owner` route refuses an agent** after the route's own checks, so a route that forgets its own check is
  still closed.
- **Schemas are declared.** A route has a `params` schema when its URL has parameters. It has a `body` schema
  when it takes a body, unless its entry says `"body": "none"` (it reads none) or `"body": "raw"` (multipart, a
  ZIP, a public path that parses its own body). It has a 2xx `response` schema unless its entry says
  `"response": "raw"` (an image, a download, a stream, a redirect). An exception the route does not need fails too.

### Adding a route

1. Add its line to `apps/api/route-access.json`, with the narrowest `access` it needs.
2. A `public` or `bearer` route needs more: the exact path in lair's HTTPRoutes (with the identity headers
   removed), in the stand-in's `PUBLIC_PATHS` and in the table above. Public paths are few on purpose: ask the
   owner before you add one.

## The lint rules

`tools/eslint/security` holds the code of the services to the same lines. `pnpm lint` runs the rules, and no
`eslint-disable` comment may name one. Each rule's message says what to do instead:

| Rule                                  | Where              | What it refuses                                                                                                           |
| ------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `security/only-declared-public-paths` | api                | `publicPath(` outside `routes/oauth.ts` and `mcp/route.ts`                                                                |
| `security/no-cors-header`             | api, masks, render | an `Access-Control-Allow-*` header outside `routes/public-path.ts`                                                        |
| `security/identity-headers-in-core`   | api                | the identity and forwarding headers (`X-Authentik-*`, `X-Forwarded-*`, `CF-Connecting-IP`, …) outside `apps/api/src/core` |
| `security/no-hijack`                  | api                | `reply.hijack()` outside the live stream                                                                                  |
| `security/no-dynamic-code`            | api, masks, render | `eval`, `new Function`, and `child_process`, `vm`, `worker_threads`                                                       |
| `security/no-disable`                 | api, masks, render | an `eslint-disable` comment that names a `security/` rule                                                                 |

The type-aware rules of `eslint.types.config.js` (`no-floating-promises`, `no-misused-promises`, the `no-unsafe-*`
rules) hold the api too.

## Static analysis and secrets

- **CodeQL** (`.github/workflows/codeql.yml`) runs the `security-extended` queries over the sources of the
  services, the web app, the tools and the workflows, on every pull request (a stacked one, and one retargeted to
  `develop`), on `develop` and weekly. Its findings are in the repository's Security tab, and a new one fails the pull request's check.
  `tools/security/codeql.test.mjs` holds its triggers, languages, queries, folders and pinned actions.
- **The secret scan** (`tools/security/secrets.mjs`) looks for tokens and keys (this api's own `mha_`, `mhr_` and
  `mhk_`, GitHub, cloud and AI providers, private keys, JWTs, tunnel tokens) in every tracked file in
  `pnpm lint`, and in the staged files of a commit. It prints where a secret is, never the secret. A made-up value
  of a test is listed in `tools/security/secrets-allowed.json` by its file and sha256. Build such a value in the
  test from pieces (`'gh' + 'p_' + …`) instead, so it needs no entry. GitHub's own secret scanning and push
  protection cover the rest of the providers and the history.
