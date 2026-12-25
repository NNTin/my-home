# MCP App, the home viewer inside the chat: design

An interactive 3D viewer of the apartment that an AI client shows inside the conversation, delivered by the
MCP server as an **MCP App**. "Show me the kitchen" opens the viewer focused on the kitchen. This is the
design; it is built in the order of § 16, and [../mcp.md](../mcp.md) says how far. Everything marked
**default** is a proposal the implementation may refine, and § 19 lists the defaults the owner should confirm.
The external documentation was read on 2026-12-02 (§ 20).

## 1. Goal and the answers in short

The MCP server (`/api/mcp`, read-only, scope `home:read`, [../mcp.md](../mcp.md)) gains one app:

- It shows what the web app shows in **Views → Cutaway** with **Apartment focus** on: the apartment framed, the
  walls towards the camera lowered ([../views.md](../views.md#apartment-focus)).
- It has the web app's **Focus room** action. When the person asks about a room, the assistant calls a tool
  with that room, and the viewer focuses it. The person can also press a room in the viewer.
- It gives the assistant **pictures of the model** on request: the current view, a plan from above, several
  angles, and a close-up of one piece (§ 13).
- It only reads, like the rest of the MCP server.

The open questions, each with the recommended default and where it is argued:

| Question                                   | Default                                                                                                                                                                                                                                                                       | §     |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Which standard?                            | The open **MCP Apps** extension (`io.modelcontextprotocol/ui`), which ChatGPT implements. OpenAI's own `window.openai` only for extras, feature-detected.                                                                                                                     | 3     |
| How is the viewer built and served?        | **One self-contained HTML file**, built from the web app's code and returned by the MCP server as the resource `ui://my-home/viewer/v1.html`. No new public path, no edge change.                                                                                             | 4     |
| One tool, or a resource several tools use? | **One render tool, `show_home`**, with an optional `roomId`. The data tools stay without UI. One more tool, `get_viewer_scene`, is callable by the viewer only.                                                                                                               | 5     |
| How does a tool answer drive the viewer?   | The host passes the tool's arguments and answer to the viewer. `roomId` is the focus. The viewer tells the model which room it shows.                                                                                                                                         | 5     |
| How does the iframe authenticate?          | **It does not.** It holds no token and calls nothing by itself. Its data comes over the host's bridge, which calls our tools with the connection's own token.                                                                                                                 | 7     |
| Content Security Policy and origins        | The strictest: **no** connect, resource or frame domain declared. The viewer runs on the host's sandbox origin and makes no network request.                                                                                                                                  | 8     |
| Which viewer code is reused?               | The builder, the catalogue's piece modules, the finishes, the light rig, the scene's meshes, the cutaway's camera and the Apartment focus cut. Not `Viewer.tsx`, the HUD, the editor, photos or walking.                                                                      | 9     |
| How large is the bundle?                   | 449.3 kB gzipped (1,565.8 kB as text), measured: the libraries are nearly all of it. The budget is that plus 10 %.                                                                                                                                                            | 10    |
| What data may the viewer load?             | One strict answer: the apartment's level, its furniture and the effective opening parameters, in plan metres. Never the site, the north bearing, a photo, a texture made from a photo, or a username.                                                                         | 6, 12 |
| Mobile ChatGPT                             | The same HTML. Inline card with the room buttons, **Expand** to fullscreen for turning the view, the phone's rendering limits. A real phone is an owner check.                                                                                                                | 11    |
| Pictures for the assistant                 | Four capture tools return images of the model, never photos. The plan is drawn by the api; the three 3D pictures are rendered by a small render service that runs the same viewer. The current view and the selected piece reach the server as arguments the model passes on. | 13    |
| Tests and a staging check                  | Offline tests for the answer, the contract, the bridge and the bundle. A browser staging check `mcp-app` plays the host against staging and fails on any browser error.                                                                                                       | 15    |

Out of scope for the first version:

- any write (moving furniture from the chat);
- photos, the site (terrain, outdoor areas, outbuildings, fences), the other levels;
- the other named views (section, eye level), walking, measuring, Render and Save image;
- an entry in a provider's public directory.

## 2. What exists

**The MCP server** ([../mcp.md](../mcp.md), [mcp.md](mcp.md)):

- `POST /api/mcp`, Streamable HTTP, stateless: a server is built per request from the registry
  (`apps/api/src/mcp/registry.ts`), for the token's scopes. It declares the capability `tools` only.
- Nine tools, each a `defineTool` declaration with a strict zod output schema. An answer is `structuredContent`
  and the same JSON as text. The tool list is a golden file.
- my-home is its own OAuth authorization server. Only the paths of [mcp.md](mcp.md) § 6 skip the edge's
  forward authentication. Everything else on both hosts, the built assets included, is behind the login.
- The library is `@modelcontextprotocol/sdk` 1.x, its low-level `Server`.

**The viewer** (`apps/web`):

- `Viewer.tsx` (1,567 lines) owns everything a visit can do: the HUD, the editor, photos, walking, saving, the
  address. It is not a component to embed.
- The picture comes from layers below it ([../architecture.md](../architecture.md)): `builder` turns the home
  model into a draw list (`buildHome`), `catalog` holds the piece modules, `finishes` the materials, `lighting`
  the rig, and `scene` composes the canvas (`Scene.tsx`, `ShellMeshes.tsx`, `FurnitureLayer.tsx`, `Frame.tsx`).
- **The cutaway** is `cutawayView`, `viewVisibility`, `viewFrame` and `viewRig` in `apps/web/src/views/named.ts`.
  **Apartment focus** is `apartmentFocus` in `apps/web/src/views/focus.ts`: it builds the walls again with
  lowered tops, clips the openings to the cut and says which furniture is shown.
- **Focus room** is a button in the room chip of `apps/web/src/overlay/FurniturePanel.tsx`. Its action is ten
  lines inside `Viewer.tsx`: `focusVisibility` and `frameFor` (`apps/web/src/placements/focus.ts`) with
  `roomFocus` (`apps/web/src/placements/rooms.ts`).
- The view renders **on demand** and marks its canvas `data-frame="moving|settled"`
  ([../mobile.md](../mobile.md#battery-and-heat)). A phone caps the pixel ratio at 1.5, uses a 1024 px shadow
  map and a pool of 6 lamp lights.
- The web build's sizes, from the `check` job on `main` at `0365294`:

  | Part                                        | Raw        | Gzipped  |
  | ------------------------------------------- | ---------- | -------- |
  | main chunk (the whole viewer and its HUD)   | 1,692.6 kB | 483.1 kB |
  | `render-views` (the named views, lazy)      | 21.6 kB    | 8.9 kB   |
  | `render-beautiful` (the beautiful tier)     | 210.7 kB   | 108.1 kB |
  | `sakuga-hud` (the HUD's elements, a script) | 113.7 kB   | 31.2 kB  |
  | first load in all                           |            | 545.9 kB |
  | the 57 texture files (WebP), not in a chunk | 5,656 kB   | as sent  |

**The data:** `home.json` is 212.6 kB (16.7 kB gzipped) and the seed 30.3 kB (3.3 kB gzipped): 3 levels, 10
rooms (8 of them in the souterrain apartment, the only level modelled inside), 30 walls, 27 openings, 85
placements and 11 opening overrides.

## 3. How MCP Apps work today

### 3.1 The standard

**MCP Apps** is an official extension of the Model Context Protocol, identifier `io.modelcontextprotocol/ui`,
stable since 2026-01-26. It grew out of MCP-UI and OpenAI's Apps SDK.

- **A UI is a resource.** The server declares a resource with a `ui://` address and the type
  `text/html;profile=mcp-app`. Its content, read with `resources/read`, is one HTML document.
- **A tool points at it:** `_meta.ui.resourceUri` on the tool's descriptor. A host that knows the extension
  renders the tool's result in that UI; another host ignores `_meta` and shows the text.
- **The host renders the HTML in a sandboxed iframe** on an origin of its own, behind a Content Security
  Policy built from the resource's `_meta.ui.csp`. With nothing declared the policy is
  `default-src 'none'`, inline scripts and styles, `data:` images, and `connect-src 'none'`: the UI can reach
  no server at all.
- **The iframe and the host talk JSON-RPC over `postMessage`.** The view sends `ui/initialize` and gets the
  host's context (theme, display mode, container size, platform, touch, safe area). The host then sends
  `ui/notifications/tool-input` (the tool's arguments) and `ui/notifications/tool-result` (its answer, with
  `structuredContent` and `_meta`).
- **The view can call the server's tools through the host** (`tools/call`). The host makes the call on its
  own MCP connection, with its own token. A tool with `_meta.ui.visibility: ["app"]` is hidden from the model
  and callable by the view only.
- **The view can speak to the conversation:** `ui/update-model-context` (what the model should know from now
  on, each update replacing the last), `ui/message` (a follow-up message), `ui/open-link`,
  `ui/request-display-mode` (`inline`, `fullscreen`, `pip`) and `ui/notifications/size-changed`.
- **The host tells the view to stop** with `ui/resource-teardown`.
- A server should keep every UI tool useful as text, and a host may fetch and cache the HTML before any call.

### 3.2 ChatGPT

OpenAI's documentation says ChatGPT implements the MCP Apps standard and recommends it for new UI:
`_meta.ui.resourceUri`, the `ui/*` bridge, and tools that stay useful without UI. The older Apps SDK names stay
as aliases (`_meta["openai/outputTemplate"]`, `window.openai.toolInput`, `toolOutput`, `callTool`). What is
specific to ChatGPT:

- **The origin.** The HTML runs on `https://mcp-endpoint-<hash>.web-sandbox.oaiusercontent.com`. The hash is
  made from the exact MCP server address, so staging and production get different origins. Browser storage
  there is not durable.
- **Who reads what.** `structuredContent` and `content` go to the model **and** the view; ChatGPT's model
  reads `structuredContent` verbatim. A result's `_meta` goes to the view only.
- **Presentation.** Inline card (no nested scrolling, its height up to the phone's display area), fullscreen
  with ChatGPT's composer over it, and picture-in-picture, which a phone may show as fullscreen.
  `_meta["openai/ui"].availableDisplayModes` on the resource lets ChatGPT pick the mode before the UI loads.
- **Do not attach the UI to every tool.** ChatGPT then renders the iframe again too often. OpenAI's pattern:
  data tools without UI, and a render tool that alone carries `_meta.ui.resourceUri`.
- **The resource address is a cache key.** A breaking change of the HTML gets a new address. ChatGPT reads a
  custom server's tools and metadata when the server is added and when the person refreshes it.
- **Extras only on ChatGPT** (`window.openai`): `widgetState` and `setWidgetState` (the UI's state kept between
  renders), `requestModal`, `setOpenInAppUrl`, files and checkout.
- **What the client sends.** A tool call carries `_meta` hints from ChatGPT: a locale, a user agent, an
  anonymous user and conversation id, and a **coarse location of the user**. § 12 says what the api does with
  them: nothing.
- Nested frames are blocked by default. A plugin's UI may embed pages of its own domain
  (`_meta.ui.csp.frameDomains`), with a justification at review.
- A custom MCP server is added as today (**Add custom MCP server**, [mcp.md](mcp.md) § 11.2). Account and
  workspace policies decide who may. Review, the directory and its rules apply only to published plugins.

### 3.3 Other clients

The official extension support matrix (community-maintained), for the providers of the Connect AI page:

| Provider              | MCP Apps                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| ChatGPT               | yes                                                                                                                          |
| Claude                | web and desktop yes; Claude Code no (a terminal)                                                                             |
| Gemini                | not listed                                                                                                                   |
| Microsoft 365 Copilot | yes (organisations only, as for the server itself)                                                                           |
| Other programs        | VS Code GitHub Copilot, Cursor, Goose, Postman, MCPJam, Archestra.AI, Kiro Crew, Glean and mcp-use yes; MCP Inspector partly |

So one implementation of the standard serves ChatGPT, Claude and most other clients. A client without the
extension keeps working: `show_home` answers its text.

### 3.4 What follows for my-home

- **Build to the standard, add nothing of OpenAI's until a trial on staging shows a need.** § 17 lists the
  extras that are likely.
- **The view-side library.** `@modelcontextprotocol/ext-apps` 2.0.4 offers the class `App`. Its build with
  dependencies is 541.8 kB (128.8 kB gzipped); the one without is 33.9 kB (9.6 kB gzipped) but needs the SDK's
  2.x packages, and the api is on `@modelcontextprotocol/sdk` 1.x. **The view's bridge is our own file**
  (`apps/web/src/mcp-app/bridge.ts`, about 200 lines for the messages we use). Its message shapes are zod
  schemas of `@my-home/shared/viewer` (`host.ts`): the web app takes its schemas from the shared package, and
  the staging check's host page can read the same ones. A test runs the bridge against the package's
  `app-bridge` (the official host side, a development dependency with the SDK's 2.x `client` and `core`): the
  handshake, input and result, a tool call, the model's context, the display mode, the size and the teardown.
  So the bridge is proven against the official host and not only against our reading of the specification.
- **The server side needs no new library:** two keys in `_meta` and two resource methods (§ 14).

## 4. Architecture

How the viewer's HTML reaches the iframe:

| Option                                                                                  | For                                                                                                                                        | Against                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. One self-contained HTML** (script and style inline), read through `resources/read` | No public path, no edge change, no CORS. The strictest CSP: nothing declared. One artefact per build. Works in every host of the standard. | A large resource (about 1 to 1.5 MB as text) passes through the host. No lazy chunks. No texture files unless inlined.                                                                                                 |
| **B. A small HTML that loads scripts from our origin** (`resourceDomains`)              | A small resource; chunks and textures are cached by the CDN.                                                                               | The assets are behind the login today: a new public path and an edge change. Module scripts across origins need CORS for a sandbox origin that differs per host. A cached HTML can name assets a later deploy removed. |
| **C. A small HTML that frames our own page** (`frameDomains`)                           | The whole web viewer, unchanged.                                                                                                           | The page is behind Authentik, whose login does not work in a third-party frame. `frameDomains` is the part of the CSP hosts restrict most. It would put the full app, with its writes, into the chat.                  |

**Default: A.** The repository is public, so the viewer's code is no secret, but its delivery should not open
the edge further. B is the fallback if a host refuses a resource of that size (§ 17). C is rejected.

```mermaid
flowchart LR
  U[Person] -->|"show me the kitchen"| H["AI client<br/>ChatGPT, Claude, other"]
  H -->|"POST /api/mcp<br/>Bearer token"| A[api]
  A --> T["mcp: show_home,<br/>get_viewer_scene"]
  A --> R["mcp: resources<br/>ui://my-home/viewer/v1.html"]
  T --> Q["read: HomeReader"]
  Q --> D[("database")]
  W["web build:<br/>viewer.html"] -.->|"copied into the api image"| R
  H -->|"HTML, tool input,<br/>tool result"| V["Sandboxed iframe:<br/>the viewer"]
  V -->|"tools/call get_viewer_scene<br/>through the host"| H
  A --> C["mcp: capture tools"]
  C -.->|"scene and cameras,<br/>inside the cluster"| N["render service:<br/>the same viewer, headless"]
```

- **The HTML holds no data of the home.** It is the same for every caller and every home, so a host may cache
  it and anyone may inspect it.
- **The api serves it.** The web build writes `viewer.html`; the api image's build copies it in, and the api
  reads it once at start (§ 14).
- **The edge, nginx and the web image's routes do not change.**

## 5. The tools, and how an answer drives the viewer

| Option                                                                             | For                                                                                | Against                                                                                                                                     |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **One render tool, `show_home`, with an optional room**                            | The pattern both documentations recommend. The model decides when a picture helps. | "Show me the kitchen" may take two calls the first time: one to find the room's id.                                                         |
| The UI resource on the data tools too (`get_room`, `list_rooms`, `list_furniture`) | Every answer about a room comes with a picture.                                    | A viewer for "how wide is the door?". ChatGPT renders the iframe again per call; each one is a WebGL context. Nine contract entries change. |
| Two render tools (`show_home`, `show_room`)                                        | Each simpler to describe.                                                          | Two tools that do one thing; the model has to choose.                                                                                       |

**Default: one render tool, and one tool for the viewer only.**

| Tool               | Scope       | Seen by                                 | Input                | Answer                                                                                                                                   |
| ------------------ | ----------- | --------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `show_home`        | `home:read` | the model and the viewer                | `homeId?`, `roomId?` | small: the home, the level and apartment shown, the focused room or none, the apartment's rooms (id, name, floor area), and one sentence |
| `get_viewer_scene` | `home:read` | the viewer only (`visibility: ["app"]`) | `homeId?`            | the scene of § 6                                                                                                                         |

- `show_home` carries `_meta.ui.resourceUri: "ui://my-home/viewer/v1.html"`. Its description: "Shows the
  apartment in an interactive 3D viewer, optionally focused on one room. Use list_rooms or search to find a
  room's id." Its answer lists the rooms with their ids, so "and now the bedroom" needs no second lookup.
- `roomId` is an id, like every reference in the contract. A name instead of an id is **not** accepted
  (default): names are not unique across levels, and every other tool takes ids. If the trial shows the first
  request is slow because of the lookup, the answer to try is a line in the server's `instructions`, then an
  optional `query`.
- A room on a level that is not modelled inside answers `invalid` ("that room is not modelled inside"); an
  unknown room answers `not-found`. Without `roomId` the whole apartment is framed.
- The server's `instructions` gain one sentence: `show_home` shows the apartment in 3D.
- `get_viewer_scene` is listed by the api for every token with `home:read`; the **host** hides it from the
  model. A host that ignores `visibility` shows the model one more read-only tool of the same scope: harmless,
  and its description says it is for the viewer.

Four more tools, the capture tools, return images; they are in § 13.

"Show me the kitchen":

```mermaid
sequenceDiagram
  participant P as Person
  participant H as AI client and model
  participant V as Viewer in the iframe
  participant S as my-home api
  P->>H: Show me the kitchen
  H->>S: tools/call search or list_rooms
  S-->>H: the kitchen's id
  par
    H->>S: tools/call show_home with the room id
  and
    H->>S: resources/read of the viewer, unless cached
    S-->>H: the HTML
    H->>V: render in a sandboxed iframe
    V->>H: ui/initialize
    H-->>V: theme, display mode, size, platform
    H->>V: tool-input with the room id
    V->>H: tools/call get_viewer_scene
    H->>S: tools/call get_viewer_scene
    S-->>H: the scene
    H-->>V: the scene
  end
  S-->>H: the small answer
  H->>V: tool-result
  V->>V: build, frame the kitchen, draw
  V->>H: ui/update-model-context, the viewer shows the Kitchen
  H-->>P: one sentence, next to the viewer
```

Rules of the view:

- **The focus comes from `tool-input`.** It arrives before the result, so the view can ask for the scene and
  frame the room while the model still waits. `tool-result` confirms it; an error result shows its sentence
  instead of a picture.
- **A second `show_home` works whichever way the host renders it.** If the host sends the new input to the
  mounted view, the view moves its camera. If the host mounts a new view, that one starts focused. Which of
  the two ChatGPT does is an item of § 17; nothing depends on it.
- **A view does not hold a WebGL context it does not need.** A browser gives a page only a limited number of
  them, a phone fewer than a desktop, and takes the oldest away when there are too many; a conversation can
  hold many views. A view draws on demand, releases its context on `ui/resource-teardown`, and on a lost
  context (`webglcontextlost`) shows "Tap to show the view again" over its last state instead of an error.
- **Pressing a room in the viewer tells the model:** `ui/update-model-context` with one line, for example
  "The viewer shows the Kitchen (souterrain-kitchen)". "What is in this room?" then needs no id from the
  person. It sends no message by itself: the person talks, not the viewer.
- **The same update carries the viewer's state** for the capture tools: the selected piece and the camera
  (§ 13.3).
- **`structuredContent` stays small.** ChatGPT's model reads it verbatim, so the geometry never goes there.

## 6. The scene the viewer loads

`get_viewer_scene` answers one strict object, `ViewerScene`, defined in a new entry `@my-home/shared/viewer`
(not in the index: only the app and the api read it).

| Field              | Holds                                                                                                                                                                                                                            |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract`         | `1`. A view that reads a number it does not know says "This viewer is out of date: ask for the home again" and draws nothing.                                                                                                    |
| `home`             | The home **reduced to the level that is modelled inside**: that level, its apartment, rooms, walls, openings, ceilings and stairs, and the building's outline and facade finish. Plain numbers: no `source`, `photos` or `note`. |
| `placements`       | The furniture and fixtures on that level **that stand inside the building's outline**, as the web reads them: type, name, room, position, rotation, mounting, elevation, parameters. No draft state, no history, no author.      |
| `openingOverrides` | The effective parameters of those of the level's windows and doors that have an override. An opening without one is drawn from its type's defaults, as in the web.                                                               |

- **The scene has a schema of its own, not the home model's.** The stored model wraps every number in its
  provenance (`{ value, source, note }`), and its schema requires that wrapper, a terrain and a roof thickness.
  `ViewerHome` holds plain numbers and has no key for what the view must not get: there is no `terrain`,
  `outdoorAreas`, `outbuildings`, `fences`, `roof`, `northBearing` or `source` to leave empty. A finish is its
  id, tint and rotation: the texture of the image store (`textureImageId`, `textureMetres`) is dropped, from the
  finishes and from the parameters of pieces and openings.
- **The view runs the same builder** (`buildHome`, then `apartmentFocus`). `viewerModel`, beside the schema,
  turns a `ViewerHome` back into the home model's type for it: the site's lists empty, and a placeholder
  provenance that nothing reads. A test builds the real home both ways: the level's walls, wall faces,
  skirting, door linings, openings, ceilings, floors, slab and stair, and the Apartment focus cut, are equal
  to those from the whole model. So the picture is the web's by construction.
- **Removed on the server, not hidden in the view:** the terrain, outdoor areas, outbuildings, fences, the
  roof, the other levels with what is on them, `northBearing`, and all provenance. The view has no compass, so
  it needs no north. The functions that reduce (`viewerHome`, `viewerScene`) are pure and live beside the
  schema; they build the answer from named fields, never by copying the stored model.
- **The garden's pieces are on the same level as the apartment** (the patio is level with it), so the level
  alone does not separate them. A placement is kept when its position is inside the building's outline. On
  the real home that keeps 54 of 85 placements, all furniture and fixtures, and none of the catalogue's
  outdoor kind.
- **The stairs of the level stay.** The stair in the stair hall belongs to the apartment, and the web's
  Apartment focus draws it (`apartmentFocus` leaves the scene's stairs as they are). It names the level it
  leads to, which is not in the scene: `stairLevels` holds of that level only what the builder reads for the
  stair (its id and elevation), with no room, wall or opening. A stair that starts on another level is
  removed.
- **Size:** 23.7 kB of JSON for the real home and seed (measured; the first estimate was 50 to 70 kB, with the
  provenance still in it). It passes through the host once per view and never enters the model's context.
- **An old view with a newer home.** Hosts cache the HTML, so a view can be older than the catalogue in the
  api. A placement whose type the view does not know is left out, and the view says "n items are not shown:
  this viewer is older than the home". A change of `ViewerScene` follows the contract's rules
  ([../mcp.md](../mcp.md#the-contract)): fields are added, never renamed; a break is `contract: 2` and a new
  resource address. The view reads the number first, with `ViewerContract`, before it parses the rest.

The alternative, the scene inside `show_home`'s own answer, is rejected: in `structuredContent` the model
would read some 24 kB per call, and in `_meta` every call would carry it again whether or not a view needs it.
It stays the fallback for a host that cannot call tools from the view (§ 17).

## 7. Authentication inside the iframe

| Option                                                                                                  | Verdict                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The MCP token in the iframe**                                                                         | **No.** The host never hands it to the view, by design. Passing it ourselves would put a bearer token into a tool answer, which the model and the transcript see.                                                                                  |
| **A short-lived viewer token**, minted by `show_home` and sent to the view in `_meta`                   | Not in the first version. It needs a new token kind, a new public path with an edge exception, CORS for sandbox origins that differ per host, and `connectDomains`. It becomes interesting only if the view must load something no tool can carry. |
| **Only data that arrives over the bridge** (the tool's input and result, and tool calls the host makes) | **Default.** The iframe has no credential and no network. Every byte it gets passed the registry's scope check on the connection's own token.                                                                                                      |

What follows:

- **Revoking a grant stops the viewer too:** its next tool call fails like any other, and the view says "The
  connection to my-home has ended: connect again".
- **Nothing new to grant.** Both tools need `home:read`, which every connection has. Reading the resource
  needs a valid token and no scope, like `whoami`: the HTML is public code.
- **A connection made before the app existed** sees it once the client reads the tool list again. In ChatGPT
  that is **Refresh** on the custom server. The Connect AI page says so (§ 16).

## 8. Content Security Policy and origins

- **Declared: nothing.** The resource's `_meta.ui.csp` is an empty object and `_meta.ui.permissions` is
  absent. The host then builds its most restrictive policy: no `fetch`, no WebSocket, no script, style, font
  or image from another origin, no nested frame, no camera, microphone, location or clipboard.
- **What the view needs fits in it:** inline script and style (allowed), images as `data:` only, WebGL, no
  WebAssembly, no worker, no `eval`. The build is checked for this (§ 15).
- **The view's origin is the host's sandbox origin.** It is not ours, and nothing of ours trusts it: the api's
  CORS answer for `/api/mcp` stays as it is (any origin, no credentials, a bearer token required), and no
  route of the web app may be framed. `/connect` keeps `frame-ancestors 'none'`.
- **`_meta.ui.domain` is omitted (default).** It asks the host for a stable origin, for CORS allow-lists and
  storage: the view uses neither. Its format differs per host, and a value in one host's format may be refused
  by another. ChatGPT requires it only for a published plugin.
- **`_meta.ui.prefersBorder: true`**, stated because hosts' defaults differ.
- **No storage.** The view reads and writes no cookie, `localStorage` or IndexedDB: the sandbox origin's
  storage is neither durable nor ours. What a view should remember (the focused room) is its own state, and on
  ChatGPT optionally `setWidgetState` (§ 17).
- **Links.** The first version has none. A later "Open in my-home" would use `ui/open-link`, which the host
  shows to the person first.

## 9. The view: what it shows and what it reuses

What it shows:

- The cutaway of the level modelled inside, **Apartment focus on**, in the white studio (`studio-light`), or
  `studio-dark` when the host's theme is dark. No site, no compass letters, no room labels in the picture.
- **A row of room buttons** under the picture: one per room of the apartment and **Whole apartment**. The
  focused one is pressed. A button does what **Focus room** does in the web app.
- **Pressing a room's floor** selects it and shows the web app's room chip (the name, the level, **Focus
  room**), from the same component.
- **Expand** where the host offers fullscreen, and a line of status while the scene loads.
- Turning and zooming with the orbit controls. Nothing can be moved or edited: the view has no editor.

What is reused, and how:

| Part                                                   | From                                                      | How                                                                                                                                                          |
| ------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Home model to draw list, the wall cuts                 | `apps/web/src/builder`                                    | as it is                                                                                                                                                     |
| Piece modules, the catalogue                           | `apps/web/src/catalog`, `@my-home/shared`                 | as it is                                                                                                                                                     |
| Materials                                              | `apps/web/src/finishes`                                   | as it is; without texture files a finish draws its tint (below)                                                                                              |
| Lights                                                 | `apps/web/src/lighting`                                   | as it is, the cutaway's rig                                                                                                                                  |
| The cutaway's camera, what is shown, the backdrop      | `apps/web/src/views/named.ts`, `views/Stage.tsx`          | as it is                                                                                                                                                     |
| Apartment focus                                        | `apps/web/src/views/focus.ts`                             | as it is                                                                                                                                                     |
| Focus room's frame                                     | `apps/web/src/placements/focus.ts`, `placements/rooms.ts` | as it is; what `Viewer.tsx` combined of them is `focusOnRoom` in `placements/rooms.ts`, which both call                                                      |
| The canvas, shell and furniture meshes, the frame loop | `apps/web/src/scene`                                      | **refactored:** `scene/SceneCanvas.tsx` draws (canvas, rig, lamps, shell, furniture, frame control, the camera's framing); `Scene.tsx` adds what a visit has |
| The room chip                                          | `apps/web/src/overlay/RoomChip.tsx`                       | a component of its own, used by the furniture panel and by the view                                                                                          |
| Buttons                                                | `packages/sakuga-vfx`                                     | the elements the view uses, as a classic script inlined in the HTML, with the core once                                                                      |

Not reused: `Viewer.tsx`, the HUD's panels, `editMode`, the edit toolbar, `save`, `photos`, `walk`, `measure`,
`compass`, the api client, render mode and the beautiful tier. Of `editor` only what reads comes along: the function that
resolves a placement's piece and its mount height, which `scene/furnitureViews.ts` draws the furniture from.
The colour tokens of the HUD moved from the web's root stylesheet into `apps/web/src/hud/tokens.css`, which
both import: the view is a page of its own and may not import the root.

- **Why a refactoring and not a second scene.** `Scene.tsx` imports walking, measuring, the compass and the
  furniture toolbar. Using it whole puts them into the view's bundle; writing a second, smaller scene makes two
  pictures that drift apart. One drawing component used by both keeps the picture the same by construction.
  The refactoring changes no pixel: the goldens and the staging check `visual-diff` prove it. `Scene.tsx`
  passes what it adds (labels, the compass, walking, photos, measuring) as children, in the order they had,
  so the order of the scene's objects and of their per-frame work is unchanged too.
- **Where the code lives:** a new folder `apps/web/src/mcp-app`, an entry of its own (`mcp-app.html`), in the
  layer of the lazy pages. It imports `views/named.ts`, `views/focus.ts` and `views/Stage.tsx`, not the lazy
  entry `views/render-views`. `views` is a lazy folder, and only a lazy folder may import its values: so
  `mcp-app/main` is declared a lazy entry ([../architecture.md](../architecture.md#lazy-entries)), which it is
  by nature. The same declaration forbids the main chunk to import the view. Nothing had to move.
- **Its parts:** `bridge.ts` (the messages), `load.ts` (the scene answer to what is drawn), `controller.ts`
  (the view's state, without React), `ViewerApp.tsx` (the picture, the buttons, the chip), `about.ts` (the
  report) and `host/host.js` (the host page, § 15).
- **It cannot be a package of its own:** the apps never import each other, and the view is made of the web
  app's code.

Textures:

| Option                                                                               | Verdict                                                                                                             |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| **Tints only:** the view's build has no texture file                                 | The first version. No bytes, no image. Surfaces are flat colours.                                                   |
| The apartment's colour maps at 512 px, inlined as `data:`                            | **Built after the owner's trial (step 10):** the three floors, because their measured size fits the budget (below). |
| Textures from our origin (`resourceDomains`)                                         | Only with option B of § 4.                                                                                          |
| Textures from the image store (generated from the owner's photos, loaded at runtime) | **Never in the app.** They are made from photos; the MCP server gives out no image.                                 |

How the build gets its textures: two modules of `finishes` are swapped for the view's build
(`mcp-app-plugin.ts`, for `apps/web/src/mcp-app/inlinedTextures.ts`). The list of texture files (`urls.ts`)
becomes the colour maps of the three floor finishes of the apartment (oak laminate, light tile, screed) at
512 px, inlined in the code as `data:` text; a device that would ask for 1024 px gets the same file. The
loaders that fetch (`load.ts`, with the api client they import) become one that decodes those bytes with
`createImageBitmap`: no request, so the policy of a resource that declares nothing holds. A map that is not
inlined is not asked for (`offersTexture`), so nothing is counted as failed and no notice is shown: a wall,
a ceiling and a piece of furniture draw their tint, as every surface does until its files arrive. They are
the committed texture files of the web app (their sources and licences in
`apps/web/src/finishes/ASSETS.md`), not photos and nothing made from one.

Measured for step 10, as text inlined in the HTML and gzipped:

| What is inlined                                                | More, gzipped | The viewer | Fits 493 kB? |
| -------------------------------------------------------------- | ------------- | ---------- | ------------ |
| nothing (tints only)                                           |               | 453.1 kB   | yes          |
| **the colour maps of the apartment's three floor finishes**    | 27.5 kB       | 480.6 kB   | **yes**      |
| those, and the colour maps of the furniture's wood (veneer)    | 48.3 kB       | 501 kB     | no           |
| all 512 px maps of the apartment's finishes (with normal maps) | 55.6 kB       | 509 kB     | no           |
| all 512 px maps of every indoor finish                         | 99.7 kB       | 553 kB     | no           |
| every texture file of the web app                              | 5,656 kB      |            | no           |

The viewer was built for the first two rows; the other sizes are the first row and the measured addition.
The walls' plaster has a normal map only and paint has none, so walls stay tints either way. The budget is
not raised for more: the resource passes through the host with every chat, and through the render service
with every picture.

## 10. Bundle size and performance

- **Measured: 449.3 kB gzipped, 1,565.8 kB as text** (the first build, `tools/check-bundle.mjs`). That is more
  than the 300 to 400 kB expected, and close to the web's main chunk (483.1 kB), because the libraries are
  nearly all of it: three.js, react-dom, react-three-fiber and zod make about nine tenths of the code before
  minification, and three.js's renderer does not shrink when less of the app uses it. The view's own code, the
  catalogue and the builder are the rest. Of the HTML, the Sakuga button with its core is 55 kB as text.
- **The budget is 465 kB gzipped** in `apps/web/bundle-budget.json` (`viewer`): first the measured size plus 10 % (493 kB), raised with the main chunk to 508 kB on 2026-12-11, and lowered on 2026-12-25 when what the view never shows was cut: 506.9 → 448.6 kB (`docs/design/hud.md` §9.5).
- **The build leaves out what the view never shows** (`vite.mcp-app.config.ts`, `mcp-app-plugin.ts`):
  - _three's classes it does not use._ fiber's `Canvas` registers the whole of three as elements, so a bundler
    can drop none of it. The view's build takes that one line out of fiber, and `mcp-app/main.tsx` registers
    the elements the view draws, listed in `mcp-app/elements.ts`. The build fails when the list and the
    elements in the file differ, either way, and when fiber no longer has the line: an element that is not
    registered would throw when it is first drawn. What is made with `new` needs no entry.
  - _The modules of `@my-home/shared` it does not read._ The index exports every schema; the view's build
    declares the package free of side effects and zod's builders pure, so only what is read stays. The
    stored home model's schema, with its checks, is marked pure where it is defined: the view parses
    `ViewerScene`, not the stored model.
  - _The edit toolbar._ `scene/ItemToolbar.tsx` holds it with its `Html` wrapper; `Scene.tsx` passes it to
    the drawing component as a slot, and the view passes none.
- **One file, no lazy chunk.** An `import()` has no address to load from. So the view draws the **fast** tier
  only: no beautiful frame at rest, no Render, no Save image. The frame loop gets the loader of the beautiful
  tier from `Scene.tsx` as a property; the view passes none, so that chunk is not in its file.
- **The main chunk does not grow.** The view is a build of its own (`vite.mcp-app.config.ts`, written to
  `apps/web/mcp-app/dist/viewer.html`, outside the `dist` nginx serves); the import rules fail if the main
  chunk imports it. The refactorings of § 9 move code and add none.
- **Loading.** The host reads the HTML once and may cache it. Then one tool call for the scene, the build of
  one level, and the first frame. Each step is timed by the view and shown in its report (§ 11).
- **At rest nothing is drawn,** as in the web app. A view that is scrolled away or hidden draws nothing.
- **Budgets of the picture:** the web app's own (`apps/web/src/scene/budgets.test.ts`) hold, for a scene that
  is smaller: one level, no site.

## 11. Mobile

- **The same HTML.** The host says what it runs on: `platform` (`web`, `desktop`, `mobile`), touch, the
  container's size, the safe area and the display modes it has.
- **Inline, the picture is not turned by one finger.** An inline card sits in a scrolling conversation; a
  canvas that takes the drag traps the scroll. So in inline mode on a touch device a drag scrolls the
  conversation, and the room buttons move the camera. The view then mounts no orbit controls at all: mounted
  but switched off they still set `touch-action: none` on the picture, and the scroll would stop there. The
  camera's framing looks at its target itself when there are no controls. **Expand** opens fullscreen, where one finger turns and
  two fingers zoom and pan, as in the web app. On a desktop the mouse turns the view inline too.
- **Size.** Inline, the view states its own height: the picture at about 3:2 of its width, at most the host's
  maximum height, and the buttons below, wrapping. No scrolling inside the card. In fullscreen it fills the
  container, with the buttons clear of the host's composer by the safe area.
- **Rendering limits of a phone,** as in the web app: pixel ratio at most 1.5, a 1024 px shadow map, 6 lamp
  lights, no lamp shadow, frames on demand, and the step down when frames are slow.
- **A phone has fewer WebGL contexts** and its browser takes them away sooner: the rules of § 5 (release on
  teardown, "Tap to show the view again").
- **Reduced motion:** the camera jumps to a room instead of travelling.
- **What cannot be checked from here:** whether the iOS and Android apps of ChatGPT and Claude give the iframe
  WebGL, how they size it, and how fast it is. The view has an **About this view** button that shows
  paste-ready markdown: the host's name and version, the platform, the display modes, the container, the
  renderer, and the milliseconds of each loading step and of a frame. The owner pastes it from a real phone
  (§ 17). The numbers are the device's own, never estimated.

## 12. Never exposed

The MCP server's rules ([mcp.md](mcp.md) § 12) hold for the app unchanged. What the app adds:

- **No location.** The scene is in the plan's metres. `northBearing` is removed on the server. The site (the
  terrain, the outdoor areas, the outbuildings, the fences) is not in the scene. No address, coordinate, map
  link, tile id or place name is in the data or in the HTML, and no tool may add one.
- **No photo.** No image bytes, no thumbnail, no link, no photo id (the provenance is removed), and no texture
  from the image store. The HTML holds no image; a later inlined texture comes from the committed
  finish library, which holds no photo.
- **No people.** No username, no history, no author of a placement.
- **The client's hints are not used.** ChatGPT sends `_meta` with a tool call: a user agent, anonymous ids and
  a coarse location of the **user**. The api does not read it, log it or store it. A test sends such a call
  and finds nothing of it in the log and in the grant.
- **The view sends nothing anywhere.** No network (the CSP forbids it), no analytics, no font from a server,
  no storage.
- **What the model gets:** `show_home`'s small answer and the one line about the focused room. The geometry
  goes to the view only.
- **What the provider gets:** the HTML (public code) and the scene pass through the provider's servers on the
  way to the iframe. It is `home:read` data, which the connection was granted; the consent page already says
  "Answers from the home go to the AI provider you use."
- **The capture tools' pictures** follow the same rules; § 13.8 lists them.
- **A picture of the view** is a render of the model, like an exported image
  ([../views.md](../views.md#save-image)): it holds no photo and no location.

Enforced by construction and by tests:

- `ViewerScene` is a strict schema; `viewerHome` builds it from named fields, never by copying the stored
  model.
- The forbidden-key test runs on the scene and on both new tools, with more keys: `photos`, `northBearing`,
  `terrain`, `outdoorAreas`, `outbuildings`, `fences`, `source`, `note`, `textureImageId`. The scene's test
  also fails on the id or name of anything of the site or of another level.
- The built HTML is scanned (`tools/check-bundle.mjs`), and the check fails on:
  - an element that loads (`src`, `href`, a link, an image, a frame), an imported stylesheet, a file in the
    styles that is not inlined;
  - `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, any storage, a worker, `eval`, a dynamic
    `import()`;
  - a third call of `fetch`. Two are in the file and cannot leave it: three.js keeps its `FileLoader` and
    `ImageBitmapLoader`, which the view never constructs. The first build also held the web's api client (it
    came with the texture loaders); it is out since those are swapped (§ 9), and a call of our own would be
    the third;
  - an address of any host but the XML namespaces and the documentation links in the libraries' messages
    (React, react-three-fiber, zod's JSON Schema names).

  The bridge itself only posts messages to its parent window. What forbids a request at run time is the
  host's policy; the scan keeps the view from depending on one.

## 13. The capture tools: pictures of the model for the assistant

Four tools give the assistant an image of the **model**: a render or a drawing made from the home model,
never a photo. They let it see what it otherwise only reads as numbers.

### 13.1 What the standard allows

- **The iframe cannot answer a tool the model calls.** A tool call goes from the host to the server, and the
  server answers. In the stable standard the view can only _push_: `ui/update-model-context` (used "in future
  turns"; the host may hold it until the next message of the person) and `ui/message` (a new message from the
  view, which starts a turn).
- **Whether a pushed image is accepted depends on the host.** The draft of the standard adds a capability for
  it (which kinds of content a host takes in `ui/update-model-context` and `ui/message`); the stable version
  has none. ChatGPT's own way is `window.openai.uploadFile` and `setWidgetState({ imageIds })`: file ids "the
  model should receive on later turns".
- **The draft has what would fit:** "App-Provided Tools", tools the view registers and the model calls,
  answered inside the iframe. It is not in the stable version of 2026-01-26 and not in OpenAI's documentation.

So today a picture reaches the model **in the answer of its own call** only if the server makes it.

### 13.2 Where the render happens

| Option                                                                                | For                                                                                                                      | Against                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. In the iframe, pushed over the bridge**                                          | No server cost, no new part. The pixels are the ones on the screen.                                                      | The image arrives in a later turn, or as an extra message. Only in a host that takes images from a view. Needs a mounted view that still has its WebGL context. Nothing for clients without MCP Apps. |
| **B. In the iframe, relayed through the api** (the view uploads, the tool returns it) | The same turn, in theory.                                                                                                | The api would hold images and make one call wait for another: state in a stateless, read-only server. It depends on how a host routes a call to a mounted view, which is unknown. **Rejected.**       |
| **C. On the server, a headless browser that runs the same viewer HTML**               | The image is in the tool's own answer. Every client, also without MCP Apps. The picture is the viewer's by construction. | A new service: an image of about 1 GB, memory, and seconds of processor time per picture.                                                                                                             |
| **D. On the server, a renderer of our own, without a browser**                        | Cheap to run.                                                                                                            | The builder and the catalogue would have to leave `apps/web` (the apps never import each other), and a second renderer draws a second picture that drifts from the viewer's. Not now.                 |
| **E. On the server, a 2D drawing** (the plan only)                                    | Milliseconds, no browser: `sharp`, which the api already has, turns an SVG into a PNG.                                   | Only the view from above.                                                                                                                                                                             |

**Default: E for `capture_top_down`, C for the three 3D tools.** A comes later, as a button in the viewer
(§ 18). The tools' names, inputs and answers do not say where the picture is made, so a move into the iframe,
once hosts have the draft's app tools, changes nothing for the model.

### 13.3 How the current view and the selected object reach the server

**Through the model, as arguments.** There is no channel from the iframe to the api, and none is added.

- **The view keeps the model informed.** When the picture has settled after a change (at most once a second,
  and only when something changed), it sends one `ui/update-model-context`. It replaces the line of § 5 and
  holds: the focused room, the selected piece (its name and use id), and the camera
  (`position`, `target`, `fov`), in the plan's metres rounded to 0.01.
- **As built:** the update is one line of text and the same as `structuredContent`
  (`ViewerUpdate` of `@my-home/shared/viewer`: `roomId`, `selected`, `camera`), for example "The viewer shows
  the Kitchen (souterrain-kitchen). Selected piece: Kitchen · fridge-freezer (souterrain-fridge-freezer-1).
  Camera: position [16.85, 15.18, -1.15], target [11.19, -1.39, -8.87], fov 20." A press on a piece (furniture,
  a fixture, a window or a door) selects it, shows its name and highlights it; a press on a floor selects the
  room instead. A selection is told at once, with the camera last seen: it does not move the picture, so
  nothing settles again. The camera is told only once the picture has settled where it now stands.
- **The model passes them on:** `camera` to `capture_current_view`, `useId` to `capture_selected_object`.
- **The api stays stateless.** The alternative, the view saving its state on the server, is a write, state per
  grant, and the question which of a conversation's views is "the" view.

What follows:

- **A capture is a new render of the same model from the same camera,** not a copy of the screen's pixels. It
  has no highlight and no hover, and its tier is the server's.
- **The tools work without a viewer:** without `camera` the default view of the apartment or of a room is
  drawn. The answer always says which view it shows.
- If a host does not pass the view's update to the model, the model has no camera and gets the default view.
  That is a question of § 17.
- The api checks what the model passes: a `camera` far from the level, or a `fov` out of range, is `invalid`.

### 13.4 The four tools

All four need `home:read`, are visible to the model, carry no UI resource, and change nothing.

| Tool                      | Made by             | Input                                                                                    | Images                                                                                                                                                                                                                 |
| ------------------------- | ------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `capture_current_view`    | the render service  | `homeId?`, `camera?`, `roomId?`, `width?` (512, 768, 1024; default 768)                  | One, 4:3. The viewer's picture from `camera`: Apartment focus, the studio. Without `camera`: the apartment, or the room of `roomId`.                                                                                   |
| `capture_top_down`        | the api (a drawing) | `homeId?`, `roomId?`, `style?` (`drawing`, `render`), `labels?`, `width?` (default 1024) | One. A true orthographic plan of the level, or of one room: walls, windows, doors, the furniture's footprints, room names and areas, a scale bar. `render` is the 3D model from straight above, by the render service. |
| `capture_multiple_angles` | the render service  | `homeId?`, `roomId?`, `angles?` (2 to 4, default 4)                                      | One per angle, 640 × 480. The apartment or the room from its corners, clockwise seen from above, each with the walls towards that camera lowered.                                                                      |
| `capture_selected_object` | the render service  | `homeId?`, `useId`, `width?` (default 768)                                               | One, 4:3. A close-up of one piece (furniture, a fixture, a window or a door), framed as `?focus=<useId>` frames it in the web app.                                                                                     |

- **The answer:** for each image in turn a line of text that says what it shows and how it was taken (the
  plan's rectangle and metres per pixel, or the camera: a client that gives its model the content alone still
  gets them), then the image as MCP
  `image` content, and no JSON text beside them (a refinement after the owner's trial: with the images first
  and one JSON text last, ChatGPT's model had the details and not the pictures). `structuredContent` holds no
  image data: the level, and per image its index, a label, the type, the size in pixels and how it was taken.
  For a 3D image that is the camera. For the plan it is the metres per pixel and the plan rectangle the
  picture covers, so the assistant can find a position that `list_furniture` gave it in the picture.
- **`useId` is required.** "This one" in the conversation is the piece the viewer's update named; without it
  the tool answers `invalid` and says that `list_furniture` or `search` finds the id. A piece that is not on
  the level modelled inside (a gate, a piece in the garden) is `invalid` too: it is not in the scene.
- **The angles** need the Apartment focus cut for a camera side other than the cutaway's one. `focusWallTops`
  gets the side as an argument; the web app keeps passing its own.
- **No picture has a north arrow, a compass or a sun that follows the compass.** Angles are named by their
  order ("angle 2 of 4"), not by a direction. The studio's lights are fixed to the model.
- **The plan is drawn from the viewer's scene** (§ 6), not from the stored model: what is not in the scene
  cannot be in the picture. Until the render service exists the tool has no `style`; `render` is added with
  it, as a new optional input. A piece under the ceiling (a downlight) is left out of the plan.
- **The plan's default is the drawing:** it is legible, labelled and needs no render service. `render` is for
  "what does it look like from above". Which of the two the default should be is for the owner (§ 19).

### 13.5 The image: format, size, and content against a resource

| How the image travels                                        | Verdict                                                                                                                                        |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Inline, as `image` content** (base64) in the tool's answer | **Default.** Every client understands it, and the model sees it at once. Nothing is stored.                                                    |
| A resource the answer links to (`my-home://captures/<id>`)   | No: the image would have to be kept until it is read, a client has to fetch it, and hosts do not reliably show a linked resource to the model. |
| A link to an image on our host                               | Never: no answer holds a link, and the host is behind the login.                                                                               |

- **Format:** JPEG (quality 85) for the 3D pictures, PNG for the drawing. Both are accepted by every model
  client; WebP is not everywhere.
- **Size:** at most 1024 px on the long side. One image at most 300 kB (a larger one is encoded again at a
  lower quality), one answer at most 1 MB of image bytes. `capture_multiple_angles` has at most 4 images.
- **Nothing but pixels:** no EXIF, no time, no commit, no host name, no watermark.
- Whether ChatGPT takes an answer of that size is a question of § 17; the caps go down if it does not.
- **The person sees a picture in a view, not in the answer's content** (found in the owner's trial). The
  image content reaches the model. ChatGPT shows the person nothing of it: asked to capture the view and show
  it, it answered that it had the picture's details and could not display the picture. A host displays only
  what a UI resource draws. So the capture tools name a UI resource of their own, **the picture view**
  (`ui://my-home/picture/v1.html`): the same one-file viewer, served with a marker on its `<html>`, which
  then starts in a pictures mode: no scene, no 3D view, no tool call. It draws the pictures of the tool
  result it is given, each on a canvas with its label, and says the tool's sentence for an error.
  - This sets aside "no UI on the data tools" (§ 5) for the capture tools only: showing the picture is what
    they are called for. `show_home` stays the one tool that opens the 3D viewer.
  - The pictures travel twice in an answer of a tool with a view: as `image` content, and in the result's
    `_meta` (`my-home/pictures`), which a host hands to the view and hides from the model. The view takes
    the content's pictures and the metadata's otherwise. OpenAI's documentation names `_meta` as the part a
    view gets and says nothing of image content, and no test here can ask ChatGPT; a few tens of kilobytes
    more per answer buy that certainty.
  - The server's instructions tell the model that the person sees the picture in that view.

### 13.6 The render service

A third deployment, **`render`**, with an image of its own. Not inside the api's pod: a browser's memory and
its crashes stay away from the api.

- **What it does:** the api sends it the viewer, the scene of § 6 and a list of cameras. It starts Chromium
  with software rendering, loads that `viewer.html` under the same policy as in a chat (no network), plays the
  host with the host page (§ 15), and asks the view for its capture: a fixed size in pixels, the fast tier, no
  markers, the studio. It returns the images.
- **It keeps the browser for a while** (a refinement of the implementation; the first plan was to close it
  after every call). With software rendering the first frame of a page is the costly part: the shaders are
  compiled and the scene is built. So the service keeps the browser, and the page as long as the next call
  brings the same viewer and the same scene, and a further picture only moves the camera. Another viewer
  or scene gets a new page in a new browser context. After thirty minutes without a call it closes the
  browser: at rest it holds none. A capture over its time, or a failure that is not the view's own report,
  closes the browser at once. What it holds meanwhile is the scene of § 6 in the page's memory, in a pod
  that reaches nothing; nothing is written.
- **The viewer comes with every call, from the api.** The api holds the `viewer.html` and the host page of its
  own commit (§ 14) and sends both with the scene. The render image carries Chromium and a small server,
  and no viewer of its own. So the scene and the viewer that draws it are always of one commit, also while
  a deploy rolls the api and the render pod one after the other, and also after a break of the scene's
  contract. The cost is about 1 to 1.5 MB more per call inside the cluster, beside seconds of rendering.
  The alternative, a viewer in the render image and a check of its contract number that answers
  `unavailable` on a mismatch, keeps the calls small but makes every capture fail during a rollout.
- **Never a picture of a view that failed.** If the view reports anything but a drawn scene (out of date, no
  scene, a lost context), the service answers an error and the tool `unavailable`: an empty image is never
  returned as a capture.
- **The view's capture** is a function of the view (`apps/web/src/mcp-app/capture.ts`) that follows the web
  app's image export (`apps/web/src/views/exportImage.ts`): set the size and a pixel ratio of 1, draw once in
  the fast tier without markers, read the canvas as JPEG, and put the size, the ratio and the camera back. A
  host asks for it with a request of our own over the bridge, `my-home/capture` (`width`, `height`, an
  optional `camera`, or a `view`: the apartment, a room, a piece, an angle of several, or from above, for
  which the view itself places the camera and lowers the walls towards it), and gets the image with the
  camera it was taken from. No AI client sends that request:
  it is for the host page, which the render service plays. The view makes no request for it and stores
  nothing.
- **What it may reach:** nothing. It is called by the api only, inside the cluster; it has no route at the
  edge, no credential, no database, and no way out (a network policy). It writes nothing. The network
  policy is in the project's chart, rendered only with the render service: it selects the render pod, lets
  in the api's pods and lets nothing out. It is the chart's one policy; the namespace's own rules stay
  where they are, outside this repository.
- **One capture at a time,** three more may wait.
- **Three times, not one** (found on staging, where no picture ever came). The first plan gave a call 20
  seconds for everything and closed the browser when they were over. Opening the view takes 7 seconds on a
  GitHub runner and 21 to 23 on staging's machine held to two processors, so there every call was cold, ran
  out of time by a second, threw its warm-up away with the browser, and left the next call as cold. Now the
  view has 90 seconds to open and goes on opening when a call stops waiting; a call waits 50 seconds for it
  and then answers that the view is still starting; each picture has 20 seconds of its own, so four angles
  are not one budget. The api warms the service when a viewer loads its scene, and the page is kept for
  thirty minutes.
- **Cost:** an image with a headless browser, a limit of 2 processors and 1.5 GiB of memory. The aim is one
  image within 8 seconds and four within 15. First measured in CI's image smoke, on a GitHub runner with
  software rendering: the first picture after a start 6.7 s, one more 1.2 s, four angles 3.7 s, each picture
  20 to 28 kB. On staging's machine, held to two processors as the pod is: the first picture 21 to 23 s, one
  more 3.3 to 3.6 s, four angles 15 s. The aims hold for a warm view there, and not for a cold one.
- **Settings:** `RENDER_URL` in the api (chart: `render.enabled`, per environment). Without it the three 3D
  tools and the plan's `render` style are not listed, and the drawing still works.
- **Where the times are measured:** CI's image smoke calls each 3D tool through the real render image and
  writes the times into the run's summary, and the check `mcp-app` does the same on the preview and on
  staging after every merge, and fails over the service's limits (the first picture within 60 s, one more
  within 20 s, four within 60 s). The preview alone had hidden staging's cold start: its runners are faster.
- **The drawing needs a font** for its labels, and the api's base image has none: the api image gets
  `fontconfig` and DejaVu (a free font), and the `docker` job checks that the font is found and that the
  labelled plan differs from the plain one. The staging check counts the pixels the labels add.

### 13.7 Scope, authentication, the read-only rule and limits

- **Authentication:** nothing new. The four tools are called with the connection's token like every tool. The
  render service is no part of the access model: no client ever reaches it.
- **Scope:**

  | Option                      | For                                                                                             | Against                                                                                      |
  | --------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
  | **`home:read`**             | A picture shows what the scope already gives as numbers. No connection has to be granted again. | A person cannot allow text and refuse pictures.                                              |
  | A new scope (`home:render`) | A switch of its own on the consent page.                                                        | Every existing connection needs a new consent, for the same data. One more scope to explain. |

  **Default: `home:read`.** The cost of rendering is held by limits, not by a scope. `photos:read` stays what
  it is reserved for: a render is not a photo.

- **Read-only:** a capture is computed and returned. Nothing is written: no row, no file, no entry in the
  image store, no image in a log. The tool runs in the snapshot like every tool.
- **Limits per grant** (default): the three 3D tools together 6 calls a minute and 60 an hour; the drawing 30
  a minute. Counted in the api's memory (the api runs as one replica; with more, the counts move to the
  database's `access` schema). Over the limit, the answer is an error with the code `limited` and the seconds
  to wait. A full queue or a render service that does not answer is `unavailable`. Both codes are additions to
  the contract.

### 13.8 Privacy

- **Only the model.** The renderer gets the scene of § 6 and nothing else: the level modelled inside, without
  the site, the terrain, the north bearing and the provenance. What is not in the scene cannot be in a
  picture.
- **Nothing outside the home.** A window shows the studio's backdrop. No plot, no street, no neighbour, no
  sky, no horizon.
- **No direction.** No north arrow, no compass letters, no sun position that depends on where the house is.
- **No photo and nothing made from one:** tints, and the floors' committed texture files as in the viewer;
  no texture from the image store.
- **No text but the model's:** room names, areas and the scale in the drawing. No note, no username, no
  address of the environment.
- **Where it goes:** to the AI provider, as every answer does, and from there possibly into the conversation
  for the person to see. That is the purpose; the consent page's sentence covers it.

### 13.9 Tests and the staging check

Offline:

- **The drawing:** its list of shapes for the real home is a golden file (JSON, not an image: no image is
  committed). The PNG decodes at the asked size. With `roomId` the picture is that room's rectangle. The
  metres per pixel and the rectangle in the answer match the picture.
- **The tools,** with a render service that is a stand-in: the call holds the api's own `viewer.html` and
  host page; a stand-in that reports a failed view makes the tool answer `unavailable`; the answer's shape, the caps (an image too large is
  encoded again; an answer never exceeds its cap), `camera` out of range, an unknown `useId`, a room not
  modelled inside, the tools not listed without `RENDER_URL`.
- **Limits,** with a clock of the test: the seventh call of a minute is `limited`; another grant is not
  affected.
- **Privacy:** the forbidden-key scan on the four answers; the scene sent to the stand-in is the scene of
  § 6; an image has no metadata.
- **Read-only:** the row counts are unchanged after every capture.
- **The view:** the update for the model holds the room, the piece and the camera, and is not sent twice for
  one state; the capture function draws at the asked size and puts the view back as it was.

The staging check `mcp-app` (§ 15) gains a part, **captures**: it calls the four tools with the check's key
and passes when every image decodes, has the asked size, is under its cap and is not empty (its pixels vary),
two calls of the drawing are byte-identical, and each call ends within its time. It also reads the camera
from the view's update in the browser part and passes it to `capture_current_view`.

## 14. The server

- **The registry.** `defineTool` gains an optional `ui`: `{ resourceUri?, visibility? }`. The descriptor
  carries it as `_meta.ui`. A registry test holds what must not happen by accident: only `show_home` names a
  resource, and only `get_viewer_scene` is for the app alone.
- **Resources.** The server declares the capability `resources` and answers `resources/list` (the one viewer)
  and `resources/read` (the HTML, type `text/html;profile=mcp-app`, with `_meta.ui`). Any other address is the
  protocol's "resource not found". An older address of the viewer answers the current HTML.
- **The extension.** The server states `io.modelcontextprotocol/ui` in its capabilities' `extensions` if the
  SDK lets it. The endpoint is stateless, so a tool list cannot depend on what the client said in
  `initialize`: `_meta.ui` is always listed, and a client without the extension ignores it.
- **The read model.** `HomeReader` gains `viewerScene(homeId)`, in the same snapshot as every call.
- **The HTML reaches the api at build time (default).** The api image's build gets a stage that builds the
  web's `mcp-app` entry and copies `viewer.html` beside `dist` (as `mcp-app/viewer.html` in the image);
  `apps/api/src/paths.ts` finds it, and in a checkout the file the web build wrote. The `docker` job reads the
  resource from the built image and fails when it is not the viewer. The api and
  its viewer are then always of one commit. The alternative, the api fetching the file from the web service at
  run time, adds a network path, a setting and a moment during a deploy when the two differ. The cost of the
  default: the api image's build also installs the web's dependencies.
- **Without the file** (a development api without a web build) the two tools and the resource do not exist,
  and the api says so once at start.
- **The address is `ui://my-home/viewer/v1.html`.** It does not carry the commit: a client keeps a tool's
  metadata until it is refreshed, so an address that changed with every deploy would point at nothing. `v2`
  comes with a break of the contract between view and scene.
- **Settings.** `MCP_APP_ENABLED` (chart: `api.mcp.app.enabled`): `true` on staging first, and on production
  since the owner switched it on by pull request, as MCP itself was. Off, the tool list is the one of today.
  Outside production the api's default is on, so a development stack and the compose stack have the app.
- **The contract.** The two tools with their `_meta` are a golden of their own (`mcp-app-tools.json`), and
  another holds `resources/list`; the golden of the nine tools stays as it is, since an environment with the
  app off lists exactly that. The staging check `mcp` compares with one or both, and where the app is
  required (`MCP_APP: required`, staging and a pull request's preview) fails on a list without it. The rules
  of [../mcp.md](../mcp.md#the-contract) apply.
- **The capture tools** (§ 13): four declarations, the drawing in `read` (pure, from the plan the read model
  already has), a client for the render service, the limits per grant, and two more error codes (`limited`,
  `unavailable`). An image is a new kind of content in a tool's answer: `run` may return images beside its
  structure.
- **The render service** is a third image and deployment (§ 13.6), with its chart values and network policy.
  It has no viewer of its own: the api sends the `viewer.html` and the host page it was built with in every
  call, so what § 14 says of the api and its viewer, one commit, holds for the captures too.
- **No migration, no new table, no new path at the edge.**

## 15. Tests and the staging check

Offline, in CI (`check`, `test-postgres`). Locally only the touched test files and `tsc` of the touched
package.

- **Shared:** `viewerHome` and `viewerScene` on the real `home.json` and seed: the level modelled inside,
  nothing of the site, no provenance, valid against `ViewerScene`, no piece of the garden; `viewerModel` of
  it reduces again to the same home.
- **Web, on the reduced model** (`views/viewerModel.test.ts`): `buildHome` accepts it, and the level, its
  stair and the Apartment focus cut equal those built from the whole model.
- **Api:**
  - the tool golden and the resource golden; `tools/list` with `MCP_APP_ENABLED=false` is today's;
  - `resources/read`: the type, the `_meta`, 401 without a token, an unknown address;
  - `show_home`: no room, a room, an unknown room (`not-found`), a room of a level not modelled inside
    (`invalid`); its answer's size stays under 4 kB;
  - `get_viewer_scene` on the real home and seed; the privacy scan of § 12; the row counts unchanged;
  - a call with the client's `_meta` hints leaves no trace.
- **Web:**
  - the bridge against a scripted host: the handshake, input before result, a result with an error, a
    cancelled call, a changed host context, teardown, a host that answers `tools/call` with an error;
  - the bridge against the official host side (`app-bridge`, § 3.4);
  - the view's state: a focus from the input, a press on a room button, the line sent to the model, an
    unknown contract number, an unknown piece type;
  - the drawing component in the test renderer: the Apartment focus scene from the reduced model has the
    lowered walls and no site;
  - the refactorings of § 9: the existing tests and goldens pass unchanged.
- **Build** (`tools/check-bundle.mjs`, with tests): the view's HTML is one file within its budget and the scan
  of § 12 finds nothing. The build itself fails when it makes a second file (a chunk, a texture).

**The staging check `mcp-app`** (`staging-checks.sh mcp-app <commit>`, read-only, about a minute, one runner;
`mcp-app-smoke.sh`):

1. It makes a key of one hour under its own name, as the check `mcp` does (a key of its own, so the two
   checks and a person's `mcp.sh` never revoke each other's).
2. It reads the tool list and the resource from staging.
3. Chromium, started through the skill's `scripts/browser.mjs` (any console error, page error or failed
   request fails the check), opens an empty page that **plays the host**: it puts the HTML into a sandboxed
   frame on another origin with the policy the specification builds for a resource that declares nothing,
   answers `ui/initialize`, sends the input (the kitchen) and the result of a real `show_home`, and passes the
   view's `tools/call` to staging with the key.
4. It passes when:
   - the canvas settles (`data-frame="settled"`) and the view states the kitchen as its focus;
   - the picture is not empty (its pixels vary, as the `light` check measures);
   - a press on another room's button settles again and sends `ui/update-model-context` with that room;
   - teardown releases the WebGL context;
   - **the frame made no request**: a blocked one is a CSP violation, which is a console error;
   - the room buttons fit inside the card, and the view asked the host for the scene and nothing else;
   - the same holds in a phone's viewport with touch, where in addition nothing on the picture holds the
     touch (`touch-action`), so a finger scrolls the conversation. Written first, this part found that the
     orbit controls held it even when switched off (§ 11).
5. The key is revoked, also when a step fails.

**The host page is part of the view's code,** not of a skill: one file without dependencies,
`apps/web/src/mcp-app/host/host.js` (plain JavaScript, so a script can load it without a build), tested with
the bridge and the controller it talks to. `mountHost` puts the HTML into a frame with `sandbox="allow-scripts"`
(an origin of its own) and the policy of a resource that declares nothing as its first `meta`, and plays the
host: the handshake, the input and the result, the view's tool calls passed to a function of the caller, the
model's context and the sizes recorded, the display mode, the teardown. It has three users: this check, the render
service (§ 13.6, sent by the api, which copies it into its image with `viewer.html`), and a script for people,
`mcp-app-host.sh <env>`, to look at the view in a desktop browser without an AI client: it writes one HTML
file with the host page, the viewer and the answers read at that moment, so the page needs no key and no
server. The skill's scripts
read it from the checkout of the commit and hold no copy. It is not a page of the deployed app.

The capture tools' tests and their part of this check are in § 13.9.

What only real clients can show is in § 17.

## 16. Implementation order

One worker, sequential pull requests, each green in CI on its own:

1. **The scene:** `@my-home/shared/viewer` (`ViewerScene`, `viewerHome`, `viewerScene`, `viewerModel`),
   `HomeReader.viewerScene`, their tests and the privacy scan. Nothing reaches a client yet.
2. **The refactorings, no pixel changed:** the drawing component out of `Scene.tsx`, Focus room's function
   into `placements`, the room chip as a component, and the cutaway's files moved if the layer rules ask for
   it. Proof: the goldens and `visual-diff`.
3. **The view:** `apps/web/src/mcp-app` (the bridge, the view, the room buttons, About this view, the host
   page), its entry and one-file build, the budget and the build's scan, its tests. It is built and checked,
   and served by nothing.
4. **The server:** `ui` in the registry, `show_home`, `get_viewer_scene`, the resource methods, the api
   image's build stage, `MCP_APP_ENABLED` and the chart value, the goldens, the `mcp` check's part for the
   app, [../mcp.md](../mcp.md). From here staging has the app.
5. **The staging check `mcp-app`,** the host page for people, and the skill's and
   [../deployment.md](../deployment.md)'s rows.
6. **The plan:** `capture_top_down` as a drawing, images in a tool's answer (`Pictured` in the registry), the
   limits per grant, the font in the api image, the check's captures part. It needs neither the viewer nor the render service, so it may
   also come right after 1.
7. **The viewer's state for the model:** the update with the selected piece and the camera, and the view's
   capture function, with the staging check's part for both.
8. **The render service:** its image (a browser, no viewer) and deployment, the chart and the network policy,
   the api sending its viewer with each call, the three 3D tools and
   the plan's `render` style, the measured times.
9. **The Connect AI page:** one line per provider that has MCP Apps, and "Refresh the server to get the
   viewer" for connections made before. The page shows them only where the app is on: the access status,
   which it reads anyway, gains `viewer`.
10. **After the owner's trial on staging:** what § 17 turns up, the ChatGPT extras that proved useful, and the
    inlined textures if they fit. The trial showed the kitchen and switched rooms in ChatGPT and turned up
    nothing to change; the floors' colour maps fit and are inlined (§ 9).
11. **Production:** `api.mcp.app.enabled` and `render.enabled` for production, when the owner says so. Done:
    both are on, after the trial on staging.

## 17. To settle on staging, with real clients

None of these blocks the implementation: each has a default that works either way. They are checks for the
owner, with the About this view report pasted where numbers are asked.

| Question                                                                                        | If the answer is bad                                                                                                |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Does ChatGPT take an HTML resource of this size, and how long until the first picture?          | Option B of § 4: assets from our origin, with the edge change.                                                      |
| Does the host pass the view's `tools/call` to a tool that is for the app only?                  | The scene travels in `show_home`'s `_meta` (§ 6), or the tool becomes visible to the model too.                     |
| Does a second `show_home` reach the mounted view, or mount a new one?                           | Nothing: both work (§ 5). A new view per call makes releasing contexts matter more.                                 |
| WebGL, touch and fullscreen in the iOS and Android apps of ChatGPT and Claude                   | The capture tools still give pictures there (§ 13); the text answer always works.                                   |
| How long does a host keep the HTML, and what does it show after a deploy?                       | The contract number in the scene already covers an old view; if it is common, the address gets versions more often. |
| Does ChatGPT accept a resource without `_meta.ui.domain` for a custom server?                   | Set it to the environment's origin for ChatGPT, in its alias `openai/widgetDomain` only.                            |
| Does ChatGPT show the model an `image` in a tool's answer, and up to which size?                | Smaller images; if none are shown, the pictures go the iframe's way (option A of § 13.2).                           |
| Does the model get the view's update (the camera, the selected piece) and pass it on correctly? | The capture tools draw their default views; the camera becomes one short text instead of numbers.                   |
| How long does a 3D capture take on staging?                                                     | Smaller pictures, then option A of § 13.2 for the three 3D tools.                                                   |
| Is UI from a custom MCP server available on the owner's ChatGPT plan?                           | The app is tried in Claude first.                                                                                   |

ChatGPT extras that are likely useful, each added only when the trial asks for it, each feature-detected:

- `_meta["openai/ui"].availableDisplayModes: ["inline", "fullscreen"]` on the resource;
- `_meta["openai/widgetDescription"]`, so the model narrates less next to the view;
- `_meta["openai/toolInvocation/invoking"]` ("Opening the home");
- `setWidgetState` for the focused room, so a view rendered again keeps it.

## 18. Later

- **Writing from the chat** (`furniture:write`): "move the sofa to the other wall", shown in the viewer before
  it is saved.
- **More to show:** a piece highlighted (`show_home` with a `useId`), eye level in a room, the other levels
  once they are modelled inside.
- **Open in my-home:** a link to the same view in the web app, through `ui/open-link`.
- **Textures** inlined, and the beautiful frame at rest if a host allows a second file.
- **Send this view to the chat:** a button in the viewer that pushes its own pixels over the bridge, in hosts
  that take an image from a view (option A of § 13.2).
- **The captures inside the iframe,** as tools the view registers, once the draft's app tools are stable and
  hosts have them. The tools' contract stays.
- **A capture with one piece alone** (the others hidden), and a section or eye-level capture.

## 19. Defaults to confirm

- One self-contained HTML through `resources/read`; no public path and no edge change (§ 4).
- `show_home` with an optional `roomId`, which is an id and not a name; `get_viewer_scene` for the viewer
  only (§ 5).
- The iframe has no token and no network; nothing is declared in the CSP (§ 7, § 8).
- The view shows the level modelled inside only, in tints with textured floors, in the fast tier (§ 9, § 10).
- The room buttons under the picture, and no one-finger turning inline on a phone (§ 9, § 11).
- Our own bridge file, proven against the official host side, instead of the 129 kB library (§ 3.4).
- The api image's build includes the viewer's HTML (§ 14).
- The four capture tools under `home:read`, with limits per grant and inline images (§ 13).
- The plan as a labelled drawing by default, the 3D look as its `render` style (§ 13.4).
- **A render service** (a third image with a headless browser) for the three 3D captures: the one costly
  decision of this design. Without it, those pictures reach the model only a turn later and only in some
  hosts (§ 13.2).
- On staging at once; on production when the owner says so (§ 14, § 16).

## 20. Sources

Read on 2026-12-02:

- OpenAI, "Add UI to your MCP server": <https://developers.openai.com/plugins/build/chatgpt-ui>
- OpenAI, "Reference" (`window.openai`, the `_meta` fields of tools, resources, results and the client):
  <https://developers.openai.com/plugins/reference>
- OpenAI, "Security & Privacy": <https://developers.openai.com/apps-sdk/guides/security-privacy>
- OpenAI, "UI guidelines": <https://developers.openai.com/plugins/concepts/ui-guidelines>
- OpenAI, "Connect and test your plugin" and "Migrate to generated widget origins", in the full text:
  <https://developers.openai.com/apps-sdk/llms-full.txt>
- Model Context Protocol, "MCP Apps" overview: <https://modelcontextprotocol.io/extensions/apps/overview>
- Model Context Protocol, the extension support matrix: <https://modelcontextprotocol.io/extensions/client-matrix>
- The MCP Apps specification, stable version 2026-01-26:
  <https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx>
- The MCP Apps specification, draft (app-provided tools, the content a host takes from a view):
  <https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/draft/apps.mdx>
- `@modelcontextprotocol/ext-apps` 2.0.4, its published files and their sizes:
  <https://www.npmjs.com/package/@modelcontextprotocol/ext-apps>
