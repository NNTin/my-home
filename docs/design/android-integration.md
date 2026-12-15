# Android integration: implementation specification

## Architectural Approach

This is a design for work that has not been implemented. The owner's decisions below are settled;
the device checks are release gates, not evidence that the proposed integration already works.
Research date: 2026-11-30. Initial reference device: Samsung Galaxy S23, Android 15.

Extended on 2026-12-02 by two owner decisions: the apps also run Google ML Kit on the phone
(§ 9a), and the implementation creates the release signing keys and stores them as secrets of the
existing `staging` and `production` GitHub environments (§ 12). The feasibility flavour and the
owner-held keys of the first version of this document are gone with the second decision.

### Product contract

- Ship two independently installed, release-signed APKs, downloaded from the corresponding Tools panel.
- Keep the frontend hosted: normal HTML, CSS, JavaScript, HUD, catalogue and house-data changes do not
  require an APK release. Online viewer startup is sufficient.
- Add native still capture, recoverable local photos, file export, Android sharing, haptics and
  orientation preferences. Include lifecycle handling, screen-awake control and thermal reporting.
- The first AR release includes furniture at real scale and walking through the home in AR: AR
  starts from walk mode, locates the user in the model by itself and corrects its drift (§ 8,
  Locating in the home), outside the whole house and inside the souterrain apartment.
- AR photography must preserve alignment and record the pose associated with the captured camera
  frame. A pose-synchronized AR frame is sufficient; full-resolution native stills are used outside AR.
- Furniture placed in AR can be written to existing placements only through an explicit Save action.
- Label images and detect and track objects with Google ML Kit, on the phone only. Camera frames and
  results stay on the phone; a result reaches the server only as a tag or a subject the user accepted
  on a photo they save.
- In AR, move furniture with the hand: the page tracks the user's hand in the AR camera image, and a
  pinch grabs an item at a distance (§ 9b, measured on the S23 before it is built). Face, pose and
  body APIs are allowed in the app; recognising who someone is is not.
- The Android app is the enhanced client. The browser viewer keeps working without the app's
  features: it offers no native camera, no vision and no hands.
- Preserve the current browser viewer, Authentik authorization, GitHub sign-in and photo privacy rules.

### Selected architecture

Use a **Chrome-backed Trusted Web Activity (TWA), a small Kotlin Android companion, CameraX outside AR,
WebXR inside AR, and ML Kit's bundled on-device models in the companion**. Reuse the existing Three.js/R3F scene and Sakuga controls. No native AR renderer,
glTF conversion pipeline, native GitHub OAuth client or general web-bundle updater is needed.

The native camera activity uses a small Sakuga web control surface over its CameraX preview. That
surface is a versioned frontend build artifact transferred by the authenticated page to the native
cache before launch. It follows web deployments too; its transport is specified below. That Android
System WebView, inside the camera activity, is the only WebView of the design: the viewer itself always
runs in the Chrome TWA (§ 2).

```mermaid
flowchart LR
  APK[Android launcher and durable outbox] <-->|validated message channel| TWA[Chrome TWA]
  TWA -->|HTTPS and browser cookies| WEB[Environment frontend and API]
  WEB --> AK[Authentik]
  AK --> GH[GitHub sign-in]
  TWA --> XR[WebXR: existing scene and AR frame capture]
  TWA -->|user-activated intent| CAM[CameraX activity and Sakuga control surface]
  CAM --> APK
  XR -->|photo bytes and matched pose| APK
  CAM -->|analysis frames, in memory| ML[ML Kit: labels, objects, tracking]
  APK -->|stored stills| ML
  ML -->|results, never frames| CAM
  ML -->|results over the channel| TWA
```

This choice keeps authentication in Chrome and avoids competing camera owners during AR. A hosted
WebView would require separate session integration and AR support. A Capacitor wrapper alone supplies
neither; its remote `server.url` option is [not intended for production](https://capacitorjs.com/docs/config).

Use maintained AndroidX Browser/Android Browser Helper, CameraX and WebKit releases, pinned in the
Android build. Start with `minSdk = 35`. Target the stable Android SDK selected at implementation and
record the exact toolchain in CI. Initial certified configuration: the S23 on the Android release it
runs at acceptance (Android 15, API 35, or a later one), current stable Chrome and Google Play Services
for AR. Record the exact Android, Chrome and AR service builds in the acceptance evidence. Other
devices and older browser releases remain unverified, with capability-based fallbacks.

### Environments and release boundary

| Property         | Production                      | Staging                          |
| ---------------- | ------------------------------- | -------------------------------- |
| Fixed origin     | `https://home.nntin.xyz`        | `https://home-staging.nntin.xyz` |
| Application ID   | `xyz.nntin.myhome`              | `xyz.nntin.myhome.staging`       |
| Launcher name    | my-home                         | my-home Staging                  |
| Intent scheme    | `myhome`                        | `myhome-staging`                 |
| Signing identity | Production release key          | Separate staging release key     |
| Key secrets of   | GitHub environment `production` | GitHub environment `staging`     |
| Release tag      | `android-production-v*`         | `android-staging-v*`             |
| Download entry   | `/downloads/android/latest.apk` | `/downloads/android/latest.apk`  |

There is no third flavour. The feasibility slice (§ 15) is the first release of the staging app,
signed with the staging release key from its first build, so every later staging APK updates it in
place. A build signed with any other key under the same application ID could never be updated, so
no such build is ever handed out: pull request CI builds are not installable releases (§ 12).

Use separate icons, storage, channel metadata and verification statements. A build cannot switch its
origin at runtime. No staging certificate or package is authorized for production. Native releases are
explicit releases; a pull request still changes only its own preview, and a merge only the websites.

| Change                                                                           | Delivery                                 |
| -------------------------------------------------------------------------------- | ---------------------------------------- |
| Web UI, AR logic, catalogue geometry, finishes, control-surface HTML/JS          | Normal web deployment                    |
| Existing home data or seed                                                       | Existing data PR and deployment workflow |
| Bridge additions, native camera behavior, permissions, SDK/plugin/security fixes | New APK                                  |
| ML Kit library or model version                                                  | New APK                                  |
| Vision suggestions: label allow-list, thresholds, outlines                       | Normal web deployment                    |

New web code discovers native capabilities, supports older APKs, and offers an APK update for missing
features. New launches and safe reloads fetch the deployed web release. Do not reload during capture,
AR or an unsaved edit. A web rollback must remain usable with supported installed APKs.

### Evidence and limits

A read-only, unauthenticated GET to staging on the research date returned **302** to
`https://auth.nntin.xyz/application/o/authorize/`, with OAuth authorization query keys. No login was
performed and no state values were saved. The owner confirms that Authentik sign-in normally uses GitHub.
The infrastructure's `infrastructure/kubernetes/my-home/edge/routes.yaml` in the parent infrastructure
repository confirms forward authentication and identity headers on both hosts.

Google lists the [Galaxy S23 as supporting ARCore and Depth](https://developers.google.com/ar/devices).
This establishes eligibility, not measured accuracy, throughput or camera-frame resolution. The S23
checks below must establish those. Automatic room recognition, persistent/cloud anchors, geographic
location, native stills during AR, background authenticated uploads, notifications, BLE/NFC and biometric
locking are follow-ups. So are a custom-trained model, live object tracking during AR and any other
ML Kit feature than the three of § 9a. Hand gestures in AR are investigated first (§ 9b). These
exclusions do not remove either required AR experience.

## Data Model

### Durable device records

Keep a native SQLite/Room ledger and app-private files. Scope every record by environment and stable
Authentik principal ID, obtained through the authenticated API. Browser storage alone is insufficient
for native result recovery. Never put image bytes into intents, saved instance state or message envelopes.

| Record              | Required content                                                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DevicePreferences` | Orientation `system/portrait/landscape`, haptics enabled, export preference, live object detection `off/on`                                                                    |
| `NativeOperation`   | UUID, principal, environment, kind, bounded return route, viewer checkpoint, state, creation time, expiry for unlaunched operations                                            |
| `CaptureDraft`      | UUID/photo ID, operation ID, home/level/subjects/request, note/tags, captured pose, provenance, model revision, private file handles, byte counts/digests, state, last failure |
| `FrozenUpload`      | Capture UUID, immutable prepared JPEG and SHA-256, canonical metadata and hash, attempt state, confirmed server receipt                                                        |
| `WebControlBundle`  | Web release/hash, surface protocol, manifest, verified file hashes, complete/partial state                                                                                     |
| `ArEditDraft`       | Existing placement ID/version or new type/params, model-space transform, home revision; never a resumable XR anchor                                                            |
| `CaptureAnalysis`   | Capture UUID, analysed file digest, analyser identifiers, the `VisionResult` (§ 9a); never a frame, crop or thumbnail                                                          |

Ledger states are explicit: `prepared`, `cancelled`, `capturing`, `persisting`, `ready`, `uploading`,
`auth-required`, `retryable`, `refused`, `conflicted`, `uploaded`, `discarded`, `failed`. A cancelled
operation without a photo is terminal. A cancelled review with a durable photo returns to `ready`; it
does not delete that photo. `failed` means no complete image exists; it keeps only the record of the
attempt and is cleared by dismissing it. `refused` means the API answered a definitive `refused` failure
(§ 10): nothing was committed and the key was not consumed, so the user may correct the draft, which
unfreezes it, and freeze it again under the same capture UUID. `conflicted` means a different upload
already holds this capture UUID (a digest conflict): automatic retry stops and only export or explicit
discard remain. `retryable`, `auth-required`, `refused` and `conflicted` drafts can also be discarded.

Set initial configurable bounds: 160 KiB JSON envelopes, 96 KiB decoded transfer chunks, one in-flight
chunk per transfer, 64 MiB per native file, 256 MiB total pending files, 4 MiB per control bundle and
60 seconds to consume a prepared activity-launch operation. These are design limits, not measurements:
a chunk crosses Android IPC as a base64 string, so it stays far below the per-process Binder buffer,
and the feasibility slice measures the round trip and sets the final chunk size.
Never evict unsent photos to meet a quota. Reject a new capture when space cannot be reserved.
Exclude pending files and their ledger from Android cloud backup/device transfer. Logout locks access
to pending records; a different account cannot recover or export them, because native code binds only a
principal from a context the API signed (§ 2). Explicit discard is the only
way to delete an unsent photo. Uploaded files may be removed after a verified receipt is durably recorded.

### Server additions and compatibility

Keep photos in `media`, placements/history in `userdata`, and house/seed changes in git as today.
Use `@my-home/shared` schemas for new request and response bodies on web and API. Publish Android-only
contracts through a separate shared entry so the normal viewer does not load them eagerly.

| Addition                               | Contract                                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/android/context`             | Signed for a native nonce: principal ID, environment, API capabilities, upload limit and home-model revision; no credentials; `Cache-Control: no-store`                              |
| Photo `poseRoll`, `poseProjectionMode` | Optional top-level roll in radians and `symmetric/capture` projection mode; default zero and symmetric for older photos; keep the existing strict nested `PhotoPose` shape unchanged |
| Photo `capture`                        | Optional/null immutable provenance object, version 1; old top-level `Photo` readers ignore it                                                                                        |
| `media.photo_ingests`                  | Principal ID, capture UUID, home ID, submitted image SHA-256, canonical metadata hash, photo ID and receipt; unique principal/capture key                                            |
| Idempotent upload                      | Optional `Idempotency-Key` UUID on the existing photo POST; same key/content returns the original photo, different content is a `conflict`; receipt is read separately               |
| `GET /api/android/ingests/:captureId`  | Authenticated receipt lookup, scoped to the current principal; supports lost-response recovery                                                                                       |

Also add `userdata.placement_commands` and `GET /api/android/placement-commands/:commandId` for
principal-scoped AR Save receipts. Existing placement POST/PATCH accept an optional idempotency UUID;
the command, canonical request hash, resulting placement ID/version and original response are committed
with the placement/history transaction. Repeating identical content returns that response without a
second placement/history row; different content conflicts. No foreign key targets `public`.

Both receipts are written by the one write module (`apps/api/src/write`): the placement command is a
part of the same `versionedWrite` as the placement and its history row, and the photo ingest is part of
the photo store's `atomically` transaction. The module gains that receipt part once, with its test; no
route or store opens a transaction or a conflict clause of its own. The key comes first, before the
version check and before any insert of the resource:

1. inside the transaction, after `within`, `insertIfAbsent` the key row (principal, key, request hash),
   then lock it; a concurrent identical request waits on that row until the first one commits;
2. if the key row already holds a result, compare the request hash: equal returns the stored response
   (200), different is a `conflict`; neither reads the resource's version or calls `change`;
3. otherwise run the ordinary steps (lock the resource, `check`, the version comparison, `change`,
   the history row) and store the result and response in the key row, in the same transaction.

So a PATCH that committed, lost its response and is retried with the old version answers the stored
response, not a stale-version conflict. The write module's tests cover exactly that case and two
concurrent identical requests, for a placement POST, a placement PATCH and a photo upload. Every
refusal is one of the existing typed failures built in `apps/api/src/core/errors.ts`: a different
upload under a used key is a `conflict` (`conflicts: ['image']` or `['meta']`), and a malformed or
unsupported request is `refused` with its reason. No new status or kind is introduced, and no status
literal appears outside that module.

The photo POST retains the existing multipart `meta` and `image` parts. Add optional `poseRoll`,
`poseProjectionMode` and `capture` fields to `CreatePhotoMeta`; advertise support in context. Responses remain `201` on
creation and add `200` on an identical retry. Hash the submitted bytes before server image processing;
the server's re-encoded stored image has a different identity from the upload. Insert the photo,
blobs, request fulfilment and ingest receipt atomically through the existing write/transaction layer.
Always retrieve `{captureId, photoId, inputSha256, metadataSha256}` from the validated receipt lookup
before native acknowledgement, including after a successful POST. No custom receipt header is needed.
Set `meta.id` (already an optional UUID of `CreatePhotoMeta`) to the capture UUID. Never equate an
arbitrary 409 with success. A refused upload commits nothing, so its key is not consumed.

Add nullable provenance JSON, a roll column with default zero and a projection-mode column through
expand-only, idempotent media migrations. Older APIs must still read and write after migration. Preserve the old nested pose
response shape; gate new request fields on capabilities. An older API without idempotency/provenance
support holds these new native uploads on the device and explains that the server must be updated.
Existing browser photo uploads continue through their current path.

### Pose and provenance

Retain metres and the current home axes, yaw and pitch from [photos.md](../photos.md#pose-conventions).
`poseRoll` completes a Three.js Euler rotation in `YXZ` order: `(pitch, yaw, poseRoll)`. Readers and photo
overlays must apply roll, including at near-vertical views. Pose correction accepts optional top-level
roll/projection mode; history stores their before/after values outside the old strict nested poses.
Roll-only changes create pose-history entries and can be undone. A manual FOV correction selects
`symmetric`; Reset to captured calibration selects `capture`. Preserve immutable measured provenance.
New history columns are nullable: an entry written by an older API has no roll/projection change.
Undo of such an entry preserves those current fields instead of resetting them to defaults.

`capture` contains source `android-camerax`, `android-gallery` or `webxr-camera`, wall-clock taken time, actual image size,
pixel rotation/crop, pose source, and capture UUID. AR captures additionally store session/alignment
UUIDs, model revision, the home-from-XR transform used, matched view quaternion/projection, XR frame
time and whether the runtime reported emulated position. Clock values have explicit units/domains.
Do not label XR presentation time as a sensor exposure timestamp; that field is null when unavailable.
Native captures retain the user-specified position and distinguish measured orientation from manual
orientation. Do not fabricate compass values, FOV or precision. `PhotoSensors` keeps its existing
`sensor/manual` meanings; AR provenance is separate. No GPS or geographic coordinates are collected.

Persist AR edit drafts in home coordinates, so an unsaved edit can survive interruption. Session-local
XR coordinates, anchors and alignment are never restored as valid after a new XR session starts.

## Component Architecture

### 1. Existing integration seams

| Current component                                                                                   | Required integration                                                                                       |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [ToolsMenu](../../apps/web/src/overlay/ToolsMenu.tsx)                                               | Environment-specific APK download, installed version/update status, Android preferences and recovery entry |
| [SkButton](../../apps/web/src/hud/SkButton.tsx), [useLink](../../apps/web/src/hud/useLink.ts)       | Explicit document/download navigation; retain a real Sakuga link without SPA interception                  |
| [CameraView](../../apps/web/src/capture/CameraView.tsx)                                             | Existing browser fallback; APK selects native stills outside AR                                            |
| [CaptureSheet](../../apps/web/src/capture/CaptureSheet.tsx)                                         | Review native/AR drafts, recover, retry, export and explicitly discard                                     |
| [walkSession](../../apps/web/src/walk/walkSession.ts)                                               | Bounded viewer checkpoint; native ledger owns pending photo/result recovery                                |
| [API client](../../apps/web/src/api/index.ts)                                                       | Auth probe, versioned context, upload receipt validation and roll/provenance support                       |
| [Photo routes](../../apps/api/src/routes/photos.ts), [photo store](../../apps/api/src/db/photos.ts) | Idempotent ingest and additive pose/provenance storage                                                     |
| Existing scene, catalogue, editor and save queue                                                    | Lazy AR view, reusable geometry/materials, placement validation and existing conflict handling             |

Implement Android code as a separate app component in the monorepo, `apps/android` (Gradle, Kotlin, two
product flavours: production and staging), without a `package.json`, so pnpm, Vite and the web bundle never see it.

### 1a. Fit with the current architecture

The integration adds no exception to a repository rule. Each new piece has one existing owner:

| Rule of the repository                                           | How the integration meets it                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layers ([architecture.md](../architecture.md))                   | New `apps/web` folders, added to `tools/eslint/layers.mjs` and its table in the pull request that creates them: `native` (bridge protocol and channel) at layer 1; `outbox` (capture review, upload and reconciliation) at layer 8; `ar` and `android-measure` as lazy folders at layer 14                                                         |
| Lazy entries and budgets                                         | `ar/render-ar` and `android-measure/android-measure` are declared lazy entries with budgets in `apps/web/bundle-budget.json`; the camera-control surface is its own build entry with its own budget, never in the main chunk                                                                                                                       |
| Shared entries                                                   | Android-only schemas live behind a new entry `@my-home/shared/android`; the import rule, `layers.mjs` and the architecture page list it beside `./finish-listing`. The main index exports none of them                                                                                                                                             |
| The one write path                                               | Receipts and idempotency are parts of `apps/api/src/write` (§ Server additions); routes call stores                                                                                                                                                                                                                                                |
| The one save path ([userdata.md](../userdata.md))                | Photo upload, receipt reconciliation, pose correction and AR Save are writes handed to `apps/web/src/save` (`attempt`); the reconcile-before-retry rule is a function of that module, tested there once. AR Save never enters the 2D editor's `draftQueue`                                                                                         |
| Typed failures                                                   | `failureOf` in `apps/web/src/api/index.ts` stays the one place that names a failure. It gains `signed-out`: today an expired sign-in reaches the page as `offline` and is retried; API requests use `fetch` with `redirect: 'manual'`, and an `opaqueredirect` or a 401 becomes `signed-out`, which stops the save loop and keeps the draft (§ 10) |
| Scopes ([scope.md](../scope.md))                                 | The context refresh is `scope.every`, the MessagePort and `message` listeners are `scope.listen`, transfers and probes take `scope.signal`, and the XR session's frame callbacks are cancelled through `scope.onEnd`; no flag, counter or controller of its own                                                                                    |
| Published states ([published-states.md](../published-states.md)) | `data-app-save` gains `signed-out`, and `published/states.ts` gains `data-app-native` (`absent`, `binding`, `bound`, `lost`), `data-app-xr` (`checking`, `scanning`, `aligning`, `aligned`, `paused`) and `data-app-capture` (the ledger state of the draft on screen); tests and the measure page wait on them                                    |
| The house is fixed                                               | AR reads the model and writes only placements through the existing API. Alignment residuals are reported, never written to `home.json`, the seed or overrides; the floor plan stays as it is                                                                                                                                                       |
| No comments                                                      | The comments check covers `.kt`, `.kts` and the Android XML files, and the reference check covers them too; Kotlin is formatted and linted in CI                                                                                                                                                                                                   |

The HUD remains Sakuga. Read [its instructions](../../packages/sakuga-vfx/AGENTS.md) before implementation.
Use existing buttons, panels, sheets, sliders and badges. Android permission dialogs, Photo Picker,
Sharesheet and document picker remain system UI. Do not replace custom camera/AR controls with an
unrelated native design system. Reduced motion and Effects settings still apply to web control surfaces.

### 2. Browser runtime, authentication and channel establishment

Require the Chrome provider for the certified Android configuration, and verify the chosen provider
before connecting. Do not silently fall back to a WebView and then claim WebXR/native support. If Chrome
is unavailable or too old, offer to open the normal website and explain the unavailable Android features.

[TWA renders using the browser](https://developer.chrome.com/docs/android/trusted-web-activity), and
[postMessage supports bidirectional native communication](https://developer.chrome.com/docs/android/post-message-twa).
The following is the required application flow, not a new OAuth implementation:

```mermaid
sequenceDiagram
  actor User
  participant App as Android launcher
  participant Chrome as Chrome TWA
  participant Edge as Environment and Authentik outpost
  participant Auth as auth.nntin.xyz
  participant GitHub
  User->>App: Open my-home or my-home Staging
  App->>Chrome: Launch fixed environment URL
  Chrome->>Edge: GET viewer with Chrome cookies
  alt No valid site session
    Edge-->>Chrome: 302 to Authentik authorization
    Chrome->>Auth: Existing sign-in flow
    User->>GitHub: Sign in or approve existing session
    GitHub->>Auth: Existing configured source callback
    Auth->>Edge: Existing outpost callback
    Edge-->>Chrome: Set site cookie and return to viewer
  end
  App->>Chrome: Establish validated message channel
  Chrome->>App: session.challenge with page instance
  App-->>Chrome: One-use native nonce
  Chrome->>Edge: GET /api/android/context?nonce=…&homeId=…
  Edge-->>Chrome: Context signed for that nonce
  Chrome->>App: session.bind with the signed context
  App-->>Chrome: Capabilities and recoverable operation summaries
```

The owner signs in to GitHub **through the existing Authentik source**. Keep all password, passkey,
MFA, GitHub consent and Authentik callback screens in Chrome. Do not collect GitHub credentials,
embed a GitHub client secret, use the agent token exchange, copy browser cookies, or turn this APK
into a second OIDC client. A first launch can require a Chrome login even if Samsung Internet is signed in.

The Authentik origin and GitHub are outside the app's trusted origin. Their normal browser chrome may
be visible while signing in. They never receive a native bridge. Preserve the existing outpost's state
validation and return handling; do not intercept or rewrite its authorization callback into an app link.

Native code performs no authenticated API uploads in version 1. The TWA page uploads using its own
same-origin session. This avoids assuming that [browser and WebView sessions are interchangeable](https://developer.android.com/develop/ui/views/layout/webapps/in-app-browsing-embedded-web)
or that an arbitrary token is accepted by [Authentik's proxy provider](https://docs.goauthentik.io/add-secure-apps/providers/proxy/header_authentication).

The principal comes from the actor resolver, `apps/api/src/core/actor.ts`, the one place that reads
identity headers. Today it reads `X-Authentik-Username`, which the edge's forward authentication sets
and replaces. The resolver gains a `principalId` read from one header chosen by API configuration,
`ANDROID_PRINCIPAL_HEADER`: `username` (the default, `X-Authentik-Username`) or `uid`
(`X-Authentik-Uid`). The choice never depends on which headers a request carries. `uid` is configured
only after the infrastructure repository confirms that the edge sets and replaces `X-Authentik-Uid` on
both hosts; until then a client-supplied `X-Authentik-Uid` is ignored, and an API test proves it.
Changing the setting later changes every principal ID, so it is made before the first release, or
together with a ledger migration that maps the old IDs. The Android endpoints
refuse (`refused`, `forbidden`) a request whose actor source is not `identity`, so the `declared` and
`default` fallbacks never authenticate an Android flow on a deployed host; the API tests supply an
identity header explicitly. An `agent` principal gets no Android context: the APK serves the owner.

Native code makes no authenticated request, so it cannot ask the API who is signed in; a principal the
page merely asserts could be any string. The API therefore signs the context with an Ed25519 key per
environment, and a binding follows one order:

1. Native code opens the channel and the page verifies its origin (§ 3).
2. The page calls `session.challenge`. Native code returns a 128-bit random nonce, one-use, which
   expires 60 seconds after issue, measured on `elapsedRealtime`.
3. The page fetches `GET /api/android/context?nonce=…&homeId=…`. The API signs the canonical context:
   `keyId`, `environment`, `principalId`, `nonce`, `lifetimeSeconds`, home fields and capabilities.
4. The page calls `session.bind` with it. Native code accepts it only if `keyId` names one of the
   flavour's accepted public keys, the signature verifies, the environment is its own and the nonce is
   its outstanding challenge, which it then consumes. Expiry is the native receipt time on
   `elapsedRealtime` plus `lifetimeSeconds` (300), so the phone's wall clock plays no part.

Every refresh repeats steps 2 to 4 with a new nonce; a nonce is never reused. A page can then bind only
the principal the API saw on its own signed-in request, recently.

The signing key has a lifecycle of its own:

- The API reads it from a secret, with its `keyId`; the owner creates one for staging and one for
  production in the infrastructure repository. Each flavour builds in a set of accepted public keys
  by `keyId`, from a file of the repository (§ 12).
- Without a configured key, the context answers 200 without `keyId` and signature and without the
  `signedContext` capability. Native code then refuses to bind (`unsupported`) and the page offers
  the normal website features only; the endpoint never answers 500 for a missing key.
- Rotation: release an APK whose accepted set holds the old and the new key, wait until it is
  installed, switch the API's secret to the new key, and drop the old key in a later APK.
- The staging API runs whichever same-repo branch was deployed last, so the staging key is treated as
  readable by branch code. That is within the threat model below. The production key lives only in
  the production API, which runs `main`.
- An API rolled back below the signed context leaves drafts locked on the phone, never deleted;
  recovery and export resume once an API with the signed context is deployed again.

Threat model: this isolates one signed-in account's drafts from another account on the same phone. It
does not protect against code served by the environment's own origin, which already acts with the
signed-in user's session and can use the bridge methods of that principal. The staging APK therefore
grants native access to whichever branch was deployed to staging last; that is why only the owner
installs it, and why the production APK binds only production's origin and key.

Context refreshes use the same authenticated home read that supplies the scene. Return a SHA-256
revision of the canonical home model from git, without media, user drafts or home settings, so a
changed magnetic declination does not invalidate an alignment; include the home model's schema
version separately (the catalogue has no version of its own: its types are part of the web release). Recheck it before a photo upload or placement Save. If the user has left the selected home,
keep that capture tied to its original home instead of silently moving it to the current one.

Use an explicit same-origin fetch with `redirect: 'manual'` for the context fetch. A redirect response
means sign-in is required; a network failure stays a connection error. Neither is an upload success.
Rebind before recovery, before starting a new capture/edit and before each upload batch. Native binding
expires `lifetimeSeconds` after its last successful bind. An in-progress capture may finish
writing under its already-bound principal; further reads, exports and recovery require refreshed binding.
Refresh context every two minutes while an Android capture/AR flow is visible, and on foregrounding;
cancel that timer when the flow is hidden/ended. Before an explicit export/share, refresh context again.
The already-open native camera has only its operation's write capability until Close; it does not gain
access to other drafts when the browser binding expires. Keep a blocked draft if authentication expires.
Finish persisting an AR frame before offering sign-in;
ending AR for login requires locating again, from walk mode, when a new session starts.

On explicit logout, clear the native binding, delete the page's browser-storage records of that
principal (§ 4), close outstanding channels, release camera resources and
use the environment's existing Authentik logout route. Keep pending photos locked. On a different account's
return, show only that account's records; never transfer an old account's capture into a new account's upload.

### 3. Digital Asset Links and deep links

Serve `/.well-known/assetlinks.json` on **each environment** without authentication or redirects, with
JSON content type. This is a narrow infrastructure exception, not a public API or APK download. Authorize
only that environment's release package and signing fingerprint, with both
`delegate_permission/common.handle_all_urls` and `delegate_permission/common.use_as_origin`.
[Android verification requirements](https://developer.android.com/training/app-links/configure-assetlinks)
apply independently to both APKs. The file is not part of the web chart: staging runs whichever
branch or tag was dispatched last, so an older one could drop the file or restore an old
fingerprint, and Chrome's verification of the staging app would fail in the middle of a device run. The independently pinned distribution service of § 12 serves it instead,
and the edge routes exactly `/.well-known/assetlinks.json` to that service without forward
authentication. Its statements come from one file of this repository, `apps/android/apps.json`: each
environment's package, origin and public certificate fingerprint, none a secret. CI checks every
built APK against the same file. Both keys exist from the start (§ 12), so both files
name their package and fingerprint from the first distribution release; a statement authorizes an
app to open its origin, it publishes no APK. Production serves its file once the owner has routed
the path there, with the first authorized production release.

Native code validates the exact environment origin before opening a messaging channel. Fix source and
target origin; verify the channel's initial web message. The page accepts a port only from a top-level
`message` event whose origin is the app origin Chrome reports for this environment's package (the
feasibility slice records its exact form), and only while it has no bound channel. Reject cross-origin frames, arbitrary intents,
unknown operations and messages after navigation until a new channel/binding is established. Do not
use a wildcard trust rule for `*.nntin.xyz`.

Verified app links cover only `/`, `/catalog` and `/catalog/…`. Exclude `/api`, `/downloads`,
`/outpost.goauthentik.io`, verification files and native control artifacts. Return paths must parse as
existing app routes with recognized bounded query state. Strip auth parameters, native launch nonces
and unknown return URLs before a normal share/deep link is generated.

An incoming link restores the intended home/catalogue item after authentication. Entering AR always
requires a fresh user press. A link never automatically acquires the camera or starts an immersive session.

### 4. Native bridge contract

Use a small versioned JSON protocol over the TWA MessagePort. Share schema fixtures between TypeScript
and Kotlin; generate or validate the Kotlin representation against the same JSON schemas in CI. Use
decimal strings for integer nanosecond values to avoid JavaScript integer precision loss.

```ts
interface NativeRequest {
  protocol: 1;
  id: string;
  pageInstanceId: string;
  method: string;
  params: unknown;
}

type NativeResponse =
  | { protocol: 1; id: string; ok: true; result: unknown }
  | { protocol: 1; id: string; ok: false; error: { code: string; message: string } };
```

The following interface names/fields form the shared API boundary. Matrix arrays are finite,
column-major Three.js matrices of exactly 16 elements; quaternion arrays use `[x,y,z,w]` and must
normalize to unit length. The implementation schemas enforce lengths, enums and integer bounds.

```ts
interface AndroidContextQuery {
  nonce: string; // from session.challenge
  homeId?: string;
}

interface AndroidContext {
  environment: 'production' | 'staging' | 'development'; // the app accepts only its own
  principalId: string;
  nonce: string; // echoed from the query
  lifetimeSeconds: number; // 300; native expiry counts from its own receipt time
  issuedAt: string; // ISO timestamp, informational only
  keyId?: string; // absent when the API has no signing key
  signature?: string; // Ed25519 over the canonical context without this field
  homeId: string | null;
  homeRevision: string | null;
  homeSchemaVersion: number; // of the home model; the catalogue has no version of its own
  maxUploadBytes: number;
  capabilities: {
    // absent means unsupported; unknown keys are ignored
    signedContext?: 1;
    captureIdempotency?: 1;
    photoCaptureMetadata?: 1;
    photoRollProjection?: 1;
    placementCommandIdempotency?: 1;
  };
}

type ReceiptLookup<R> =
  { status: 'none' } | { status: 'committed'; resource: 'present' | 'removed'; receipt: R };

interface CaptureReceipt {
  captureId: string;
  photoId: string;
  homeId: string;
  environment: 'production' | 'staging';
  principalId: string;
  inputSha256: string;
  metadataSha256: string;
}

interface PlacementCommandReceipt {
  commandId: string;
  environment: 'production' | 'staging';
  principalId: string;
  method: 'POST' | 'PATCH';
  route: string; // canonical route, e.g. /api/homes/:homeId/placements/:id
  requestSha256: string;
  homeId: string;
  placementId: string;
  version: number; // the placement version this command produced
  response: unknown; // the stored original response body, validated by its route schema
}

interface XrCaptureEvidence {
  sessionId: string;
  alignmentId: string;
  referenceSpace: 'local-floor';
  homeFromXr: number[];
  xrFromCamera: number[];
  viewQuaternion: number[];
  projectionMatrix: number[];
  frameTimeMs: number; // XR RAF time, not sensor exposure time
  performanceTimeOriginMs: number;
  sensorExposureTimestampNs: null; // not exposed by this WebXR path
  emulatedPosition: false;
  cameraWidthPx: number;
  cameraHeightPx: number;
  imageFromCameraPixels: number[]; // finite 3x3 pixel transform
}
```

`GET /api/android/context?homeId=<id>` validates the requested home and current user's access. Without
the optional query it returns principal/capabilities with null home fields, permitting recovery/export
even if a capture's home has been removed. New capture, AR and placement Save require a valid selected
home. Its snapshot/revision must agree with the scene read, or the page reloads/re-aligns.
The photo provenance wrapper additionally carries `version`, `source`, `captureId`, `takenAt`,
`imageWidthPx`, `imageHeightPx`, `poseSource` (`manual/native-sensor/xr-frame`), `homeRevision` and
optional `xr` evidence. A web camera-frame capture has `xr`; a native still does not. Store no raw
IMU stream, room map, depth image or AR session recording. The receipt routes answer 200 with a
`ReceiptLookup` of `CaptureReceipt` or `PlacementCommandReceipt`: `none` when nothing was committed
under the key, `committed` otherwise. Only that typed `none`, read right after a context fetch that still advertises the receipt
capability, proves that a retry with the frozen snapshot is safe. Any 404 or other failure of the
lookup, or a missing capability (an API rolled back to a release without the route), holds the draft
and retries neither the lookup's write nor the upload until a later context advertises it. An identical
photo retry returns 200 only after matching principal, home and both submitted hashes.

Photo/placement receipts survive ordinary deploys and have no cascading deletion dependency on their
resource. If the committed resource was removed or purged before local recovery, the receipt lookup
still answers `committed` with `resource: 'removed'` and the receipt; the page marks the draft uploaded,
keeps the local copy for explicit export/discard and never recreates the resource. A retry under that
key answers the same receipt, so an old retry cannot resurrect an intentionally deleted resource.

The native host supplies the environment, APK version code/name, protocol range and method capabilities.
The page supplies a fresh page-instance UUID and authenticated context. Never infer native authorization
from a URL parameter, user agent or global JavaScript name. All handlers validate shapes, finite numeric
values, sizes, principal ownership and operation state before use.

| Method family                                                                | Contract and ownership                                                                             |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `session.challenge`, `session.bind`, `session.clear`, `app.info`             | Issue a one-use nonce, bind the principal of a context signed for it, revoke, return capabilities  |
| `operations.prepare`, `operations.list`, `operations.get`                    | Durable launch/checkpoint record; prepare returns a one-use, expiring intent nonce                 |
| `captures.list`, `captures.get`, `captures.update`                           | Current principal's summaries and editable draft metadata; no automatic upload                     |
| `files.begin`, `files.append`, `files.commit`, `files.read`, `files.release` | Typed private handles; sequential chunks, byte length and SHA-256; reject paths and arbitrary URLs |
| `captures.freezeUpload`, `captures.acknowledge`, `captures.discard`          | Freeze upload bytes/metadata, record validated server receipt, explicit discard                    |
| `surfaces.prepare`                                                           | Validate and atomically cache the current web camera-control bundle                                |
| `preferences.get`, `preferences.set`                                         | Device orientation and haptics preferences                                                         |
| `haptics.perform`                                                            | Named selection/impact/success/error patterns; respect system and app preferences                  |
| `files.export`, `files.share`                                                | User-activated Android document picker/MediaStore/ShareSheet for an owned file                     |
| `device.thermal`                                                             | Current thermal status and capability; no invented headroom when unsupported                       |
| `vision.capabilities`, `vision.analyze`                                      | On-device labels and objects of an owned capture; results only, never pixels (§ 9a)                |

The `edits.put`, `edits.list`, `edits.get`, `edits.acknowledge` and `edits.discard` methods own durable
AR edit drafts and their Save command/receipt state. They use the same principal/environment checks;
updating a preview draft never writes to the server or feeds the existing autosave queue.

Native-only camera-surface methods are `camera.capabilities`, `camera.capture`, `camera.focusAt`,
`camera.zoom`, `camera.torch`, `camera.exposure`, `camera.close`, and `vision.stream.start` and
`vision.stream.stop` with their `vision.frame` event (§ 9a). Scope them to the active operation.
They are not general camera access for arbitrary browser frames.

Messages are asynchronous. Retry a request with the same ID only if its method is idempotent; native
code deduplicates side-effecting requests by operation/capture ID. Disconnection rejects browser promises
with `channel-lost` but does not cancel or delete a durable capture. On reconnect, reconcile using
`operations.list`/`captures.list`, not a remembered promise. Native events are hints and may be missed.

Only native code can open the TWA channel, and only for a Custom Tabs session it holds. If the
companion process dies while Chrome keeps the TWA visible, the new process holds no session for that
tab, and the only way back is a relaunch of the TWA, which reloads the page. The page detects the loss
by a failed request or a missed reply to `app.info`, sent by `scope.every` while bound, and publishes
`data-app-native=lost`. It never reloads by itself: it shows that phone features are disconnected,
keeps everything in memory, and offers **Reconnect**, a user-activated link to the launcher with the
safe return route. Before that link is enabled, the page writes what it can to browser storage (the
viewer checkpoint, an AR edit draft in home coordinates), keyed by environment and the `principalId`
of its last verified context; origin storage is shared by every account of the Chrome profile. After
the relaunch, only a freshly bound signed context of the same principal moves those records into the
ledger (`edits.put`), after which the page deletes them; another principal never reads them, and an
explicit logout deletes them. The ledger stays the one owner of drafts. An AR frame that was not yet
committed natively stays in memory, with a browser export offered; Reconnect warns that it ends AR and
discards that frame unless it was exported. After the relaunch, the page reconciles from the ledger.

For transfers, each append includes handle, offset and base64 bytes. The acknowledgement identifies
the accepted offset; duplicate identical chunks are accepted, conflicting offsets/data are rejected.
Commit verifies complete length and digest before publishing a file. Never send a whole JPEG as one
postMessage: TWA transport crosses Android IPC. Do not serve a localhost HTTP file server or expose
unrestricted `content://` or `file://` paths to Chrome.

These bridge error codes are local to the MessagePort; an API failure keeps its `kind` from `failureOf`.
Use stable errors: `unsupported`, `invalid-request`, `not-authorized`, `permission-denied`,
`permission-blocked`, `cancelled`, `busy`, `camera-unavailable`, `storage-full`, `integrity-failed`,
`expired-operation`, `channel-lost`, `stale-model`, `tracking-lost`. Cancellation is a normal outcome.
Log identifiers/error codes only, with no photo bytes, notes, cookies, OAuth state or launch nonces.

### 5. Native camera control surface and activity launch

The web build emits a dedicated camera-control bundle: HTML, CSS, the necessary classic Sakuga scripts,
and a manifest containing web release, surface protocol, entry file, sizes and SHA-256 for every file.
It contains no home data or photos. The authenticated page fetches it from its own frontend and transfers
it through the bridge. Native code checks allowed names, bounds and hashes, rejects archive traversal,
then atomically installs it. Keep the last compatible complete bundle and an APK factory bundle.
An interrupted update never replaces the working bundle. A new activity uses the current compatible
bundle; an already-open activity keeps the one it started with.

This small cached control surface is the only downloaded native web surface. Its interface can change
with a web deployment, but new camera methods still require an APK. There is no independent OTA vendor
or second frontend release channel. If the web surface requires unavailable methods, retain a compatible
surface and offer an APK update instead of opening a broken camera.

Load it over a private, app-owned [WebViewAssetLoader origin](https://developer.android.com/develop/ui/views/layout/webapps/load-local-content),
with no network navigation. Use [origin-restricted WebView messaging](https://developer.android.com/develop/ui/views/layout/webapps/native-api-access-jsbridge).
Only the camera operation's methods and files are exposed. The surface has no browser cookies, GitHub
login or direct API access; it does not need them. Its transparent controls sit over `PreviewView`.
The WebView disables file and content access, uses no `addJavascriptInterface`, blocks every navigation
and accepts messages only from the asset-loader origin. The bundle's trust equals the environment
origin's: a compromised origin could change the controls, but they only reach the methods of the one
operation they were opened for.

Do not start a new native activity from an arbitrary postMessage callback. Prepare its context first,
then present a real, user-activated Sakuga link with an explicit package-scoped `intent:` URI. Only an
opaque prepared-operation nonce crosses this URI. The receiving activity validates and consumes it,
then loads context from its own ledger. Unknown/expired/replayed launches do not open the camera.
This follows [Chrome's intent gesture requirement](https://developer.chrome.com/docs/android/intents)
and avoids depending on a background activity-launch exemption.

### 6. Native still capture and recovery

Declare only the permissions used by this release: camera and vibration. The app has no network
permission (§ 9a): Chrome does the viewer's networking. Use Photo Picker/document APIs without broad media/storage
permission. Do not request microphone, location, notifications, background camera or APK-install
permission. The APK's native-camera grant and Chrome's per-origin XR/camera grants are independent;
explain each at its own entry point and never claim one automatically grants the other.

Entry flow outside AR:

1. Preserve the current figure pose, camera mode, level, photo request, subjects, note, tags, selection,
   panel and safe return route in a native operation. Fetch/check context and prepare the control bundle.
2. Stop the in-page camera if running and suspend the 3D view. Only after media tracks have ended may
   the native camera launch link become actionable.
3. The user opens CameraX. Request `CAMERA` in context; a refusal returns to the viewer with gallery
   and browser alternatives. No microphone or location permission is requested.
4. Bind `Preview` and `ImageCapture` to the camera activity lifecycle. Default to the rear main camera,
   normal photo capture, quality-oriented stills, no beauty/filter mode. Query supported resolution,
   zoom range, torch and exposure controls; do not promise Samsung Camera's computational processing.
5. Provide a Sakuga shutter, Close, zoom control, torch/flash choice and exposure control when supported;
   tapping the preview sets focus/metering through `PreviewView` coordinate conversion. Disable unavailable
   controls. Haptics acknowledge actual capture persistence rather than a failed shutter request.
6. On shutter, allocate capture UUID, persist `capturing` metadata first, write the result to a private
   temporary file and normalize its orientation. Never set `ImageCapture.Metadata` location; the
   normalized JPEG keeps only the identity orientation tag: it carries no EXIF GPS, device or
   date-time tags. `takenAt` lives only in the ledger's provenance object and the upload's `meta`; it
   never goes into an exported or shared file. Persist complete pose/image metadata and final digest
   as `persisting` before publishing the file. Sync it, atomically rename it, and commit `ready`.
   Recovery can then distinguish a complete published file from an interrupted, unverified write.
7. Return to the viewer's review sheet. Show “Saved on this phone” only after the durable native commit.
   Upload is a separate explicit action. Keep a copy if connection/sign-in/upload fails.

[CameraX controls](https://developer.android.com/media/camera/camerax/configuration) determine the
available control ranges; [capture-to-file](https://developer.android.com/media/camera/camerax/take-photo)
is used instead of a giant in-memory result. Freeze the manually specified model position while the
native camera is open. Native sensors may measure orientation at capture in sensor mode, with their
source/timing recorded; they do not measure the photographer's displacement. The review sheet can
correct the resulting pose through the existing controls.

```mermaid
stateDiagram-v2
  [*] --> Prepared
  Prepared --> Capturing: user opens camera and presses shutter
  Prepared --> Cancelled: close before capture
  Capturing --> Persisting: image received
  Persisting --> Ready: file sync and ledger commit
  Capturing --> Failed: no image
  Persisting --> Failed: storage or integrity failure
  Ready --> Uploading: Save photo
  Uploading --> Uploaded: verified server receipt
  Uploading --> AuthRequired: sign-in expired
  Uploading --> Retryable: connection or server failure
  Uploading --> Refused: refused failure, nothing committed
  Uploading --> Conflicted: key holds a different upload
  AuthRequired --> Ready: same principal signs in
  Retryable --> Ready: retry selected
  Refused --> Ready: draft corrected and unfrozen
  Ready --> Discarded: explicit discard confirmed
  Retryable --> Discarded: explicit discard confirmed
  AuthRequired --> Discarded: explicit discard confirmed
  Refused --> Discarded: explicit discard confirmed
  Conflicted --> Discarded: explicit discard confirmed
  Failed --> [*]: dismissed
  Uploaded --> [*]
  Discarded --> [*]
  Cancelled --> [*]
```

The ledger, not the activity result callback, owns the result. Register any [Activity Result callbacks](https://developer.android.com/training/basics/intents/result)
unconditionally on recreation. Use `ViewModel`/saved state only for small transient UI state and IDs;
keep files and complete capture context in the ledger. A lifecycle teardown releases CameraX.

| Interruption                                      | Required recovery                                                                                                    |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| User closes before shutter                        | Mark cancelled, release camera, restore viewer checkpoint                                                            |
| Activity recreated before shutter                 | Restore controls/operation; no duplicate capture                                                                     |
| Process killed while writing                      | Reconcile ledger and temporary files; publish only a complete verified image; otherwise say capture did not complete |
| Kill after file rename but before row is ready    | Recover complete file using prepared metadata and digest; do not silently orphan/delete it                           |
| Chrome/TWA reclaimed while native camera is open  | Relaunch the fixed origin and safe return route; reauthenticate if necessary; recover by capture UUID                |
| Companion process killed while the TWA is visible | Page shows `lost`, keeps state, offers Reconnect (a relaunch); in AR, warns that it ends AR and holds the frame      |
| Channel/event lost after capture                  | Next authenticated handshake lists the ready draft exactly once                                                      |
| User signs out or changes account                 | Keep the draft locked under its original principal                                                                   |
| Phone reboot                                      | Recover the same ready drafts after sign-in; never reopen the camera automatically                                   |
| Application update                                | Migrate ledger additively and retain pending files; signing/app identity must preserve installation                  |

After capture or Close, finish back to the caller when it is present. If the caller was reclaimed,
provide “Return to viewer” and relaunch through the app's launcher with the recorded safe route and
operation ID. Never assume the old Chrome DOM survived. Reconcile UI from durable state and remove the
operation parameter with history replacement. Neither returning nor reconnecting repeats the shutter.

### 7. Orientation, image rotation and screen-awake policy

Expose **System**, **Portrait** and **Landscape** in Tools; System is the default. Store the preference
per installed app. The launcher passes it to Chrome at launch with the TWA intent builder's screen
orientation; the launcher's own manifest orientation does not control Chrome's activity. A change while
the TWA runs is applied by the page with the Screen Orientation API when permitted, and otherwise takes
effect at the next launch. The native camera applies it to its own activity. Return an honest
unsupported/denied result if the browser or window mode refuses the lock.

| Preference | Chrome action                          | Native camera action                                        |
| ---------- | -------------------------------------- | ----------------------------------------------------------- |
| System     | `screen.orientation.unlock()`          | Follow the system/user rotation policy                      |
| Portrait   | `screen.orientation.lock('portrait')`  | Sensor portrait, including reverse portrait where supported |
| Landscape  | `screen.orientation.lock('landscape')` | Sensor landscape, allowing either landscape direction       |

Camera output rotation is independent of the UI lock. Update CameraX target rotation using physical
orientation/display changes, including 180-degree rotation where no activity recreation occurs.
Snapshot target rotation at capture, then normalize JPEG pixels exactly once and write an identity
EXIF orientation. Compute any derived FOV for the normalized image and its actual crop/zoom. Test both
landscapes, portrait/reverse portrait and a UI locked while the phone turns.
[CameraX rotation guidance](https://developer.android.com/media/camera/camerax/orientation-rotation)
is the reference for implementation.

In AR, let WebXR update the view/projection for each frame. Reflow the Sakuga DOM overlay on rotation;
do not also apply DeviceOrientation camera rotations. A layout or viewport resize preserves alignment
and pending model-space edits while the XR session remains valid. If the browser ends/replaces the
session during a rotation, retain drafts and locate again, from walk mode, in the new session.

Use a web screen wake lock only while AR/capture is active in Chrome; release it on hide/end and
reacquire on a visible active session where supported. Use `FLAG_KEEP_SCREEN_ON` only while the native
camera preview is visible. Ordinary idle viewing follows existing power behavior. Both settings are
cleared on teardown; no permanent wake lock or background camera service is introduced.

### 8. AR entry, rendering and alignment

Add an AR action in Tools and on eligible catalogue furniture pages. Gate it on secure context,
`navigator.xr.isSessionSupported('immersive-ar')`, the current native bridge and supported scene content.
Permission prompts originate from the user's AR press. Locating needs ARCore depth (§ Locating in
the home), so the AR view **requires** `local-floor`, `hit-test`, `dom-overlay` and `depth-sensing`,
the latter with `usagePreference: ['cpu-optimized']`, `depthTypeRequest: ['raw', 'smooth']` and its
data-format preferences; it requests
`camera-access` (the hands and photography), `anchors` and light estimation as optional. There is
no retry without depth: a session that cannot be granted CPU-optimised depth, or that reports
another `depthUsage`, ends and AR says it is **unavailable on this phone** because it cannot
locate the user. The owner decided against a fallback (no manual alignment, no markers); such a
phone is a case for deciding again, not for a weaker mode. If camera access is declined or
unavailable, walking and placing by hit test still work, while the hands and AR photography are
clearly disabled. Missing required features block the AR view.

Use a lazy XR view and the existing scene's catalogue geometry and finishes. Do not export the house
to a second native renderer. Use the fast tier, existing phone texture budgets and one active WebGL
context; let the XR animation loop own frames while immersive: per-frame work runs in the renderer's
XR loop with its `XRFrame`, and any callback the app registers on the session is cancelled by the AR
view's scope. Suspend normal orbit/walk input and on-demand frame scheduling until XR ends. No beautiful/path-traced pass runs during AR.

The [Google WebXR requirements](https://developers.google.com/ar/develop/webxr/requirements) cover
device/runtime eligibility. Depth is checked at runtime: the S23's native ARCore depth eligibility
is not proof that a particular WebXR session grants it (the S23 runs of § 9b did grant it,
CPU-optimised). Depth is used only for locating's checks, so it does not occlude: real objects do
not hide model furniture, and occlusion is a later design if it is wanted. Lighting estimation
changes presentation only; model geometry and dimensions remain authoritative.

Keep the AR controls in a Sakuga DOM overlay: mode, the look, hands, locating status, shutter,
Save placement, Discard and Exit. Consume overlay selection events so tapping a control does
not also place furniture behind it. [DOM overlay behavior](https://immersive-web.github.io/dom-overlays/)
must be tested with actual touch and reduced motion.

Keep the one Sakuga effects canvas/clock owned by the HUD inside the active DOM overlay root, and
restore its normal host on exit. Do not create a second effects loop or leave an opaque scene canvas
covering the camera in the overlay. The native camera surface has its own process-local Sakuga instance,
which stops with that surface; it does not load the Three.js viewer.

#### Locating in the home

AR finds where the user is in the model by itself: a rough start from walk mode, a first fix
by matching the walls the phone sees against the model's walls, and occasional checks that catch
the drift of tracking while the user walks through the home, inside and out. There is no manual
alignment and no fallback such as printed markers: if locating does not work on the S23, the owner
decides again (the owner, 2026-12-04).

**What it covers.** The whole house from outside, with its terrain, outdoor areas, fences and
outbuildings, and the souterrain apartment inside. The ground-floor and attic interiors are out of
scope of the model (only their floors and windows as seen from outside exist), so AR shows them
from outside only and cannot locate inside them.

**The frames.** Let `H` be home coordinates and `X` the session's `local-floor` space. Locating
estimates the rigid transform `T_XH` (called the alignment elsewhere in this document) that maps
home points into XR points: a rotation about the vertical (gravity is shared, so only yaw), a
horizontal translation and a height offset; scale is 1.

```text
T_XH = [ R(yaw)  t ]        scale = 1
       [ 0       1 ]
pX = T_XH * pH
T_HCamera = inverse(T_XH) * T_XCamera
pH_furniture = inverse(T_XH) * pX_furniture
```

Use rigid-matrix routines and test the forward and inverse identities. All values stay in the
local home and XR frames: no geographic position, no compass.

1. **The start, from walk mode.** The user walks the figure to where they really stand and turns it
   the way the phone looks, as for a photo ([walking.md](../walking.md)), then starts AR. The
   figure's pose (position on its level, eye height, yaw) and the camera's first pose in `X` give
   the first `T_XH`: yaw from the two headings, translation from the two positions, height from the
   level's floor (inside) or the terrain under the figure (outside) against the floor that hit tests
   find. Its uncertainty is a design default of 0.5 m and 15°, which the measurement sets.
2. **The map.** The model's vertical surfaces as plan segments, with a distance field on a 5 cm grid
   for fast scoring: the walls of the figure's level (both faces of each wall), the building's
   exterior faces, fences (not the see-through chain-link and trellis kinds, which depth passes
   through), outbuildings, and later the retaining edges of terrain patches (the first measurement's
   map has none). Openings are cut
   out, and window spans are left out (glass returns no reliable depth). Each segment carries the
   provenance of its geometry, which weighs its matches: measured walls (within about 5 cm) more
   than geodata, and geodata more than estimated-from-photo. Furniture is approximate and is not in
   the map; it is only drawn.
3. **Wall points from ARCore depth.** Chrome's WebXR depth sensing on Android is ARCore's Depth
   API, handed to the page as a CPU-optimised depth image (160 × 90 on the S23). Locating asks for
   ARCore's **raw** depth (`depthTypeRequest: ['raw', 'smooth']`): raw depth is not smoothed over
   time, so wall edges stay sharp and a point is where the wall was in that frame, which makes the
   match more accurate than the smoothed depth the hands measured (§ 9b). Where the browser offers
   only smoothed depth, locating uses that and the report says so. ARCore runs only inside Chrome's
   WebXR session: the app's own ARCore cannot run beside it, because the session owns the camera
   (§ 9). During a check, the depth image becomes points in `X` through the view's projection and
   the depth image's own transform. Points between
   0.3 m and 2.0 m above the floor and 0.5 m to 5 m away are kept, projected onto the plan through
   the current `T_XH`, and thinned to one per 5 cm cell. Floor, ceiling, low clutter and far points
   drop out.
4. **The first fix.** The user looks around for a few seconds. A correlative search over position
   (±1 m in 5 cm steps) and yaw (±20° in 1° steps) around the start scores each pose by the weighted
   share of wall points within 5 cm of the map, and point-to-line refinement on the best poses
   follows. The fix is accepted when the share of matching points is at least 60 % and the best pose
   beats the next distinct one clearly (a square room matches itself turned by 90°: the start's yaw
   breaks that tie). Otherwise the page asks to look at more walls. The fix runs off the frame loop,
   spread over frames, so AR keeps its frame rate.
5. **Walking.** The model is drawn from the tracked camera through `T_XH`: rooms, openings,
   furniture and the outside move past as the user walks. Between checks, the phone's own tracking
   carries the pose.
6. **Checks.** Depth runs only for checks, because the hand skeleton is shakier while it runs
   (§ 9b). A check resumes depth sensing for about a second (`resumeDepthSensing`, then
   `pauseDepthSensing`; where they are missing, depth stays on and its reads are taken only during
   checks), gathers wall points and refines `T_XH` in a small window (±0.3 m, ±5°) around the
   current one. Checks run every 10 s, after 2 m walked, on entering another room or area, and after
   a tracking reset. A correction is accepted only with enough matching points and inside the
   window; it is applied over about a second, so the model never jumps. Corrections that keep failing pause edits and say so; they never warp the model.
7. **Levels and steps.** The height offset follows the floor of the room or the terrain under the
   user, matched against floor hit tests, so stairs, the sunken entry and slopes keep the model on
   the real ground.
8. **Resets and interruptions.** A reference-space `reset` applies its transform when it carries one
   and then runs a check with a wider window; a hidden page or a null pose pauses edits until a
   check succeeds again. A new session starts from walk mode again.

**The look.** The model replaces the camera picture and is drawn as walk mode draws it: the same
scene, at the phone's fast tier, with the phone's pose as the camera. The camera picture shows only
until a position exists. An opaque model hides real obstacles, and the model's furniture is
approximate: the user keeps the way clear.

**Hands.** Hands are on in AR by default once a fix exists and are drawn as a hand in the model;
they can be switched off in the AR options (§ 9b, Options). A grab moves a placement of the model
as a draft; Save writes it (below). Locating keeps correcting while an item is held: a correction
is blended in, and the item follows the hand.

**The published state.** `data-app-xr` reads `checking`, `scanning` (looking for the floor),
`aligning` (the first fix is running), `aligned` (located), or `paused`.

```mermaid
stateDiagram-v2
  [*] --> Checking
  Checking --> Scanning: capabilities granted, start pose from walk mode
  Checking --> Unavailable: capability or permission failure, or no CPU-optimised depth
  Scanning --> Aligning: floor found
  Aligning --> Aligned: first fix accepted
  Aligning --> Aligning: too few matching walls, look around
  Aligned --> Aligned: check accepted, correction blended in
  Aligned --> CapturingFrame: shutter and valid tracked frame
  CapturingFrame --> Aligned: frame copied and durable photo queued
  Aligned --> Paused: tracking lost, page hidden or checks keep failing
  Paused --> Aligned: a check succeeds again
  Paused --> Aligning: reference reset without a usable transform
  Aligned --> Ended: Exit or runtime session end
  Paused --> Ended: session ends
  Ended --> Checking: user starts AR again from walk mode
```

Use `visibilitychange`, session `end`, reference-space `reset`, null viewer pose and
`emulatedPosition` to stop pose-dependent actions. WebXR does not expose ARCore's own confidence
states: the only confidence shown is the check's own share of matching points, as a number, never
as a percentage of certainty. An absent or emulated pose disables photo and Save.

**Measurement first.** As with the hands, the measure page measures locating on the S23 before
the AR view is built: a "Locate" step that takes the start from the walk mode of the same tab,
draws the map's segments over the camera, and records the time to the first fix, the share of
matching points and the margin to the next pose, each check's correction, and the error at known
points (room corners, doorways, building corners outside) where the user taps "I am here",
before and after corrections, on a walk through at least two rooms and outside. It probes whether
`pauseDepthSensing`/`resumeDepthSensing` and plane detection exist, and which ARCore depth type
(raw or smooth) the session was granted. The gates and the results go
into this section after the owner's run.

**The first run (2026-12-04).** AR ran well on the S23 (58 s, 32 ms a frame median, depth granted
as CPU-optimised **smooth** depth, not raw), but no first fix came, from starts in the kitchen, the
corridor and the living room: 400 wall points each time, without a pose matching 60 % of them.
The run recorded neither the attempts nor their matching share; the page now records every attempt.
The owner judged the rooms too cluttered and the model not yet accurate enough. That is a
circle: automatic locating trusts the model's walls, and AR is wanted precisely to find where the
model is wrong.

#### Re-evaluating locating

The owner chose option 2 (Decision, below). The model is a close sketch of the home, not yet exact, and the
rooms hold furniture and clutter in front of the walls. Ways forward:

1. **Align by hand, then compare.** The user taps a known floor corner and a second point along one
   of its walls, which gives `T_XH` directly (the rigid transform above, from two points and
   gravity). It needs no accurate model and no wall points: the user chooses features they know.
   AR then shows the model over the real room, and every gap between a model wall and the real
   one is a thing to fix in the model, measured in place. Drift is corrected by aligning again on
   another corner. This brings back § 8's manual alignment, which the owner had ruled out as a
   fallback; here it is the way in, while the model is a sketch.
2. **A tolerant match.** Keep the automatic fix, loosened for clutter and an inexact model: points
   count as matching within 15 cm instead of 5 cm; only the half of the points nearest to a wall
   is scored (a trimmed match), so clutter in front of the walls drops out; only walls at least
   1 m long are in the map; a full turn is collected before searching; the window grows to ±2 m;
   and the acceptance falls to about 35 % with a clear margin. Each loosening makes a wrong fix
   more likely in a symmetric or sparse room, and none of them repairs a wall the model has in
   the wrong place: they hide it.
3. **Both.** Align by hand to start (option 1). Once the model has been corrected near where the
   user walks, tolerant checks (option 2) catch the drift, and later automatic starts become
   possible again.
4. **Wait for a better model.** Improve the model from photos first and run the present matching
   again. AR does not help with that improvement.

**Decision (owner, 2026-12-04): option 2, a tolerant match; no alignment by hand.** Locating
stays automatic. The measure page builds the tolerant match next and measures it on the S23 before
the AR view uses it:

- **Scoring that forgives:** a point counts fully within 15 cm of a model wall and partly up to
  30 cm, instead of all or nothing at 5 cm, so a wall the model has a little off still pulls the
  pose to it.
- **Clutter left out:** points farther than 30 cm from every model wall at a pose add nothing and
  take nothing; the score is still divided by all the points, so a pose cannot win by explaining
  fewer of them.
- **Only long walls:** wall faces shorter than 1 m leave the map; door reveals and short returns
  are where a sketch is least exact.
- **A full turn:** the first fix collects points until the user has turned through about 300° (or
  for 12 s), so walls on every side constrain the pose.
- **A wider window, searched coarse to fine:** ±2 m and ±30° in 10 cm and 2° steps, then 5 cm and
  1° around the best few poses, spread over frames as before.
- **Acceptance:** 35 % with a margin of 0.08 over the best pose that is at least 0.6 m or 15° away
  (twice the scoring's reach, so a neighbour of the best pose does not count as a rival); checks
  use the same scoring in their small window and accept at 35 %.
- **Both scores in the report:** each attempt records the strict share (5 cm) beside the tolerant
  one, so the run shows what the loosening bought.

The risks stay as written in option 2: in a symmetric or sparse room a wrong pose can win, and
the tolerant match places the model where it fits best, not where a wrong wall is. The margin
and the "I am here" taps are what tell.

**The second run (2026-12-04), with the tolerant match.** Four sessions on the S23, AR again
smooth (about 32 ms a frame), depth granted smooth even where raw was asked. The tolerant match
reached 50 to 59 % (strict 13 to 23 %), but its margin over the next distinct pose was 1 to 8 %,
and the best poses scattered from 18 cm to 2.3 m and from 10° to 33° away from the start. One
session fixed (56 %, margin 8 %, moving the start by 91 cm and 17°) and then rejected all three
checks as outside their window. The report cannot say whether the depth points, the start or the
model are at fault. **Next: record a session and replay it offline**
([locate-recording.md](locate-recording.md)): the measure page records the camera picture and
every frame's data as a download on the phone, the owner copies the file to the agents' machine,
and a replay harness runs the matcher on it with other parameters until it separates the right
pose.

#### The AR view: walking and placing

AR starts from walk mode and, once located, is one view with two uses:

Its first slice is built into the Locate step of the measure page
([android.md](../android.md#locate-the-measurement), The home and the cube): the home drawn as
simple shapes through the live alignment, and one cube that a pinch carries through the rooms,
stopped by walls and placed pieces. It saves nothing; placing real furniture follows below.

**Walk the home.** The model is drawn where the real home is: the souterrain's rooms, openings and
furniture inside, the building, terrain, outdoor areas, fences and outbuildings outside. The user
walks through it and sees each room and its furniture as they pass. The model replaces the camera
picture (§ Locating in the home). The view does not edit walls, openings or finishes; the house's
geometry is fixed.

**Place furniture.** Select a catalogue type or an existing placement and move it at scale 1:
with the hand (§ 9b), or by hit tests on the real floor. Support translation and rotation, with a
floor contact indicator. No pinch-to-scale model geometry. Start with floor-mounted furniture;
disable unsupported mounting with an explanation. Keep the default parameter and validation rules
of the existing editor.

Without a fix, nothing can be placed and photos needing a home pose are disabled. On Save,
transform the item into home coordinates and reduce it to the placement's fields: `x`, `z`, the
rotation about `+y` as `rotationY`, the located level and floor mounting; any tilt from a hit test
is dropped. Run existing placement validation and call the existing placement API with its version,
through `attempt` of the save path. Show the saved item only after a
validated response. A 409 retains the local draft and offers the current server placement for review.

Save uses the existing environment's draft/seed semantics from [userdata.md](../userdata.md). It does
not edit `home.json` or commit a seed. Before Save, refresh the home revision and placement version;
a changed model invalidates the fix and requires a new one. Preserve the unsaved model-space
draft for review. Exiting AR with a draft offers Save, Keep draft or Discard; Save is unavailable until
the fix and validation are valid. Kept drafts can be restored after a new fix.

For each explicit Save, persist a command UUID and frozen canonical POST/PATCH payload before sending
the request. Require `placementCommandIdempotency` support and use that UUID as `Idempotency-Key` on
the existing endpoint. On a lost response, query `/api/android/placement-commands/:commandId` before
retrying; identical retries must not allocate another furniture ID or history entry. Once a receipt
proves application, fetch the current placement and reconcile its version. If the seed or another
editor has since changed/removed it, show that newer state and retain the local draft for review;
do not automatically replay the older edit. This extends the current save path's reliability without
changing its validation, ID allocation, history, or seed authority.

### 9. AR photography without activity switching

AR shutter uses the camera texture belonging to the same XR view/frame as its pose. It does not start
CameraX, `getUserMedia`, the Samsung camera or a second AR session. The [Raw Camera Access specification](https://immersive-web.github.io/raw-camera-access/)
defines view-aligned camera textures; it does not promise a sensor-resolution JPEG or expose a native
exposure timestamp. Record the frame-associated pose and identify it as `webxr-camera`.

1. On shutter, require a valid viewer pose, anchor and confirmed alignment, and one available camera
   view. Allow only one outstanding shutter operation. Snapshot home revision, alignment, view pose,
   projection, viewport, camera dimensions and orientation in the same XR animation-frame callback.
2. Obtain the camera image with the session's `XRWebGLBinding`. Draw it into an application-owned
   render target while the frame/opaque texture is valid. Do not retain the browser-owned texture
   for later callbacks, mutate it or assume it can be attached directly to a readback framebuffer.
3. Produce a **clean camera photo**, without virtual furniture or HUD, for the photo evidence store.
   A separate “Share AR image” action may composite camera and virtual scene into an export. Never
   silently upload that composite as evidence of the physical home.
4. Normalize pixel orientation/crop and derive intrinsics/FOV from the matched projection and actual
   final image. For an asymmetric projection, preserve its calibrated intrinsics in provenance;
   photo overlays must use that projection, adjusted for the final crop, when viewing the original
   uncorrected pose. An explicit manual FOV correction switches to the corrected symmetric model.
5. Encode the owned image asynchronously, transfer it with the frozen pose/provenance to native
   storage, and wait for its durable commit. Keep the XR session and alignment alive throughout.
6. Show capture review in the DOM overlay. Save uploads the durable draft; closing review returns to
   the same AR view. No native activity or Sharesheet opens automatically during this operation.

The raw camera pose is `XRView.transform` in the selected reference space. Transform it into the home
frame with the confirmed alignment. Apply the same pixel-orientation transform to image calibration
and orientation; include roll in the authoritative photo pose. `takenAt` is the wall-clock capture
time; XR frame time stays separately typed. A missing matched image/pose results in no capture, not a
photo with guessed metadata. If native persistence fails, retain the in-memory image and offer retry
or a user-requested browser export, while reporting that durable device saving has not completed.

An explicit AR composite export ends AR before opening an external native Sharesheet/document picker,
after storing the composite and any edit draft. On returning, the viewer offers Start AR and manual
alignment. Cancelling the picker does not delete the saved camera photo. Plain AR photography itself
does not require this transition.

Test the exact repo Three.js release with current stable Chrome and verify a real image, not just API
presence. The [Three.js camera-access example](https://threejs.org/examples/webxr_ar_camera_access.html)
is a useful independent baseline. The reference S23 must pass AR photography before release. Other
uncertified configurations may expose placement with photography disabled when camera access is absent.

### 9a. On-device vision with ML Kit

The apps label images, detect objects and track them across camera frames with
[Google ML Kit](https://developers.google.com/ml-kit), and every inference runs on the phone. The
three are two ML Kit APIs: [image labeling](https://developers.google.com/ml-kit/vision/image-labeling/android)
and [object detection and tracking](https://developers.google.com/ml-kit/vision/object-detection/android),
whose stream mode gives a detected object the same tracking ID from frame to frame. No ML Kit cloud
API, Firebase ML or other inference service is part of the app.

#### Where inference runs

ML Kit's inference runs in the Android companion, never in the page: ML Kit is an Android library,
and its input is a camera frame or a file the companion already owns. The page and the control
surface only ask for results and draw them. AR is the one exception to the page's part: while an AR
session runs, WebXR owns the camera, so the page itself analyses the camera images WebXR hands it,
for the hands (§ 9b). That inference is not ML Kit's, and it too runs on the phone.

| Input                                     | Runs in                                         | ML Kit use                                                              | Results go to                                   |
| ----------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------- |
| Live preview of the native camera         | The camera activity, on CameraX analysis frames | Detection in stream mode: several objects, coarse classes, tracking IDs | The control surface, as `vision.frame` events   |
| A native still or an imported photo       | The companion, from the draft's private file    | Labeling and single-image detection                                     | The TWA page, as the answer to `vision.analyze` |
| An AR photo (the WebXR camera frame, § 9) | The companion, after the frame's durable commit | The same as a still                                                     | The TWA page, shown in the DOM overlay's review |
| The live AR view                          | The page, on the WebXR camera images            | None; hand landmarks with MediaPipe instead (§ 9b)                      | The AR view, in the page's memory               |

ML Kit does not analyse the live AR view. The WebXR session owns the camera while it runs, so
CameraX cannot deliver analysis frames beside it, and frames sent through the MessagePort in 96 KiB
chunks cannot hold a frame rate. Object tracking therefore exists in the native camera only, and AR
offers the analysis of a photo taken in it. Live object detection during AR is a follow-up that
needs its own proof. What does run on the live AR view is the page's hand tracking (§ 9b): its model
runs where the camera images already are.

The page never sends pixels to be analysed, with one exception that is a measurement: `vision.detect`
takes a 320 px JPEG of the AR session's camera picture, which the app's own camera cannot see, and keeps
nothing of it ([android.md](../android.md#objects-in-ar-the-comparison)). `vision.analyze` names a capture the principal owns;
native code reads that file itself. A browser-only photo (taken without the APK) is not analysed.

#### Models: bundled

| API                           | Artifact                              | Model delivery                                            |
| ----------------------------- | ------------------------------------- | --------------------------------------------------------- |
| Image labeling, base model    | `com.google.mlkit:image-labeling`     | In the APK                                                |
| Object detection and tracking | `com.google.mlkit:object-detection`   | In the APK; ML Kit offers this API in no other form       |
| CameraX to ML Kit             | `androidx.camera:camera-mlkit-vision` | No model; frame hand-over and view-referenced coordinates |

Image labeling also exists as `play-services-mlkit-image-labeling`, whose model Google Play
services downloads and updates. The bundled form is chosen for both APIs:

- it works at first launch and without a connection, with no download state to explain;
- the model changes only with the APK, so a result names one analyser version and a web rollback or
  a Play services update never changes what the phone detects;
- nothing in the feature then depends on a Play services module being present, or on the network.

The price is APK size, several megabytes per model by ML Kit's own figures. `release.json` already
records the APK's size, and this document claims no number. A new ML Kit or model version is a new
APK. A custom-trained model (ML Kit's custom variants of both APIs) is a follow-up: the base
labeler knows general things such as furniture, not this home's catalogue.

The base detector classifies an object only coarsely (five classes, one of them home goods). The
finer name of a thing comes from the labeler, run on the still.

#### Results through the bridge

`app.info` advertises `vision` among the method capabilities, with what the installed APK can do:
`{ labels: 1, objects: 1, stream: 1 }` and the analyser identifiers. Web code offers a vision
feature only when its capability is present, like every other native feature (§ 13).

| Method or event                             | Channel              | Contract                                                                                                                            |
| ------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `vision.capabilities`                       | Both                 | The analysers and their versions, the analysis size, whether the camera can bind a stream                                           |
| `vision.analyze`                            | TWA page             | Labels and objects of one owned capture; stored as its `CaptureAnalysis`; the same file and analyser answer the stored result again |
| `vision.stream.start`, `vision.stream.stop` | Control surface only | Bind or unbind the analysis use case of the active camera operation; scoped to that operation like `camera.*`                       |
| `vision.frame` (event)                      | Control surface only | The complete set of objects of the newest analysed frame; a hint that may be dropped, never a delta                                 |

```ts
interface VisionAnalyser {
  library: 'mlkit';
  labeler: string; // artifact version, e.g. image-labeling 17.x
  detector: string; // artifact version
}

interface VisionLabel {
  index: number; // position in the model's label map: the stable key
  text: string; // the model's English name, for display
  confidence: number; // 0..1, as the model reports it
}

interface VisionObject {
  trackingId: number | null; // stream mode only; null for a still
  box: [number, number, number, number]; // left, top, right, bottom
  labels: VisionLabel[];
  selected?: true; // the object the user tapped before the shutter
}

interface VisionResult {
  captureId: string;
  analyser: VisionAnalyser;
  inputSha256: string; // the analysed file
  imageWidthPx: number;
  imageHeightPx: number;
  labels: VisionLabel[]; // of the whole image
  objects: VisionObject[]; // boxes in pixels of the normalized, upright image
  elapsedMs: number;
}

interface VisionFrameEvent {
  operationId: string;
  sequence: number;
  ageMs: number; // from the frame's analysis to this event's send, on native's clock
  objects: VisionObject[]; // boxes as fractions 0..1 of the preview as the surface shows it
}
```

Native code converts a stream box into the preview's own coordinates (rotation, crop and scaling
of `PreviewView`, the same conversion `camera.focusAt` uses backwards), so the surface draws without
knowing the sensor. The two sides share no clock, so staleness is settled in two steps: native code
drops an event whose `ageMs` would exceed 500 instead of sending it, and the surface stamps each
event on receipt with its own clock, draws only the newest one and clears its outlines once
`ageMs` plus the time since that receipt exceeds 500 ms.
No frame, crop or thumbnail crosses either channel, in either direction. The schemas live behind
`@my-home/shared/android` with the other bridge shapes, and bound every list (at most five objects,
as ML Kit returns, and a fixed number of labels) and every number.

No error code is added: an APK without the feature answers `unsupported`, a second analysis while
one runs `busy`, a capture of another principal `not-authorized`.

**The Objects toggle over the surface protocol.** The control surface stays on surface protocol 1:
a new method answers `unsupported` from an older APK, and an older surface ignores what it does not
know.

- `camera.capabilities` adds `stream: true` when the camera bound preview, still capture and
  analysis as a supported combination, and `objects`, the remembered toggle: `true` or `false`.
  In battery saver it answers `false` for that camera session without changing what is
  remembered. Without `stream` the surface shows no toggle.
- `vision.stream.start` and `vision.stream.stop` take no parameters, bind or unbind the analysis use
  case of the open camera, and remember the toggle in `DevicePreferences`. Start answers once the
  analysis is bound; start while the thermal status is `severe` or above is refused with `busy`
  and remembers nothing.
- Native code sends two events, as messages without an `id`:
  `{ surface: 1, event: 'vision.frame', data: VisionFrameEvent }` and
  `{ surface: 1, event: 'vision.state', data: { state, reason } }`, where `state` is `running`,
  `paused` (from the shutter until the photo is kept) or `off`, and `reason` is `thermal` when
  the stream was stopped by heat and `null` otherwise.
- The surface publishes `data-app-vision` on its body: `off`, `starting` (from the tap until
  start answers), `running`, `paused` or `unavailable` (no `stream`, or start refused).

#### What the app does with labels and objects

1. **Live, in the native camera.** The control surface has an **Objects** toggle, off by default
   and remembered in `DevicePreferences`. When on, each tracked object has a Sakuga outline with
   its coarse class. The tracking ID keeps an outline, and a selection, on the same object while
   the phone moves. Tapping an outline focuses and meters on it (`camera.focusAt` at its centre)
   and selects it as what the photo is of. At the shutter, the selected box is stored with the
   draft, converted to the still's pixels.
2. **After a capture** (a native still, an imported photo or an AR photo). Once the draft is
   `ready`, the page asks for its analysis; "Saved on this phone" never waits for it. The review
   sheet shows **Suggestions**:
   - tags, from labels above a confidence threshold;
   - a catalogue type, where a label maps to one;
   - subjects: the placements of that type on the photo's level. For an AR photo, whose pose is
     matched, they are ranked by the ray through the object's box in home coordinates; for a
     native still, whose position is manual, the list is unranked.
3. **In AR, Place furniture.** A suggested catalogue type on an AR photo offers to place that type.
   The catalogue's dimensions stay authoritative: a box sets no size, scale or position.

A suggestion is applied only by the user's tap, and nothing is preselected. An accepted tag is an
ordinary entry of the photo's `tags`, an accepted subject an ordinary entry of its `subjects`:
the upload's `meta` has no analysis field, no box and no confidence, so the server contract of
§ Server additions is unchanged and an older API takes such a photo as it is. Dismissed suggestions
are draft metadata (`captures.update`) and stay on the phone.

Suggestions come from an allow-list in web code that puts every label index of the bundled
labeler's label map into exactly one of four categories, and maps some of them to catalogue types:

| Category      | Holds                                                                        | Default |
| ------------- | ---------------------------------------------------------------------------- | ------- |
| **Furniture** | furnishings, fixtures and appliances; the labels that map to catalogue types | on      |
| **Animals**   | animals, such as a dog or a cat                                              | on      |
| **People**    | labels about people, their body parts, clothing and what they do             | off     |
| **Other**     | every other label: rooms, materials, plants, objects, scenes                 | on      |

- **Each category has its own toggle.** The four Sakuga toggles sit under the **Suggestions**
  heading of the review sheet, and the same four in Tools → Android app, "Suggestions from photos";
  both change one setting. A label of a category that is off is not shown, and a change applies to
  the suggestions on screen at once. Nothing is analysed again: the stored `CaptureAnalysis` holds
  every label, and the categories only choose what is shown.
- **The setting is the page's, per device and environment** (the origin's local storage), not the
  principal's and not the server's: it follows no account, and an older APK knows nothing of it.
  The defaults above apply until the user changes a toggle. People starts off so that a photo with
  someone in it suggests nothing about them unless the user asked for it; the owner decided that
  the category exists and is the user's to switch on.
- **A label is a description of the picture, not recognition of anyone.** "Person", "Smile" or
  "Dog" is the model's general name for something it sees, the same name for everyone. An
  accepted label is an ordinary tag of the photo and says no more than its words.
- **Face, pose and body APIs are allowed in the app.** The owner decided so: the hands in AR need
  a body API now (§ 9b), and later features may need more. What stays ruled out is identity: the
  app never recognises a face or a person, never compares one photo or frame with another to say
  who or which animal is in it, and keeps a face or body measurement no longer than the frame that
  needed it, unless the user saves something that holds it. Every new such API is named in this
  section with what it is used for. The app includes no text or barcode API.
- **The list is complete.** A test fails when a label of the model's map is in no category or in
  two, when the map changes without the list (a new labeler version is a new APK, § Models), and
  when the list names a catalogue type that no longer exists.
- The thresholds (initially confidence 0.6 and at most five tags, design defaults and not
  measurements) apply after the categories, and with the list and the categories follow web
  deployments.

The live outlines show the detector's coarse class (home good, fashion good, food, place, plant),
none of which is about a person or an animal, so the categories do not apply to them.

Vision never places, moves or saves anything, never fills a photo request, and never changes the
house, the seed or the catalogue.

The mapping and the ranking are a module of `outbox`; the outlines are part of the camera-control
surface, which publishes `data-app-vision` (`off`, `starting`, `running`, `paused`, `unavailable`)
for its tests.

#### Specific names for live objects

The first run on the S23 (release 0.5.0) settled the stream's cost: tracking IDs held, inference took
6 to 10 ms (median) with the 95th percentile at most 16 ms, two to five objects per frame, and the
thermal status stayed `none`. It also showed the stream's weakness: almost every outline said
**Home good**. The bundled detector knows five coarse classes (fashion good, food, home good, place,
plant), and nearly all furniture is the same one of them.

Which names each source can give, for the indoor catalogue types the home's seed places and the
words the owner asked for (sofa, table, chair, cabinet, plant, lamp):

| In the home                    | Labeler (bundled, 447 labels) | ImageNet (1000 classes)                 | ML Kit object labeler (631 classes)             |
| ------------------------------ | ----------------------------- | --------------------------------------- | ----------------------------------------------- |
| chair                          | Chair                         | folding chair, rocking chair (kinds)    | Chair, Stool                                    |
| sofa                           | Couch, Loveseat               | studio couch                            | Couch, Loveseat                                 |
| dining table                   | none (Desk only)              | dining table, desk                      | Table, Kitchen & dining room table, Desk        |
| kitchen cabinets, shoe cabinet | Cabinetry, Drawer             | china cabinet, file cabinet, chiffonier | Cabinetry, Cupboard, Chest of drawers           |
| wardrobe                       | none                          | wardrobe                                | Wardrobe                                        |
| storage shelf, wall shelf      | Shelf                         | bookcase                                | Shelf, Bookcase                                 |
| fridge-freezer                 | none                          | refrigerator                            | Refrigerator                                    |
| microwave                      | none                          | microwave                               | Microwave oven                                  |
| washing machine                | none                          | washer                                  | Washing machine                                 |
| toilet, corner tub, vanity     | Sink only                     | toilet seat, bathtub, tub, washbasin    | Toilet, Bathtub, Sink, Shower, Bathroom cabinet |
| radiator                       | none                          | radiator                                | none (Heater)                                   |
| rug                            | none                          | prayer rug, doormat                     | none                                            |
| lamp, downlight                | Lampshade                     | table lamp, lampshade                   | Lamp, Light fixture, Lighting                   |
| plant, planter                 | Plant, Flowerpot              | pot (a flowerpot), vase                 | Houseplant, Plant, Flowerpot                    |

Three ways to better names, judged against that table, the stream's budget and § Privacy:

- **A. The labeler on each object's crop.** No new model or dependency, and the labels are the ones
  the suggestions already map (§ What the app does with labels and objects). But the labeler has
  no word for half of the home (table, wardrobe, the appliances, the bathroom, the radiator, the
  rug), it describes scenes more than things, and a crop of a 640 x 480 analysis frame is small.
  Its cost is one labeler call per crop.
- **B. A classifier for the detected objects** (ML Kit's `object-detection-custom`, which classifies
  each detected and tracked object with a bundled TensorFlow Lite image classifier as a
  `LocalModel`; the labels come from the model's metadata). An ImageNet classifier names most of
  the home, and tracking is unchanged. It costs a new dependency, a model of several megabytes in
  the APK and more CPU per frame; its names are sometimes oddly specific (a dining chair may come
  out as a "folding chair").
- **C. Matching the catalogue**: tie an outline to the catalogue types placed in the room the
  user stands in. It needs the room over the bridge and a visual signal from A or B to match
  with; it belongs with AR and placement (§ 8), not here.

**Decision: measure A and B side by side on the S23, then choose.** One APK carries both, and the
camera surface gets a **Names** choice beside the Objects toggle: Coarse (today's five classes),
Words (A) or Classifier (B), remembered like Objects. The default was to change only after the
owner's run on fixed scenes (living room, kitchen, bathroom, hall), and the losing path was to be
removed.

**Outcome (4 December 2026, release 0.7.0 on the S23).** The owner ran the comparison and reported
that all three work; the run's record carries no per-photo Names figures and the owner stated no
preference. Under the rule to decide with defaults, **Classifier is the default**: it is the only
choice that gives the specific names asked for (tables, wardrobes, appliances), and nothing on
record contradicts it. Coarse and Words stay selectable instead of being removed, so a later run
can still compare them; a phone keeps the Names it was last set to.

- **A in detail.** A tracked object's crop (its box padded by a tenth, at least 64 px a side, from
  the analysis frame already in memory) is labelled when its tracking ID is first seen and then at
  most once a second, with at most one labeler call per analysed frame. The outline shows the most
  confident label of an allowed category at 0.5 or more, otherwise the coarse class.
- **B in detail.** The classifier is chosen by four checks, each done on the file itself before it
  ships: its licence at its source allows redistribution in the APK (Apache 2.0 or equally
  permissive), its metadata carries the labels (CI reads them from the file), it is an 8-bit
  quantized classifier of at most 8 MB, and its SHA-256 is pinned in the build. The
  allowed dependencies of § Privacy add `com.google.mlkit:object-detection-custom` and nothing
  else; `release.json` records the APK's size, so its growth is on record. With the custom
  detector an object's labels come only from that model: the five coarse classes are not computed
  on the same frame (a second, default detector would double the stream's cost and track with
  other IDs). So in Classifier mode an object whose best class is below 0.5, or of a category that
  is off, keeps its outline and shows **no name**.
- **Both.** Names follow the four suggestion categories: every class of the classifier, like every
  label of the labeler, is in exactly one of them, and the outlines show only names of categories
  that are on. The camera surface cannot read the page's storage (it has its own origin), so the
  page sends the categories that are on with `vision.show` before it prepares the camera; the app
  keeps them in `DevicePreferences`, and an APK without the method is prepared as before. In Coarse and Words
  mode a name outside an allowed category falls back to the coarse class; in Classifier mode it is
  left out and only the outline stays (B in detail). The run counts an outline without a name as
  one without a specific name.
- **What the run records.** The measure page adds, per Names choice: frames analysed, median and
  95th percentile inference, the share of outlines that showed a specific name rather than a coarse
  class, and the APK's size. It records no name and no box (§ Privacy).
- **The classifier chosen.** ML Kit's own object labeler for custom object detection, from its
  Android samples (`googlesamples/mlkit`, Apache 2.0): 631 classes of everyday things with their
  English names in the model's metadata, 8-bit (input 224 x 224 x 3 `uint8`), 3.8 MB. It names
  the home better than an ImageNet model would (table above), with plain names rather than kinds.
  The build fetches it at one commit and checks its SHA-256 (`tools/android/fetch-classifier.sh`);
  every class is in one of the four categories in web code (`apps/web/src/vision/classifier.ts`),
  and a test fails when the two disagree on the model. Two classes share a name ("Mouse", the
  animal and the device); both count as other.
- **Unchanged.** Inference stays on the phone in the app's process without a network permission;
  crops exist in memory for one call and are never written or sent; the thermal and battery-saver
  rules apply to every Names choice.

#### Performance and battery on the S23

Nothing here is measured yet. These are the rules of the implementation; the measure page's
numbers (§ 14) set the final values.

- The analysis use case is bound only while **Objects** is on. With it off, the camera costs what
  it costs without ML Kit.
- Analysis frames are 640 × 480 `YUV_420_888`, handed to ML Kit without a bitmap copy. ML Kit's
  guidance for a stream is at least 480 × 360, and more pixels cost latency.
- One frame is in flight at a time, with CameraX's keep-only-latest strategy, and analysis is
  capped at 10 frames a second by dropping frames. The labeler runs on the stream only with Names
  set to Words, on at most one crop per analysed frame (§ Specific names for live objects).
- The camera binds preview, still capture and analysis together only if it reports that
  combination as supported; otherwise `stream` is absent from the capabilities and the still
  analysis remains.
- The shutter has priority: the stream pauses from the shutter until the draft is `ready`.
- Thermal status `moderate` halves the cap; `severe` or above stops the stream and says so
  (§ 11). In Android's battery saver the toggle starts off for that camera session.
- The stream stops when the activity stops, and its detector is closed with the activity. A still
  is analysed from a decode bounded to 1600 px on the long edge, one at a time, off the main
  thread. There is no service, no background analysis and no wake lock beyond § 7.

No frame rate, latency or battery figure is claimed. If the S23 cannot hold a usable preview with
the stream on, the cap goes down and the default stays off, and the record says so.

#### Privacy

- **Inference is local.** CI fails on a dependency outside the allowed ML Kit artifacts above: no
  `play-services-mlkit-*`, Firebase ML or cloud vision client. The page's models for AR (§ 9b) are
  files served from the environment's own origin and run in Chrome on the phone; no inference
  service is called, and no frame or result is sent anywhere.
- **The app has no network permission.** ML Kit's library ordinarily reports usage and performance
  metrics to Google (never images or results). The APK declares no `INTERNET` permission: the
  viewer's network is Chrome's, and the control surface loads from the app's own asset loader. The
  build removes the permissions library manifests merge in, and CI reads the merged manifest of
  each release variant and fails on `INTERNET` or `ACCESS_NETWORK_STATE`. So no code in the app's
  process can send a frame, a result or a metric. This replaces § 6's "normal network access where
  required by the Android libraries". The feasibility slice proves on the S23 that the TWA, the
  channel, the control surface and ML Kit work without the permission. If one of them needs it,
  this section is revised first: the permission returns, and the transport components of ML Kit's
  logging are removed from the merged manifest instead, under the same CI check.
- **Frames** exist in memory for one analysis. They are never written, logged or sent to the page
  or the surface.
- **Stream results** live in the control surface's memory and end with the camera. They never
  enter the ledger.
- **Still results** are the draft's `CaptureAnalysis`: scoped to the environment and principal,
  locked on logout, deleted with the draft, and excluded from backup and device transfer like the
  rest of the ledger.
- **The server** receives only what the user accepted, as tags and subjects of a photo they save.
- **People** labels are shown only while their category is on (off by default), and are labels,
  never identities: no recognition of anyone, no comparison between photos (§ What the app does
  with labels and objects).
- **Body landmarks** (the hand's 21 points in AR, § 9b) live in the page's memory for one frame:
  the pinch, the ray and the skeleton are computed from them and they are dropped. They are never
  written, logged, sent or put into a photo's metadata.
- **Only in the app.** The viewer and its AR view offer vision and hands only with the app's bound
  channel; the browser viewer has neither, and asks for no camera for them. The one exception is
  the measure page (`/?android=measure`), a diagnostic: its hands steps run wherever WebXR grants
  camera access, bound or not, because a device run must not depend on a key or a sign-in (as its
  feasibility methods answer an unbound page, § 15 step 2). It is held to every other rule here:
  frames and landmarks stay in memory, nothing is stored or sent, and its report carries counts and
  timings only.
- **Logs and the measure page** carry identifiers, codes, counts and timings, never a label's text,
  a box or a landmark.

#### Tests

Offline, in CI:

- Shared fixtures for `VisionResult`, `vision.frame` and the requests, read by TypeScript and
  Kotlin; a non-finite confidence, a box outside its image, too many objects or labels and an
  oversized envelope are rejected.
- Kotlin unit tests against a fake behind the one `Analyser` interface: the mapping from ML Kit's
  types, the box conversion for all four rotations and a cropped preview, one frame in flight and
  the cap, the thermal and battery-saver rules, the pause at the shutter, closing with the
  activity, another principal's capture refused, the stored result answered again.
- One instrumented test on CI's emulator with the real bundled labeler and detector, on images
  drawn by the test: both answer a valid result, twice the same for the same input, with the
  emulator's network off. It asserts no accuracy.
- The dependency and merged-manifest checks above.
- Web tests: the allow-list against the catalogue and the label map (every label in exactly one
  category), each category's toggle hiding and showing its labels, the defaults, the ranking with synthetic poses and boxes,
  accept and dismiss in the review sheet down to the exact frozen `meta`, no vision entry with an
  APK that lacks the capability, the outlines from `vision.frame` fixtures with a stale event
  dropped.

On the S23 (owner, § 14): the Objects toggle starts off, switches outlines on and off and is
remembered for the next camera; outlines follow at least two pieces of furniture while the phone pans
and keep their identity; tap to focus; a photo with the stream on; both landscapes and portrait;
suggestions on a native still and on an AR photo, accepted ones saved and found on the server,
dismissed ones not; each category's toggle hides and shows its suggestions; all of it again in flight mode; and the timed run of the measure page.

### 9b. Hands in AR

In AR the user moves items of the virtual home with a hand. The hand goes in front of the
camera; a **pinch** grabs the item it points at, at a distance, the item follows the hand while
the pinch holds, and **opening the hand** releases it. The virtual room is drawn **opaque**, so
the camera picture is hidden, and the hand is shown as a **skeleton drawn from its landmarks**.

Phones have no hand input in WebXR: Chrome offers the WebXR Hand Input module on Android XR
headsets, not on phones. So the hand comes from the camera image that WebXR's raw camera access
gives the page. The owner's S23 run of the measure page with the staging app 0.4.2 (2026-12-03,
Chrome 156) measured it: 868 of 888 frames in 30 s had a pose and a camera image of 886 × 1920 px,
the median frame took 31.8 ms (about 30 frames a second), and every readback held a real picture.
Nothing of this is built into the AR view yet. The measure page measures each step on the S23
first, and the result decides what is built (§ Requirements and gates).

#### The pipeline

```mermaid
flowchart LR
  CAM["WebXR camera image<br/>of the frame"] --> RB["Readback<br/>scaled, owned target"]
  RB --> LM["Hand landmarks<br/>21 points"]
  LM --> PI["Pinch<br/>closed or open"]
  LM --> SK["Skeleton<br/>drawn over the room"]
  PI --> RAY["Ray from the view<br/>through the pinch"]
  RAY --> GR["Grab, move<br/>on the floor, release"]
  DEPTH["Depth sensing<br/>optional"] -.-> SK
```

1. **Readback.** In the frame's callback, the camera image of the view (`XRWebGLBinding`) is drawn
   into a render target the page owns, scaled to the model's input, and read with `readPixels`,
   as the feasibility run already does for its samples (§ 9). The browser's texture is never kept
   past the callback. One readback is in flight at a time.
2. **Landmarks.** MediaPipe's Hand Landmarker for the web (`@mediapipe/tasks-vision`, Apache 2.0)
   finds one hand (the other one holds the phone) and answers 21 points in the image, with a
   score and the handedness. Its delegate is the GPU (WebGL) or the CPU (WASM), and it runs on
   every frame or every second frame: the measurement compares the four combinations. Frames are
   given in video mode with the XR frame's time, so the model tracks the hand from frame to frame.
3. **Pinch.** The distance from the thumb tip to the index tip, divided by the hand's size (the
   wrist to the middle finger's base), closes the pinch below one threshold and opens it above a
   higher one, so a hand at the edge does not flicker. A frame without a hand keeps the state for
   a short grace and then opens it. The thresholds start as design defaults; the run sets them.
4. **Ray.** The camera image is aligned with its view, so the point between the thumb tip and the
   index tip, in the image's fractions, is a point of the view's clip space. Unprojected with the
   view's projection and placed with its transform, it gives a ray in the session's reference
   space (`local-floor`).
5. **Grab, move, release.** When the pinch closes, the ray picks the nearest grabbable item it
   hits. While the pinch holds, the item slides on the floor: the ray's point on the floor plane,
   kept at the offset it was grabbed with; an item never leaves the floor, never scales and does
   not turn. When the pinch opens, the item stays where it is. In Place furniture (§ 8, below) that
   is a draft of the placement, written only by the explicit Save, with the catalogue's sizes and
   the existing validation.
6. **Skeleton.** The 21 points and the bones between them are drawn as thick lines on a canvas in
   the DOM overlay, over the opaque room, where the camera sees the hand (the camera image fills the
   view). The pinch's two fingertips are joined in another colour when it is closed, and the ray is
   drawn in the room from the hand to the item it holds. Depth does not change the drawing in the
   measurement; whether the skeleton is later drawn into the room at the hand's depth depends on what
   depth sensing reads.

**The opaque room.** The session is still `immersive-ar`, for its tracking, its hit test and its
camera images; the renderer clears to an opaque colour and draws the room over the whole view.
The picture of the real room is hidden, and the camera image is read only for the hand.

**Where hands work.** In the AR view once located (§ 8, The AR view), in either look, on by
default and switched off in the options below. A grab moves a placement of the model as a draft,
written only by Save. Without a fix there are no hands. In the measurement the opaque room is a
test room at `local-floor`, needing no fix; it measures the look and the hands, not locating.

#### Depth sensing

WebXR's depth-sensing module gives ARCore's depth on phones that support it; Google lists the S23
among them (§ Evidence and limits), which says nothing about its quality on a hand. The
measurement requests `depth-sensing` as an optional feature, preferring CPU-optimised over
GPU-optimised use and either data format, and records what was granted, the depth image's size,
the time it costs per frame, and the depth read at the wrist and at the index tip. A hand held at
arm's length should read between 0.3 and 0.6 m. ARCore's depth comes partly from the phone's
motion and is smoothed over time, so a moving hand may vanish into the background behind it; the
run says whether it does.

Depth has no gate, and nothing in the pipeline needs it: the grab is by ray. On the S23 it was
granted CPU-optimised and cost nothing, but its reads at the hand were unreliable and the
skeleton was shakier with it on (§ The runs on the S23). So **depth is off**: the hands never
request it by default, and it stays an option for the user (§ Options).

#### Where it runs and what it loads

- **In the page, on the phone.** WebXR owns the camera during AR (§ 9), so the hand cannot come
  from the companion. The page runs the model in Chrome; no frame crosses the channel.
- **Only in the app.** The AR view offers hands only with the app's bound channel
  (`data-app-native` `bound`). The browser viewer keeps its features and offers no hands, though
  its Chrome could run them: the Android app is the enhanced client. The measure page is the
  diagnostic exception of § 9a's Privacy: it runs its steps wherever WebXR grants camera access,
  and its report says whether the channel was bound.
- **Files from our own origin.** The WASM comes from the pinned npm package; the model file
  (`hand_landmarker.task`) is fetched by the web build at a pinned address and checked against its
  SHA-256, like the classifier of § 9a, and is never committed. Its licence is checked at its
  source before it ships. Both are served by the website with a long cache and loaded only when a
  hands step starts. No CDN and no inference service.
- **Lazy.** The hands code and MediaPipe's script are a chunk of their own, imported when the
  step starts, with a budget in `apps/web/bundle-budget.json`; the main chunk and the measure
  page's chunk do not grow with it. The report records the files' sizes and the first load time.
- **One at a time.** One inference is in flight; a frame that arrives while one runs is not
  analysed. The model is closed when the session ends.

#### Requirements and gates

| Requirement              | Measured on the S23, 2026-12-04 (two runs)                                                                                                       | Verdict                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| Landmarks from AR images | a hand in 54 to 90 % of the frames; jitter while still 75.7 px (141.0 px with depth); the owner: the skeleton sits on the hand                   | feasible                                                  |
| Speed                    | GPU, every frame: 28.9 to 30.2 fps, inference 17.8 to 20.1 ms median; hands off 31.0 fps; CPU and every second frame: the owner's words only     | feasible; GPU, every second frame chosen as the default   |
| Pinch and release        | 11 of 10 and 10 of 10 detected; no false pinch while still                                                                                       | feasible                                                  |
| Pick by ray              | 8 and 9 of 10 tries on the intended cube                                                                                                         | feasible                                                  |
| Move and drop            | 4 and 4 of 10 drops within 10 cm of the mark; the owner: grabbing and moving work, GPU every second frame as well as every frame                 | gate failed; accepted by the owner, steadier drops follow |
| Depth                    | granted CPU-optimised, 160 × 90 px, under 0.1 ms a read; at the wrist 2.01 m then 0.84 m median, p95 up to 10.75 m; the skeleton shakier with it | not used: off by default                                  |
| Opaque room and skeleton | the owner: pinching the cubes and moving them worked                                                                                             | feasible                                                  |
| Heat                     | `light` at the start; the owner: not warm after a session of about 8 minutes; the page kept no reading over 5 minutes                            | gate not measured; accepted by the owner                  |
| Delivery                 | model 7.8 MB, WASM 14.7 MB; first load 390 ms                                                                                                    | feasible                                                  |
| App only                 | nothing to measure until the AR view exists; both runs were in the app with a bound channel                                                      | open, by design                                           |

The gates are design defaults, which the owner may change:

- AR keeps **24 frames a second or more** with hands on;
- **9 of 10** pinches are detected, with at most **1** false pinch while the hand is held still;
- **8 of 10** grabs pick the intended cube and drop it within **10 cm** of its mark;
- the thermal status stays below `severe` for **5 minutes**.

Hands were to be built into the AR view only if the combination of delegate and cadence the run
picks passes all four. Two passed (frame rate and pinch), one failed (grab and drop: 4 of 10 within
10 cm) and one was not measured (heat). The owner then judged the result from both runs: the hands
work on the S23, no further measurement is needed, and the open gates are accepted (§ The runs on
the S23). Hands may be built, with the options below and steadier drops.

#### The runs on the S23

**The first run.** The owner ran both steps on the S23 on 2026-12-04: staging app 0.7.0, page
commit `cc1eef6`, Chrome 158, full screen, channel bound. Only the GPU delegate at every frame was
run.

| Session     | AR frames (fps) | Frame median / p95 | Readback      | Inference      | Hand in frames | Still: jitter, false pinches | Pinches | Intended cube / within 10 cm | Length |
| ----------- | --------------- | ------------------ | ------------- | -------------- | -------------- | ---------------------------- | ------- | ---------------------------- | ------ |
| Hands in AR | 1497 (28.9)     | 34.6 / 41.2 ms     | 7.5 / 10.1 ms | 20.1 / 23.5 ms | 82 %           | 75.7 px, 0                   | 11 / 10 | 8 / 4 of 10                  | 55 s   |
| Depth       | 1651 (29.7)     | 33.7 / 39.7 ms     | 7.1 / 9.5 ms  | 19.9 / 22.5 ms | 90 %           | 141.0 px, 0                  | 10 / 10 | 9 / 4 of 10                  | 58 s   |

Gates per session: frame rate pass, pinch pass, grab and drop **fail**, heat not measured.

- **What works.** The hand is found in AR camera images, the pinch is reliable, the ray picks the
  intended cube in 8 and 9 of 10 tries, and the owner could pinch the cubes and move them. The
  whole analysis costs about 28 ms of a frame (readback and inference), and AR still runs at 29
  to 30 frames a second, the camera's own rate. The step without hands in the same report took
  31.8 ms a frame (median, another session), so hands cost about 3 ms of frame time, not frames.
  But they leave little time in a frame for drawing the real home, which is heavier than the
  test room.
- **Why drops miss the mark.** Only 4 of 10 drops landed within 10 cm. Three causes, of which the
  run measured the first:
  - **The still hand moves.** Held still for 5 s, the points moved 75.7 px and 141.0 px in the
    camera image (886 × 1920 px). That is the hand held up in the air, the phone in the other hand
    and the model's own noise, which the run cannot separate. Through the ray, an image error
    becomes a floor error many times larger: for a phone about 1.4 m above the floor and a cube
    2 m ahead the ray meets the floor at about 35°, and an error of 1° in the ray moves the floor
    point by about 7 cm. With a field of view of roughly 60° over the image's 1920 px, 75 px are
    about 2.5°, or some 17 cm on the floor: more than the gate's 10 cm.
  - **The drop moves at the release.** The ray goes through the point between the thumb tip and
    the index tip, and while the fingers open, before the pinch counts as open, that point
    shifts. The cube follows it until the last closed frame.
  - **Nothing shows the user the drop.** The ring shows the mark, not how far the cube is from it.
- **Depth at the hand.** Every read gave a value, at no cost, but the hand at arm's length
  (0.3 to 0.6 m) read about 2 m (median), the distance of the room behind it, and the 95th
  percentile at about 10 m is beyond the room. ARCore's depth on the S23 comes from motion and is
  smoothed, so a moving hand can vanish into the background (§ Depth sensing). The second run read
  plausible values (below), so the reads are in the right place and the hand is in the depth only
  some of the time.
- **Not measured.** The CPU delegate, every second frame, AR with hands off, and heat: both
  sessions ended after about a minute, and the gate needs 5 minutes.

**The second run.** The same day, on the same page, the owner tried the CPU delegate, every
second frame and hands off in one session of about 8 minutes. The page kept only the last
session's result, and a later short one replaced it, so the numbers of those configurations and
of the heat gate were lost. What the report held:

| Session                        | AR frames (fps) | Frame median / p95 | Inference      | Hand in frames | Depth at the wrist / index tip, median (p95) |
| ------------------------------ | --------------- | ------------------ | -------------- | -------------- | -------------------------------------------- |
| Hands, GPU, every frame (41 s) | 286 (30.2)      | 33.1 / 41.3 ms     | 17.8 / 22.6 ms | 54 %           |                                              |
| Hands off (same session)       | 910 (31.0)      | 32.3 / 39.5 ms     |                |                |                                              |
| Depth, GPU, every frame (46 s) | 1285 (29.9)     | 33.4 / 40.3 ms     | 19.1 / 22.8 ms | 84 %           | 0.84 m (1.43 m) / 0.79 m (2.53 m)            |

The owner's words:

- the skeleton sits on the hand; pinching, grabbing and moving work;
- **CPU** works, a little less smooth than GPU; at every second frame, grabbing is noticeably less
  precise;
- **GPU at every second frame** grabs about as well as at every frame;
- **hands off**: AR stays smooth (31.0 fps against 30.2 fps with hands on); the phone was not warm;
- **depth** made the skeleton shakier. The skeleton never uses the depth reads, so the cause is
  not their values: a session with depth sensing does more work per frame, and the first run's
  jitter was 141.0 px with depth against 75.7 px without.

**The owner's verdict (2026-12-04).** Hands in AR work on the S23; no further measurement is
needed. The numbers lost from the second run, the scripted runs of CPU and every second frame,
and the heat gate are accepted as not measured. The app offers both delegates and both cadences
for the user to choose, with defaults tuned to the S23, and depth sensing is off.

#### Options

The hands' options are the user's, per device and environment in the page's local storage, like
the suggestion categories (§ 9a):

| Option   | Choices                         | Default            | Why the default                                                          |
| -------- | ------------------------------- | ------------------ | ------------------------------------------------------------------------ |
| Delegate | GPU, CPU                        | GPU                | smoother than CPU on the S23                                             |
| Cadence  | every frame, every second frame | every second frame | grabs as well as every frame with GPU on the S23, and halves the work    |
| Depth    | on, off                         | off                | the skeleton was shakier with it, and it does not reliably read the hand |
| Hands    | on, off                         | on                 | the owner's choice: hands are part of AR                                 |

Depth here is the skeleton's: locating takes depth only for its checks, whatever this option says
(§ 8, Locating in the home). Choosing CPU sets the cadence to every frame, because CPU at every
second frame grabs less precisely; the user can still change it. The measure page starts with the
same defaults.

**Next step: hands in the AR view.** The measurement is done. Hands join the AR view once it locates
the user (§ 8, Locating in the home; § 15, steps 7 and 8), with the options above. The causes of the
failed drop gate are fixed in that build, not in another measurement run:

1. **Steadier drops.** Smooth the pinch point over time (a One Euro filter, which follows a fast
   move and calms a still hand), and drop the item where it was just before the fingers began to
   open, not where it is when the pinch counts as open.
2. **The drop shown.** While an item is held, show its footprint on the floor, so the user sees
   where it will land before opening the hand.
3. **A cheaper readback.** Read the camera image into a pixel buffer and analyse it one frame
   later, instead of waiting 7 ms for `readPixels`, leaving more of the frame for drawing the home.

The measure page keeps its two steps for diagnosis. It should keep every session's result rather
than only the last, which is what lost the second run's numbers.

#### The measurement

The measure page gets two steps, each an AR session with the opaque test room:

- **Hands in AR.** At `local-floor`, a floor grid, four walls around the user and three test cubes
  placed by hit test, each with a marked spot on the floor. The hand skeleton, pinch to grab a
  cube, move it, release it. The run is scripted on screen: hold the hand still for 5 seconds;
  pinch and release 10 times; move each cube onto its mark (10 tries in all). A switch chooses
  the delegate (GPU or CPU) and the cadence (every frame or every second frame), so one sitting
  compares them.
- **Depth.** The same session with `depth-sensing` requested, and the depth at the wrist and the
  index tip shown and recorded.

The report adds, per step and per combination: the files' sizes and load time, readback and
inference median and p95, the AR frame time with hands on and off, the share of frames with a
hand, the points' jitter in pixels while still, pinches asked, detected and false, grabs on the
intended cube, drops within 10 cm, what depth was granted with its size and cost, the depth at
the wrist and the index tip, and the thermal status over time (asked of the app with
`device.thermal` when the channel is bound). It records no image, no landmark and no box.

#### Tests

Offline, in CI, without WebGL or a camera:

- the pinch on recorded sequences of points: closing, opening, the band between the two
  thresholds, a lost hand and its grace;
- the ray from an image point through a view's projection and transform, against points
  projected forward; the pick of the nearest item hit; the slide on the floor with its offset;
- the drop's distance to its mark, and the run's counters (pinches asked and detected, grabs);
- the report's Markdown, with no landmark or box in it;
- the build: the model file's pinned SHA-256, and the hands chunk within its budget.

On the S23 (owner): the two steps above, with the Markdown pasted and a few words per step.

### 10. Upload, deduplication and durable acknowledgement

The browser page reads native file chunks and runs the current approved preparation rules: bounded
dimensions, normalized orientation, metadata stripping and upload-size validation. Persist the prepared
JPEG back into native storage. Freeze its bytes and canonical upload metadata before the first request;
retries use that exact snapshot even if the frontend changes. Notes can be edited before freezing.
After an ambiguous upload attempt, reconcile first; later corrections use the existing photo PATCH.

```mermaid
sequenceDiagram
  participant Web as Authenticated TWA
  participant Device as Native outbox
  participant API as Existing photo API and ingest ledger
  Web->>Device: Freeze prepared JPEG and canonical metadata
  Device-->>Web: Capture ID and verified hashes
  Web->>API: POST photo with capture UUID and Idempotency-Key
  API->>API: Atomically store photo, blob and receipt
  alt Response received
    API-->>Web: Photo
    Web->>API: GET ingest receipt for capture UUID
    API-->>Web: Receipt matching submitted hashes
  else Connection lost after commit
    Web->>API: GET ingest receipt for capture UUID
    API-->>Web: Original receipt and photo ID
  end
  Web->>Device: Acknowledge validated matching receipt
  Device->>Device: Persist uploaded state
  Device-->>Web: Uploaded, local file eligible for cleanup
```

Before acknowledgement, match environment, principal, capture UUID and both submitted hashes. A
timeout/redirect/HTML login page never acknowledges a file. Keep the original draft until acknowledgement
is committed locally. On reconnect, query a receipt before retrying an uncertain request. A digest
conflict stops automatic retry and keeps both the draft and server reference available for investigation.
Do not duplicate fulfilment of the same photo request.

Use the existing save/error vocabulary for offline, conflict, gone and refused responses, plus the
`signed-out` meaning of § 1a. Only `offline` is retried, and only after the receipt lookup says `none`.

Outbox uploads use `fetch` with `redirect: 'manual'`, not the XHR of today's browser upload: an XHR
follows the redirect to the Authentik host, fails CORS and reports a connection error. The loss of
byte progress is accepted; the review sheet shows the frozen size and an indeterminate state. `failureOf`
maps a response of `type: 'opaqueredirect'` (status 0) and a 401 to `signed-out`; the feasibility slice
records what the edge actually answers an expired API request, and the mapping follows it. The browser
viewer's API requests use the same `fetch` mode, and its existing XHR photo upload, after an `onerror`,
runs one neutral probe to tell `signed-out` from `offline`: `GET /api/whoami` with
`redirect: 'manual'`, valid for every actor source and outside the Android entry. The Android context
is never the browser viewer's probe.

In the save path, `signed-out` stops the loop like a failure that needs the user: no retry timer runs.
`SaveStatus` and `data-app-save` gain `signed-out`, so the 2D editor's autosave stops and says so
instead of retrying against a sign-in page as today. Its draft lives only in memory, and signing in is
a navigation that unloads the page, so the viewer's **Sign in** opens the sign-in in a new tab: the
draft survives in this one, and the neutral probe, made on `visibilitychange` and focus, kicks the
loop once it answers. A reload or same-tab navigation while a draft is pending drops it, and the page
warns before unloading. In the APK, `signed-out` moves a draft to `auth-required` in the ledger, which
survives the navigation, and a fresh bind of the same principal resumes it. A `refused` draft stays
visible for correction (§ Durable device records); a `conflict` under the key moves it to
`conflicted`. Native pending storage does not make the entire viewer
offline-capable, and version 1 does not introduce background upload credentials or a WorkManager uploader.

For upload hashing, serialize `meta` deterministically with sorted object keys, unchanged array order
and finite JSON numbers. Hash those exact UTF-8 bytes; the API hashes the received `meta` text before
schema defaults/normalization. Persist the serialized text with the frozen image. Require photo
`Idempotency-Key` to equal `meta.id`. For placement commands, hash method, canonical route and the
frozen canonical JSON body so the same key cannot name a different endpoint or edit.

### 11. Files, sharing, haptics, thermal state and return behavior

Export only owned handles. Use the Android document picker for Save a copy and a temporary read-only
FileProvider grant for the Android Sharesheet. Copy to a dedicated export file before granting it;
never expose the entire pending directory. Keep that copy while the recipient may read it, then clean
expired export copies without touching unsent originals. The Photo Picker imports user-selected photos
without broad storage permission; imported images are copied into the same durable draft flow and
retain manual-pose provenance. Incoming external share targets are a follow-up, not implicitly supported.

Haptics are semantic: selection on a completed snap, light impact on a successful shutter commit,
success after a confirmed save and error on a visible failure. Respect the system's haptic settings
and the app preference; do not pulse continuously while dragging or tracking. Unsupported haptics is
a silent no-op.

Report thermal status while the app is bound and visible. The web quality governor can step down AR
render cost when status becomes severe, and restores normal policy when AR ends. Mark unsupported
readings explicitly. Do not make a fixed FPS or battery-life claim from this integration. The existing
viewer still draws nothing at rest outside AR. [Android thermal guidance](https://developer.android.com/games/optimize/adpf/thermal)
supports adapting workload rather than requesting unlimited performance.

| From / event                                 | Required behavior                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------ |
| Viewer to native camera                      | Persist checkpoint; release browser camera; launch from user action            |
| Native camera to viewer                      | Release CameraX; recover by operation ID; open review only for a ready draft   |
| Viewer to AR                                 | Persist navigation state; suspend ordinary controls; start XR from a press     |
| AR shutter/review                            | Remain in XR with the same fix                                                 |
| AR to login/share/native still camera        | Persist photo/edit drafts; end XR; start again from walk mode on return        |
| Rotation with same XR session                | Reflow controls and update projection; retain alignment                        |
| Process death, browser reload or session end | Restore logical drafts only; do not restore XR tracking as valid               |
| Home/model change                            | Preserve drafts, stop pose-dependent actions, locate again in the new revision |

Android Back in native capture closes its top control panel first, then exits to the viewer with any
ready capture retained. Browser/TWA Back uses the existing route/history behavior: close the top app
surface first, leave XR on an explicit exit/Back handled by the browser, then leave the viewer. Do not
claim that the native launcher can intercept every Back action in Chrome. Test actual gesture Back,
toolbar Close, system Home and task switching. Never create a loop reopening a dismissed native screen.

### 12. APK download hosting and Tools behavior

Use a **dedicated static APK distribution service per environment**, exposed at the existing host's
`/downloads/android/` path behind the existing Authentik middleware. Package files and release metadata
into a separate OCI image built only during a native release; publish it to the existing GHCR
infrastructure. Pin its digest in an independent GitOps deployment, outside the frontend/API chart's
ordinary digest-stamping path. The image's sources and a small chart for it live in this repository,
(§ Signing, secrets and CI); routing `/downloads/android/` to it, and the unauthenticated
exception for `/.well-known/assetlinks.json`, are changes to the edge routes and Flux sources of the
infrastructure repository, which the owner authorizes and applies.

Each environment's Flux release of the distribution service lives in the infrastructure
repository, and nothing in this repository writes there. The release workflow publishes the image
and, with its digest stamped in, the chart `my-home-android-distribution` as
`0.1.0-android-<environment>.<run>`.

Pull request CI can push packages, so a name or a version alone proves nothing. The release
workflow therefore does two things to what it publishes:

- it attaches a build-provenance attestation to the image and to the chart;
- it signs the chart with cosign's keyless signing. The certificate names the workflow file and the
  ref that ran it, here `.github/workflows/android.yml` at `refs/tags/android-<environment>-v…`. A
  pull request's run has a pull request ref, and a branch's run a branch ref, so neither can
  produce that identity.

Staging follows the newest staging chart by itself, as the staging website follows its chart, so a
staging APK needs no step of the owner after the one-time setup. Its Flux source verifies the
cosign signature and accepts only the identity of this workflow at an `android-staging-v*` tag: a
chart pushed by a pull request's CI is not deployed. What this does not stop is an account with
push access tagging a commit off `main` whose workflow file skips the check of `main`; that is the
boundary the signing keys already have (§ Signing, secrets and CI).

Production is pinned by digest, and only the owner changes the pin, after verifying that the
chart's attestation names this workflow at an `android-production-v*` tag (`gh attestation verify`
with the signer workflow). "Promoting" a production release means that change of the pin; Flux
then serves the new image atomically. This avoids a new object-store dependency and prevents a web
deployment from overwriting or removing the latest signed APK.

The image contains the current and two previous signed APKs plus `release.json`. Versioned filenames
are immutable while retained. `latest.apk` responds with a same-origin redirect to the exact current
file. APK responses use `application/vnd.android.package-archive`, attachment disposition, correct
length and range support; metadata/latest responses are never stored (`no-store`), versioned binaries are immutable.
No HTML SPA fallback is served for download paths. Build the next image from the last verified release
set plus the new artifact, then atomically promote its digest. Tools offers only the current APK, by the versioned filename its `release.json` names, never by `latest.apk`. The
two previous ones are kept for a fresh install on a phone without the app and for comparison with a
rebuild; Android refuses to install them over a newer version.

A native rollback is a roll-forward: the older source, rebuilt with a higher `versionCode`, carrying
every ledger migration of the newest release so its schema version is at least the installed one.
The ledger never uses destructive migration, so no update deletes pending drafts; uninstalling does,
and the app says so in Tools. Registry images keep every released APK for that rebuild.

`release.json` contains environment, application ID, version code/name, APK path/size/SHA-256, signing
certificate fingerprint, minimum Android SDK, bridge protocol range, native build commit and release
notes. It contains no home data. Native version codes increase monotonically within each package.
Both channels are release-signed; staging does not distribute a debug APK. Store keys in restricted
release secrets, never in git, and preserve them for [in-place Android updates](https://developer.android.com/studio/publish/app-signing).

#### Signing, secrets and CI

The owner decided on 2026-12-02 that the implementation creates the release keys and that the
release CI reads them from the two existing GitHub environments. So:

- Each app has its own key: RSA 4096, a self-signed certificate valid for 30 years whose name
  holds no place, in one PKCS#12 keystore with its own password. Both were created off the
  repository, on the machine the implementation runs on, in a directory only its user can read.
  That copy is the backup: a lost key ends in-place updates, so the owner copies it somewhere
  offline as well.
- Each keystore and its password are the secrets `ANDROID_KEYSTORE_BASE64` and
  `ANDROID_KEYSTORE_PASSWORD` of that app's environment: `staging` for the staging app,
  `production` for the production app. No repository-wide secret holds a key, and neither
  environment holds the other's. The certificate fingerprints are public: they are in the
  statement files (§ 3) and in `release.json`.
- **What that protects.** These are the environments the website's `deploy` job runs in, unattended,
  from `main`; they have no required reviewer and no branch rule. A workflow run that names an
  environment gets its secrets, and a pull request from a branch of this repository runs the
  workflow files of that branch. The keys are therefore as protected as the right to push to this
  repository, which the owner and the bot account have; a fork's pull request and Dependabot get no
  secret. The owner accepted this with the decision. A signing key lets its holder sign an update
  that a phone with the app would accept if its user installed that file; it holds no credential
  of the site, since the APK has none (§ 2).
- **Releases are tags.** `android-staging-v<versionName>` releases the staging app in the `staging`
  environment, `android-production-v<versionName>` the production app in `production`. The release
  workflow has no manual dispatch and no other trigger. Its first job stops unless the tagged
  commit is an ancestor of `origin/main`. The implementation pushes a staging tag after the merge
  that needs a new APK. Nobody pushes a production tag before the owner has authorized that
  release.
- Build and signing are separate jobs. The build job has no secret and no environment, and
  produces an unsigned APK, since Gradle runs plugin and dependency code. The signing job checks
  out no build code, only the release tools and `apps/android/apps.json`: it downloads the unsigned
  artifact, installs one fixed Android build-tools version and verifies its archive's SHA-256
  before running `apksigner`, verifies the output certificate's fingerprint against the one
  recorded for that environment, and only then are the APK, `release.json` and the distribution
  image published. The keystore is written to the runner's
  temporary directory and removed in a step that always runs; no step prints or uploads it.
- Every action the release workflow uses is pinned by full commit SHA. The Gradle wrapper has a
  pinned `distributionSha256Sum`, and Gradle's dependency verification metadata is committed.
- Pull request CI builds and tests both flavours unsigned and rehearses the signing script with a
  throwaway key generated in the job, which must not pass as an environment's key; such an APK is
  never published, offered in Tools or listed in `assetlinks.json`.
- CI fails on a keystore or key property file in the tree (`*.jks`, `*.keystore`, `*.p12`, signing
  property files), and on a built APK whose resources or build configuration carry anything beyond the
  fixed origin, package, version and protocol: no token, cookie, client secret or agent credential.
- The production download image, the production statement file's route and the production context
  public keys change only in the owner's authorized production release.

Hardening the owner can add at any time; the work needs none of it and waits for none of it:

- a tag ruleset under which only the owner creates, moves or deletes an `android-production-v*`
  tag, which makes the tag itself the authorization;
- deployment branch and tag rules on both environments (`main`, the `v*` tags and the Android
  release tags), so a pull request's branch can no longer name them; a branch dispatched to
  staging by hand would then need its rule;
- a `main` ruleset with code-owner review for `.github/workflows/**`, `apps/android/**`, the
  statement files, the accepted context keys and the distribution image's sources. Every such pull
  request then waits for the owner.

Tools behavior:

- In any browser, show Download Android APK with environment, current APK version and size. The link
  downloads that site's app, even when the other environment is installed.
- In the APK, also show Installed version, web release and update availability. Offer the newer APK
  when present; do not repeatedly present a fresh installation as necessary for a web-only release.
- The existing `useLink` currently intercepts every same-origin link. Add an explicit document/download
  navigation mode to the React wrapper; skip SPA interception for binary downloads. Preserve a real
  accessible Sakuga anchor and the browser's user gesture. Merely adding `href` to today's wrapper fails.
- Chrome handles download and Android's installation approval. Do not add a silent self-updater,
  broad install permission or a second APK downloader in version 1. A cancelled download/install leaves
  the existing app usable.
- If metadata cannot be read, show the last known installed version and a retry; never invent a release.

### 13. Web/native deployment compatibility

```mermaid
flowchart TD
  W[Ordinary web or AR change] --> WC[Existing web CI and environment deploy]
  WC --> Site[Hosted frontend plus current camera-control bundle]
  Site --> Discover[Discover installed capabilities]
  Discover --> Compatible[Use supported native methods]
  Discover --> Missing[Offer APK update for missing features]
  N[Explicit native release] --> NC[Android build and release checks]
  NC --> Stage[Signed staging APK and download image]
  Stage --> Device[S23 acceptance record]
  Device --> Prod[Separately signed production APK and download image]
```

Install native support before web code depends on it. Deploy additive server support before enabling
new upload fields. Gate on the context capability response so shared staging can safely run an older
branch. Native ledgers accept additive migrations and preserve pending drafts across APK upgrades.
The normal browser remains available when an installed APK is too old for a new native feature.

Web source, native surface and protocol versions are separate. A page pins the camera-control bundle
it has verified; a deployment during transfer either completes that release or retries a fresh manifest.
Retain previous hashed web assets for outstanding page/control-surface requests, consistent with normal
deployment asset handling. Do not mix files from two releases or reload an active camera to update its UI.

### 14. Validation and release gates

Add automated checks to CI; do not run full builds, browser suites, Docker or Android builds locally
on this machine. Documentation work does not imply device verification. Existing web/API/package checks
remain required in their normal jobs. Use synthetic image fixtures; never upload private photos or smoke
screenshots to git/GitHub. Device evidence is the measure page's Markdown text and model renders only:
no camera frame, photo or screen recording of the home goes into git or GitHub.

| Gate                   | Required evidence                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Protocol and isolation | TS/Kotlin golden fixtures, malformed/oversized payload rejection, cross-origin/cross-environment denial, expired/replayed intent rejection                                                                                                                                                                                                        |
| Durable capture        | Kill at each file/ledger transition, low storage, missing file, duplicate callback, app recreation, reboot and upgrade; complete drafts recover once                                                                                                                                                                                              |
| Authentication         | Staging root redirects anonymously; real S23 GitHub/Authentik login succeeds in Chrome; expired login preserves drafts; account switch hides them, including browser-storage records written on companion loss; a context with a reused or foreign nonce, unknown `keyId` or bad signature is refused; a wrong phone clock does not break binding |
| Asset links            | Deploying an older or foreign branch to staging leaves `/.well-known/assetlinks.json` unchanged and the staging app verified                                                                                                                                                                                                                      |
| Download               | Tools uses document navigation; correct MIME/hash/signature/version; no SPA fallback; both apps install together and update in place                                                                                                                                                                                                              |
| Release integrity      | The release stops for a tag whose commit is not on `main` and for an APK whose certificate is not the environment's recorded fingerprint; the tree holds no keystore; the distribution image carries the release workflow's attestation                                                                                                           |
| On-device vision       | Fixtures and the fake-analyser tests of § 9a; the real models on CI's emulator with its network off; no network permission in the merged manifest; on the S23, tracking, suggestions and the timed run, also in flight mode                                                                                                                       |
| Native camera          | Rear camera, supported controls, refusal/revocation, camera already busy, rotation, cancellation and return after Chrome/process reclamation                                                                                                                                                                                                      |
| AR features            | Both experiences work on S23; required features fail clearly; optional depth/camera access are reported honestly                                                                                                                                                                                                                                  |
| AR photo               | Saved clean camera image includes real camera pixels, matched view pose/projection and roll; shutter/review leave session/alignment intact                                                                                                                                                                                                        |
| Alignment maths        | Synthetic rigid-transform/inverse tests, nonzero floor elevation, all quarter turns, vertical camera poses, degenerate baseline and reference reset                                                                                                                                                                                               |
| Furniture Save         | Correct model coordinates and rotation, existing mounting validation, explicit action, retained draft on conflict and stale revision                                                                                                                                                                                                              |
| Upload                 | Lost response after commit creates one photo/fulfilment; mismatched hashes fail; rollback API holds unsupported native uploads                                                                                                                                                                                                                    |
| Rollbacks              | An API rolled back without the receipt route holds drafts and retries nothing; an APK roll-forward over a newer one keeps every pending draft                                                                                                                                                                                                     |
| Surface updates        | HTML/JS camera-control change works with the same APK; partial/corrupt bundle retains previous working surface                                                                                                                                                                                                                                    |
| Return paths           | Camera, permissions, picker, share, login, rotation, Back/Home/task switch and process death restore the correct logical task                                                                                                                                                                                                                     |
| Power/accessibility    | Idle viewer remains idle; camera released on hide; wake lock released; haptics preference, reduced motion, focus and 44 px touch targets work                                                                                                                                                                                                     |

The first implementation slice must prove **TWA channel + user-activated native CameraX + return/recovery**
and **WebXR camera-frame readback + Sakuga DOM overlay** on the S23 before building the rest of the flow.
If either fails, report the exact failing capability/version and revise this architecture explicitly;
do not silently replace it with embedded GitHub login, untracked native-photo poses or a second renderer.

Add a lazy `/?android=measure` page producing paste-ready Markdown. It must report actual app/Android/
Chrome/AR service versions, environment, web commit, protocol/capabilities, permission results, real
camera-frame and saved-image dimensions, capture/transfer/persist timings, channel reconnect outcomes,
thermal status and measured moving-frame times. For vision it reports the analyser versions, the
analysis size, the median and 95th-percentile inference time over at least 300 frames, analysed and
dropped frames, the preview's frame rate with the stream on and off, a still's analysis time, and
thermal status and battery level at both ends of a five-minute run with the stream on and one with
it off; it prints counts, never a label or a box. Never print a session token, photo, precise device
identifier or private file path. Physical locating checks require user-selected check points and
report measured residuals with their method; empty observations stay “not measured”.

Record S23 results for portrait and both landscapes, a capture while rotating, a short tracking loss,
a full session restart, and movement between two rooms with check points before/after. Include a
current-stable Chrome version in the acceptance record; API presence alone is insufficient. Use those
results to set the final supported capture-resolution and performance expectations. No accuracy/FPS
numbers have been measured as part of this document.

### 15. Implementation order and completion definition

The work lands as the pull requests below, one at a time: each is opened from a fresh `main`, has
its checks green and is merged before the next starts. Steps marked **owner** need the owner's
phone, the infrastructure repository or a decision. They are never faked, simulated or worked
around. They are also never waited for: each goes to the owner as a checklist item, and the work
continues with everything that does not depend on it.

1. **Android packages and the release pipeline.** `apps/android` with its two flavours, each a TWA
   launcher fixed to its origin; the Gradle wrapper, version catalogue and dependency
   verification; the Android CI job (build, lint, unit tests, unsigned); the comment, reference and
   format checks for Kotlin and Android XML; the check for keystores in the tree and for network
   permissions in the merged manifest; the release workflow with its separate build and signing
   jobs; the distribution service's image and chart, serving the statement files with both
   fingerprints. After the merge, the first staging tag publishes the first signed staging APK as a
   workflow artifact and the first attested distribution image. **Owner:** deploys the staging
   distribution service from the infrastructure repository and routes
   `/.well-known/assetlinks.json` (and `/downloads/android/`) to it; copies the keys offline.
2. **Feasibility slice.** The MessagePort channel and the `native` bridge client, the
   nonce-launched CameraX activity with a minimal ledger, a minimal ML Kit stream on its analysis
   frames, and the `android-measure` page with WebXR camera-frame readback under a Sakuga DOM
   overlay. A staging tag follows the merge. **Owner:** installs the staging APK on the S23 and
   pastes the measure page's results: the channel and its app origin, the camera launch and return,
   the reconnect after a companion process kill, the edge's answer to an expired API request, the
   XR readback, the app working without a network permission, and ML Kit's timings. A failing
   capability revises this specification before the pull requests that depend on it.
3. **Server and web contracts,** in three pull requests, all testable in CI without a device:
   - **The context.** `@my-home/shared/android`'s context shapes and canonical form, the principal
     in the actor resolver, the signed context endpoint, the chart's optional key secret, and the
     document/download link mode.
   - **The receipts.** Photo ingest and placement command receipts in the write module, with their
     lookups and capabilities.
   - **Roll, projection and provenance.** The photo's `poseRoll`, `poseProjectionMode` and
     `capture`, their migrations, history and readers.

   Reconcile-before-retry in the save path and the `xr` and `capture` published states land with
   their first callers, the outbox and the AR view. (`signed-out` in `failureOf` and the neutral
   sign-in probe exist already.)

   **Owner:** creates the staging context-signing key secret in the infrastructure repository; its
   public key goes into the staging accepted-keys file. Until then the endpoint answers unsigned
   and native features stay off.

4. **Distribution and Tools.** APKs and `release.json` in the distribution image, and the Tools
   download, version and update entries. The uninstall warning comes with the drafts it is about. From here a staging tag also updates what Tools offers.
5. **Native capture,** in parts that each stand on their own tests:
   - the binding to a signed context and the chunked file transfer;
   - the durable, principal-owned drafts and the rules of their upload;
   - the camera-control surface as a bundle the web builds and the app verifies and installs;
   - the camera activity that shows that surface over CameraX, with its controls, orientation,
     the camera's own drafts and every recovery row of § 6, and the factory surface the APK
     carries for a phone that has not been handed one;
   - review, export and share, haptics and thermal state in the page.
6. **On-device vision.** The `vision` methods and schemas, the stream with its outlines and
   selection in the control surface, the analysis of stills and imported photos, the allow-list and
   the suggestions in the review sheet, and the tests of § 9a.
7. **AR.** First locating, measured on the measure page and recorded in § 8 (Locating in the home);
   then the lazy `ar` view, locating, tracking/reset handling, walking and placing, AR photography
   with the overlay that draws a photo by its captured projection, the analysis and placement
   suggestion of an AR photo, and AR Save through receipts, with web/API/APK rollback tests.
8. **Hands in AR** (§ 9b). First the two measure page steps and the owner's run on the S23, then the
   numbers and a verdict per requirement in § 9b. Two runs on 2026-12-04 passed frame rate and
   pinch, failed the drop's precision and did not measure heat; the owner accepted the result (§ 9b,
   The runs on the S23). Hands are built with the options of § 9b (GPU, every second frame, depth
   off by default) and steadier drops. Hands join the AR view of step 7 once it has located the
   user, in either look (§ 9b, Where hands work).

Steps 3 and 4 do not depend on the device run of 2 and proceed while it is open; 5 to 7
build on what it proves.

Then **owner** runs the S23 acceptance matrix on staging and records it. A production release
follows only on the owner's authorization: the production context-signing key secret and its
public key in the production accepted-keys file, the production routes and the pinned production
distribution image, and the `android-production-v*` tag. No pull request changes production on its
own, and no store release is part of this work.

The implementation is complete when both APKs are independently installable, Tools serves the matching
signed artifact, GitHub login works through Authentik, web-only changes—including the native camera's
web controls—work without a new APK, native photos survive the documented interruptions, AR photographs
preserve their session and matched pose, and aligned furniture Save uses existing placement/history
semantics, and labels, objects and tracking work on the phone without a network permission. All release gates need evidence; the specification itself is not that evidence.
