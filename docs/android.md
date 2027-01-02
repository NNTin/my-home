# Android apps

Two Android apps open the hosted viewer in Chrome as a Trusted Web Activity: one for production and
one for staging. This page says what exists; what is not built yet is the design,
[design/android-integration.md](design/android-integration.md). The reference phone is a Samsung Galaxy
S23 with Android 15; the apps need Android 15 (`minSdk` 35).

| App             | Package                    | Opens                            | Release tag             |
| --------------- | -------------------------- | -------------------------------- | ----------------------- |
| my-home         | `xyz.nntin.myhome`         | `https://home.nntin.xyz`         | `android-production-v*` |
| my-home Staging | `xyz.nntin.myhome.staging` | `https://home-staging.nntin.xyz` | `android-staging-v*`    |

Both install side by side. Each is fixed to its origin at build time and signed with its own key.

## What is in the repository

- `apps/android`: the Gradle project (Kotlin, one module `app`, the flavours `production` and
  `staging`). It has no `package.json`: pnpm, Vite and the web bundle never see it.
- `apps/android/apps.json`: each app's package, origin and the SHA-256 fingerprint of its signing
  certificate. Nothing in it is a secret. The asset-link statements are made from it, and CI checks
  every built APK against it.
- `apps/android/distribution`: the image of the distribution service. It serves one environment's
  `/.well-known/assetlinks.json` and its APKs under `/downloads/android/`, and answers 404 for
  everything else.
- `charts/my-home-android-distribution`: the chart of that service.
- `tools/android`: the release tools (`cli.mjs` and its functions in `apps.mjs`, with their tests) and
  the scripts that install the pinned build-tools, ktlint and cosign, sign an APK and try the
  distribution image.
- `.github/workflows/android.yml`: the build and the release.

## What an app is allowed

`cli.mjs check-apk` reads each built APK and fails the build when:

- its package, version or minimum Android version is not the one planned;
- it asks for a permission other than the camera and vibration, or names a scheme other than
  `https` and its own camera scheme. In particular it has **no network
  permission**: Chrome does the viewer's networking, and nothing in the app's own process can send
  anything;
- its manifest names a host or an address other than its own origin;
- its bytes hold a token or a private key.

The launcher opens only the viewer, the catalogue and a catalogue page, and keeps only `home` of a
link's query, and `android=measure` on the viewer (`LaunchRoute`, with its tests): a link to any
other path or origin opens the viewer.

The app is excluded from Android's cloud backup and device transfer.

## Why the apps are built so

- **The viewer runs in Chrome.** A Trusted Web Activity renders with the browser, so the sign-in
  stays Chrome's: Authentik through GitHub, with every password, passkey and consent screen in
  Chrome. The app holds no credential, collects none, copies no cookie and is no second OIDC
  client. A WebView-hosted viewer would need a session and WebXR of its own, and Capacitor's
  remote `server.url` is not meant for production. The app's one WebView is the camera's control
  surface, which calls no api.
- **The app makes no request to the api.** The page uploads with its own same-origin session; the
  app only keeps what the page hands it. That is why it needs a principal signed by the api
  (next sections) instead of asking who is signed in.
- **What the binding protects.** It keeps one signed-in account's drafts from another account on
  the same phone. It does not protect against code served by the environment's own origin, which
  already acts with the signed-in user's session and can use that principal's methods. The
  staging app therefore trusts whichever branch was deployed to staging last: only the owner
  installs it, and the production app binds only production's origin and key.
- **The asset-link statements come from the distribution service, not the website's chart.**
  Staging runs whichever branch was dispatched last; an older one could drop the file or name an
  old fingerprint, and Chrome would stop verifying the staging app in the middle of a device run.
- **What needs a new APK:**

| Change                                                                                   | Delivered by          |
| ---------------------------------------------------------------------------------------- | --------------------- |
| The viewer, its AR code, catalogue, finishes, the camera surface's HTML, CSS and scripts | a web deployment      |
| The suggestion categories, thresholds, the label tables and the outlines                 | a web deployment      |
| A bridge or surface method, camera behaviour, a permission, an SDK or library fix        | a new APK             |
| An ML Kit library or a model                                                             | a new APK             |
| The house and the seed                                                                   | a pull request to git |

## The feasibility slice

The first device features exist to be measured on the reference phone, before the rest is built on
them. They are not the finished features of the design.

- **The channel.** The launcher opens the viewer as a Trusted Web Activity on a Custom Tabs session
  it keeps (`ChannelHost`). It asks for the message channel once Chrome has verified the app for the
  origin and the page has loaded, in whichever order the two happen (`ChannelGate`), and it asks
  Chrome to verify again when a kept session was refused before. The page's end is `apps/web/src/native/port.ts`: it takes one port, from its
  own origin or the app, and publishes `data-app-native`. Requests and answers are the versioned
  JSON of `@my-home/shared/android`; `packages/shared/test-fixtures/android/bridge.json` is read by
  the TypeScript and the Kotlin tests alike.
- **The service the channel comes through.** Chrome hands the page its port by binding to
  `androidx.browser.customtabs.PostMessageService` in the app, so the manifest declares it. An APK
  without it opens full screen and never gets a channel, with nothing said anywhere: the releases
  up to 0.4.1 were built so. `check-apk` now refuses such an APK.
- **Which browser.** The app opens in Chrome whenever Chrome offers a Trusted Web Activity,
  whatever the phone's default browser is: the channel is Chrome's, and another browser (Samsung
  Internet on the reference phone) may open the page full screen and hand it no port. Only where
  Chrome is missing or cannot do it is the default browser used, as a Trusted Web Activity, a
  custom tab or a plain page, in that order; a plain page has no channel (`Providers`, with its
  tests). The sign-in is Chrome's too: the page shares Chrome's cookies, not the default
  browser's.
- **The channel log.** The app records each step of a start: the default browser and the one it
  chose, the service connection, the session, the verification asked and its result, each
  navigation event, the channel asked and ready, and counts of the messages (never their content).
  It keeps the last 200 steps in memory and in a file of its own. A step is added in memory only;
  a thread of its own writes the file half a second after the first step of a burst, once for the
  whole burst, and at once when the launcher stops (`LogKeeper`, with its tests: a note writes
  nothing on the thread that made it). The page reads it with `app.log`
  and prints it in the measurement; when there is no channel to ask through, the launcher shortcut
  "Channel log" (a long press on the app's icon) shows the same text with a button that copies it.
- **The start.** The launcher shows a splash from its first frame: the loading card's look (the
  white card with its offset shadow on the page's background) as the system's splash screen and as
  the launcher's window, and, where the browser supports a Trusted Web Activity's splash, the same
  picture is handed to it and fades out over the page (`PwaWrapperSplashScreenStrategy` of
  android-browser-helper; the picture goes through a `FileProvider` that shares nothing else). The
  launcher binds the browser's service first and waits for nothing else: the services (the ledger's
  database, transfers, bundles, drafts) are built on the thread that answers the page, before its
  first message. Every call into Chrome's service that waits for Chrome (the warm-up, the session,
  the verification, asking for the channel and the first message on it) is made on a thread of its
  own (`BrowserLink`, with its tests): Chrome serves such a call under the caller's `StrictMode`
  policy and reports its own storage access back to the caller. The log screen reads the kept file
  on the log's thread.
- **The main thread is watched.** The launcher, the log screen and the camera read and write no
  storage on the main thread. `MyHomeApp` sets `StrictMode` for the main thread (storage and the network): a
  debug build crashes on a violation. A release build, the only
  one the origin trusts, counts each in the channel log instead, as
  `N × main thread: DiskReadViolation at Class.method:line` with the app's own frame nearest to
  the violation (`MainThread`, with its tests), so a start on the phone shows whether it was clean.
  A violation with no frame of the app is named by the call another process was serving
  (`in another process, serving Class.method:line`), or by the first frame past the storage access
  and the library that made it (`at Class.method:line from Class.method:line`).
- **The methods:** `app.info`, `measure.echo`, `operations.prepare`, `measure.captures`,
  `device.thermal`. Nothing is bound to an account yet: the signed context comes with the server
  contracts, and until then the app keeps nothing but measurements.
- **The camera.** `operations.prepare` gives a one-use nonce, valid for a minute, inside an
  `intent:` address for the app's own scheme (`myhome`, `myhome-staging`). The page shows it as a
  link the user presses; `CameraActivity` consumes the nonce from its ledger and opens CameraX, or
  closes at once for an unknown, used or expired one. A photo goes to a private file; the ledger
  keeps its size, digest and timings.
- **ML Kit.** While that camera is open with **Objects** on (next section), the bundled object
  detector runs in stream mode on 640 × 480 analysis frames, at most ten a second; after the photo,
  the labeler and the detector run once on the still. The ledger keeps counts and timings, never a
  label, a box or a frame. With Objects off the measurement says the stream was not measured.
  The detectors are made on the analysis thread at the first frame, not with the camera screen
  (`VisionMeter`, whose test makes and closes one without ML Kit).
- **The measurement page,** `/?android=measure`: a lazy page that asks the app, measures round
  trips of several payload sizes, prepares the camera, asks the API without following a redirect,
  and runs a WebXR session that reads the camera image back under a Sakuga DOM overlay. It prints
  paste-ready Markdown: versions, timings, sizes and counts; no photo, path, digest or label.
  The app has no address bar, so the page is reached in two ways: Tools → Diagnostics → "Measure the
  Android app", and the launcher shortcut "Android measurement" (a long press on the app's icon),
  which also works when the viewer itself does not load.

## Start-up on the owner's phone

The launcher keeps storage off the main thread and shows a splash, and the camera starts before its
WebView (above, and [The camera activity](#the-camera-activity)). The owner timed the start on the phone
before and after (Android 15, Chrome 159, the staging app), each time with the "Android
measurement" page and the channel log, without `adb`: the times are the channel log's, counted from
the launcher's first step, one cold start and the warm starts of that process.

| Start                                 | 0.8.0 (90), before | 0.8.1 (107), after |
| ------------------------------------- | ------------------ | ------------------ |
| Cold: the browser's service connected | 52 ms              | 51 ms              |
| Cold: the tab shown                   | 610 ms             | 136 ms             |
| Cold: the first navigation finished   | 1767 ms            | 586 ms             |
| Cold: the channel ready               | 7253 ms            | 597 ms             |
| Warm: the tab shown                   | 40–213 ms (4)      | 149 ms (1)         |
| Warm: the navigation finished         | 297–536 ms (4)     | 355 ms (1)         |
| Warm: the channel ready               | 314–555 ms (4)     | 375 ms (1)         |
| The camera's `operations.prepare`     | 80.4 ms            | 35.7 ms            |

- **The cold start shows the tab 474 ms sooner.** The launcher's own part took as long: it opened
  the Trusted Web Activity at 76 ms before and 92 ms after. What was shorter is Chrome's part, from
  the opening to the tab shown, 534 ms before and 44 ms after; one start each does not say how much
  of that is the app's.
- **The channel's cold time is not the app's alone.** On 0.8.0 the start went through the
  sign-in, three navigations before the channel was ready; on 0.8.1 it was signed in, and one
  navigation did. The warm starts, which need no sign-in, are about as fast before and after.
- **The splash** shows from the tap until the viewer appears, and **the camera's picture** appears
  before its controls: the owner saw both on 0.8.1.
- **Not measured:** the camera's time to its first frame, and the starts of `am start -W`, which
  need `adb`.
- **The main thread on 0.8.1.** The release's channel log still counted disk reads on the main
  thread: 10 at `VisionMeter.<init>:30`, over three camera opens, and 8 named only by
  `StrictMode$AndroidBlockGuardPolicy.onReadFromDisk:1677`, with no frame of the app, over two
  starts. The first were ML Kit's detector, made with the camera screen; the second fit Chrome's
  own reads during the launcher's calls into its service. Both are off the main thread from the
  release after 0.8.1, whose channel log says whether a start is clean.

## Who the app serves: the signed context

The app makes no request to the api and cannot ask who is signed in, and a principal the page merely
asserts could be any text. So the api signs it:

- `GET /api/android/context?nonce=…&homeId=…` answers the `AndroidContext` of
  `@my-home/shared/android`: the environment, the principal, the nonce it was asked with, a lifetime
  of 300 s, the selected home with the SHA-256 of its model, the upload limit and the capabilities.
  It is never cached (`no-store`).
- It answers only a signed-in owner: a request whose actor does not come from the edge's identity
  header, or is an agent, is refused (`forbidden`).
- The principal is read from one header, chosen by `ANDROID_PRINCIPAL_HEADER`: `username`
  (`X-Authentik-Username`, the default) or `uid` (`X-Authentik-Uid`). The other header is never
  read, whatever a request carries. `uid` is chosen only once the edge sets and replaces that
  header on both hosts, and before a release binds drafts to principals.
- With `ANDROID_CONTEXT_KEY_ID` and `ANDROID_CONTEXT_SIGNING_KEY` (an Ed25519 private key in PEM),
  the context carries `keyId` and an Ed25519 `signature` over its canonical form: the JSON of the
  context without `signature`, keys sorted at every depth, no spaces (`contextToSign`). Without the
  two it answers unsigned and without the `signedContext` capability, never with an error.
- The chart reads both from the optional secret `my-home-android-context` (keys `keyId`,
  `privateKey`); an environment without that secret runs as before.
  `packages/shared/test-fixtures/android/context.json` holds a signed context with its public key,
  for the app's verification tests.

### The app's side: binding

The app binds a principal only from a context it can verify (`Session`, with its unit tests on
the signed fixture):

1. `session.challenge` answers a 128-bit nonce, valid for a minute on the app's own monotonic
   clock. A new challenge replaces the one before.
2. The page fetches the context for that nonce and calls `session.bind` with it.
3. The app accepts it only if its `keyId` names one of the flavour's accepted keys, the Ed25519
   signature verifies over the canonical form (`CanonicalJson`, the same text the api signed), the
   environment is the app's own, and the nonce is the outstanding challenge, which is then used
   up. The binding ends `lifetimeSeconds` after the app received it; the phone's wall clock plays
   no part. `session.clear` ends it at once.

- An unsigned context is `unsupported`; another key, a changed context, another environment or a
  nonce that is not the challenge is `not-authorized`; a late one is `expired-operation`.
- **The accepted keys** are `apps/android/accepted-keys.json`: per environment, Ed25519 public
  keys (SPKI, base64) by key id. `pnpm lint` fails if an entry is anything but such a public key
  or if two environments share one. Staging accepts `staging-1`, the key of the staging api; production's list is
  empty until its key exists with the production release, and an app with an empty list binds
  nothing. A key that cannot be read accepts nothing and never
  stops the app from starting.
- **The app verifies Ed25519 itself** (`bridge/Ed25519.kt`, with the standard's test vectors and
  what the JDK signs as its tests), and reads a key from its SPKI bytes without the platform's key
  factory. It does not depend on the phone having the algorithm.
- A refused key is named with the keys the app accepts ("…key "staging-2": it accepts staging-1"),
  and the channel log lists the accepted key ids at each start.
- The measurement page has a **Bind** step that runs the three steps above and prints the outcome.

### Files between the page and the app

A photo never crosses the channel in one message. A bound page moves a file in chunks
(`FileTransfers`, with its unit tests):

| Method          | What it does                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------- |
| `files.begin`   | announces a file by size (at most 64 MiB) and SHA-256, and answers a handle                  |
| `files.append`  | adds a chunk of at most 96 KiB (base64) at an offset, and answers how much the app now holds |
| `files.commit`  | publishes the file only if it is complete and its SHA-256 is the announced one               |
| `files.read`    | answers a chunk of a committed file                                                          |
| `files.release` | deletes the file                                                                             |

- A chunk sent again is accepted when it holds the same bytes and refused (`integrity-failed`)
  when it does not; a chunk past what the app holds is refused. So a lost answer is repaired by
  sending the chunk again.
- A handle belongs to the principal that began it: another principal, or an unbound page, gets
  `not-authorized`. A handle is an identifier, never a path.
- The app keeps at most 256 MiB of files not yet committed and refuses a new one beyond that or
  beyond the free space (`storage-full`).
- In this part the list of open transfers lives in the app's memory: a transfer does not survive
  the app's process, and the page begins it again. A file is reachable only through its handle,
  so when the transfers start again they start from an empty directory: nothing an earlier
  process left behind stays on the phone. The durable ledger of drafts builds on it.
- The feasibility methods (`operations.prepare`, `measure.captures`) still answer an unbound page:
  they expose measurements only, and the device run must not depend on a key that does not exist
  yet.

### Drafts: captures that stay on the phone

A capture the app holds is a draft, a row of its ledger with its files in the app's private
storage (`Drafts`, with unit tests of every rule; `SqliteDraftStore` beneath it). A draft belongs
to the principal that was bound when it was made: another principal, or an unbound page, gets
`not-authorized` for it and never gets it as the newest. Signing out therefore locks drafts, and
signing in as someone else does not open them.

| Method                  | What it does                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `captures.put`          | keeps a committed file as a draft with its metadata; the same capture with the same image again changes nothing                          |
| `captures.newest`       | the principal's newest draft that holds an image, by creation time and on a tie by the greater capture id, or `null`; it changes nothing |
| `captures.get`          | a draft: state, size, SHA-256, age, last failure and its metadata                                                                        |
| `captures.update`       | replaces the metadata of a `ready` or `refused` draft; a refused one is `ready` again and no longer frozen                               |
| `captures.read`         | a chunk of the draft's `original` or `prepared` file                                                                                     |
| `captures.freezeUpload` | keeps the prepared image and the exact metadata text of an upload, and answers both SHA-256                                              |
| `captures.report`       | what became of the upload: `auth-required`, `retryable`, `refused` or `conflicted`                                                       |
| `captures.retry`        | uploads the same frozen snapshot again after `auth-required` or `retryable`                                                              |
| `captures.acknowledge`  | marks the draft `uploaded`, only for a receipt of this capture, principal, environment and both hashes                                   |
| `captures.discard`      | deletes the draft's files; never while it is being uploaded, never once uploaded                                                         |

```mermaid
stateDiagram-v2
  [*] --> ready: captures.put
  ready --> uploading: captures.freezeUpload
  uploading --> uploaded: captures.acknowledge
  uploading --> auth_required: captures.report
  uploading --> retryable: captures.report
  uploading --> refused: captures.report
  uploading --> conflicted: captures.report
  auth_required --> uploading: captures.retry
  retryable --> uploading: captures.retry
  auth_required --> uploaded: captures.acknowledge
  retryable --> uploaded: captures.acknowledge
  refused --> ready: captures.update
  ready --> discarded: captures.discard
  auth_required --> discarded: captures.discard
  retryable --> discarded: captures.discard
  refused --> discarded: captures.discard
  conflicted --> discarded: captures.discard
  failed --> discarded: captures.discard
  uploaded --> [*]
  discarded --> [*]
```

The states are a `DraftState` with the wire string of each, and a draft is a sealed `Draft`: a
`Draft.Outgoing` (`uploading`, `auth-required`, `retryable`) carries its `Frozen` upload (metadata
text and both hashes), and no other draft can, so a draft that is being uploaded without its
snapshot cannot be built. `Drafts` moves a draft only with `moved` and `sending`. The page reads the
list with the union `DraftSummary` of `@my-home/shared/android`: a hash once the image is kept, and
a last failure only where one happened. The shared fixture `states.json` holds what the app answers
in every state, and `DraftStateTest` checks that the app still answers it.

- **The frozen snapshot is what is retried.** After a freeze, the same capture can be frozen
  again only with the same image and the same metadata text; a retry uploads those exact bytes,
  whatever the page has become since.
- **A lost answer is repaired by the receipt.** A draft whose upload was reported `retryable` or
  `auth-required` is still confirmed by a matching receipt, so the page asks the api for the
  receipt first and uploads again only when there is none.
- **Files go only with a confirmed upload or an explicit discard.** The ledger migrates additively
  (`CREATE TABLE IF NOT EXISTS`), so an update of the app keeps every draft. When the drafts start,
  files that belong to no draft still holding files are deleted.
- **Bounds:** 32 KiB of metadata per draft, 256 MiB of draft files in all; beyond that a new
  capture is refused (`storage-full`) and nothing is evicted.
- **The camera's own captures** go through two more states before `ready`: `capturing` from the
  shutter, `persisting` once the upright image is written and its size and SHA-256 are in the
  ledger, and `ready` when the file has its final name. When the drafts start again after the
  process was killed, a `capturing` draft has no complete image and becomes `failed`; a
  `persisting` one is published if its file, under either name, is the recorded one, and `failed`
  otherwise. So a photo is never lost after it was written, never published half written, and
  never recovered twice. A `failed` draft has no image, so no size and no hash; it stays in the list
  with its reason until it is dismissed with `captures.discard`, or until the shutter is pressed
  again in the same camera session: the capture then begins anew under the same id.

## Receipts: a write that is made once

A phone loses answers: the upload was stored, and the response never arrived. A write the app
repeats must not make a second photo, placement or history row. So three existing writes take an
optional `Idempotency-Key` header, a lowercase UUID, from a signed-in principal:

| Write                                     | Key                           | First answer | The same request again                 |
| ----------------------------------------- | ----------------------------- | ------------ | -------------------------------------- |
| `POST /api/homes/:homeId/photos`          | the capture's UUID, `meta.id` | 201          | 200 with the photo, nothing new stored |
| `POST /api/homes/:homeId/placements`      | the command's UUID            | 201          | 200 with the stored response           |
| `PATCH /api/homes/:homeId/placements/:id` | the command's UUID            | 200          | 200 with the stored response           |

- **Another request under a used key is a `conflict`:** for a photo `conflicts` names `image`,
  `meta` or `home`; for a placement, `command`. Nothing is written.
- **A refused request consumes no key:** the claim is part of the same transaction as the write.
- **A committed PATCH retried with the version it was sent with** answers the stored response, not
  a stale-version conflict: the key is looked at before the version.
- **What is hashed:** for a photo, the submitted image bytes (before the server re-encodes them)
  and the exact text of the `meta` part; for a placement, the method, the route and the body in
  its canonical form.
- **The receipts:** `GET /api/android/ingests/:id` and `GET /api/android/placement-commands/:id`
  answer `{ status: 'none' }`, or `committed` with the receipt and whether the resource is still
  `present` or `removed`. A receipt belongs to its principal: another principal gets `none`, and
  may use the same key for a write of its own. A receipt has no link to its row, so it outlives a
  removed or purged photo or placement, and a retry under it never brings the resource back.
- **Where it is:** `once` in the write module (`apps/api/src/write`), inside the transaction of
  the write: it claims the key row, locks it, and either answers what is stored or runs the write
  and stores its result. The tables are `media.photo_ingests` and `userdata.placement_commands`,
  added by expand-only migrations.
- The context advertises `captureIdempotency` and `placementCommandIdempotency`. A request without
  the header behaves exactly as before.
- A keyed placement write that was committed is answered from its receipt before anything is
  validated, as a photo upload is: a replay does not depend on what the catalogue or the home
  have become since.
- Receipts are kept for good. A retention sweep comes with the outbox, which knows when a receipt
  is no longer asked for.

The context also advertises `photoCaptureMetadata` and `photoRollProjection`: an upload may carry
the photo's roll, projection mode and provenance ([photos.md](photos.md#roll-projection-and-provenance)).

## The camera's control surface

The controls over the native camera are a small web page, so they follow web deployments like the
rest of the HUD. This part builds that page and gets it onto the phone; the camera activity that
shows it comes next.

- **The bundle** is built with the website (`apps/web/camera-surface-plugin.ts`) into
  `/camera-surface/`: `index.html`, `surface.css`, `surface.js`, one `sakuga.js` (the Sakuga core
  once, with the button, slider, toggle and shutter), `names.js`, `frames.js` and `manifest.json`.
  The sources are `apps/web/camera-surface/`. It holds no home data and no photo, calls no api and
  loads nothing from a network; the build fails on a page that names a file outside the bundle, and
  on a bundle over 4 MiB.
- **What the page loads is small.** The scripts the page names are 115 kB together and the build
  fails over 200 kB, or when one of them holds an image: the surface decodes no image as it loads.
  The toggle's painted frames are not in `sakuga.js`: they are `frames.js`, which the script asks
  for only once the camera has answered and the page is idle, and decodes off the page's thread
  (`SakugaToggle.decode`). Until then, and with reduced motion, a toggle is its plain switch.
- **The manifest** names the surface protocol, the entry and every file with its size and
  SHA-256. The bundle's identity is the SHA-256 of that list (`surfaceBundleText`), computed the
  same way by the build, the shared package and the app; a shared fixture holds them to it.
- **Handing it over.** A bound page fetches the manifest and each file, checks each against the
  manifest (a deployment in between shows here), sends them with `files.*` and calls
  `surfaces.prepare`. The app (`SurfaceBundles`) accepts only plain file names ending in `.html`,
  `.css` or `.js`, at most 16 files and 4 MiB, a protocol it knows, and a bundle whose identity
  is the one its files make; it checks every file's size and hash again, writes the bundle beside
  the working one and only then makes it the current one. An update that stops halfway, or holds
  one wrong file, leaves the working bundle as it is. `surfaces.current` says which one the app
  holds.
- **What the surface asks of the camera** is a fixed list, `camera.capabilities`,
  `camera.capture`, `camera.zoom`, `camera.torch`, `camera.close`, `vision.stream.start`,
  `vision.stream.stop` and `vision.names`, over a message port the camera activity gives it. A test fails when the surface's script calls anything else. A new
  camera method still needs a new APK; the controls and their look do not.
- The surface asks for `camera.capabilities` as soon as it has its port, which can be before the
  camera has started: the permission dialog of a first open is still up, or CameraX is still
  binding. The camera answers once it has started, or refuses once it could not (`Awaited`); it
  does not answer "unavailable" for "not yet".
- The measurement page has a **Camera surface** step that hands the bundle over and prints the
  bundle the app then holds.

### The camera activity

`CameraActivity` opens only for an unused, unexpired nonce of `operations.prepare`. It shows the
CameraX preview with the control surface above it in a WebView:

- **The camera comes first** (`CameraStart`, with its tests). With the permission given, the
  activity asks CameraX for its provider at once, while its worker thread builds the services,
  consumes the nonce and reads the preferences and the installed bundle. The camera is bound when
  both are there, and only then is the WebView made, when the main thread is next idle: the preview
  starts before the surface's page has loaded. An unknown, used or expired nonce closes the
  activity with no camera bound and no WebView; without the permission, it is asked for once the
  nonce is known.
- **Storage stays off the main thread:** the ledger, the drafts and the files of a capture are
  reached on the worker, also when a capture begins, fails or is cancelled.
- The surface is loaded from a private origin of the app (`WebViewAssetLoader`), from the installed
  bundle or, on a phone that was never handed one, from the factory surface in the APK: plain
  controls running the same script and layout as the web's surface, which a test holds identical.
  The WebView has no file or content access, no JavaScript interface, blocks every navigation and
  network load, and speaks only over a message port to `SurfaceProtocol`, which accepts the eight
  methods of the surface's list with exact parameters and nothing else.
- `camera.capture` is answered when the photo is kept, not when the shutter is pressed: the image
  is written to the draft's file, made upright and re-encoded without any EXIF tag (no location,
  device or date), hashed, and published by the states above. A prepare made while a principal was
  bound makes a draft of that principal; an unbound one records measurements only, as in the
  feasibility slice.
- An unbound capture is temporary (`MeasureCaptures`): its JPEG and the normalizer's intermediate
  live in the app's cache, under `measurements`, and are deleted once the measurements are taken,
  or once the shot, the normalizing or the analysis fails or the camera closes first. A new process
  deletes what an interrupted one left there, and only capture files of that directory: never
  drafts, transfers or anything else.
- Zoom and the light go to CameraX; the capture's rotation follows the phone's orientation.
- The screen stays on while the camera activity is shown (`FLAG_KEEP_SCREEN_ON` on its window),
  and only then: there is no wake lock and no background camera.
- Not built yet, and listed in the design: tap to focus and exposure (and with it selecting an
  outline), the orientation preference, the page's review, export and share, haptics, and the
  suggestions from a photo. What the phone itself must show is unchanged: the
  WebView over the preview, the port, and the controls in the hand.

### Objects: live detection in the camera

The surface has an **Objects** toggle. It is off until the user switches it on, and the app
remembers it for the next camera (`DevicePreferences`). With it on, each object the detector
tracks has an outline with its coarse class (home good, fashion good, food, place, plant).

- **Only while it is on** is the analysis use case bound to the camera; with it off the camera
  runs preview and still capture only, as without ML Kit. The camera offers the toggle only when
  it can bind preview, still capture and analysis together (`stream` in `camera.capabilities`),
  and in battery saver it starts off for that camera.
- **Frames:** 640 × 480, keep-only-latest, one in flight, at most ten a second. Thermal status
  `moderate` halves that; `severe` or above stops the stream, turns the toggle off and says why.
  The stream pauses from the shutter until the photo is kept.
- **Events:** the app sends `vision.frame` (the objects of the newest frame, boxes as fractions of
  the preview as shown: `PreviewMapping` undoes the crop of the full-screen preview) and
  `vision.state` (`running`, `paused`, `off`; only `off` gives a reason, `thermal`) as messages
  without an `id`. An event older than
  500 ms is not sent, and the surface clears its outlines 500 ms after the frame it drew
  (`VisionFrames`, with its tests and the shared fixture `vision.json`).
- **Nothing leaves the camera:** no frame, crop or label goes to the page, the ledger or a log; the
  outlines live in the surface's memory and end with the camera. The surface publishes
  `data-app-vision` (`off`, `starting`, `running`, `paused`, `unavailable`).
- An APK from before answers `unsupported` to the two methods and offers no `stream`: the surface
  then shows no toggle. The toggle and the outlines are part of the web's surface, so they change
  with a web deployment; the methods needed this APK.

**Why ML Kit runs in the app, with bundled models.** ML Kit is an Android library, and its input is
a camera frame or a file the app already holds, so it runs in the app, never in the page; the page
and the surface ask for results only, and never send pixels. It does not analyse an AR session:
WebXR owns the camera then, CameraX cannot deliver frames beside it, and 96 KiB chunks over the
channel cannot hold a frame rate. The page's own models analyse what WebXR hands it (Hands, Locate).

- The models are in the APK (`com.google.mlkit:image-labeling`, `object-detection`,
  `object-detection-custom`), not the Play services form that downloads its model: they work at
  first launch and without a connection, a result names one analyser version, and a web rollback
  or a Play services update never changes what the phone detects. A new model is a new APK.
- ML Kit ordinarily reports usage metrics to Google. The app has no network permission (the
  libraries' `INTERNET` and `ACCESS_NETWORK_STATE` are removed from the merged manifest, and
  `check-apk` refuses any permission but the camera and vibration), so nothing in its process can
  send a frame, a result or a metric.

### Names: which name an outline shows

Beside Objects the camera has a **Names** button that cycles through three ways of naming an
outline, remembered for the next camera like Objects. The bundled detector knows five coarse
classes, and nearly all furniture is the same one, home good; the names exist for that. The owner's
run on fixed scenes on release 0.7.0 found all three working; **Classifier** is the default, the
only one with names for tables, wardrobes and appliances (a phone keeps the Names it was last set
to), and Coarse and Words stay selectable.

| Names      | What runs on a frame                                                       | An outline shows                                                                                        |
| ---------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Coarse     | the bundled detector                                                       | its coarse class (home good, plant, …)                                                                  |
| Words      | the bundled detector, and the labeler on one tracked object's crop at most | the crop's most confident label of a category that is on, at 0.5 or more; otherwise the coarse class    |
| Classifier | ML Kit's custom detector with the object classifier (631 classes) instead  | the most confident class of a category that is on, at 0.5 or more; otherwise no name, the outline alone |

- **Words** names a newly tracked object first, then each object at most once a second; a crop is
  the object's box padded by a tenth, at least 64 px a side, from the analysis frame in memory
  (`WordsSchedule`, `CropBox`, with their tests).
- **The classifier** is ML Kit's own object labeler from its Android samples (`googlesamples/mlkit`,
  Apache 2.0): 631 everyday classes with English names in its metadata, 8-bit, about 3.8 MB. It
  names the home with plain names, where an ImageNet model names kinds (a "folding chair"). The two
  classes named "Mouse", the animal and the device, both count as other. It is fetched by the build
  at one commit and checked by its SHA-256 (`tools/android/fetch-classifier.sh`); it is not in git.
  With it, an object's names come from that model only: the coarse classes are not computed on the
  same frame, since a second detector would double the stream's cost and track with other ids. The app adds the dependency
  `com.google.mlkit:object-detection-custom`.
- **Categories.** The page sends the categories that are on (`vision.show`) before it prepares the
  camera; the app keeps them and hands them to the surface with the camera's capabilities. The
  surface's `names.js`, built from the web's tables (`apps/web/src/vision/labels.ts`,
  `classifier.ts`), decides a name. The factory surface in the APK has no tables and no Names button: with it the camera runs Coarse for that session, whatever Names is stored (`Names.inUse`), so its outlines keep the coarse class.
- **The measurement** adds, for the photo's camera session: the Names in use, the share of objects
  that had a specific name of 0.5 or more (before the categories), and with Words the median time
  to name a crop. A change of Names starts the counts again.

## Suggestions from a photo

The app analyses a photo it holds, and the page decides what to suggest from it. A label is the
model's general name for what it sees, the same for everyone: the app never recognises a face or
a person, and includes no text or barcode API.

- **`vision.analyze`** takes the `captureId` of one of the bound principal's drafts that holds its
  image, and answers its `VisionResult` (`@my-home/shared/android`): the analyser's versions, the
  SHA-256 of the analysed file, up to 20 labels of the whole image (index, the model's English
  name, confidence) and up to five objects with boxes in pixels. The image is decoded to at most
  1600 px on its long edge; the labeler and the detector run once on it.
- **The result is kept with the draft** (`VisionAnalyses`, with its unit tests): the same image
  and the same analyser versions answer the stored result again without running ML Kit, another
  version analyses again, and the result is deleted with the draft's files. Another principal's
  capture is `not-authorized`, a second analysis while one runs `busy`.
- **The channel answers off the main thread.** The app answers the page's messages one at a time
  on a thread of their own, in the order they came, so an analysis never blocks the screen.
- **The allow-list is the page's** (`apps/web/src/vision/`): every one of the 447 labels of the
  bundled labeler is in exactly one category, furniture, animals, people or other, and some
  furniture labels name catalogue types. A label is shown only when its index and its name are the
  model's, its category is on, and its confidence is at least 0.6; at most five, the most
  confident first. A test fails when the labeler version in the Gradle catalogue is not the one
  the list was made for, or when a named catalogue type does not exist.
- **The four toggles** are in Tools, inside the app ("Suggestions from photos"), and on the
  measurement page. They are one setting of this device and environment, in the page's local
  storage: furniture, animals and other start on, people starts off.
- **On the measurement page**, step 5 "Suggest for the newest photo" analyses the newest photo of
  the bound account and lists its suggestions under the toggles. Its Markdown says how long the
  analysis took and how many labels, objects and suggestions there were, never a label's name.
- Not built yet: the review sheet with Suggestions, and accepting a suggestion as a tag or a
  subject of the photo ([design](design/android-integration.md#suggestions-in-the-review)).

## Hands in AR: the measurement

The measurement page has two steps that measure hands in AR on the phone before anything is built
into the viewer ([design](design/android-integration.md#hands-in-the-ar-view)). Both run in the page, in
Chrome; the app is asked only for its thermal status. Phones have no hand input in WebXR (Chrome
offers the Hand Input module on headsets only), so the hand comes from the camera image that
WebXR's raw camera access hands the page.

- **6. Hands in AR** opens an `immersive-ar` session with `camera-access`, draws an opaque room
  (floor grid, four walls, three cubes, placed by a hit test on the floor or, after four seconds,
  on the floor of `local-floor`) and reads the camera image of each frame back at 240 px on its
  short side. MediaPipe's Hand Landmarker (`@mediapipe/tasks-vision`, one hand, video mode) finds
  the hand; its skeleton is drawn on a canvas in the DOM overlay. A pinch (thumb tip to index tip
  under 0.3 of the hand's size, open again above 0.45) grabs the cube the ray through the pinch
  hits; the cube slides on the floor while the pinch holds and stays where the hand opens.
- **The scripted run** (Start run): hold the open hand still for 5 seconds, pinch and open 10 times,
  then move the lit cube onto its ring 10 times. Each run starts with the cubes at home, and a pinch
  grabs nothing while the hand is held still or pinching. The delegate (GPU or CPU) and the cadence
  (every frame or every second frame) switch between runs, starting at the delegate of the graphics
  settings (**Hand tracking runs on** in the Advanced tab of the Views panel, shown inside the app;
  `docs/graphics.md`): GPU, every second frame by default (the defaults the design chose for the S23;
  CPU switches to every frame). The Locate step's hand tracking takes the same delegate. Hands turns the analysis
  off to time AR without it. The session ends with End AR or after 8 minutes.
- **7. Depth** is the same session with `depth-sensing` requested (CPU-optimised first), and reads
  the depth at the wrist and the index tip on every analysed frame.
- **The report** gives per delegate and cadence the AR frame time, the readback and inference time
  (median and p95), the share of frames with a hand, and the four gates of the design; per run the
  jitter, the pinches and the moves; the files' sizes and first load; the depth granted, its size,
  cost and readings; and the thermal status every 30 seconds. It holds no image, landmark or box.
- **The files** are served by the website: the WASM and its loader from the pinned npm package,
  and the model `hand_landmarker.task`, which the build fetches from Google's model store at a
  pinned address and checks against its SHA-256 (`apps/web/hand-landmarker-plugin.ts`, cached in
  `apps/web/node_modules/.cache`); it is not in git. They are assets of the lazy chunk
  `android-hands`, loaded only when a step starts, about 23 MB in all.
- **What the S23 runs found** (staging app 0.7.0, Chrome 158, channel bound). GPU at every frame
  kept AR at 29 to 30 frames a second (31.0 with hands off), with inference at 18 to 20 ms
  (median) and readback at about 7.5 ms; the hand was found in 54 to 90 % of the frames; 11 and 10 of
  10 pinches were detected with no false pinch while still; the ray picked the intended cube 8 and 9
  times of 10. Only 4 of 10 drops landed within 10 cm of the mark: the still hand moved 75.7 px in
  the 886 × 1920 px image (about 17 cm on the floor through the ray), and the pinch point shifts as
  the fingers open. The owner's words: CPU works, a little less smooth; GPU at every second frame
  grabs about as well as at every frame; the phone was not warm. The heat gate was not measured.
  The owner accepted the open gates: hands work on the S23 and need no further measurement.
- **Depth is off by default.** It was granted CPU-optimised at 160 × 90 px for under 0.1 ms a read,
  but at the hand it read the room behind it (about 2 m median at arm's length) in one run, and the
  skeleton was shakier with it on (141.0 px against 75.7 px). Nothing in the grab needs it.

## Locate: the measurement

Step 8 of the measurement page measures locating in the home before the AR view is built
([design](design/android-integration.md#the-ar-view)). It runs in the page, in Chrome.

Locating finds where the user is in the model by itself: a rough start from walk mode, a first fix
that matches the walls the phone sees against the model's walls, and checks that correct the
drift of tracking. There is no manual alignment and no fallback such as printed markers: the
owner decided so, and a phone where locating does not work is a case for deciding again. It
covers the whole house from outside and the souterrain apartment inside; the other floors are
modelled only as seen from outside, so it cannot locate inside them. The alignment is a rigid
transform from home to session coordinates: a turn about the vertical, a horizontal shift and a
height offset, scale 1, no geographic position and no compass.

Locate is the developer's view of locating. Walk's **Automatic** ([walking.md](walking.md#sharing-and-moving))
runs the same session quietly (`quiet` in `LocateOptions`): the same home view, cats and doors, walking position
and object detection, with Share position always on and without the status line, the report, the buttons
(I am here, Check now, Cube to start), the hand model, the cube and the reticle. Its DOM overlay is the walk HUD, not
the measurement page's overlay (`root`), it has no End button (it ends with the scope that started it: every AR
session of this page and of Walk ends when its scope does, `android-measure/hands/ending.ts`), it gives each
tracked pose to the walk figure (`onPose`), and it takes a photo from the session's camera picture when the HUD
asks for one (`photos`, [walking.md](walking.md#the-hud-in-automatic)).

- **The start** is the walk mode of the same tab. Select the floor there before opening Locate.
  The saved position and heading are used for diagnostics and for the older matcher outside the modeled rooms.
  Walk mode keeps the figure as the locate start whenever it moves or turns, with the room it
  stands in (`saveLocateStart` in `walk/walkSession.ts`). Leaving walk mode does not clear it, so the
  measure page can be opened afterwards; it is cleared once a session reaches a first fix, and
  is too old after two hours. The page shows the start's room and how old it is, and a
  session that fails or finds no first fix is shown in a headline above the report.
- **The session** requires `local-floor` and `depth-sensing` with CPU-optimised usage, which on
  Android is ARCore's depth; a phone without it is reported as not available, with no fallback.
  "Start locating" asks for depth as the Hands depth step did, which worked on the S23; "Start
  locating with raw depth" adds `depthTypeRequest: ['raw', 'smooth']` for ARCore's unsmoothed
  depth. The first device run with raw depth asked by default ended with the page back in the
  viewer, so raw depth is a choice of its own until a run shows Chrome handles it. The report
  records the depth asked for and the type granted. It asks for `hit-test`,
  `dom-overlay` and `plane-detection` as optional, and records whether depth can be paused and
  resumed and whether plane detection was granted.
- **The map** (`locate/map.ts`) is built from the home model: both faces of the start level's
  walls and the exterior walls of every level, cut at doors and windows, fences other than
  chain-link and trellis, and outbuildings, weighted by provenance. A distance field on a 5 cm grid
  (`locate/field.ts`) scores points against it. Its lines are drawn over the camera, coloured by
  provenance.
- **Walking on a modeled floor.** Start after the floor prompt and walk through the rooms with the camera
  facing ahead. Locate can start collecting on WebXR's local floor after a short wait when the camera
  height is plausible. A stable floor hit can refine that estimate before the first fix. Locate retains
  depth views from different positions and headings and checks multiple
  whole-path alignments against the floor plan. Approximate door openings allow some leeway. Fixed kitchen
  and bathroom placements add weak supporting evidence.
  - _The walk-mode start_ is where the owner says they stand: "I am here, refine it". Its position
    and heading are published at once, marked as coming from the start (`start`). Searches then look
    only near it, within 1.6 m and 50°, from four views and 0.6 m walked or 120° turned. Two searches
    in a row that agree refine it into a tracked position (`tracking`), and each later agreeing pair
    corrects it, blended in. Every second search also looks at the whole floor; once the start has
    been refined four times and two such searches found no better place, it has settled, and every
    fifth does. The first refinement of a settled start that moves the phone no further than two
    searches may differ (1.15 m, or 0.55 m into another room, and 18°) hands it over: the position
    is verified from then on, as below, with its margin over a rival and its check on later views.
    A larger one, as when ARCore moves its frame, is applied and the start refines on. Each search logs the margin of the pose near the start
    over the best place elsewhere. The start is dropped, and the floor-wide search below takes over,
    when three searches in a row find no plausible pose near it, or when a pose elsewhere scores 0.4
    more than the best one near it on two floor-wide searches in a row.
  - _Without a start, or after it is dropped, the first position_ needs a second, consistent search
    and agreement with depth views the search did not use, after 0.55 m walked or 60° turned.
  - _Once verified that way_, the camera's relative motion updates the position between checks. The verified
    alignment is the prior of later searches in the same way, so a far rival must score 0.15 more to
    move it, while a nearby correction is confirmed by two consistent searches and accepted when later
    views fit it better. Accepted updates blend into the displayed pose. The verified position is kept
    while the whole walk still supports it within 0.09, even when the latest views see little wall.
  - _A phone that stands still_ keeps its verified position when its new depth views fit nowhere in the
    home: within 0.5 m of where the position was last verified, a check that finds no plausible pose
    anywhere is put down to the views, and they are discarded. ARCore's depth comes from the phone's
    movement, and with the phone at rest close to a cat or a hand it reports walls metres behind
    the real ones. The 10 s a position may go unverified count from when the phone last stood there.
    A view that fits another place still counts against the position, as does any check once the phone
    has moved on.
  - _A tracking reset_ (a reset event, lost frames or a jump) re-anchors the new camera frame onto the
    last pose and keeps the views, unless tracking was unsteady before it or the gap is over 2.5 s; then
    the search starts over. A jump is a camera pose
    that moves more than 0.12 m at over 4 m/s between two frames, sideways or in height, or more than
    1.3 m within a quarter of a second: the phone sometimes moves or turns its own frame that way
    without reporting a reset, most often while it has no depth.
  - _Unsteady tracking_: the camera height above the floor is followed over the walk. A frame more than
    0.45 m from the typical height takes no depth view and adds no travel, and the screen asks to hold
    the phone up and walk slowly. After a reset the floor is re-derived from the typical height.
  - The room label uses recent movement through doorways and candidate agreement. When it cannot
    resolve the current room, Locate can show the last confirmed room. The camera overlay appears when
    the heading also resolves. Search runs in a web worker so that it can continue while the XR view
    renders; the floor-wide search first screens every pose with a few rays and scores the best 60 per
    heading in full. It then shifts the best pose by the offset between every two rooms of
    similar size (within 0.8 m each way), also turned by half a turn, screens those with a few rays
    and scores the best four in full. A room of the same shape is then always among the rivals, and
    the position is only published once the walk tells them apart.
- **The home and the cube.** From the first published position on, also while it still comes from
  the start, the session shows the home instead of the camera picture, as Walk mode draws it: the
  same shell, furniture, finishes, lights and shadows, through the viewer's own frame loop
  (`locate/ar-view.tsx`, `locate/ar-scene.tsx`). The phone's pose moves the camera: each frame
  the pose is taken into home coordinates through the live alignment (`locate/ar-camera.ts`) and
  drawn with the session's own projection. Nothing of the real room is visible, so the owner
  walks by the model: keep the way clear.
  - **Before a position exists** (about 2 s, while the screen asks for the floor) the camera
    picture is shown. The home is loaded and its shaders are compiled meanwhile, on three frames
    drawn off screen.
  - **Quality.** The view is drawn at half the session's resolution, at the viewer's `fast` tier
    for a phone (no multisampling, FXAA, no ambient occlusion), and it never steps down by
    itself. Depth is still read every frame for Locate; it is not drawn.
  - **Every AR frame.** The XR compositor paces the view, so it draws each AR frame without
    waiting for the GPU to finish the last one (`pacedByXr` on `FrameLoop`): a frame not drawn
    would show the fallback for that frame. The diagnostics count the frames still on the GPU.
  - **Its own root.** The view mounts the scene in an R3F root of its own on Locate's canvas
    (`locate/ar-root.ts`). The root registers three.js's classes with R3F itself: only a
    `<Canvas>` does that, and this page has none.
  - **The fallback.** While the home loads, when mounting the scene reports an error, when a
    shader does not compile, when drawing fails, for a frame held while shaders compile, or when
    nothing has been drawn after 30 s, the session draws the start level in simple shaded shapes instead
    (`locate/home-scene.ts`, `locate/scene-renderer.ts`): floors, walls cut at their openings,
    every piece as its footprint raised to its height. The status line and the report name the
    view that was shown, and why.
  - **The check without AR.** Under Locate, "Check the home's view here, without AR" draws the
    same view on a plain canvas, from the middle of a room, and says after how long the first
    frame came or why none did (`locate/view-check.ts`). It needs no phone: the `camera` staging
    check runs it on every pull request.
  - **The hand.** The session asks for `camera-access` and runs the hand landmarker of step 6
    (GPU, every second frame, loaded when Locate starts). The hand is drawn in the home as 21
    joints and their bones (`locate/hand-joints.ts`): each joint lies on the ray through its
    place in the camera image, at the depth the hand's size in the image gives (0.15 to 1.2 m),
    with the landmarker's own depth between the joints. It turns yellow while it pinches.
  - **The cube.** A cube of 0.3 m stands at the walk-mode start, beside a piece if the start
    lies inside one. A pinch on the cube grabs it; it follows the pinch over the floor and stays
    where the hand opens. **Cube to start** puts it back.
  - Walls and pieces stop it (`locate/cube-motion.ts`): a doorway lets it through, a window does
    not, a piece above 0.3 m or lower than 5 cm does not count, and an outside wall is closed
    even at its doors. A stopped cube slides along the obstacle; it moves in steps of 6 cm, so
    a fast hand does not push it through a wall.
  - Corrections of the position are blended in while the cube is carried, as at any other time:
    the view must not stay half a metre off for the length of a carry.
  - Without the camera permission the home and the cube are shown, and the status line says that
    the hands are off. When the hands stop during a session (the analysis fails, or no camera
    image arrives), a held cube is put down.
- **Share position** in the session's bar publishes the tracked position to the home's live feed
  ([live.md](live.md#sharing-from-the-phones-tracking)), so other signed-in viewers see the owner
  move through the model, as a figure holding a phone at the phone's real height, pitch and roll.
  It sends only depth-checked positions, marks an unsure one as limited,
  takes the marker off the feed 2 s after the position is lost and brings it back under the same
  identity with the next checked position. The status line says when it shares or cannot; the
  report counts the poses, the keepalives and how often the marker was taken off.
- **The older first fix**, used outside modeled rooms and available in offline replay, uses the tolerant
  match in Re-evaluating locating. It takes the
  floor from a hit test (or `local-floor` after 3 s), the start pose from the figure, then wall
  points 0.3 to 2 m above the floor and 0.5 to 5 m away (`locate/points.ts`) while the user turns
  through 300° (or for 12 s). Only wall faces of 1 m or more are scored. A point gets full credit
  within 15 cm of a model wall, part up to 30 cm, none beyond, and the score is divided by all the
  points. The search runs coarse to fine (±2 m and ±30° in 10 cm and 2° steps, then 5 cm and 1°
  around the five best distinct poses), spread over frames, and is refined point to line
  (`locate/match.ts`). It is accepted at 35 % with a margin of 0.08 over the best pose at least
  0.6 m or 15° away; otherwise it asks to turn again. Each attempt also records the strict share
  (5 cm), for comparison.
- **Older floor-wide recovery.** The first scan reserves room in the point buffer for each camera
  heading, so the early frames leave space for the rest of the turn. If the nearby search cannot establish a
  fix, Locate tests positions and headings across the starting level. It uses longer depth returns across
  different directions and penalizes candidates where measured rays would pass through model walls.
  When plausible headings disagree but the positions agree, Locate reports a position with an uncertain
  heading and keeps looking for a full fix. The camera overlay resumes once orientation is established.
- **Checks in the older matcher** run every 10 s, after 2 m walked, on entering another room, after a tracking reset and
  on "Check now": depth is resumed for a second, the search runs in ±0.3 m and ±5° (after a tracking reset, whose
  transform is applied when the browser gives one, in the first fix's window), spread over frames like the first fix, and a correction
  with 35 % tolerant matching is blended in over a second.
- **"I am here"**: aim the centre ring at a room corner, a doorway's edge or a building corner on
  the floor and tap. The error to the nearest known point within 1 m is recorded under the start
  pose, the first fix and the current, corrected pose.
- **A session that does not end.** Before the session starts the page notes it in the tab's
  session storage and clears the note when it ends. A page that comes back with the note still
  there (a reload, or the browser stopping the page) reports that session as one that did not
  end, with the depth it asked for.
- **The report** keeps every session of the page, also across a reload of the page, not only the
  last one: per session the capabilities, the map's size, how the position was found, the taps'
  errors, the distance walked and the rooms or areas visited, resets and frame times. It holds no
  position, image or point. A kept session in another shape is dropped on the
  reload, never shown half (`locate-kept.ts`, a version in `@my-home/shared/locate-kept`). How
  the position was found depends on the path the session took:
  - **a walking session** (the start in a modelled room): the state at the end, the time to the
    first checked position, how often it was lost afterwards and for how long in all (the screen
    shows the camera picture meanwhile), the rooms, and what the walking localization used: the depth views
    it took, how often ARCore gave no depth when one was wanted, its searches (how many over the
    whole level, how many gave a pose) and their time. The first fix and the checks do not run in
    such a session and are not listed;
  - **a session on the older first fix:** the first fix (time, how far it moved the start) and
    **every attempt** (wall points, matching share, margin, how far its best pose would move the
    start, time, outcome), and the checks (accepted, rejected with their reasons, correction,
    matching share, time).

### Recording a session and replaying it

Step 8 can record a session for offline diagnosis ([design](design/locate-recording.md)). The file
is only a download on the phone, and a recording of the home never goes into git or onto GitHub.
With **Send AR diagnostics** on, every Locate run and every Automatic walk is also sent to the api by
itself, without the camera unless it is chosen ([diagnostics.md](diagnostics.md)).

- **Record this session** (off by default) also asks for `camera-access`, keeps depth on and reads
  it at 5 a second between checks, draws the camera image at 10 frames a second into a WebM video
  (`locate/recorder.ts`), and logs every frame's pose, every depth read with its raw buffer, the
  floor, each attempt and check with its 20 best candidates, resets, taps and prompts, when the
  video starts (`video-start`, to match its clock to the log), and the cube's grabs, carries with
  the hand's target, releases and resets (`cube`). It also logs the wall planes the phone detects
  itself (`plane`, `plane-gone`): each vertical plane's origin, normal and outline in the session's
  frame, when it appears and when it changes, at most twice a second for one plane. A depth read
  that was due while walking but came back empty is logged with its reason (`depth-missing`), and the
  walk report gives the depth frame count, the longest gap and those reasons. It stops at
  5 minutes or 120 MB. After End AR the step offers **Download recording** for the file
  `my-home-locate-<date>-<time>.zip` (a stored ZIP of `recording.json`, `frames.ndjson.gz` and
  `video.webm`, `locate/recording.ts`). A reload before the download loses it. The report says the
  session was recorded, so its frame and check times are not those of a plain session.
- **The settings** of the matcher are one object, `locate/params.ts`, recorded with the session;
  the session and the replay make their decisions through the same functions
  (`locate/pipeline.ts`).
- **Replay** on the agents' machine, from the path the owner gives:
  `pnpm locate:replay ~/my-home-locate/my-home-locate-….zip [--set name=value]… [--map current] [--free]`
  prints each attempt and check, replayed with the overridden settings, beside the outcome on the
  phone (`apps/web/locate-replay.ts`, `locate/replay.ts`). `--map current` matches against
  today's `data/homes/home.json` instead of the recorded map; `--free` decides the windows anew.
  Its tests use synthetic recordings only.
- **The guard:** `pnpm lint` (`tools/android/cli.mjs check-tree`) fails on a tracked file named
  `my-home-locate-*.zip` or a ZIP holding a recording, and `.gitignore` lists the name.

### Diagnosing model mismatches with replay

1. Use **Record this session** during a Locate run. Take another observation from a different
   position or direction. Use **I am here** at a landmark that can be independently checked.
   Download the ZIP and use its local path on the machine doing the replay.
2. Run `pnpm locate:replay ~/my-home-locate/my-home-locate-….zip --diagnose --overlay` and open the printed local
   HTML file. The report shows the best and distinct rival scores, surface assignments, and tracking resets
   alongside each replay window. The plans show the sampled points before and after fitting, the phone's
   pose at the final depth frame, and any recorded landmark taps. Landmark taps use the phone's recorded
   alignment, so compare them with a separate measurement before using them to judge accuracy.
3. Use `--compare-model current` or `--compare-model /tmp/candidate-home.json` to replay the same observations
   against another model with unchanged settings. Use `--compare-setting scoring.full=0.2` to vary one setting
   with the model held fixed. The comparison pairs windows by their time range and reports gained and lost
   accepted outcomes. Recorded-window replay uses the transforms from the phone for each window. It measures
   the effect on individual fixes and checks, without simulating how earlier corrections would change
   the rest of the walk. Use `--free` when testing a different collection interval.
   To test floor-wide recovery on an older recording, add `--map current --recover`. New recordings include
   the room outlines used for recovery.
4. Inspect a repeated offset against an independent measurement before proposing a correction. The report
   identifies the feature by model ID when available, with a scored segment number as a fallback for older
   recordings. Positive offsets lie to the right when looking from the segment start towards its end.
   Coverage is the length of observed 10 cm bins along the segment, and spread is the middle half of the
   signed distances. A repeated offset requires supported measurements in separate windows with accepted
   fits and wall observations from more than one direction. For ambiguous or sparse observations, request
   a measurement or another view of the feature.

Keep the ZIP, reports and plan overlays local. An overlay is written to a private temporary directory and
contains the model and observed plan points. A model PR should use independently checked measurements and
feature IDs, with a compact summary of what changed in replay.

For continuous walking, run `pnpm locate:replay ~/my-home-locate/my-home-locate-….zip --map current --trajectory`.
This reads the current home and its catalogue placements, runs the walking tracker over the recording
in time order with the recorded walk-mode start, and reports the first verified position followed by
sampled positions, and each search's decision with its margin, the correction it made and how that was verified. It includes depth
from both the old attempt windows and the gaps between them. The reported first position is measured in
recording time with immediate search completion. The live worker takes additional time.

Add `--live` to print the pose stream **Share position** would send for the walk: when the first
pose goes out, each pose with its quality and the step from the one before, each time the marker
is taken off the feed, the most poses in one second and the largest step. It runs the phone's own
decisions (`locate/live-pose.ts`, `live-feed/publish.ts`) in the recording's time.

Add `--overlay` to also write a private, local HTML page and print its path: the walked path over the
floor plan, coloured by the room published, with heading arrows, the walk-mode start, each fix, loss and
tracking reset, the stretches without depth with the reasons recorded for them, and a time slider that
shows the pose, the state and the candidates of the last search at that moment. A stretch without a
published position is drawn dashed, placed with the nearest alignment. Keep the page local.

For a live timing and accuracy test, enable **Record this session** before starting Locate indoors.
Use **Mark phone position** while holding the phone's camera still directly above a marked floor
point. Repeat at several points across the walk and note the room and the independently measured
horizontal coordinates for each marker number. Use the same physical datum and axes as the home
model when taking measurements. **I am here** still checks the point you aim at against modeled
geometry.

The replay report includes live time to first position, time from first motion when recorded, frame
intervals, worker compute time, total search round-trip time, correction and room-transition events,
and the estimates at numbered markers. Compare those estimates to the
independently measured coordinates. A marker without a live fix remains in the report. Keep the
recording, report and measurements local.

### Measuring geometry from repeated walks

Record separate walks on the same floor against the same model revision. Walk past the feature from
different positions or directions. Mark independently measured floor points before and after the
views to measure. Each uninterrupted tracking section needs at least two numbered marks at least
1.5 m apart. Three or more well-spaced marks let the tool check whether one alignment fits all
the references. Use the same physical datum and horizontal axes as the home model.

Create a private JSON manifest with a `walks` array. Each entry has a `recording` path and a `marks`
array of objects with the recorded marker number `n` and independently measured `x` and `z` in
metres. Paths are relative to the manifest. Run
`pnpm locate:replay --walk-geometry /tmp/walks.json`.

The report groups depth evidence by model feature and walk. It shows signed offsets, viewing
positions along each feature, coverage, spread, and agreement across walks. It derives a repeated
door width when both jambs have agreeing evidence on the same walks. To measure a room span, add an
optional `spans` array of objects with `label`, `from`, and `to`. Use the opposing wall face keys from
the feature table, in the form `wall:<feature-id>:<face>`.

Set `compareModel` to the path of a candidate home JSON to measure the same observations against
that geometry. Review repeated discrepancies and confirm a proposed edit against a separate walk.
Keep the manifest, ZIPs, and report local.

To prepare a proposal for the viewer, set `baseModel` to the exported home JSON used for the walks
and run `pnpm locate:replay --walk-geometry /tmp/walks.json --proposal > /tmp/layout-proposal.json`.
This needs at least two separately anchored walks. The file is an `ArLayoutImport`
(`@my-home/shared/layout`): [layout operations](userdata.md#layout-operations) with their evidence.

- A wall whose faces were measured repeatedly, and moved together, becomes `moveWall` by the median
  offset along the wall's normal. Faces that moved apart are a thickness question and are left out.
- A doorway whose two jambs were measured on the same walks becomes `setOpening` with the new offset
  and width.
- Changes under 2 cm, exterior walls (surveyed and fixed) and anything the layout checks refuse are left
  out. `leftOut` in the file says why.

Each operation carries `source: 'measured'` and a note with the walks and the spread. `compareModel` stays
a report: it measures the same walks against a candidate home, but proposes nothing. Open **Edit → Edit
layout → Dimensions and AR import → Load AR proposal** to review and explicitly accept or reject it.
Recordings and marker coordinates stay local.

### Layout evidence without marks

The phone is to propose corrections on its own, from the live fix and without marks
([design/ar-layout-proposal.md](design/ar-layout-proposal.md)). The same code runs on recordings:
`pnpm locate:replay --auto-proposal <walk-1.zip> <walk-2.zip>` replays each walk through the walking
tracker against the current model and seed. It keeps the stretches of 8 s or more with a live fix as
passes, and refines each pass against the walls, with the exterior walls carrying the alignment and
furniture left out.

- A pass is usable only when the exterior walls it saw read within ±4 cm, each measured with itself left
  out of the fit.
- A wall line or doorway becomes an operation only when two separate walks agree within 4 cm and the
  change is at least 2 cm and twice the passes' control reading.

The report lists every pass, every feature it measured, the operations, and what was held back and why.

### The phone's wall planes

The layout evidence above reads walls from single depth frames, and on the S23 that is too coarse:
one frame puts a wall 6 to 17 cm thick, and the wall moves by 3 to 17 cm between two frames a
quarter of a second apart. The phone also fits wall planes of its own over many frames, and Locate
sessions are granted them. `pnpm locate:replay --planes ~/my-home-locate/my-home-locate-….zip …` reads them
from recordings as a measurement, before anything is built on them:

- per plane, when it was seen, how often it changed, its size, how far it moved along its normal
  over its updates (position spread), the wall face it lies on and its offset from that face. The
  face is the one turned towards the camera; the offset depends on the live alignment;
- per pair of planes that face each other across one room, the distance between them against the
  model's. That distance is measured in the phone's own frame and needs the alignment only to
  name the walls.

### The cube of a recording

`pnpm locate:replay --cube ~/my-home-locate/my-home-locate-….zip` moves the cube again through the hand targets
the phone recorded, against the walls and pieces of the current model and seed. It lists each carry
with its start, its end, the metres, what it ran into, and how far the replayed cube ends from the
one on the phone: a model or seed changed since the walk shows there.

On the phone, the walking tracker collects the same passes during step 8 "Locate". When the session ends,
**Layout evidence** under the step reads them off the page's thread. It checks that the saved layout is still
the one the walk was matched against, and keeps the walk's numbers in this browser per home, floor and saved
revision (up to 10 walks; **Forget these walks** clears them). It then runs the gate over all kept walks:

- With operations, it puts an `ar` proposal (`ar-<floor>-<revision>`, a new version after each walk) in the
  owner's session and links **Review the layout proposal**.
- Without, it lists each pass of the walk with its controls or the reason it was not used, and what was held
  back.

Only numbers leave the phone; depth stays in the page and is gone with it.

### Objects in AR

Under Locate the measurement page has the option **Detect objects in this session**
([design](design/object-tracking.md), phase 1). It is off until switched on and is remembered on the
phone. With it on, a Locate session runs one object detector on the camera picture, tracks the cats
and dogs it sees on the floor plan, and its report gains the lines "objects in AR". No picture leaves
the phone but one kind: the crop of a tracked cat or dog, while **Share position** is on.

- **The detector** is MediaPipe's EfficientDet-Lite0, its 8-bit file, on the CPU, in a worker of
  the page (`locate/objects/objects-worker.ts`). The comparison on the S23 chose it
  ([design](design/object-tracking.md#8-where-inference-runs)): beside it the session runs as with
  no model, which neither the GPU nor the app's ML Kit allowed.
- **When it loads.** Once the home is drawn as Walk draws it, or 30 s into the session if it is
  not; the report says which. A session without the camera picture never loads it. A detector that
  is not ready after 30 s is given up, and the report says so.
- **The pictures.** The session reads the camera picture back at 320 px on its short side on every
  sixth AR frame, never a frame the hands analyse, and one picture is in flight at a time: a
  picture that comes while the detector is busy is not sent and is counted.
- **In true proportion.** The model takes a square picture, and the library squeezes whatever it
  is given into that square. The phone's picture is 320 × 693, so everything in it came out 2.2
  times flatter, and a cat 2 m away was called a cat in 4 % of the pictures. The worker therefore
  hands the model a square of its own making (`locate/objects/framing.ts`): the middle square of
  two pictures, then the whole picture between two black bands, in turns, so an animal outside
  the middle is still found. Boxes are given back in the picture's own coordinates; a box the
  middle square cut off below gets no floor point. On the owner's two recordings the same model
  finds the cat in 75 % and 53 % of the frames with the middle square, in 65 % and 32 % with the
  whole picture, against 4 % and 18 % squeezed
  ([design](design/object-tracking.md#9-real-time-budgets-on-the-s23)).
- **The files** are fetched by the build at pinned checksums (`apps/web/object-models-plugin.ts`):
  4.6 MB of model and MediaPipe's runtime for a worker, 15 MB. Only this option fetches them.
- **Where an animal is** (`locate/objects/position.ts`). With the picture the session keeps its
  frame's pose, the alignment to the home and a copy of the depth picture, because the answer comes
  about 0.2 s later. The place is read from the depth inside the box: the nearest group of points
  that is not floor. The floor under the box's lower edge is the check, and the place when the frame
  has no depth or its depth lies behind that floor point. A box cut by the picture's lower edge has
  no floor point. An animal whose depth is nearer than its floor point lies on something, and is
  placed by the depth, and so is one whose nearest depth points are 0.3 m or more above the floor. Its height is the
  lowest tenth of those points (`heightM` in the recording's place): the surface it is on. The session snaps it to
  the top of the piece under it (a chair's seat height, else the piece's height) when that top is within 0.2 m,
  with the start level's pieces of the AR view (`objects/surfaces.ts`); else it keeps the measured height. While
  Locate has no checked position nothing is placed, and a walk-mode
  start that depth has not confirmed yet is not one: an animal is never put on the map from a
  position the walking figure itself would not be shared from.
- **The tracker** (`locate/objects/tracks.ts`) works on the floor plan in home coordinates, where
  the phone's own movement is already taken out.
  - A track opens on a detection with a score of 0.5 or more and is shown after three pictures; a
    track not continued for 1.5 s before that is dropped, so one false alarm shows nothing.
  - A weaker detection (the detector's 0.3 and up) continues a track and never opens one.
  - A detection continues a track of its kind within 0.6 m of where the track should be by now, at
    most 2.5 m more for a second of movement. Of all detections and tracks of a picture the closest
    pair is joined first, then the next closest, never by the detector's score: a stronger box of one
    cat never takes the track of the other cat standing still nearer to it. Shown tracks are joined
    before lost ones.
  - A track not seen for 0.7 s keeps its last place, and its marker says `limited`. A track not
    seen for 2.5 s is lost and its marker hidden. It comes back under the same marker
    when an animal is seen within 1.5 m of where it was lost, plus 1 m for every second since, at
    most 6 m. A lost track is forgotten after 10 minutes. When another lost track could have
    taken that animal too, or another new animal is within that reach of the lost track, the return
    is doubtful: the track comes back without its name.
  - Two tracks within 0.8 m of each other are crowded: the detector often draws one box over both
    (two cats wrestling), and a crop of either holds the other. A crowded sighting takes no look.
  - Furniture is detected and counted, not tracked. People are tracked only while the **people** setting
    is on (below).
- **The markers** (`locate/objects/pet-feed.ts`, `slots.ts`). While **Share position** is on, the
  session holds a second lease of the live feed with four entities of the category `pet` and the
  source `camera-track` ([live.md](live.md)). A shown track takes one and keeps it while it is
  lost; when none is free, the animal lost longest gives its up. One write carries every animal
  that moved and hides every one that was lost; a place is sent in centimetres, at the level's
  floor plus the height the animal was seen at, with the detector's score as its confidence. When a track is lost, the lease hides it,
  and the api keeps the marker at its last known place, with its age, until a pet is seen again
  ([live.md](live.md#a-pets-last-known-place)); that holds beyond the lease and the session. It
  is kept in the api's memory, not in the database.
- **People** (`locate/objects/setting.ts`, `tracking.ts`). A second switch under "Detect objects", "Show people as
  anonymous markers", starts off and is kept on the phone. While it and **Share position** are on, a person the
  detector sees is tracked like an animal, on the floor plan, and published under a third lease of four entities of
  the category `person` and the source `camera-track`. Such a marker has a place and a quality, never an `actorId`,
  and goes when the track is lost, like any person's marker ([live.md](live.md)).
  - No crop of a person is cut, no look, vector or likeness is made, and no name is given: `people.test.ts` fails
    when any of these runs for a person.
  - A person's place is not written into the recording, and people are left out of the animals' counts. The
    report says how many were shown.
- **The crops** (`locate/objects/looks.ts`, `crops.ts`). While **Share position** is on, the page asks the
  [masks service](masks.md), through the api, for the mask and the appearance vector of an animal on the map.
  - About once a second, one at a time: the next crop waits for the answer. Two animals take turns.
  - The worker cuts the crop out of the picture the detector just looked at (the box and 15 % around it, at least
    32 px on its shorter side) and encodes it as a JPEG. Nothing is read from the camera for it.
  - **Never with a person in it.** A crop is not cut when it touches a box the detector called a person in this
    picture or in those of the last second, and it never reaches beyond the part of the picture the detector looked
    at. The rule is as good as the detector: a hand, or a person it does not see, can be in an animal's crop.
  - **Never with another animal in it.** A crop is not cut when it touches the box of another animal of this picture:
    the look would be of two cats.
  - The vector, the share of the crop the mask covers and the confidence are kept with the track, the last 20, and
    are gone with it. The mask and the crop are not kept.
  - Without the service (it is off, busy, slow, or the phone is offline) the markers move as before. After a failure
    the page waits 5 s, then twice as long each time up to a minute; it gives up on an answer after 8 s.
- **Which cat it is** (`locate/objects/identity.ts`, `known-cats.ts`, `enrolment.ts`). The phone learns the home's
  cats, the `actors` of the home model, and compares on its own.
  - **Learning a cat.** While exactly one animal is on the map and the service has answered at least five looks of it
    since it came into view, a button per cat appears in the session: "This is Chili". A tap keeps those looks for
    that cat; another tap, with five newer looks, adds them. At most 20 vectors are kept per cat, the most different
    ones, so looks from several sides are worth more than many of one.
  - **Another cat.** "This is another cat" keeps looks of a cat the home model does not have, only to compare with: it
    never gets a name. It matters. On the owner's recordings, cut as the page cuts them and answered by the
    service's own models, a cat learned in one recording is 0.46 to 0.59 alike (medians) to what another shows. Two
    different cats in one public photo are 0.63 alike. So likeness alone does not tell two cats of one room apart;
    which of two it is nearer to does.
  - **What is kept** is in the page's storage on the phone (`my-home.known-cats`): the home, the cat's id and name,
    and the vectors. No picture, no crop, no mask. The options of § 8 of the measurement page list the cats the
    phone knows, each with a button to forget it. Vectors of another model than the service's are never compared,
    and go when the cat is learned again.
  - **Recognising.** After every look, the latest looks are compared with every known cat: a look's likeness to a cat
    is the mean of its three nearest vectors. Of two or more known cats, the animal is the nearest cat when its newest
    look is at least 0.08 more alike to it than to any other, or when its three latest looks are each more alike to
    it. Otherwise, as with a single known cat, it is the nearest cat over its last five looks when it has three or
    more and the second cat is at least 0.08 less alike. The likeness must be 0.5 or more; otherwise it stays "a
    cat". A name that was given is kept down to 0.42, so it does not flicker, and goes or changes with every look
    that says so. On the owner's two-cat clips, a single look 0.08 nearer one cat named 86 of 128
    looks and none wrong; the two cats are often close together, so looks come slowly and waiting for three left
    them unnamed most of the time.
  - Of two animals on the map that both look like one cat, only the more alike has the name.
  - An animal that was lost and comes back keeps its name, unless its return was doubtful (above); its looks start
    again, so it is checked anew from its next look.
  - The name goes out with the marker as `actorId` ([live.md](live.md#a-known-cat)). The vectors never leave the phone.
  - **People** never have a look or a name.
- **The report**, numbers only: how the detector became ready and for how long it ran; whether the
  session got the camera picture, its size and the readback's time; the detector's own time, its
  answers a second, the time from reading the picture to the answer, the first answer and the
  pictures not sent; the objects per picture by category, never a class's name; the session's frame
  time while the detector loaded and while it ran, the share of frames over 50 ms, and the thermal
  status as it changed (asked from the app every 30 s); the animals shown, lost and come back, the
  sightings too close to another animal for a look and the doubtful returns; how
  their boxes were placed; the writes of their markers; and of the crops how many were sent, answered and held
  back (with a person, with another animal, too small), their size, the time to the answer, the failures, and how alike the vectors are within one sighting and between
  two; and for every cat the phone knows how many looks it keeps, how alike this session's looks were to it, and after how
  many of them the animal had a name.
- **Failures** are listed with their message, and the session goes on. Locate itself does not
  depend on any of it.
- **With a recording**, each detector answer is a line `objects` (class, score, box, its age when
  it arrived and, for an animal, its place; no pixels). `pnpm locate:replay --objects <recording>`
  runs the tracker over those lines and prints the tracks: when each was seen, shown, lost and
  back, and how far it went.

### Doors in AR

Every Locate session reads how far the doors of the start's level are open, from the depth the phone already
has; no picture is looked at and nothing but the angle leaves the phone ([live.md](live.md#live-doors)).

- **When.** Every fourth AR frame, while Locate has a checked position, for each hinged door whose hinge is
  within 4.5 m. The depth is sampled on a 64 × 36 grid and each sample becomes a ray from the camera into the
  home's plan (`locate/doors/rays.ts`).
- **The fit** (`locate/doors/fit.ts`) works in the door's own frame (`doorSwing`): along the wall from the hinge,
  and across it toward the swing side; its wall's thickness is part of the swing. It looks only at samples
  0.35 m to 1.9 m above the floor and needs 25 rays aimed through the doorway.
  - **Closed** when the doorway is held: the samples in a slab over the doorway (15 % to 85 % of its width, the
    wall's thickness plus 25 cm on each side, since a located position can be off by a hand's width) cover at
    least three of its eight strips, at least half of those seen; at most 65 % of the rays aimed through it
    pass (glass lets some through), and their slope along the wall is within 20° of the wall's (depth tilts a
    flat leaf by up to about 17°). Strips the eye aims at but cannot see, because something stands in front,
    lower the confidence.
  - **Open** by the leaf itself: the line through the samples near the hinge (within 30 cm of it, between 20° and
    95°, at least half the door's width long and reaching past the wall's face) with the most samples on it, its
    angle the door's. The strips of the doorway that this leaf leaves free must not be held, which rejects the
    reveal of a deep wall. An open leaf wins over a closed reading only when part of it stands in front of the
    slab, so a person or a cat in the doorway does not close a door that is open.
- **What is sent** (`locate/doors/watch.ts`, `send.ts`). The confident fits (0.6 or more) of the last 0.6 s; when
  more than half of them lie within 10° of their median, the median is the observation. The phone sends it when
  it differs by more than 5° from the last one sent, or after 2 s while the door stays in view, so a turning door
  is followed while it turns. One request is in flight; the newest angle of each door waits for it.
- **In the AR view** the phone draws each door it sent at that angle, in place of the model's door
  (`ArDoors` in `locate/ar-scene.tsx`, with the leaf of the viewers' live doors, turning to each new angle).
  Other viewers get it through the live feed.
- **The report** has a line for the doors: how many on the level, the checks and their time (median and p95,
  the cost on the frame that runs it), and how many were sent; and for each door its last fit.
- **With a recording.** `pnpm locate:replay --doors <recording>` runs the same fit over the recording's depth
  frames, those taken while Locate was located, against the doors of the current model and seed, and prints
  for each door the angles the phone would have sent. The test of the replay is a synthetic recording of a
  door opening to 90° and closing again; `locate/doors/s23.test.ts` replays the rays near four doors of a real
  walk (`s23-doors.bin.gz`: per check the door, the eye and the ends of the rays that can matter to its fit, in
  the door's frame, at 2 cm; no picture and no depth frame), three of them closed and one wide open.

## The build

The machine the agents work on has no Android SDK: every Android build runs in CI. The workflow runs
for a pull request or a push to `main` that touches the paths above, and for a release tag.

| Job                  | Runs for                 | What it does                                                                                                                                                         |
| -------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan`               | every run                | reads the tag, or plans both apps without a release; stops a tag whose commit is not on `main`; fails on a keystore or signing property file in the tree             |
| `build`              | every run                | ktlint, Android lint, the unit tests, the unsigned release APKs, `check-apk`, and a rehearsal of the signing script with a key made in the job                       |
| `distribution-check` | pull requests and `main` | builds each environment's distribution image and asks it what the edge will: the statements as JSON, 404 for the rest                                                |
| `sign`               | a release tag            | in the tagged app's GitHub environment: signs the unsigned APK, checks the certificate against `apps.json`, uploads the APK and `release.json` as the run's artifact |
| `distribution`       | a release tag            | publishes the image and the chart, attests both and signs the chart                                                                                                  |

The rehearsal signs with a throwaway key in the same PKCS#12 form as the real ones and checks that
the result does **not** pass as an environment's key.

### Dependencies

Gradle verifies every plugin and library against `apps/android/gradle/verification-metadata.xml`
(SHA-256), and the wrapper's distribution against the checksum in its properties. When a version
changes, the build fails on the new artifacts; the job then writes the metadata of what it resolved
and uploads it as the artifact `verification-metadata`. Read its diff, commit it, push; on a pull request of Renovate's group Android (Gradle) too
([dependencies.md](dependencies.md)). Gradle's write mode
can miss a parent BOM that a library's metadata names; the next build then names that one file, and its
entry is added by hand with the SHA-256 of the file from the repository it comes from.

ktlint, the Android build-tools used for signing and cosign are downloaded by the scripts of
`tools/android`, each at one version with its SHA-256 in the script. Every action the workflow uses
is pinned by its full commit SHA.

## A release

A release is a tag on a commit of `main`, and nothing else starts one:

```sh
git tag android-staging-v0.1.0 <commit on main> && git push origin android-staging-v0.1.0
```

- The version name is the tag's; the version code is the workflow's run number, so it grows with
  every release of either app.
- A staging tag is pushed after a merge that needs a new APK. A production tag is pushed only when
  the owner has authorized that release.
- The signed APK and its `release.json` are the artifact `my-home-<environment>-<version>` of the
  run, and they go into the distribution image, which Tools reads (next section).
- A rollback is a roll-forward: the older source, released again under a new tag, gets a higher
  version code. Android installs nothing over a newer version, and uninstalling deletes the
  drafts on the phone.

## The download in Tools

The distribution image of a release holds the new APK and the two releases before it:

| Path                                                     | Answer                                                                                                                                  |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `/downloads/android/release.json`                        | the current release: environment, package, version, APK file, size and SHA-256, certificate, commit; never kept by a cache (`no-store`) |
| `/downloads/android/latest.apk`                          | 302 to the current file, on the same origin; never kept by a cache (`no-store`); for a link outside the page                            |
| `/downloads/android/my-home-<environment>-<version>.apk` | the APK: `application/vnd.android.package-archive`, an attachment, immutable, fetched in ranges                                         |
| anything else                                            | 404, never a page of the app                                                                                                            |

- **The set.** The release job takes the APKs of the image tagged `<environment>-current`, adds the
  new one and keeps three (`release-set` in `tools/android/cli.mjs`). It refuses a version code
  that is not above every published one, another environment's or another key's release, and a
  file whose SHA-256 is not the one its release names; then it checks every APK's signing
  certificate again. The two older APKs are for a phone without the app; Android refuses to
  install them over a newer version.
- **Tools** (`apps/web/src/android-app/AndroidApp.tsx`, a lazy chunk the panel loads while it reads, since it shows
  nothing before the answer) reads `release.json` and shows the
  environment's app, its version and size with a Sakuga link to the exact file that release names
  (`androidApkPath`), which the browser follows itself (`navigation="document"`), so Chrome
  downloads the file and Android asks to install it. The link is never `latest.apk`: what Tools
  shows and what it delivers come from one answer, and an address that means another file after
  each release is one a browser or its download list can remember wrongly. Inside the app it shows the installed version, and offers the download only when
  the release is newer. When the metadata cannot be read it says so and offers to read again; it
  never shows a version it did not read.
- **Where no distribution service answers** (develop's preview, a local run, an
  environment whose edge does not route the path yet), the website's own nginx answers
  `release.json` with `{"status":"unavailable"}` and every other download path with 404, and
  Tools shows nothing.
- The APK holds native libraries for `arm64-v8a` only, the reference phone's kind.

### The keys

Each app has its own key, in a PKCS#12 keystore with its own password, alias `release`. They are the
secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` of the app's GitHub environment
(`staging`, `production`), and a copy of each is kept outside the repository. A key never goes into
git, a pull request, an issue or a log; `pnpm lint` fails on a keystore in the tree. A lost key ends
in-place updates of its app: the installed app can then only be replaced, with its data.

These environments also run the website's `deploy` job and have no reviewer or branch rule. A
workflow run that names an environment gets its secrets, and a pull request from a branch of this
repository runs that branch's workflow files, so the keys are as protected as the right to push to
this repository, which the owner and the bot account have; a fork's pull request and Dependabot
get no secret. The owner accepted this. A key lets its holder sign an update that a phone with the
app would accept if its user installed it; it holds no credential of the site, since the APK has
none.

Hardening the owner can add at any time, which nothing waits for:

- a tag ruleset under which only the owner creates, moves or deletes an `android-production-v*`
  tag, which makes the tag itself the authorization;
- deployment branch and tag rules on both environments (`main`, the `v*` tags and the Android
  release tags), so a pull request's branch can no longer name them;
- a `main` ruleset with code-owner review for `.github/workflows/**`, `apps/android/**`, the
  statement source, the accepted context keys and the distribution image's sources.

## What the infrastructure provides

The distribution service is deployed from the infrastructure repository, per environment:

| What           | Value                                                                                                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chart          | `oci://ghcr.io/nntin/charts/my-home-android-distribution`, versions `0.1.0-android-staging.<run>` and `0.1.0-android-production.<run>`                                                                                  |
| Image          | `ghcr.io/nntin/my-home-android-distribution`, pinned by digest in the chart                                                                                                                                             |
| Values         | none to set: the release stamps `environment` and `image.digest`; `imagePullSecrets` as for the website                                                                                                                 |
| Service        | `<release name>`, port 8080                                                                                                                                                                                             |
| Public route   | exactly `/.well-known/assetlinks.json` on the environment's host, without sign-in and without a redirect                                                                                                                |
| Download route | `/downloads/android/` on the environment's host to the same service, behind the sign-in. Only once the deployed image holds APKs: an image from before answers 404 for `release.json`, which a browser logs as an error |

Staging follows the newest `0.1.0-android-staging.*` chart and verifies its cosign signature:
issuer `https://token.actions.githubusercontent.com`, subject
`https://github.com/NNTin/my-home/.github/workflows/android.yml@refs/tags/android-staging-v…`. A
chart pushed by anything else is not deployed. If such a chart has a higher version and the source
picks the newest version before it verifies, staging stops following until that version is deleted
from the registry. Production is pinned to one chart digest by the
owner, who first verifies its attestation:

```sh
gh attestation verify oci://ghcr.io/nntin/charts/my-home-android-distribution@<digest> \
  --repo NNTin/my-home --signer-workflow NNTin/my-home/.github/workflows/android.yml
```

Chrome shows the app without its address bar only once the environment's host serves the
statements. Until then the app works as a Chrome custom tab.
