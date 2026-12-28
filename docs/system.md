# The system at a glance

A high-level map of my-home: its parts, what they talk to, and how a request travels. Each diagram links to the
document that holds the detail; where they differ, that document and the code are right. What is planned and not
built is drawn dashed, and its design is [design/frigate-home-assistant.md](design/frigate-home-assistant.md).

- [Context](#context): my-home and everything outside it.
- [Containers](#containers): the running parts and the database.
- [Inside the viewer](#inside-the-viewer) and [inside the api](#inside-the-api): the chunks, the layers and the
  shared contract.
- [Data flows](#data-flows): opening the viewer, saving furniture, an agent on the live feed, an MCP tool call, a
  phone capture.
- [What feeds the live layer](#what-feeds-the-live-layer): every publisher of poses, doors and status.
- [Deploy and CI](#deploy-and-ci): from a pull request to production.

## Context

my-home is one system per environment (staging, production; a preview per run of `develop`). People and programs
reach it through the edge's sign-in, except the MCP endpoint and its OAuth discovery, which check their own
bearer tokens ([mcp.md](mcp.md#access)).

```mermaid
flowchart LR
  owner(["Owner in a browser"])
  phone(["Owner's phone: the Android apps"])
  ai(["AI assistant: an MCP client"])
  orch(["Orchestrator machine: agents and publishers"])
  sso["authentik SSO, signs in through GitHub"]
  myhome["my-home: viewer, api, render, masks, database"]
  gh["GitHub: repo, Actions, GHCR, promote App"]
  cf["Cloudflare: the preview's tunnel"]
  cluster["Home cluster: Flux, Postgres, backup Jobs"]
  frigate["Frigate (planned)"]
  ha["Home Assistant (planned)"]

  owner -->|"pages, edits, photos"| sso
  phone -->|"Chrome: the same pages, poses, door angles, cat crops"| sso
  orch -->|"agent sign-in: skill scripts, agent poses, status"| sso
  sso --> myhome
  ai -->|"bearer token, no SSO"| myhome
  orch -->|"pull requests, gh"| gh
  orch -->|"kubectl: backup Jobs"| cluster
  gh -->|"charts and images"| cluster
  cluster -->|"runs"| myhome
  gh -->|"preview checks"| cf
  frigate -.->|"camera tracks?"| myhome
  ha -.->|"doors, lights, status?"| myhome
  myhome -.->|"positions?"| ha
```

- **The owner** uses the viewer in a browser or in the Android apps, which are Chrome showing the same pages
  ([android.md](android.md#why-the-apps-are-built-so)). Photos and generated images stay in the environment's
  database ([photos.md](photos.md)).
- **Agents** are Orchestrator's sessions. They act through the `my-home-environments` skill with the agents'
  sign-in (`AGENT_USERNAMES` makes them `agent` in every history row, [userdata.md](userdata.md#actor)), and two
  of its scripts publish to the live feed: the agents of the HQ and the CI and backup status
  ([live.md](live.md#agents-from-orchestrator), [live.md](live.md#service-status)).
- **An AI assistant** connects to `/api/mcp` with an OAuth grant or an access key; my-home is its own
  authorization server, and authentik signs in only the person who grants ([mcp.md](mcp.md)).
- **GitHub** holds the code, runs CI, stores the images and charts (GHCR), and its App is the one writer of `main`
  ([ci.md](ci.md#from-develop-to-main)).
- **The cluster** is the owner's: Flux follows the chart channels from GHCR, and the Postgres databases and their
  backups are provisioned there, in the infrastructure repository ([deployment.md](deployment.md)).

## Containers

One environment as it runs in the cluster. The chart is `charts/my-home`; Postgres, the edge and the backup Job
come from the infrastructure repository.

```mermaid
flowchart TB
  browser(["Browser or phone: the page and its web workers"])
  edge["Edge: Traefik, forward auth to authentik"]
  dist["Android distribution: asset links and APKs"]
  subgraph release["Helm release of charts/my-home"]
    web["web: nginx, the static bundle, proxies /api"]
    api["api: Fastify, Drizzle"]
    render["render: headless Chromium, the MCP App's 3D pictures"]
    masks["masks: ONNX cat mask and appearance, staging only"]
    hook["release Job: migrate, sync homes and seed"]
  end
  subgraph pg["Postgres, one per environment"]
    public[("public: the homes from git")]
    media[("media: photos and generated images, the image store")]
    userdata[("userdata: placements, overrides, notes, history")]
    access[("access: MCP grants and token hashes")]
  end
  backup["backup CronJob: daily pg_dump"]

  browser --> edge
  edge --> web
  edge --> dist
  web -->|"/api"| api
  api --> pg
  hook --> pg
  api -->|"scene, viewer, shots"| render
  api -->|"a cat's crop"| masks
  backup --> pg
```

- **web** serves the built viewer and passes `/api` to the api with the edge's identity header; it is also the
  target of the api's `web` probe ([live.md](live.md#service-status)).
- **api** is one replica: the live feed lives in its memory ([live.md](live.md#one-api-replica)). Without
  `DATABASE_URL` (development, tests) it runs on PGlite instead of Postgres.
- **render** and **masks** are reached by the api only: no route at the edge, no credential, no database, and a
  network policy with no way out ([mcp.md](mcp.md#the-app-a-viewer-in-the-chat), [masks.md](masks.md#in-the-chart)).
- **The release Job** is the chart's pre-deploy hook: an invalid home or seed fails it before anything is written,
  and the old pods keep serving ([deployment.md](deployment.md#how-a-deploy-happens)).
- **The image store** is the `media` schema: photos and AI-generated images live only there, never in git. A
  deploy never touches it; staging's `public` is reset on every deploy ([photos.md](photos.md#persistence)).
- **The web workers** run in the browser: the catalogue's thumbnails, the spots page's navigation and the walk's
  evidence ([loading.md](loading.md#a-page-loads-its-own-chunks)).

## Inside the viewer

`apps/web` is a Vite and React app drawn with react-three-fiber. The main chunk holds no page: each address loads
its own lazy entry, and the viewer loads its heavier parts after the first view
([loading.md](loading.md), the [lazy entries](architecture.md#lazy-entries)). The HUD is Sakuga VFX's web
components, loaded as two classic scripts before the app ([hud.md](hud.md), `packages/sakuga-vfx`).

```mermaid
flowchart LR
  html["index.html: early bootstrap request, preloads"]
  hud["Sakuga scripts: progress bar, HUD elements"]
  main["main chunk: vendor, routes, api client, HUD wrappers"]
  html --> hud
  html --> main
  main --> viewer["home-viewer: the 3D home at /"]
  main --> pages["other pages: catalogue, piece, pet, connect, agent spots, Android measure"]
  viewer --> pieces["catalog-pieces and catalog-types"]
  viewer --> views["views, render mode"]
  viewer --> panels["panels, photos panel, colour wheel"]
  viewer --> walk["walk HUD and map, capture"]
  viewer --> live["live layer"]
  live --> agents["agent layer"]
  live --> status["live status lights"]
  viewer --> pets["pets' model layer"]
  mcpapp["mcp-app: one-file viewer, a build of its own"]
```

- `viewer-vendor` holds three.js and react-three-fiber; only a page that draws in 3D asks for it.
- The live layer loads only after the home, the agent layer only when the feed has an agent, and the status lights
  only when it has a status ([live.md](live.md#what-a-viewer-sees)).
- The MCP App's viewer is built from the same code into one HTML file, which the api serves to MCP hosts and sends
  to the render service ([design/mcp-app-viewer.md](design/mcp-app-viewer.md)).
- Every chunk has a budget in `apps/web/bundle-budget.json`, and `pnpm lint` holds the import layers
  ([architecture.md](architecture.md)).

## Inside the api

`apps/api` is Fastify with Drizzle. Its layers go one way, from the routes and the MCP endpoint down to the
database (a solid arrow: may import); `packages/shared` holds the zod schemas that both the web and the api
validate with.

```mermaid
flowchart TB
  subgraph shared["packages/shared: the contracts"]
    model["model: home, seed, api shapes"]
    livec["live: poses, doors, status"]
    accessc["access: MCP scopes"]
    androidc["android: the app's channel, the signed context"]
    masksc["masks: crop and answer"]
  end
  subgraph apiL["apps/api"]
    app["app.ts and the programs: server, migrate, seed, release"]
    mcp["mcp: tools, registry, route"]
    routes["routes and the read model"]
    db["db: Drizzle, PGlite or Postgres"]
    mid["photos, write, live, masks client"]
    core["core: config, errors, the actor"]
  end
  web["apps/web"]
  masksapp["apps/masks"]
  app --> mcp --> routes --> db --> mid --> core
  routes -.->|"validates with"| shared
  web -.->|"validates with"| shared
  masksapp -.->|"validates with"| masksc
```

- Both sides parse every request and answer with the same schema: the web what it reads, the api what it accepts
  and sends. A lazy page's schema is an entry of its own (`@my-home/shared/live`, `@my-home/shared/viewer`, …), so
  the main chunk stays lean ([architecture.md](architecture.md#lazy-entries)).
- Every write goes through one module (`apps/api/src/write/index.ts`): a transaction, a version check and a history
  row with its actor ([userdata.md](userdata.md#the-write-path)).
- `apps/render` is plain JavaScript and imports nothing of the repository; `apps/android` is Kotlin and shares only
  the JSON fixtures of `packages/shared/test-fixtures/android` with the TypeScript tests.

## Data flows

### Open the viewer

```mermaid
sequenceDiagram
  participant B as Browser
  participant E as Edge and authentik
  participant W as web (nginx)
  participant A as api
  participant D as Postgres
  B->>E: GET /
  E-->>B: redirect to sign-in, if no session
  B->>E: GET / with the session
  E->>W: forwarded, with the identity header
  W-->>B: index.html, scripts, preloads
  B->>A: GET /api/bootstrap, sent by the early script
  A->>D: the home, its overrides and placements
  A-->>B: BootstrapResponse, checked against the shared schema
  B->>A: the photos and the photo requests
  B->>A: GET live stream (event-stream)
  A-->>B: snapshot, then pose, door and status messages
  Note over B: lazy chunks load after the first view
```

Detail: [loading.md](loading.md#what-starts-with-the-document).

### Edit furniture and save

```mermaid
sequenceDiagram
  participant U as Owner or agent
  participant V as Viewer (edit mode)
  participant S as save loop
  participant A as api
  participant D as userdata
  U->>V: moves a piece
  V->>S: PlacementSync queues the change
  S->>A: PATCH placement with the version it read
  A->>D: one transaction: lock, compare version, write, history row
  A-->>S: 200 with the new version
  Note over S,A: offline is retried, a conflict reloads, signed-out waits
  Note over D: kept until the next deploy unless exported to the seed
```

The seed in git is what a deploy restores; an edit worth keeping is exported into a pull request to `data/homes`
([userdata.md](userdata.md#what-lives-where), [deployment.md](deployment.md#the-seed-comes-from-git)).

### The live feed with an agent

```mermaid
sequenceDiagram
  participant O as Orchestrator
  participant P as agent publisher
  participant A as api (feed in memory)
  participant V as Viewer
  V->>A: GET live stream
  A-->>V: snapshot
  P->>A: POST lease of eight agent entities
  A-->>P: leaseId, secret (once), entityIds
  loop every 5 s
    P->>O: ao session ls, ao review ls
    P->>A: GET agent spots
    P->>A: PUT poses with seq: slot, role, activity, spot
  end
  A-->>V: pose message
  Note over V: the agent layer walks the figure to its spot
  P->>A: keepalive every second
  P->>A: DELETE lease on stop
  A-->>V: gone, the figure walks out
```

Only a slot, a role, an activity and a spot leave the machine; `privateLeak` refuses anything like a URL, a host or
a token in a message ([live.md](live.md#agents-from-orchestrator)).

### An MCP tool call

```mermaid
sequenceDiagram
  participant C as MCP client
  participant A as api /api/mcp
  participant D as Postgres
  participant R as render
  C->>A: POST without a token
  A-->>C: 401 with the resource metadata
  Note over C,A: OAuth: register, authorize, owner consents behind SSO, token
  C->>A: POST tools/call with the bearer token
  A->>D: token hash, grant, scopes
  A->>D: read the home (HomeReader)
  A-->>C: structuredContent and text
  C->>A: capture_current_view
  A->>R: viewer.html, host page, scene, camera
  R-->>A: JPEG of the model
  A-->>C: image content and the picture view
```

Tools only read (scope `home:read`); `show_home` opens the MCP App's viewer, and the capture tools answer
renders of the model, never photos ([mcp.md](mcp.md#the-tools), [mcp.md](mcp.md#the-app-a-viewer-in-the-chat)).

### A phone capture

```mermaid
sequenceDiagram
  participant P as Page in Chrome
  participant App as Android app
  participant A as api
  participant M as media
  P->>App: session.challenge over the message channel
  App-->>P: a nonce
  P->>A: GET android context with the nonce
  A-->>P: the context, signed by the api
  P->>App: session.bind with the signed context
  P->>App: operations.prepare, opens the camera
  App->>App: shutter: the draft stays on the phone
  P->>App: captures.newest, captures.freezeUpload
  P->>App: captures.read in chunks
  P->>A: POST photo with an Idempotency-Key
  A->>A: re-encode to WebP, strip all metadata
  A->>M: the photo and its pose
  A-->>P: 201, or 200 for the same key again
  P->>App: captures.acknowledge
```

The app makes no request itself and has no network permission; the page uploads with its own session
([android.md](android.md#who-the-app-serves-the-signed-context), [android.md](android.md#receipts-a-write-that-is-made-once)).

## What feeds the live layer

The live feed is the one way into the viewer for anything that moves or changes on its own. A new source is a
publisher, not a change of the feed ([live.md](live.md#adding-a-source)); Frigate and Home Assistant would join
here.

```mermaid
flowchart LR
  walk["Walk: a person, source walk"]
  locate["Locate and Automatic on the phone"]
  agentpub["agent publisher: agents"]
  statuspub["status publisher: CI and backups"]
  probes["api probes: api, db, web, render, masks"]
  synth["synthetic agent, staging"]
  masks["masks service"]
  feed["api live feed: entities, doors, status"]
  viewer["Viewer: markers, cats, agents, doors, lights"]
  frigate["Frigate (planned)"]
  ha["Home Assistant (planned)"]

  walk -->|"lease, poses"| feed
  locate -->|"person and cat poses, door angles"| feed
  locate -->|"cat crop via the api"| masks
  agentpub -->|"agent poses"| feed
  statuspub -->|"PUT status"| feed
  probes --> feed
  synth --> feed
  feed -->|"event stream"| viewer
  frigate -.->|"cat and person tracks?"| feed
  ha -.->|"doors, lights, status?"| feed
```

- Hands in AR run in the page alone: nothing of them leaves the phone ([android.md](android.md#hands-in-ar-the-measurement)).
- Nothing of the feed is stored: a restart of the api empties it, and publishers write again.

## Deploy and CI

```mermaid
flowchart TB
  pr["pr.yml: check, test-postgres, docker, chart, mutation"]
  bots["bot pull requests: visual baseline, Dependabot"]
  merge["squash-merge into develop"]
  dev["develop.yml: check, test-postgres, publish images"]
  preview["environment-checks: kind preview, browser checks through a tunnel"]
  promote["promote: the App fast-forwards main"]
  mainwf["main.yml: tag develop's images, push charts"]
  ghcr[("GHCR: images and charts")]
  flux["Flux in the cluster"]
  envs["production and staging"]
  night["nightly: properties, mutation, staging checks"]
  android["android.yml: APKs, signed charts"]

  pr --> merge
  bots --> merge
  merge --> dev
  dev --> preview
  dev -->|"visual change"| bots
  preview -->|"all passed"| promote
  promote --> mainwf
  mainwf --> ghcr
  android --> ghcr
  ghcr --> flux
  flux --> envs
  mainwf -.->|"waits for the release"| envs
  night -.-> envs
```

- A pull request publishes and deploys nothing; `develop` checks the merged commit again in a preview of its own
  ([ci.md](ci.md#from-develop-to-main), [deployment.md](deployment.md#the-preview-of-develop)).
- Only `promote` pushes `main`, and `main.yml` builds nothing again: it deploys the images `develop` checked
  ([ci.md](ci.md#from-develop-to-main)).
- Flux upgrades the release; the chart's hook migrates and syncs before a new pod serves
  ([deployment.md](deployment.md#how-a-deploy-happens)).
- The Android apps are released by tags of their own; their distribution charts are signed, and staging follows
  them ([android.md](android.md#what-the-infrastructure-provides)).
- The nightly reads staging and blocks nothing; its result is read the next morning
  ([ci.md](ci.md#what-a-nights-result-means)).
