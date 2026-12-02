# MCP server: design

This is the design the MCP server is built from, in the order of § 18. What is built is documented in
[../mcp.md](../mcp.md), which holds where the two differ. The owner's decisions in § 1 are settled; everything
marked **default** is a proposal the implementation may refine. Date: 2026-12-01.

## 1. Goal and decisions

An AI assistant (Claude, ChatGPT, Gemini, Microsoft 365 Copilot or any other program that speaks the Model
Context Protocol) connects to a my-home environment and answers questions about the home: its levels, rooms,
walls, windows, doors, furniture, catalogue and notes. The first iteration only reads. Later iterations add
writing, so the architecture is laid out for that from the start.

Settled with the owner:

- **Read-only first.** Version 1 answers basic questions and changes nothing. Later scopes write.
- **Authentication is required**, with **scopes**. my-home is its **own OAuth authorization server** for MCP
  clients. Authentik stays the login: whoever grants access signs in through Authentik as today.
- **The edge change is approved:** the few MCP and OAuth paths in § 6 skip Authentik's forward authentication.
  That change is made in the infrastructure repository.
- **Scopes:** version 1 has `home:read` only. `furniture:write`, `photos:read` and `notes:write` follow.
- **Five providers** are supported: Claude, ChatGPT, Gemini, Microsoft 365 Copilot and other providers. Each
  has a **guided setup**, modelled on moddl.site's (§ 3). The setup is reached from the HUD's **Tools** panel.
- **Who may grant:** anyone who can reach `home-staging.nntin.xyz` or `home.nntin.xyz`, that is, anyone
  Authentik lets in. **Agents may use the MCP server** like people.
- **Control per environment:** each environment lists the access it has issued: to whom, for what, how long it
  lasts and when it was last used. Any entry can be **revoked** or **deleted**.
- **Access keys** (for programs without OAuth) are **permanent or have an expiry**, chosen when created.
- **Staging first.** Production follows once the owner has tried staging.

Out of scope for version 1:

- any write;
- photos and photo requests;
- the house's surroundings (outdoor areas, outbuildings, fences), the stairs and the history;
- MCP resources and prompts;
- an entry in a provider's public directory (a private home is not listed).

## 2. What exists

- **The edge.** Both hosts are behind Authentik forward authentication. It sets `X-Authentik-Username` and
  answers an unauthenticated request with a 302 to `auth.nntin.xyz`. Agents exchange the nntin-bot GitHub
  token at `POST /agent-auth/token` for a site token of one hour (`docs/deployment.md`, skill
  `my-home-environments`). Only `GET /api/health/live` is public.
- **The api.**
  - `resolveActor()` (`apps/api/src/core/actor.ts`) maps the username to `owner` or `agent`
    (`AGENT_USERNAMES`); a declared header and a default are its fallbacks.
  - The web image's nginx proxies `/api/` to the api.
  - The stores in `apps/api/src/db` read the homes, placements, opening overrides, notes and uses.
  - `snapshot()` (`apps/api/src/write`) is a read-only, repeatable-read transaction.
- **The shared package.** `HomeModel`, the catalogue and pure helpers: `roomAt`, `wallLength`,
  `insideOutline`, `ceilingHeightAt`, `openingTouchesRoom`, `furnitureSize`.
- **What is public already.** The repository is public, so `home.json` and the seed are public too. Data that
  exists only in an environment's database is photos and photo requests, history (with usernames) and home
  settings (the magnetic declination). Version 1 exposes none of these.

## 3. What moddl.site does

moddl.site offers MCP to its users. Its public pages, its `/.well-known` documents and the strings of its
viewer's connect dialog were read on 2026-12-01. my-home replicates the user-facing flow.

- **One endpoint**, Streamable HTTP. Without a token it answers 401, and its protected-resource metadata names
  its own site as the authorization server.
- **Its own OAuth server:** authorization code with PKCE (S256 only), public clients (no client secret),
  Dynamic Client Registration and Client ID Metadata Documents. Users never type a client ID.
- **A consent page:**
  - the program's name, marked "Stated by the program, not verified";
  - a warning for an unknown host ("Any program can give itself a familiar name. Allow access only if you set
    up this connection yourself just now.");
  - the redirect address, terms, and **Deny** / **Allow**;
  - a precise error for each malformed request, always ending with "Nothing was granted".
- **The access-key fallback** for programs without OAuth, sent as `Authorization: Bearer …`.
- **The connect dialog:**
  - "… is ready to connect to your AI provider." / "Which provider would you like to connect?";
  - five provider cards with subtitles; two routes for Claude (Connector, Terminal) and for Gemini (App,
    Antigravity);
  - numbered steps with Back, Next and Done; a Copy button for the address, command or JSON entry; a button
    that opens the client's own settings page; a small mock-up of the client's form;
  - the last step always "ask in a new chat whether it is connected", with an animated sample conversation;
  - "Not working?" below.
- **Connection status in the app:** "Not connected", "Connected", "Connected, no access for over 10 minutes",
  with provider, client and last access, and a **Disconnect** that asks first and says what is kept.

What differs here: moddl's only scope is _reach_ (whole account or the open model). my-home's scopes are about
**which data, and whether it may be written**. The reach is always the environment's homes.

## 4. Overview

```mermaid
flowchart LR
  C["AI client<br/>Claude, ChatGPT, Gemini, Copilot, other"] -->|"POST /api/mcp<br/>Bearer token"| E[edge]
  E -->|"MCP and OAuth paths:<br/>no forward auth"| N[web nginx]
  B[Browser of the person granting] -->|"Authentik login"| E
  E -->|"all other paths:<br/>forward auth, X-Authentik-Username"| N
  N --> A[api]
  A --> M["mcp: tools"]
  M --> R["read: HomeReader"]
  R --> D[("database<br/>public, userdata")]
  A --> O["oauth and access"]
  O --> X[("database<br/>access")]
```

## 5. The MCP endpoint

- **`POST /api/mcp`**, Streamable HTTP, **stateless**: no MCP session id, JSON responses only, no
  server-sent event stream. The api answers every method itself (the edge lets them all through, § 6):
  - `GET` (the optional stream a client may open after `initialize`) and `DELETE` (a client ending its
    session) answer **405** with `Allow: POST, OPTIONS`. The official TypeScript SDK client reads 405 as "no
    stream".
  - `OPTIONS` answers the CORS preflight.
  - Any method without a valid token answers 401 first.

  The protocol version is the newest the SDK offers.

- **Library:** the official `@modelcontextprotocol/sdk` (`McpServer`, `StreamableHTTPServerTransport` with
  `sessionIdGenerator: undefined`). A new server is built per request from the tool registry, filtered by the
  token's scopes, and fed Fastify's raw request and response. Before adopting the SDK, check that its version
  accepts zod 4 schemas; if not, the default is a small JSON-RPC handler for `initialize`, `tools/list` and
  `tools/call`.
- **Server info:** name `my-home`, version the deployed commit, and `instructions`: one paragraph on units,
  ids and what the tools cover.
- **Without a valid token:** 401 with
  `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"`.
- **Off:** with `MCP_ENABLED=false` the route and the OAuth routes do not exist (404).

## 6. The edge

Requested in the infrastructure repository for both hosts. These paths, and only these, skip forward
authentication **for every method**. The exception is by path, never by method: a method the api does not serve
must reach the api and get its 405 or 401, not the edge's 302 to an HTML login page, which no MCP client
understands.

| Path                                            | The api serves    | Every other method                  | Why public                                      |
| ----------------------------------------------- | ----------------- | ----------------------------------- | ----------------------------------------------- |
| `/api/mcp`                                      | `POST`, `OPTIONS` | 405 (`GET`, `DELETE` included, § 5) | the client calls it with its bearer token       |
| `/api/oauth/token`                              | `POST`, `OPTIONS` | 405                                 | code and refresh exchange, called by the client |
| `/api/oauth/register`                           | `POST`, `OPTIONS` | 405                                 | Dynamic Client Registration                     |
| `/.well-known/oauth-protected-resource`         | `GET`, `OPTIONS`  | 405                                 | discovery                                       |
| `/.well-known/oauth-protected-resource/api/mcp` | `GET`, `OPTIONS`  | 405                                 | discovery, path form                            |
| `/.well-known/oauth-authorization-server`       | `GET`, `OPTIONS`  | 405                                 | discovery                                       |

- `OPTIONS` is the CORS preflight for browser-based MCP clients. It allows any origin, the headers
  `Authorization`, `Content-Type`, `Mcp-Protocol-Version` and `Mcp-Session-Id`, and no credentials (no
  cookies).

- `/api/oauth/authorize`, the consent page and `/api/access/*` stay **behind** Authentik: granting needs a person
  who has signed in.
- The web image's nginx proxies the `/.well-known/oauth-*` locations to the api.
- **On the public paths the api ignores every identity header** (`X-Authentik-*`, `X-My-Home-Actor`). Only its
  own bearer token counts, even if the edge ever lets a forged header through. A test proves this.
- With production's MCP off, its exception is harmless: the paths answer 404.

## 7. The authorization server

Issuer and resource:

- The issuer is the environment's origin (`https://home-staging.nntin.xyz`).
- The resource is `<origin>/api/mcp`. A token carries it as its audience: a staging token is refused on
  production and the other way round.

Metadata:

- `/.well-known/oauth-authorization-server` (RFC 8414):
  - the endpoints;
  - `response_types_supported: ["code"]`;
  - `grant_types_supported: ["authorization_code", "refresh_token"]`;
  - `code_challenge_methods_supported: ["S256"]`;
  - `token_endpoint_auth_methods_supported: ["none"]`;
  - `client_id_metadata_document_supported: true`;
  - `scopes_supported`.
- `/.well-known/oauth-protected-resource` (RFC 9728): the resource, the issuer, `bearer_methods_supported:
["header"]` and `scopes_supported`.

Clients:

- **Dynamic Client Registration** (RFC 7591): `POST /api/oauth/register` takes `client_name`, `redirect_uris`
  and optional `client_uri` and `logo_uri`. It returns a `client_id`, never a secret.
  - Redirect URIs must be `https`, or `http://localhost` / `http://127.0.0.1` with any port (Claude Code and
    other local clients).
  - Registration is rate-limited per IP. A client never used within 30 days is purged.
- **Client ID Metadata Documents:** a `client_id` that is an `https` URL names a document that describes the
  client. The document must name the same URL as its `client_id` and list the redirect URI. Because the api
  fetches a URL the caller chose, the rules are fixed here:
  - **Fetched only in `GET /api/oauth/authorize`**, which is behind Authentik, so only a signed-in person can
    cause a fetch. The public paths never fetch:
    - the token endpoint only compares `client_id` with the one bound to the code or the grant;
    - registration takes no URL to fetch.
  - **Only `https` on port 443.** A host name that resolves to a loopback, private, link-local, unique-local,
    carrier-grade NAT or otherwise non-public address (IPv4 and IPv6, IPv4-mapped included) is refused. So is
    an IP literal. The address checked is the address connected to: the lookup is pinned for the request, so
    DNS rebinding cannot switch it.
  - **No redirects** are followed; a 3xx is an invalid client.
  - **Caps:** 5 s in total, 5 KB of body, `application/json` only, no cookies or credentials sent. At most one
    fetch of the same URL at a time.
  - **Cache:** a valid document for one hour, a failed fetch for five minutes, both in memory.
  - A refused or failed fetch is the consent page's error "The client's description cannot be reached at the
    given address. Nothing was granted."

The flow:

```mermaid
sequenceDiagram
  participant Client as AI client
  participant Api as my-home api
  participant Edge as Authentik edge
  participant User as Person in the browser
  Client->>Api: POST /api/mcp without a token
  Api-->>Client: 401 and resource_metadata
  Client->>Api: GET the two metadata documents
  Client->>Api: POST /api/oauth/register
  Api-->>Client: client_id
  Client->>User: open /api/oauth/authorize with PKCE challenge
  User->>Edge: request
  Edge->>User: Authentik login if needed
  Edge->>Api: authorize with X-Authentik-Username
  Api-->>User: redirect to the consent page /connect/allow
  User->>Api: POST /api/oauth/consent with Allow, scopes, lifetime
  Api-->>User: redirect to the client with a code
  Client->>Api: POST /api/oauth/token with code and verifier
  Api-->>Client: access token and refresh token
  Client->>Api: POST /api/mcp with Bearer access token
```

1. **`GET /api/oauth/authorize`** (behind Authentik) checks every parameter. The rules:
   - the client is known, or its metadata document is valid;
   - `redirect_uri` is registered;
   - `response_type=code`, `code_challenge_method=S256`;
   - `resource` is this environment's resource, or absent;
   - the scopes are known; absent means `home:read`.

   An invalid request is **never redirected** to the client. It shows the consent page's error state with the
   reason and "Nothing was granted". A valid request is stored as a pending request (5 minutes) and redirects
   to the consent page with its id.

2. **The consent page** `/connect/allow?request=<id>` (§ 11.4) reads the pending request from
   `GET /api/oauth/requests/:id`. The person picks scopes and a lifetime, then **Allow** or **Deny**.
3. **`POST /api/oauth/consent`** (behind Authentik) is checked against cross-site requests: same origin, and
   the pending request belongs to the same Authentik username. Then:
   - it creates the **grant** and a one-time **code** (60 s) bound to the client, the redirect URI and the
     PKCE challenge;
   - it answers with the redirect to the client, carrying `code` and `state`;
   - **Deny** redirects with `error=access_denied`.
4. **`POST /api/oauth/token`**:
   - `grant_type=authorization_code`: checks the code, the verifier and the redirect URI, and that `client_id`
     equals the one bound to the code. It fetches nothing. It returns an access token (1 hour) and a refresh
     token. A code used twice revokes the grant.
   - `grant_type=refresh_token`: **rotates**, returning a new pair and invalidating the old refresh token.
     Reuse of an old refresh token revokes the grant.
   - No token outlives its grant.
   - Errors are RFC 6749's (`invalid_grant`, `invalid_client`, `invalid_request`).

**Scope step-up:** a call that needs a scope the token lacks gets 403 with
`WWW-Authenticate: Bearer error="insufficient_scope", scope="<needed>"`. In version 1 every tool needs
`home:read`, except `whoami`, which needs no scope (§ 8). So step-up only matters once more scopes exist.

## 8. Scopes

Each scope is defined once in `@my-home/shared/access` with its name, title, one-line description and kind
(`read` or `write`). The api publishes it, and the consent page and the AI access tab display it.

| Scope             | Version | Kind  | Grants                                                                                                                |
| ----------------- | ------- | ----- | --------------------------------------------------------------------------------------------------------------------- |
| `home:read`       | 1       | read  | the house (levels, apartments, rooms, walls, openings), the catalogue, furniture placements, opening overrides, notes |
| `furniture:write` | later   | write | placing, moving and removing furniture: drafts on the environment, exported into the seed by pull request as today    |
| `photos:read`     | later   | read  | photo metadata and photo requests; never image bytes                                                                  |
| `notes:write`     | later   | write | creating, changing and deleting notes                                                                                 |

Rules:

- **One tool needs exactly one scope**, with **one exception: `whoami` needs none.** It is declared with
  `scope: null`, and no other tool may be (§ 13). It answers only about the caller's own token, so every valid
  token lists and calls it, and "Is my-home connected?" works whatever was granted.
- A tool's answer never depends on which other scopes the token has. `whoami` reports them, which is its
  purpose.
- `tools/list` lists `whoami` and the tools the token's scopes allow. `tools/call` checks the scope again in the
  one place every call passes, the registry.
- The granted scopes are exactly what the person ticked. Read scopes are ticked by default; write scopes are
  not, and are marked as writing.
- **Granting needs at least one scope.** Allow on the consent page and creating an access key are refused with
  none ticked, so no token without a scope exists. An authorize request that names no scope means `home:read`.
- Anyone who reaches the environment may grant any scope that exists. Agents are treated like people.

## 9. Access: grants, tokens, keys

A new database schema **`access`**, created by the api's migrations, is additive and so compatible with the
previous api. Each environment has its own; nothing is copied between them, and a deploy never resets it.

| Table     | Holds                                                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `clients` | registered and metadata-document clients: `client_id`, name, URI, redirect URIs, how registered, created, last used                                                                              |
| `grants`  | one per connection or access key: kind (`connection`/`key`), name, client, granted by (username, owner or agent), scopes, created, expires (or never), last access, last tool, revoked at and by |
| `tokens`  | SHA-256 of each token: grant, kind (`access`/`refresh`/`key`), created, expires, replaced by (refresh rotation)                                                                                  |
| `pending` | authorization requests awaiting consent (5 min) and codes (60 s)                                                                                                                                 |
| `events`  | created, revoked and deleted, with who and when                                                                                                                                                  |

Tokens and keys:

- **Opaque random strings** (32 bytes, base64url) with a readable prefix: `mha_` access, `mhr_` refresh,
  `mhk_` key. Only their hash is stored. The prefix and the first four characters are shown in the list to tell
  keys apart.
- **Lifetimes:**
  - a connection lasts until revoked, 7, 30 or 90 days, or until a date; the default is 30 days;
  - inside a connection, access tokens last 1 hour and refresh tokens are rotated;
  - an access key is **permanent** or expires after 1, 7, 30 or 90 days or on a date.
- **Revoke** stops a grant at once: every token of it fails from the next call. The row stays, greyed, as a
  record.
- **Delete** removes a revoked or expired grant and its tokens. Revoked and expired grants are purged after
  `USERDATA_TRASH_RETENTION_DAYS` (30) anyway.
- **What is recorded per call:** only the grant's `last access` and `last tool`, and at most one write per grant
  per minute. Never the arguments, never the answers.

The access api, behind Authentik, validated with the `@my-home/shared/access` schemas on both sides:

| Route                                | Does                                                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/access/grants`             | every grant of the environment, newest first, with its state (`active`, `expired`, `revoked`)                              |
| `POST /api/access/keys`              | creates a key: name, scopes, expiry or `never`; answers the key **once**                                                   |
| `POST /api/access/grants/:id/revoke` | revokes                                                                                                                    |
| `DELETE /api/access/grants/:id`      | deletes a revoked or expired grant                                                                                         |
| `GET /api/access/status`             | for the Tools badge: the caller's active grants, the most recent access, and whether any access happened within 10 minutes |
| `GET /api/oauth/requests/:id`        | a pending authorization request, for the consent page                                                                      |

**Everyone in the environment sees every grant and may revoke and delete any of them (default).** Anyone who
can reach the environment may grant, so the control is shared too. The person's own entries are marked.

## 10. The tools of version 1

Conventions for every tool, now and later:

- **Names** are `verb_noun` in snake_case. A tool is never renamed: a new tool replaces it, and the old one
  stays listed as deprecated for one release.
- **Units:** lengths in metres (rounded to 0.01), areas in m² (0.01), angles in degrees (0.1).
- **Positions** are in the house's plan frame `{ x, z }`, with `y` up and heights as elevations. Never
  geographic.
- **Ids:** every entity has an `id` and a `name`. Every reference is an id that another tool accepts.
- **`homeId`** is optional everywhere and defaults to the environment's default home, by the same rule as the
  web.
- **Lists** take `limit` (default 50, at most 200) and `cursor`, and answer `nextCursor` (null at the end).
- **Answers:** `structuredContent` matching the tool's `outputSchema`, and the same JSON as text content.
- **Domain errors** (an unknown id, an invalid filter) are a tool result with `isError: true`, a stable
  `code` (`not-found`, `invalid`) and one sentence. Auth errors are HTTP 401 and 403.
- **Annotations:** `readOnlyHint: true`, `idempotentHint: true`, `openWorldHint: false`, and a `title`.
- **Descriptions** say what the tool answers and when to use it, in two sentences at most. They are part of
  the contract (§ 14).

| Tool                 | Scope       | Input                                                                  | Answer                                                                                                                                                                                                                                                      |
| -------------------- | ----------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `whoami`             | none (§ 8)  | none                                                                   | username, `owner` or `agent`, granted scopes, environment (`staging`, `production`), deployed commit, the grant's expiry                                                                                                                                    |
| `get_home`           | `home:read` | `homeId?`                                                              | name, description; levels (id, name, elevation, height); apartments (id, name, levels); numbers of rooms, openings and furniture; floor area per level and per apartment                                                                                    |
| `list_rooms`         | `home:read` | `levelId?`, `apartmentId?`, `limit?`, `cursor?`                        | per room: id, name, level, apartment, floor area, perimeter, width × depth of its bounds, ceiling height (lowest, highest), floor, wall and ceiling finish names                                                                                            |
| `get_room`           | `home:read` | `roomId`                                                               | as in `list_rooms`, plus its walls (id, length, thickness, the room on the other side or `outside`), its openings (id, kind, width, height, sill, the room on the other side), its furniture (id, name, type, footprint), notes on the room and on its uses |
| `list_openings`      | `home:read` | `roomId?`, `levelId?`, `kind?` (`window`, `door`), `limit?`, `cursor?` | id, name, kind, catalogue type, width, height, sill, wall, the rooms on both sides, its effective parameters (the type's defaults with the environment's override), use status                                                                              |
| `list_furniture`     | `home:read` | `roomId?`, `levelId?`, `typeId?`, `query?`, `limit?`, `cursor?`        | per placement: id, name, type (id, name), room, level, width × depth × height, position, rotation, mounting, elevation, use status                                                                                                                          |
| `list_catalog_types` | `home:read` | `kind?`, `query?`, `limit?`, `cursor?`                                 | id, kind, name, default size, number of uses in the home                                                                                                                                                                                                    |
| `get_catalog_type`   | `home:read` | `typeId`                                                               | id, kind, name, mounting, basic parameters with defaults and ranges, where it is used (use id, room), notes on the type                                                                                                                                     |
| `search`             | `home:read` | `query`, `kinds?`, `limit?`, `cursor?`                                 | matches by name and id across rooms, openings, furniture, catalogue types and notes: kind, id, name, room id where there is one, and what matched                                                                                                           |

Questions version 1 answers, for the tests and the sample conversation:

- "Is my-home connected?"
- "How big is the apartment?"
- "Which is the largest room?"
- "How wide is the bedroom door?"
- "What is in the kitchen?"
- "How long is the kitchen's longest wall?"
- "Where is the fridge?"
- "What sizes can a wardrobe have?"

## 11. The web: Connect AI

### 11.1 The entry

- The Tools panel (`apps/web/src/overlay/ToolsMenu.tsx`) gets a button **Connect AI** next to Catalogue.
- Its badge reads `/api/access/status`: nothing when not connected, the number of active connections, and an
  idle mark when nothing happened for over 10 minutes.
- It opens the lazy page `/connect` (`{ page: 'connect' }` in `routing`), the way Catalogue opens `/catalog`.
- The page is a new lazy folder `connect-page` in the layer of the other lazy pages. Its chunk gets a budget in
  `apps/web/bundle-budget.json`.
- Two tabs (`SkTabs`): **Connect** and **AI access**. Every element comes from sakuga-vfx (`SkPanel`, `SkTabs`,
  `SkButton`, `SkBadge`, `SkToast`, `SkInput`, `SkCheckbox`, `SkField`).
- **A stepper** ("Step n of total", with its dots) does not exist in sakuga-vfx. It is made there as a new
  element, checked frame by frame, by `packages/sakuga-vfx/AGENTS.md`.

### 11.2 The Connect tab

"my-home is ready to connect to your AI provider." / "Which provider would you like to connect?" Then five cards:

| Card                  | Subtitle                  |
| --------------------- | ------------------------- |
| Claude                | Connector or Claude Code  |
| ChatGPT               | Custom MCP server         |
| Gemini                | Custom app or Antigravity |
| Microsoft 365 Copilot | Organisations only        |
| Other providers       | Any program with MCP      |

**Everything the page shows is built from `location.origin`.** The address is `<origin>/api/mcp`. The server
name is `my-home` on production and `my-home-staging` on staging, so both can be connected side by side.

Each route is numbered steps ("Step n of total", Back, Next, Done), with Copy (and a "Copied" toast) on the
address, command or entry, and a button that opens the client's page. The client labels below were checked
against moddl's guide on 2026-12-01; the implementation checks them against the clients again, because they
change.

**Claude, route Connector** (claude.ai and the desktop app):

1. _Copy the address._
2. _Add the connector._ The button opens claude.ai's connector settings. There: "Add custom connector", name
   `my-home`, the address as the server URL, "Add". Leave the advanced settings empty: Claude registers itself.
   In Team and Enterprise organisations an owner adds the connector for the organisation.
3. _Connect and allow._ "Connect" next to my-home. my-home opens in the browser, behind Authentik's login if
   needed. Choose what the AI may do and for how long, then **Allow**.
4. _Ask in a new chat:_ "Is my-home connected?"

**Claude, route Terminal** (Claude Code):

1. _Copy the command:_ `claude mcp add --transport http --scope user my-home <origin>/api/mcp`. It adds my-home
   for all projects.
2. _Run it in the terminal_ and start Claude Code. It says "Added … MCP server my-home".
3. _Sign in._ In Claude Code `/mcp`, choose my-home, then "Authenticate". The browser opens my-home: **Allow**.
4. _Ask:_ "Is my-home connected?"

**ChatGPT:**

1. _Copy the address._ It works on chatgpt.com.
2. _Add the MCP server._ The button opens ChatGPT's plugins. "Add", then "Add custom MCP server". Name `my-home`,
   the address as "Server URL", authentication left on "OAuth", confirm the notice, then "Create as plugin".
3. _Connect and allow._ "Connect my-home", then **Allow** in the browser.
4. _Ask in a new chat:_ select my-home under "+", then "Is my-home connected?"

**Gemini, route App:**

1. _Copy the address._ Google offers custom apps only on gemini.google.com, with a personal account and the
   conditions Google states. Work and school accounts take the Antigravity route.
2. _Add the custom app._ The button opens Gemini: "Settings", "Connected Apps", under "Custom apps" "Add a
   custom app". Paste the address as "MCP server URL", then "Next". Leave the advanced features empty.
3. _Connect and allow:_ **Allow** in the browser.
4. _Ask in a new chat:_ "Is my-home connected?"

**Gemini, route Antigravity:**

1. _Copy the entry:_ `{"mcpServers":{"my-home":{"serverUrl":"<origin>/api/mcp"}}}`. For one project only, it
   belongs in `.agents/mcp_config.json` in the project folder.
2. _Add it to the configuration,_ `~/.gemini/config/mcp_config.json`. If the file has an `mcpServers` block
   already, add only `my-home` to it. Restart Antigravity.
3. _Sign in:_ `/mcp`, "Authenticate" next to my-home, **Allow** in the browser. If Antigravity then asks for a
   code, paste the one the page shows.
4. _Ask:_ "Is my-home connected?"

**Microsoft 365 Copilot:**

- "Only through your IT administration." Copilot takes custom MCP servers only when the organisation's
  administration sets them up, for example in Copilot Studio.
- For the administration: the address, "Streamable HTTP", "OAuth with Dynamic Client Registration, no client
  secret", and the scope `home:read`.

**Other providers:**

- "my-home speaks MCP, an open standard." Look in the program's settings for "MCP server", "connector",
  "plugin", "integration" or "custom app".
- The address; "Transport: Streamable HTTP"; "Authentication: OAuth, leave client ID and client secret empty".
- **Access-key fallback:** if the program knows only API keys, create one on the AI access tab and send it as
  the header `Authorization: Bearer <key>`.
- If the program insists on a client ID or a secret, it cannot connect yet.

Every route ends with the same step:

- an animated sample conversation: "Is my-home connected?" → "Yes. I can see the home with its levels, rooms and
  furniture. What would you like to know?";
- "Not working? Open an issue in the repository and say which program and which step."

### 11.3 The AI access tab

The list of every grant in the environment (§ 9). The person's own grants are marked.

| Column      | Shows                                                                                                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kind        | Connection or Access key                                                                                                                                                     |
| Name        | the client's name, marked "stated by the program, not verified", or the key's name and prefix                                                                                |
| Granted by  | the username, and owner or agent                                                                                                                                             |
| Scopes      | their titles                                                                                                                                                                 |
| Created     | date and time                                                                                                                                                                |
| Expires     | date, or "never"                                                                                                                                                             |
| Last access | "n min ago" and the last tool                                                                                                                                                |
| State       | active, expired, revoked                                                                                                                                                     |
| Actions     | **Revoke** (asks first: "The AI can no longer reach this environment. To reconnect, connect again with sign-in and permission.") and **Delete** for revoked and expired rows |

**Create access key:**

- the form asks for a name, the scopes (at least one), and the expiry (never, 1, 7, 30, 90 days, or a date);
- the key is shown **once**, with Copy and "Store it now: it will not be shown again".

### 11.4 The consent page

`/connect/allow?request=<id>`, in the same lazy chunk:

- the title "Grant access to my-home (staging)" or "(production)";
- the client's name, "Stated by the program, not verified", and its redirect host. An unknown host gets
  moddl's warning, in our words;
- the scopes as checkboxes, with descriptions; read scopes ticked. **Allow** is disabled while none is ticked;
- the lifetime: until revoked, 7, 30 (default) or 90 days, or a date;
- the line "Answers from the home go to the AI provider you use.";
- **Deny** and **Allow**.

A rejected request shows the reason and "Nothing was granted".

## 12. Never exposed

- **Photo content:** no image bytes, thumbnails or image links. Photos are not part of version 1 at all.
- **Anything that narrows down where the house is:** the photo sensor block (compass heading, magnetic
  bearing, declination, true bearing), the magnetic declination setting and `northBearing`. The address,
  coordinates, map links, tile ids and place names are not in the data by policy, and no tool may add them.
- **People:** history, and usernames other than the caller's own, are not exposed over MCP. The AI access tab
  is not MCP: it shows usernames to people who are signed in to the environment.
- **Writes and administration:** placements, overrides, notes, seed import, homes import, reset, trash, purge
  and access management. None of them is a tool in version 1.

Enforced by construction and by tests:

- Every answer is built from a **strict output schema** written for MCP, never from a stored row or the stored
  home model. A field reaches a client only after a reviewed pull request adds it to a schema.
- A test runs every tool on the real home and seed and fails if an answer contains a forbidden key (`lat`,
  `lon`, `latitude`, `longitude`, `address`, `declination`, `bearing`, `sensors`, `url`, `thumbnail`).
- Every tool runs inside `snapshot()`, so the database refuses a write.

## 13. Architecture

The api's layers (`docs/architecture.md`) gain two folders, and the web gains one lazy folder:

| Package           | Folder         | Layer           | Holds                                                                                                                                                                                                               |
| ----------------- | -------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared` | `access`       | 0 (new leaf)    | the scopes, the access api's request and answer shapes, the OAuth metadata shapes; entry `@my-home/shared/access`, kept out of the index (the consent page is lazy)                                                 |
| `packages/shared` | `model`        | 2               | `geometry.ts`: `outlineArea`, `outlinePerimeter`, `outlineBounds` (pure; the web may reuse them)                                                                                                                    |
| `apps/api`        | `core`         | 0               | config (`MCP_ENABLED`, the origin), the principal and the scope check (pure)                                                                                                                                        |
| `apps/api`        | `db`           | 2               | `access.ts`: the access store; `access-schema.ts` and its migration                                                                                                                                                 |
| `apps/api`        | `read`         | 3 (new)         | `HomeReader`: the read model. One `snapshot()` per call; methods `overview`, `rooms`, `room`, `openings`, `furniture`, `catalogTypes`, `catalogType`, `search`; answers in the MCP-independent shapes; no MCP types |
| `apps/api`        | `routes`       | 3               | `oauth.ts` (metadata, register, authorize, requests, consent, token), `access.ts` (grants, keys, status)                                                                                                            |
| `apps/api`        | `mcp`          | 4 (new)         | `route.ts` (bearer to principal and scopes, a server per request), `registry.ts` (the list of tools, the scope check), `tools/<tool>.ts` (one file per tool)                                                        |
| `apps/api`        | `(root)`       | 5               | `app.ts` registers `mcp`                                                                                                                                                                                            |
| `apps/web`        | `connect-page` | the lazy pages' | the Connect tab, the AI access tab, the consent page                                                                                                                                                                |

A tool is a declaration and one call:

```ts
export const getRoom = defineTool({
  name: 'get_room',
  title: 'Room',
  description:
    'A room with its walls, windows, doors and furniture. Use list_rooms or search to find its id.',
  scope: 'home:read',
  input: z.strictObject({ homeId: HomeIdInput, roomId: Id }),
  output: RoomDetail,
  run: ({ reader }, { homeId, roomId }) => reader.room(homeId, roomId),
});
```

- `scope` is **required** in `defineTool`. Its type is a scope name or `null`, and `null` is allowed for
  `whoami` alone. A test of the registry fails when any other tool has `scope: null`.
- `run` receives the call's context: `reader` (the `HomeReader` of this call's snapshot) and `caller` (the
  principal, the grant and its scopes). `whoami` reads only `caller`.

Why this shape:

- **The MCP layer is thin.** Tools contain no SQL and no geometry. A future REST endpoint, MCP resource or
  prompt that needs the same answer calls the same `HomeReader` method.
- **Scope is data on the tool**, checked once, in the registry. The one exception, `whoami`, is visible in its
  declaration.
- **Writes later** go through `write` and the existing stores with the grant's principal as the actor and
  `actorName` `mcp:<client name>`, so history and undo work as for the app. A write tool is a new file and a
  scope. Version 1 changes nothing for it.
- **The authorization server is ours and small:** code with PKCE, refresh rotation, public clients,
  registration and metadata documents. No OAuth library is needed for that subset. It is tested case by case
  against the RFCs (§ 15).

## 14. The contract

- `tools/list` (names, titles, descriptions, input and output schemas, annotations, scopes) is a **golden file**
  of the api's tests, refreshed by `pnpm goldens:update`. Every contract change shows in a pull request's diff.
- **Changes allowed in place:** a new optional input, a new output field, and a new tool.
- **Changes that are new tools:** a renamed or removed field, a changed meaning, and a renamed tool.
- The server's `version` is the deployed commit. `whoami` states it too.

## 15. Tests

All offline, in CI (`check`, `test-postgres`). Locally only the touched test files and `tsc` of the touched
package.

- **Authorization server:**
  - both metadata documents;
  - registration, valid and invalid (a redirect URI that is not https and not loopback);
  - a metadata-document client, using a local fixture server and a stubbed resolver. Refused, with nothing
    fetched or nothing more fetched:
    - a `client_id` whose host resolves to a loopback, private, link-local or IPv4-mapped address, or is an IP
      literal;
    - a non-443 port;
    - a 3xx answer;
    - a body over 5 KB;
    - an answer slower than 5 s;
    - a document naming another `client_id`;
    - a rebinding resolver whose second answer is private;
  - the token endpoint and registration never fetch, even with a URL `client_id`: they are counted on the stub;
  - authorize without an Authentik identity → refused; with invalid parameters → the error page, never a
    redirect;
  - consent → code → token with PKCE: wrong verifier, reused code (the grant is revoked), wrong redirect URI,
    expired code;
  - refresh rotation, and reuse of an old refresh token (the grant is revoked);
  - consent from another origin → refused;
  - consent with no scope ticked → refused, nothing granted.
- **Access:**
  - create a key (shown once, stored as a hash), permanent and expiring; with no scope → refused;
  - an expired key → 401;
  - revoke → the next call is 401; delete only revoked or expired grants;
  - the purge after the retention period;
  - `last access` written at most once a minute.
- **MCP:**
  - 401 with `resource_metadata`;
  - every method on every path of § 6:
    - `GET` and `DELETE /api/mcp` with a valid token → 405 with `Allow`; without one → 401;
    - `OPTIONS` → the CORS preflight answer;
    - any other method → 405;
  - `tools/list` per scope set against the golden, `whoami` listed and callable for every scope set;
  - the registry test: `whoami` is the only tool with `scope: null`;
  - `insufficient_scope`, using a test-only tool with an unknown scope;
  - a forged `X-Authentik-Username` on `/api/mcp` is ignored;
  - a token for another resource is refused;
  - `MCP_ENABLED=false` → 404.
- **Tools:**
  - each one on the real `home.json` and seed, its answer valid against its output schema, with spot values
    (the number of rooms, a known door's width, the number of placements of a type, the questions of § 10);
  - unknown ids → `not-found`;
  - paging.
- **Privacy and read-only:** the forbidden-key scan of § 12, and row counts unchanged after every tool.
- **Web:**
  - the connect page renders each provider's steps with the page's origin;
  - Copy copies the exact command or entry;
  - the consent page and the AI access tab against stubbed answers.
- **Staging check `mcp`** (`staging-checks.sh`, seconds long):
  - `mcp.sh staging` mints a key of one hour with `NNTIN_BOT_TOKEN`;
  - it runs `initialize`, `tools/list` (against the golden of the commit) and `get_home`;
  - it checks the edge exception: `GET` and `DELETE /api/mcp` answer the api's 405 or 401, never a 302, and
    `OPTIONS` answers the preflight;
  - it revokes the key.

## 16. Agents

- **Skill `my-home-environments` gets `mcp.sh <env> tools|call <tool> [json]|key`.**
  - It signs in at the edge with the site token as `site-curl.sh` does.
  - It calls `POST /api/access/keys` with `{ "name": "mcp.sh", "scopes": ["home:read"], "expiresIn": "1h" }`.
  - It caches the key like the site token (0600) and uses it on `/api/mcp`.
  - No secret is stored anywhere. The keys appear in AI access as "nntin-bot · mcp.sh" and expire on their
    own.
- An agent can also connect the OAuth way in Claude Code, like a person.
- The skill's `SKILL.md` gets a section on both.

## 17. Deployment

| Setting                            | Chart value        | Staging                          | Production                                             |
| ---------------------------------- | ------------------ | -------------------------------- | ------------------------------------------------------ |
| `MCP_ENABLED`                      | `api.mcp.enabled`  | `true`                           | `false` until the owner switches it on by pull request |
| `PUBLIC_ORIGIN` (issuer, resource) | `api.publicOrigin` | `https://home-staging.nntin.xyz` | `https://home.nntin.xyz`                               |

- The edge exception (§ 6) is requested for both hosts at once, by path and for every method. On production it
  is inert while MCP is off.
- The `access` schema is migrated on both environments from the first release (additive). Production's daily
  dump includes it. Staging's dump should include it too: that is an infrastructure follow-up, like `userdata`.
- `docs/deployment.md` gets the schema in its database requirements, and `docs/mcp.md` (new) is the
  documentation of the built feature.
- **Staging is shared:** connections and keys persist across deploys, since the `access` schema is never
  reset.

## 18. Implementation order

One worker, sequential pull requests, each green in CI on its own:

1. **Shared and read model:**
   - `@my-home/shared/access` (scopes);
   - `model/geometry.ts`;
   - the api's `read` folder (`HomeReader`) with its tests;
   - the layers table.
2. **Access and the authorization server:**
   - the `access` schema and store;
   - `routes/oauth.ts` and `routes/access.ts`;
   - the nginx locations;
   - the chart values;
   - the tests of § 15.
3. **The MCP endpoint:** `mcp/` with the nine tools, the golden, the privacy and read-only tests; `docs/mcp.md`.
4. **The edge request** in the infrastructure repository, filed when 2 and 3 are merged.
5. **The stepper** in sakuga-vfx, checked frame by frame.
6. **The web:**
   - `connect-page` (Connect, AI access, consent);
   - the Tools button and badge;
   - the bundle budget.
7. **Agents and the staging check:** `mcp.sh`, the `mcp` staging check, `SKILL.md`.
8. **Production:** `api.mcp.enabled: true`, when the owner says so.

## 19. Later

- **`furniture:write`:**
  - `place_furniture`, `move_furniture`, `remove_furniture` through the placement store;
  - drafts on the environment, exported to the seed by pull request as today.
- **`notes:write`:** notes on rooms, uses and types.
- **`photos:read`:** photo metadata (id, room, tags, date) and photo requests; image bytes stay a separate
  decision.
- **More reading:**
  - `list_outdoor` (outdoor areas, outbuildings, fences) and `get_stairs` under `home:read`;
  - `room_fits` (does a piece of w × d fit, and where);
  - `distance` between two uses;
  - MCP resources (`my-home://rooms/{id}`) and prompts.

## 20. Defaults to confirm

- Everyone in an environment sees, revokes and deletes every grant (§ 9).
- A connection lasts 30 days unless the person chooses otherwise; refresh tokens never extend that.
- "Not working?" points to the repository's issues: my-home has no support address.
- The stepper is a new sakuga-vfx element, in a pull request of its own before the page.
- The server names `my-home` and `my-home-staging`.
