# MCP server

An AI assistant that speaks the Model Context Protocol connects to a my-home environment and answers questions
about the home: its levels, apartments, rooms, walls, windows, doors, furniture, catalogue and notes. It only
reads. The design, with what comes later, is [design/mcp.md](design/mcp.md); this page is what is built.

The server also offers a viewer of the apartment inside the chat, an **MCP App**
([the app](#the-app-a-viewer-in-the-chat) below; its design, with what is still to come, is
[design/mcp-app-viewer.md](design/mcp-app-viewer.md)).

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
- **A redirect address** is `https`, or `http://localhost` or `http://127.0.0.1` with any port; it has no
  fragment, no user name or password, and none of `code`, `state`, `iss`, `error` or `error_description` in its
  query. An `https` address matches only exactly; a loopback one matches when only its port differs. The answer
  goes back to the address as it was given, with its parameters added once (`redirectBack`).
- **A grant's scopes are read, not trusted:** a stored scope this api no longer knows is left out of the
  token's scopes, and the api logs the grant and the scope.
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

## The app: a viewer in the chat

Where `MCP_APP_ENABLED` is on, the server offers an interactive 3D viewer of the apartment by the open **MCP
Apps** extension (`io.modelcontextprotocol/ui`), which ChatGPT, Claude and other clients show inside the
conversation. A client without the extension ignores it and gets the tools' text.

| Tool               | Input                | Answers                                                                                                           |
| ------------------ | -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `show_home`        | `homeId?`, `roomId?` | small: the home, the level and apartment shown, the focused room or none, the apartment's rooms, one sentence     |
| `get_viewer_scene` | `homeId?`            | the scene the viewer draws (`ViewerScene` of `@my-home/shared/viewer`): the level modelled inside, in plan metres |

| `capture_top_down` | `homeId?`, `roomId?`, `labels?`, `width?` | a picture: the drawn plan of the apartment or of one room, and what the picture covers |

Where a render service runs (`RENDER_URL`), `capture_top_down` also takes `style` and three tools more answer
pictures of the 3D model:

| Tool                      | Input                                        | Answers                                                                        |
| ------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------ |
| `capture_top_down`        | as above, and `style?` (`drawing`, `render`) | with `render`, the 3D model from straight above instead of the drawing         |
| `capture_current_view`    | `homeId?`, `camera?`, `roomId?`, `width?`    | one picture from the camera the viewer stated, or of the apartment or one room |
| `capture_multiple_angles` | `homeId?`, `roomId?`, `angles?` (2 to 4)     | one picture per corner, 640 × 480, the walls towards each camera lowered       |
| `capture_selected_object` | `homeId?`, `useId`, `width?`                 | a close-up of one piece: furniture, a fixture, a window or a door              |

- **`show_home` is the one tool that opens the viewer:** its descriptor carries `_meta.ui.resourceUri`,
  `ui://my-home/viewer/v1.html`. `roomId` is an id; an unknown one is `not-found`, a room of a level that is
  not modelled inside is `invalid`.
- **`get_viewer_scene` is for the viewer** (`_meta.ui.visibility: ["app"]`): the host hides it from the model
  and calls it for the view, with the connection's own token. Both tools need `home:read`.
- **The viewer is a resource, and so is the picture view.** The server states the capability `resources`
  and the extension, lists the two resources and answers `resources/read` with the HTML
  (`text/html;profile=mcp-app`) and `_meta.ui: { csp: {}, prefersBorder: true }`: nothing is declared, so a
  host gives a view no network at all. Reading one needs a valid token and no scope. Another address is the
  protocol's "resource not found" (`-32002`); a later `v<n>` of an address answers the current HTML.
- **The person sees a captured picture in the picture view.** A host gives a tool answer's image content to
  the model and shows the person nothing of it (ChatGPT said it could not display the picture). So every
  capture tool names `ui://my-home/picture/v1.html`: the same HTML as the viewer with
  `data-view="pictures"` on its `<html>`, which then loads no scene and draws no 3D view. It draws each
  picture of the tool result on a canvas with its label, and for an error says the tool's sentence. An
  answer of a tool with a view carries its pictures twice: as `image` content, and in the result's `_meta`
  under `my-home/pictures`, which a host hands to the view and hides from the model; the view takes the
  content's and otherwise the metadata's. The server's instructions tell the model that the person sees the
  picture there.
- **The HTML is one self-contained file** built from the web app's code (`apps/web/src/mcp-app`, the web
  package's script `build:mcp-app`). The api image's build has a stage that builds it and copies it beside the api's
  `dist`, as `mcp-app/viewer.html`; the api reads it once at start. A checkout reads
  `apps/web/mcp-app/dist/viewer.html` when it was built. Without the file the app is not offered, and the api
  says so in its log.
- **`capture_top_down` answers an image** of the **model**, never a photo: the plan from straight above,
  drawn by the api from the viewer's scene (walls, windows, doors, the stair, the footprints of what stands
  or hangs on a wall, the room names and areas, a scale bar; no north arrow, nothing outside the apartment).
  The answer's content is a line of text that says what the picture shows, the rectangle of the plan it
  covers and the metres per pixel, then the PNG as MCP `image` content. `structuredContent` says, per image, its label, its size, the metres per pixel and the rectangle of
  the plan it covers, so a position another tool answered can be found in it, and holds no image data. `width` is the long side (512, 768 or 1024); an image is 300 kB
  at most and nothing but pixels (no metadata). It needs no viewer and no browser. Nothing is stored.
- **The 3D pictures are renders of the model, never photos,** made by the render service (`apps/render`): a
  headless Chromium with software rendering that runs the same `viewer.html`, with the host page playing the
  host, and asks the view for its capture (`my-home/capture`). The api sends the viewer and the host page of
  its own commit with the scene and the shots, so the picture is of the commit that answers. An answer's
  content is, for each picture in turn, a line of text that says what it shows and the camera it was taken from ("The Kitchen, angle 1
  of 4: camera at …") and then the JPEG as MCP `image` content, so a model gets each picture with its name; nothing else is
  in the content. `structuredContent` says, per image, its label, its size and the camera it was taken from
  (rounded to 0.01 m), and holds no image data. `camera` is the one the viewer stated in the model's context; one far from the
  apartment or with a fov outside 5° to 90° is `invalid`. `useId` is a use id of the apartment the viewer
  shows; another is `invalid`. A picture over 300 kB is encoded again at a lower quality. Nothing is stored.
- **The render service reaches nothing and is reached by the api only:** no route at the edge, no credential,
  no database, and a network policy that lets in the api's pods and lets nothing out. Its page is offline. One
  capture runs at a time, three wait, a fourth is refused. It keeps the browser, and the page while the
  viewer and the scene are the same, for thirty minutes without a call, so a second picture does not draw
  the first frame again; then it closes both. A view that reports a problem, logs an error or asks for the
  network gives no picture.
- **Opening the view is the slow part, and it has a time of its own.** With software rendering the first
  frame takes 7 to 23 seconds, depending on the machine. The view may take 90 seconds to open and goes on
  opening when a call stops waiting for it; a call waits 50 seconds for it, and each picture then has 20
  seconds. A call that stops waiting answers `unavailable` with "The 3D view is still starting: try again in
  half a minute", and that next call finds the view open. So that the first picture seldom waits at all, the
  api warms the render service whenever a viewer loads its scene (`get_viewer_scene`): the person who asks
  for a picture of what they see has the view open already. The api waits 60 seconds for the render service
  and writes why a picture failed into its log.
- **Limits per grant:** `capture_top_down` as a drawing 30 calls a minute; the 3D pictures together (the
  three tools and the plan's `render` style) 6 a minute and 60 an hour. Counted in the api's memory. Over it,
  the answer is an error with the code `limited`, a sentence and `retryAfterSeconds`. A picture too large to
  answer, a full queue and a render service that fails or does not answer are `unavailable`. Both codes are
  additions to `not-found` and `invalid`.
- **Off,** the tool list, the capabilities and the instructions are those without the app, and `resources/*`
  are unknown methods. **Without the viewer's file,** `capture_top_down` is offered alone, as a drawing.
  **Without `RENDER_URL`,** the three 3D tools and the plan's `style` are not offered.
- **A client's hints are not read.** A tool call's `_meta` (a user agent, a locale, a coarse location of the
  user) is not used, logged or stored; a test sends such a call and looks for it.
- **The view tells the model what it shows** (`ui/update-model-context`): one line and the same as structure,
  with the focused room, the selected piece (its name and use id) and the camera (`position`, `target`, `fov`,
  in the plan's metres rounded to 0.01). Once a second at most, and only when it changed. A press on a piece
  selects it; a press on a floor selects the room. It sends no message by itself.
- **The view can capture itself** for a host that asks with `my-home/capture`: a JPEG of the model at the
  asked size, from the camera shown or a given one. It is for the host page, not for an AI client.
- **The floors are textured, everything else is a tint.** The colour maps of the apartment's three floor
  finishes, the web app's committed texture files at 512 px, are inside the HTML and decoded there: no
  request. More does not fit the viewer's size budget (`docs/design/mcp-app-viewer.md` § 9).
- **The view holds no token and loads nothing.** Its data comes over the host's bridge. What it never gets:
  the site, the other levels, the north bearing, a photo, a texture made from one, a username
  ([design/mcp-app-viewer.md](design/mcp-app-viewer.md) § 12).

## Connect AI, in the app

The Tools panel has **Connect AI** (`apps/web/src/overlay/ConnectAi.tsx`). It reads `GET /api/access/status`: its
badge is the number of the caller's active connections, grey when none was used for over 10 minutes. Where MCP is
off the status answers `enabled: false` (an answer, not an error: nothing shows in the console) and the
button is not there.

It opens a `sakuga-panel` over the viewer, in a modal `<dialog>` (`apps/web/src/panels/ConnectAiPanel.tsx`): the
scene, the camera and the selection stay as they are, the address does not change, and the viewer's shortcuts
wait while it is open. Its ✕ and Escape close it and give the focus back to Tools. Its content is
`ConnectContent` of the lazy chunk `ConnectPage` (`apps/web/src/connect-page`), loaded when the panel opens. The
same content is the page `/connect`, for a direct link:

- **Connect**: "Which provider would you like to connect?", five cards (Claude, ChatGPT, Gemini, Microsoft 365
  Copilot, other providers), each with an icon of its own drawn in the Sakuga style, then numbered steps with the stepper, Back, Next and Done. Claude and Gemini have two
  routes each. Every address, command and entry is built from the page's own origin; the server is named
  `my-home` on production and `my-home-staging` on staging, so both can be connected side by side. The last step
  shows a sample conversation and where to say that it does not work.
- **The viewer in the chat**: where the environment offers the MCP App (`GET /api/access/status` answers
  `viewer: true`), the last step of Claude's Connector route and of ChatGPT, and the notes for Microsoft 365
  Copilot and other providers, say that the program can show the apartment in 3D ("Show me the kitchen"), and
  that a connection made before the viewer existed gets it by refreshing the server in the program. Claude
  Code (a terminal) and Gemini (not known to have MCP Apps) get no such line. Where the app is off, nothing
  of it is shown.
- **AI access**: the live grants of the environment in a table (kind, name, who granted, scopes, created,
  expires, last access and tool, state) with **Revoke** (asks first); the revoked and expired ones below, folded
  away under "Show N revoked", each with **Delete**, and **Delete all revoked** (asks first, then deletes each
  of them); and **Create access key** (name, scopes, expiry); the key is shown once.
- **The Connect AI dialog** keeps one height on every tab and step, so its buttons stay where they are; what
  does not fit scrolls inside it.
- **`/connect/allow?request=<id>`**, the consent page of the authorization flow: the program's name ("Stated by
  the program, not verified"), where it returns to, a warning when that host is not a known one, the scopes as
  checkboxes, the lifetime, **Deny** and **Allow**. A rejected request (`?error=<reason>`) shows its reason and
  "Nothing was granted."
  The page is never shown inside another site's frame: nginx answers `/connect` with
  `frame-ancestors 'none'`. A scope that writes starts unticked, whatever the program asked for.

The labels of the providers' own screens are the design's, read from another guide; the clients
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
then refused. Where the app is on, the tool list is both goldens, and `resources/read`, `show_home` and
`get_viewer_scene` answer; the `staging-checks` job sets `MCP_APP: required`, so an environment that lost the
app (the setting, or the viewer in the api image) fails the check. With `MCP_RENDER: required`, which the
job sets too, a list without the 3D pictures fails.

The staging check `mcp-app` is `mcp-app-smoke.sh staging`: the viewer itself in headless Chromium, in a frame
that plays an AI client's host (`apps/web/src/mcp-app/host/host.js`, the host page: a sandboxed frame on an
origin of its own, the policy of a resource that declares nothing). It reads the HTML with `resources/read`,
gives the view the input and result of a real `show_home` for the kitchen and passes the view's tool calls to
the environment. It passes when the picture settles on the kitchen, a room button moves it and tells the
model, and the frame made no request, at a desktop's and a phone's size. Its captures part calls
`capture_top_down`: the image decodes at the stated size, is under its cap and within its time, its pixels
vary, the same call draws the same bytes, and the labels are written in (the api image has a font). Where
the 3D pictures are offered it calls each of them: JPEGs of the stated size that are not empty and differ,
four angles in one answer, a close-up, the model from above, and it prints how long each took (it fails over the
service's own limits: the first within 60 s, one more within 20 s, four angles within 60 s).
`mcp-app-host.sh <env> [--room Kitchen]` writes the same host page as one HTML file for a person to open in a
browser: no AI client, no key in the page. The key is revoked also when a step fails or the check ends early. No skill script deletes
anything on an environment: the revoked row stays in AI access until the api purges it
(`USERDATA_TRASH_RETENTION_DAYS`).

**The edge exception is live on both hosts, and the `staging-checks` job sets `MCP_EDGE: required`**
(`.github/workflows/environment-checks.yml`): a login on `/api/mcp` fails the check, so losing the exception is caught. Run by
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
`apps/api/test/__golden__/mcp-tools.json`, refreshed by `pnpm goldens:update`. The app's two tools, with their
`_meta`, and `capture_top_down` are `mcp-app-tools.json` beside it, and `resources/list` is
`mcp-resources.json`: an environment with the app off lists the first golden alone. With a render service,
`capture_top_down` with its `style` and the three 3D tools are `mcp-render-tools.json`, in place of the
second golden's `capture_top_down`. The plan's shapes for the
real home are the golden `plan-drawing.json` (JSON, not an image: no image is committed). A contract change shows in a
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
| `apps/api/src/mcp/viewer.ts`    | the viewer's resource: its address, its type, where its file is         |
| `apps/web/src/mcp-app`          | the viewer itself, a page and a build of its own                        |
| `apps/web/src/connect-page`     | the Connect tab, the AI access tab, the consent page (lazy)             |
| `packages/sakuga-vfx/stepper`   | the stepper of the guided setup                                         |

A tool is a declaration and one call (`defineTool`): its name, title, description, scope, input, output and
`run`. To add one, add its file, list it in `apps/api/src/mcp/tools/index.ts`, and refresh the golden.

## Settings

| Setting            | Staging                          | Production               |
| ------------------ | -------------------------------- | ------------------------ |
| `MCP_ENABLED`      | `true`                           | `true`                   |
| `MCP_APP_ENABLED`  | `true`                           | `false`                  |
| `PUBLIC_ORIGIN`    | `https://home-staging.nntin.xyz` | `https://home.nntin.xyz` |
| `ENVIRONMENT_NAME` | `staging`                        | `production`             |

They come from the chart's values (`api.mcp.enabled`, `api.mcp.app.enabled`, `api.publicOrigin`), keyed by the
environment the deploy job stamps into the chart ([deployment.md](deployment.md#how-a-deploy-happens)). The
app and the render service are on in both. Outside production the api's own
default is on, and `MCP_APP_ENABLED` is ignored while `MCP_ENABLED` is off.

## Trying it

With a stack on `localhost:8080` (`docker compose up`), where there is no edge and so no login:

```sh
key=$(curl -fsS -X POST localhost:8080/api/access/keys -H 'content-type: application/json' \
  -d '{"name":"try","scopes":["home:read"],"expiresIn":"1h"}' | jq -r .key)
curl -fsS localhost:8080/api/mcp -H "authorization: Bearer $key" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_home","arguments":{}}}' \
  | jq .result.structuredContent
```
