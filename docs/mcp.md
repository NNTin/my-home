# MCP server

An AI assistant that speaks the Model Context Protocol connects to a my-home environment and answers questions
about the home: its levels, apartments, rooms, walls, windows, doors, furniture, catalogue and notes. It only
reads. The design, with what comes later, is [design/mcp.md](design/mcp.md); this page is what is built.

A viewer of the apartment inside the chat (an MCP App) is designed in
[design/mcp-app-viewer.md](design/mcp-app-viewer.md). Of it, the scene the viewer loads
(`@my-home/shared/viewer`, `HomeReader.viewerScene`) and the viewer itself (`apps/web/src/mcp-app`, built as
the one file `apps/web/mcp-app/dist/viewer.html`) are built; no tool answers the scene and nothing serves the
file yet, so nothing of it reaches a client.

## The endpoint

`POST /api/mcp`, Streamable HTTP, **stateless**: no session id, a JSON answer per request, no event stream.

| Request                                 | Answer                                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `POST` with a valid bearer token        | the JSON-RPC answer (`initialize`, the tool list, a tool call)                                                                       |
| any method but `OPTIONS` without one    | 401, `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-…`                                                                  |
| `GET`, `DELETE`, `PUT`, `PATCH`, `HEAD` | 405, `Allow: POST, OPTIONS` (a client reads it as "no stream")                                                                       |
| `OPTIONS`                               | the CORS preflight: any origin, no credentials                                                                                       |
| a tool whose scope the token lacks      | 403, `WWW-Authenticate: Bearer error="insufficient_scope", scope=…`                                                                  |
| with `MCP_ENABLED=false`                | 404: the endpoint, the OAuth routes and the access routes are gone; only `GET /api/access/status` stays and answers `enabled: false` |

- The server is `my-home`, its version the deployed commit, and its `instructions` one paragraph on units, ids
  and where to start.
- The library is the official `@modelcontextprotocol/sdk` (its low-level `Server` and its web-standard
  transport). A server is built per request from the registry, for the token's scopes.
- **Only the bearer token counts.** The route never reads `X-Authentik-Username` or `X-My-Home-Actor`.

## Access

my-home is its own OAuth authorization server for MCP clients; Authentik stays the login of the person who
grants. A program without OAuth uses an access key. Both are **grants**, kept in the schema `access`
([deployment.md](deployment.md#photos-what-the-databases-must-provide)), one per environment.

| Path                                            | Does                                                                          |
| ----------------------------------------------- | ----------------------------------------------------------------------------- |
| `/.well-known/oauth-protected-resource`         | names the resource `<origin>/api/mcp` and its authorization server (RFC 9728) |
| `/.well-known/oauth-protected-resource/api/mcp` | the same, in the path form                                                    |
| `/.well-known/oauth-authorization-server`       | the endpoints, PKCE `S256` only, public clients only (RFC 8414)               |
| `POST /api/oauth/register`                      | Dynamic Client Registration; answers a `client_id`, never a secret            |
| `GET /api/oauth/authorize`                      | checks the request, stores it for 5 minutes, redirects to `/connect/allow`    |
| `GET /api/oauth/requests/:id`                   | the pending request, for the consent page                                     |
| `POST /api/oauth/consent`                       | Allow (scopes, lifetime) or Deny; answers the redirect to the client          |
| `POST /api/oauth/token`                         | code with PKCE verifier, or refresh token, for a new pair                     |
| `GET /api/access/grants`                        | every grant of the environment, newest first, with its state                  |
| `POST /api/access/keys`                         | creates a key; answers it **once**                                            |
| `POST /api/access/grants/:id/revoke`            | revokes: every token of the grant fails from the next call                    |
| `DELETE /api/access/grants/:id`                 | deletes a revoked or expired grant                                            |
| `GET /api/access/status`                        | the caller's active grants and the last access, for the Tools badge           |

The first six paths with `/api/mcp` are the public ones: they skip the edge's forward authentication, for
every method, on staging and on production. `authorize`, `requests`, `consent` and `/api/access/*` stay behind it: they
need a person who has signed in, and refuse a request without an Authentik identity.

What holds, each with a test:

- **Tokens** are opaque random strings with a prefix: `mha_` access (1 hour), `mhr_` refresh (rotated), `mhk_`
  key. Only their SHA-256 is stored. No token outlives its grant, and refreshing never extends one.
- **A code** lasts 60 seconds and is used once: a second use revokes the grant. So does a second use of a
  refresh token.
- **A grant names its resource.** A token is refused by an environment whose `PUBLIC_ORIGIN` is another.
- **An invalid authorization request is never redirected to the client.** It goes to `/connect/allow?error=…`
  with one of the reasons of `AUTHORIZE_ERRORS` (`@my-home/shared/access`).
- **Consent is checked against cross-site requests:** the `Origin` must be the environment's own, and the
  request must belong to the same Authentik username.
- **A client that is a metadata document** (a `client_id` that is an `https` URL) is fetched only in
  `authorize`: `https` on port 443 only, no IP literal, no address that is not public (the address checked is
  the address connected to), no redirect, 5 seconds, 5 KB, `application/json`, one fetch of an address at a
  time, kept for an hour (a failure for five minutes). The token endpoint and registration never fetch.
- **A client's own links** (`client_uri`, `logo_uri`) are kept only when they are `https`, from a registration
  and from a metadata document: the consent page and the access list may show them. Another value is dropped,
  not refused.
- **Registration** is limited to 10 an hour per address and 100 an hour in all; a client never used within 30
  days is purged.
- **Revoked and expired grants** are purged after `USERDATA_TRASH_RETENTION_DAYS`.
- **Per call** only the grant's last access and last tool are recorded, at most once a minute: never the
  arguments, never the answers.

## Scopes

Defined once, in `packages/shared/src/access/scopes.ts`. Version 1 has one:

| Scope       | Kind | Grants                                                                               |
| ----------- | ---- | ------------------------------------------------------------------------------------ |
| `home:read` | read | the house, the catalogue, furniture placements, opening overrides (effective), notes |

A tool needs exactly one scope, except `whoami`, which needs none. The tool list holds `whoami` and what the token's
scopes allow; a tool call checks again in the registry, the one place every call passes.

## The tools

| Tool                 | Input                                                           | Answers                                                                                  |
| -------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `whoami`             | none                                                            | who granted, owner or agent, the scopes, the environment, the commit, the grant's expiry |
| `get_home`           | `homeId?`                                                       | levels, apartments, their floor areas, the numbers of rooms, openings and furniture      |
| `list_rooms`         | `levelId?`, `apartmentId?`, `limit?`, `cursor?`                 | per room: area, perimeter, bounds, ceiling height, finishes                              |
| `get_room`           | `roomId`                                                        | the same, with its walls, windows and doors, furniture and notes                         |
| `list_openings`      | `roomId?`, `levelId?`, `kind?`, `limit?`, `cursor?`             | per window or door: sizes, wall, the rooms on both sides, effective parameters, status   |
| `list_furniture`     | `roomId?`, `levelId?`, `typeId?`, `query?`, `limit?`, `cursor?` | per placement: type, room, size, position, rotation, mounting, elevation, status         |
| `list_catalog_types` | `kind?`, `query?`, `limit?`, `cursor?`                          | per type: kind, name, default size, uses in the home                                     |
| `get_catalog_type`   | `typeId`                                                        | basic parameters with defaults and ranges, where it is used, notes on the type           |
| `search`             | `query`, `kinds?`, `limit?`, `cursor?`                          | matches by name, id or text across rooms, openings, furniture, catalogue types and notes |

Conventions:

- Lengths are metres and areas m², rounded to 0.01; angles are degrees, rounded to 0.1. Positions are `{ x, z }`
  in the plan of the house, never geographic.
- Every id an answer gives is accepted by another tool. `homeId` is optional everywhere: the environment's
  first home, as in the web.
- A list takes `limit` (50, at most 200) and `cursor`, and answers `items`, `total` and `nextCursor`.
- An answer is `structuredContent` that matches the tool's `outputSchema`, and the same JSON as text.
- An unexpected failure inside a tool is the JSON-RPC error "Internal error" and a line in the api's log
  (`an MCP tool failed`, with the tool's name): never the failure's own text.
- A request holds 20 messages at most.
- An unknown id or an invalid argument is a result with `isError: true` and `{ "code": "not-found" | "invalid",
"message": … }` as its text. An unknown tool is a JSON-RPC error.
- A wall's `length` in `get_room` is the stretch along that room; `fullLength` is the whole wall, which may
  run along several rooms.
- `list_openings` covers the openings in the house's walls. Roof windows, outbuilding openings and gates are
  not listed, but count as uses of their catalogue type.

## Connect AI, in the app

The Tools panel has **Connect AI** (`apps/web/src/overlay/ConnectAi.tsx`). It reads `GET /api/access/status`: its
badge is the number of the caller's active connections, grey when none was used for over 10 minutes. Where MCP is
off the status answers `enabled: false` (an answer, not an error: nothing shows in the console) and the
button is not there.

It opens the lazy page `/connect` (`apps/web/src/connect-page`, the chunk `ConnectPage`):

- **Connect**: "Which provider would you like to connect?", five cards (Claude, ChatGPT, Gemini, Microsoft 365
  Copilot, other providers), then numbered steps with the stepper, Back, Next and Done. Claude and Gemini have two
  routes each. Every address, command and entry is built from the page's own origin; the server is named
  `my-home` on production and `my-home-staging` on staging, so both can be connected side by side. The last step
  shows a sample conversation and where to say that it does not work.
- **AI access**: every grant of the environment (kind, name, who granted, scopes, created, expires, last access
  and tool, state), **Revoke** (asks first) and **Delete**, and **Create access key** (name, scopes, expiry); the
  key is shown once.
- **`/connect/allow?request=<id>`**, the consent page of the authorization flow: the program's name ("Stated by
  the program, not verified"), where it returns to, a warning when that host is not a known one, the scopes as
  checkboxes, the lifetime, **Deny** and **Allow**. A rejected request (`?error=<reason>`) shows its reason and
  "Nothing was granted."
  The page is never shown inside another site's frame: nginx answers `/connect` with
  `frame-ancestors 'none'`. A scope that writes starts unticked, whatever the program asked for.

The labels of the providers' own screens are the design's, read from another guide on 2026-12-01; the clients
change them, so a step that no longer matches is a fix to `apps/web/src/connect-page/providers.ts`.

## For agents

The skill `my-home-environments` has `mcp.sh <env> tools | call <tool> [json] | key | revoke | check`. It signs in
at the edge with the site token, creates a key of one hour named `mcp.sh` (`POST /api/access/keys`), caches it
like the site token and uses it on `/api/mcp`. No secret is stored in the repository or in CI: the keys appear
in AI access as granted by nntin-bot and expire by themselves. An agent can also connect the OAuth way, like a
person.

The staging check `mcp` ([deployment.md](deployment.md#checks-on-staging)) is `mcp.sh staging check`: every
method on `/api/mcp` answers the api's 401 or 405 and never the login's 302, the preflight answers,
`initialize`, the tool list against the golden of the commit, `get_home`, and the key it made is revoked and
then refused. The key is revoked also when a step fails or the check ends early. No skill script deletes
anything on an environment: the revoked row stays in AI access until the api purges it
(`USERDATA_TRASH_RETENTION_DAYS`).

**The edge exception is live on both hosts, and the `staging-checks` job sets `MCP_EDGE: required`**
(`.github/workflows/ci.yml`): a login on `/api/mcp` fails the check, so losing the exception is caught. Run by
hand without that variable, `mcp.sh staging check` prints a skip instead.

## Never exposed

Photos (no bytes, no thumbnails, no links), anything that narrows down where the house is (sensor readings,
the magnetic declination, the north bearing), the history, usernames other than the caller's own, and every
write. By construction:

- an answer is parsed by a strict schema written for it (`apps/api/src/read/shapes.ts`), never a stored row
  or the stored home model;
- a tool runs inside `snapshot()`, a read-only transaction;
- a test calls every tool on the real home and seed and fails on a forbidden key or a changed row count.

## The contract

The tool list (names, titles, descriptions, schemas, annotations, scopes) is the golden file
`apps/api/test/__golden__/mcp-tools.json`, refreshed by `pnpm goldens:update`. A contract change shows in a
pull request's diff. A new optional input, a new output field and a new tool are changes in place; a renamed
or removed field, a changed meaning and a renamed tool are new tools.

## Where it is

| Folder                          | Holds                                                                   |
| ------------------------------- | ----------------------------------------------------------------------- |
| `packages/shared/src/access`    | the scopes and the access api's shapes (entry `@my-home/shared/access`) |
| `packages/shared/src/viewer`    | the viewer's scene and its reduction (entry `@my-home/shared/viewer`)   |
| `apps/api/src/read`             | `HomeReader`, the read model: one snapshot per call, no MCP types       |
| `apps/api/src/db/access.ts`     | the access store: clients, grants, tokens, codes, the purge             |
| `apps/api/src/routes/oauth.ts`  | the authorization server; `client-document.ts` is the guarded fetch     |
| `apps/api/src/routes/access.ts` | grants, keys, status                                                    |
| `apps/api/src/mcp`              | `route.ts`, `server.ts`, `registry.ts` and `tools/`, one file per tool  |
| `apps/web/src/connect-page`     | the Connect tab, the AI access tab, the consent page (lazy)             |
| `packages/sakuga-vfx/stepper`   | the stepper of the guided setup                                         |

A tool is a declaration and one call (`defineTool`): its name, title, description, scope, input, output and
`run`. To add one, add its file, list it in `apps/api/src/mcp/tools/index.ts`, and refresh the golden.

## Settings

| Setting            | Staging                          | Production               |
| ------------------ | -------------------------------- | ------------------------ |
| `MCP_ENABLED`      | `true`                           | `true`                   |
| `PUBLIC_ORIGIN`    | `https://home-staging.nntin.xyz` | `https://home.nntin.xyz` |
| `ENVIRONMENT_NAME` | `staging`                        | `production`             |

They come from the chart's values (`api.mcp.enabled`, `api.publicOrigin`), keyed by the environment the deploy
job stamps into the chart ([deployment.md](deployment.md#how-a-deploy-happens)).

## Trying it

With a stack on `localhost:8080` (`docker compose up`), where there is no edge and so no login:

```sh
key=$(curl -fsS -X POST localhost:8080/api/access/keys -H 'content-type: application/json' \
  -d '{"name":"try","scopes":["home:read"],"expiresIn":"1h"}' | jq -r .key)
curl -fsS localhost:8080/api/mcp -H "authorization: Bearer $key" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_home","arguments":{}}}' \
  | jq .result.structuredContent
```
