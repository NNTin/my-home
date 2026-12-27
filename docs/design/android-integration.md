# Android integration: what is still a plan

[../android.md](../android.md) says what the two apps do now and why they are built so. This
document holds only what is not built yet, as the owner decided it. The reference phone is a
Samsung Galaxy S23 with Android 15.

| Part                                                                   | Section                                                             |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| The viewer binds the app; the outbox reviews, uploads and recovers     | [The viewer and the app](#the-viewer-and-the-app)                   |
| Orientation preference and the screen in AR                            | [Orientation and the screen](#orientation-and-the-screen)           |
| Tap to focus and exposure; selecting an outline                        | [Focus, exposure and outlines](#focus-exposure-and-outlines)        |
| Suggestions in the review sheet, accepted as tags and subjects         | [Suggestions in the review](#suggestions-in-the-review)             |
| The app's AR view: walking the home, placing furniture, AR Save        | [The AR view](#the-ar-view)                                         |
| Photos taken in AR, with their review                                  | [AR photography](#ar-photography)                                   |
| Hands in the AR view, with their options                               | [Hands in the AR view](#hands-in-the-ar-view)                       |
| Export, Android sharing, the Photo Picker, haptics and the heat budget | [Files, sharing, haptics and heat](#files-sharing-haptics-and-heat) |
| Back, Home, rotation and process death across all of it                | [Return paths](#return-paths)                                       |
| What a release of these parts must show                                | [Gates](#gates)                                                     |

Walk's Automatic already takes a photo from the session's camera picture
([../walking.md](../walking.md#the-hud-in-automatic)); locating itself is built
([../android.md](../android.md#locate-the-measurement)).

## Decisions that stand

- The first AR release has furniture at real scale and walking through the home in AR, outside
  the whole house and inside the souterrain apartment. AR starts from walk mode and locates the
  user by itself; there is no fallback without depth, no manual alignment and no markers.
- Furniture placed in AR reaches the placements only through an explicit Save.
- A vision result reaches the server only as a tag or a subject the user accepted on a photo
  they save. Face, pose and body APIs are allowed in the app; recognising who someone is is not.
- In AR, the hand moves furniture: a pinch grabs an item at a distance.
- The browser viewer keeps working without the app, and offers no native camera, vision or hands.
- The HUD stays Sakuga ([its instructions](../../packages/sakuga-vfx/AGENTS.md)); permission
  dialogs, the Photo Picker, the Sharesheet and the document picker stay system UI. Reduced motion
  and the Effects setting apply to every web surface.
- New web code finds what the installed APK can do in `app.info` and offers an APK update for a
  missing feature. It never reloads during a capture, AR or an unsaved edit.

## The viewer and the app

Only the measurement page binds the app today. The viewer will bind it too and own the drafts'
review in a new folder `apps/web/src/outbox` at layer 8 of `tools/eslint/layers.mjs`, beside the
lazy AR view (`ar`, layer 14, with its entry and budget in `apps/web/bundle-budget.json`).

### Binding in the viewer

- The viewer runs `session.challenge`, the context fetch (`redirect: 'manual'`) and `session.bind`
  once the channel is up, and again before a recovery, before a new capture or edit, before each
  upload batch and before an export or a share.
- While a capture, the review or AR is visible it refreshes every two minutes (`scope.every`) and
  on foregrounding, and stops when the flow is hidden or ends.
- The camera, once open, writes only its own operation's draft until it closes; it gains no access
  to other drafts when the viewer's binding expires.
- A changed home revision stops pose-dependent actions; a capture stays tied to the home it was
  taken in, even when the user has since chosen another.
- An explicit sign-out calls `session.clear`, deletes the page's browser-storage records of that
  principal, closes the channel, releases the camera and uses the environment's Authentik sign-out.
  Pending photos stay locked; another account sees only its own.

**A lost app.** The viewer asks `app.info` with `scope.every` while bound. A failed or missed answer
publishes `data-app-native=lost` (the state exists): the page keeps everything in memory, says that
the phone's features are disconnected and offers **Reconnect**, a user-activated link to the
launcher with the safe return route. Before the link is enabled the page writes the viewer's
checkpoint and an AR edit draft (in home coordinates) to browser storage, keyed by environment and
the principal of its last verified context. After the relaunch, only a fresh binding of the same
principal moves them into the ledger, and the page deletes them; another principal never reads
them, and a sign-out deletes them. An AR frame not yet committed stays in memory with a browser
export offered; Reconnect warns that it ends AR and drops that frame unless it was exported.

### The outbox

The review sheet (`apps/web/src/capture/CaptureSheet.tsx`) shows the app's drafts: review,
recovery, retry, export and explicit discard. It publishes `data-app-capture`, the ledger state of
the draft on screen, for its tests.

1. **Before the camera** the viewer keeps its checkpoint in an operation (figure pose, camera mode,
   level, photo request, subjects, note, tags, selection, panel, return route), stops the in-page
   camera and suspends the 3D view; only then is the camera link enabled.
2. **After the camera** it opens the review only for a `ready` draft. "Saved on this phone" shows
   after the durable commit; upload is a separate, explicit action.
3. **Upload.** The page reads the draft's file, runs the approved preparation rules (bounded size,
   upright pixels, no metadata), writes the prepared JPEG back to the app and freezes it
   (`captures.freezeUpload`). The upload is a write of the save path (`attempt` of
   `apps/web/src/save`) with `fetch` and `redirect: 'manual'`, not the XHR of the browser's upload,
   which would follow the redirect to the sign-in host; the review shows the frozen size and an
   indeterminate state.
4. **Reconciling.** After an uncertain answer the page asks the receipt before anything else; only
   `none`, read right after a context that still advertises the receipt, makes a retry safe. A
   matching receipt is acknowledged (`captures.acknowledge`); a timeout, a redirect or a page
   never is. `signed-out` moves the draft to `auth-required`, and a fresh binding of the same
   principal resumes it; only `offline` is retried.
5. **On reconnect** the page reconciles from the ledger, never from a remembered promise. That
   needs lists the app does not answer yet: `operations.list`, `operations.get` and
   `captures.list`.

An API rolled back without the receipt route holds the drafts and retries nothing until a context
advertises it again.

### Preferences on the phone

`DevicePreferences` holds Objects and Names today. It gains the orientation, haptics and export
preferences, with `preferences.get` and `preferences.set`. Tools → Android app shows them, with an
entry to the drafts on the phone and the warning that uninstalling deletes them.

## Orientation and the screen

Tools offers **System** (the default), **Portrait** and **Landscape**, per installed app. The
launcher hands it to Chrome at launch with the Trusted Web Activity's screen orientation; a change
while the viewer runs goes through the Screen Orientation API where permitted, and otherwise takes
effect at the next launch. The camera applies it to its own activity. A refused lock is reported as
such.

| Preference | Chrome                                 | The camera                                    |
| ---------- | -------------------------------------- | --------------------------------------------- |
| System     | `screen.orientation.unlock()`          | the system's rotation policy                  |
| Portrait   | `screen.orientation.lock('portrait')`  | sensor portrait, reverse portrait where it is |
| Landscape  | `screen.orientation.lock('landscape')` | sensor landscape, either way round            |

In AR, WebXR updates the view and projection of each frame; the Sakuga overlay reflows on
rotation, and a resize keeps the alignment and the drafts while the session lives. A session the
browser ends on rotation keeps the drafts and locates again from walk mode.

A web screen wake lock is held only while AR or a capture is active in Chrome, released when hidden
or ended, and taken again on a visible session. The camera's keep-screen-on is built.

## Focus, exposure and outlines

- `camera.focusAt` and `camera.exposure` join the surface's methods (a new APK): tapping the
  preview focuses and meters there, through the preview's coordinate conversion that the outlines
  already use the other way, and an exposure control shows where the camera supports one.
- Tapping an outline focuses on its centre and selects it as what the photo is of. At the shutter
  the selected box is stored with the draft, in the still's pixels (`selected` on its object).
- The camera's position stays as set by hand; sensors may record the orientation at capture, with
  their source, and the review corrects the pose with the existing controls.

## Suggestions in the review

Once a draft is `ready`, the page asks for its analysis (`vision.analyze`, built); "Saved on this
phone" never waits for it. The review sheet shows **Suggestions**, under the same four category
toggles as Tools:

- tags, from the allowed labels (built: categories, threshold, at most five);
- a catalogue type, where a label names one;
- subjects: the placements of that type on the photo's level. For an AR photo, whose pose is
  matched, they are ranked by the ray through the object's box in home coordinates; for a native
  still, whose position is set by hand, the list is unranked;
- in AR, a suggested catalogue type offers to place that type. The catalogue's sizes stay
  authoritative: a box sets no size, scale or position.

A suggestion applies only by the user's tap, and nothing is preselected. An accepted tag is an
ordinary entry of the photo's `tags`, an accepted subject one of its `subjects`: the upload's `meta`
has no analysis, box or confidence. Dismissed suggestions are draft metadata (`captures.update`)
and stay on the phone. Vision never places, moves or saves anything, never fills a photo request,
and never changes the house, the seed or the catalogue. The mapping and the ranking are a module
of `outbox`.

Web tests: the ranking with synthetic poses and boxes, accept and dismiss down to the exact frozen
`meta`, and no vision entry with an APK that lacks it.

## The AR view

An AR action in Tools and on a catalogue piece's page, offered with a secure context,
`immersive-ar` support, the bound app and supported content; the user's press starts it and asks
for its permissions.

- **Features.** Required: `local-floor`, `hit-test`, `dom-overlay` and `depth-sensing` with
  CPU-optimised use, as Locate asks for it. Optional: `camera-access` (hands and photos),
  `anchors` and light estimation. A session without CPU-optimised depth ends, and AR says it is
  unavailable on this phone; without camera access, walking and placing by hit test still work and
  hands and photos say they are off.
- **Drawing.** One lazy XR view with the scene's own geometry and finishes, the fast tier and the
  phone's texture budgets, in one WebGL context. The renderer's XR loop owns the frames while
  immersive; orbit and walk input and on-demand frames are suspended until it ends; no beautiful
  pass runs. Depth serves locating only, so real objects do not hide model furniture. Light
  estimation changes the look only.
- **The look.** The model replaces the camera picture, drawn as walk mode draws it, from the
  phone's pose; the camera picture shows only until a position exists. The model is opaque and its
  furniture approximate, so the user keeps the way clear.
- **Controls** in a Sakuga DOM overlay: mode, look, hands, locating status, shutter, Save,
  Discard and Exit. A tap on a control does not also place behind it. The HUD's one effects
  canvas moves into the overlay's root and back on exit; no second effects loop runs.
- **What stops pose-dependent actions:** `visibilitychange`, the session's end, a reference-space
  reset, a missing pose and `emulatedPosition`. The only confidence shown is a check's share of
  matching points, as a number.

`data-app-xr` publishes `checking`, `scanning`, `aligning`, `aligned` or `paused`:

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

**Walk the home.** The souterrain's rooms, openings and furniture inside; the building, terrain,
outdoor areas, fences and outbuildings outside. The view edits no wall, opening or finish.

**Place furniture.** Select a catalogue type or a placement and move it at scale 1, with the hand
or by hit tests on the floor: translation and rotation with a floor contact mark, no scaling.
Floor-mounted pieces first; other mountings say why they cannot. The editor's defaults and
validation apply. Without a fix nothing can be placed.

**AR Save.** The item is turned into home coordinates and reduced to the placement's fields (`x`,
`z`, `rotationY`, the located level, floor mounting; a hit test's tilt is dropped), validated, and
written by `attempt` of the save path with the placement's version. The view shows the saved item
only after a validated answer; a conflict keeps the draft and offers the server's placement. AR
Save never enters the 2D editor's `PlacementSync`.

- Before Save the page refreshes the home revision and the version; a changed model invalidates
  the fix.
- Each Save keeps a command UUID and its frozen request in the app before sending
  (`edits.put`, `edits.list`, `edits.get`, `edits.acknowledge`, `edits.discard`), and sends it as
  the `Idempotency-Key` (built on the api). After a lost answer it asks
  `/api/android/placement-commands/:id` before a retry; a receipt that proves the write is
  reconciled with the current placement, and an edit the seed or another editor changed since is
  shown, not replayed.
- Exiting with a draft offers Save, Keep draft or Discard; a kept draft is restored after a new
  fix. Drafts are kept in home coordinates; a new session never restores XR anchors or alignment.

## AR photography

The shutter uses the camera image of the same XR frame as its pose: no CameraX, no `getUserMedia`,
no second session.

1. It needs a valid pose, a confirmed alignment and one camera view; one shutter at a time. The
   home revision, alignment, pose, projection, viewport and image size are taken in the same frame
   callback.
2. The image is drawn from `XRWebGLBinding` into a render target the page owns while the frame is
   valid; the browser's texture is never kept.
3. The stored photo is the **clean camera picture**, without furniture or HUD. A composite of
   camera and model is only an explicit "Share AR image", never evidence of the home.
4. Upright pixels and the crop; the field of view from the matched projection and the final image.
   An asymmetric projection keeps its intrinsics in the provenance (`poseProjectionMode`
   `capture`, built in [photos.md](../photos.md#roll-projection-and-provenance)).
5. The image goes to the app with its frozen pose and provenance (`webxr-camera`, the `xr`
   evidence) and waits for the durable commit; the session and alignment stay alive.
6. The review shows in the overlay; closing it returns to the same AR view.

A missing image or pose makes no photo. A failed commit keeps the image in memory and offers a
retry or a browser export. An explicit composite export ends AR before the Sharesheet or the
document picker opens, after the photo and any edit draft are stored; back in the viewer, AR
starts again from walk mode.

## Hands in the AR view

Hands join the AR view once it is located, on by default and drawn as a hand in the model; a grab
moves a placement as a draft, and Save writes it. Locating keeps correcting while an item is held:
the correction is blended in and the item follows the hand. Body landmarks stay in memory for one
frame. The options are the user's, per device and environment, in the page's local storage:

| Option   | Choices                         | Default            | Why the default                                                          |
| -------- | ------------------------------- | ------------------ | ------------------------------------------------------------------------ |
| Delegate | GPU, CPU                        | GPU                | smoother than CPU on the S23                                             |
| Cadence  | every frame, every second frame | every second frame | grabs as well as every frame with GPU on the S23, and halves the work    |
| Depth    | on, off                         | off                | the skeleton was shakier with it, and it does not reliably read the hand |
| Hands    | on, off                         | on                 | the owner's choice: hands are part of AR                                 |

Choosing CPU sets the cadence to every frame. Locating takes depth for its checks whatever this
option says. The build fixes the measured causes of the failed drop gate:

1. **Steadier drops:** a One Euro filter on the pinch point, and the drop where the item was just
   before the fingers began to open.
2. **The drop shown:** the held item's footprint on the floor.
3. **A cheaper readback:** the camera image read into a pixel buffer and analysed one frame later,
   instead of waiting about 7 ms for `readPixels`.

The measurement page keeps every session's result rather than only the last.

## Files, sharing, haptics and heat

- **Export** (`files.export`, `files.share`): the document picker for Save a copy, and a temporary
  read-only `FileProvider` grant for the Sharesheet, of a dedicated export copy, never the pending
  directory. Expired copies are cleaned without touching unsent originals. An exported file carries
  no taken time or location.
- **The Photo Picker** imports chosen photos without a storage permission, into the same drafts,
  with a pose set by hand (`android-gallery`). Incoming shares from other apps are not planned.
- **Haptics** (`haptics.perform`): selection on a completed snap, a light impact on a kept capture,
  success after a confirmed save, error on a visible failure; never continuous; the system's
  setting and the app's preference apply; unsupported is silent.
- **Heat.** The web quality governor steps AR's cost down while `device.thermal` reads `severe`,
  and restores it when AR ends. No frame rate or battery figure is claimed.

## Return paths

| From / event                                 | Behaviour                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------ |
| Viewer to the camera                         | Keep the checkpoint; release the browser's camera; launch from the user's tap  |
| The camera to the viewer                     | Release CameraX; recover by operation id; review only a ready draft            |
| Viewer to AR                                 | Keep the navigation state; suspend the ordinary controls; start from a press   |
| AR shutter and review                        | Stay in XR with the same fix                                                   |
| AR to sign-in, share or the camera           | Keep photo and edit drafts; end XR; start again from walk mode on return       |
| Rotation in the same XR session              | Reflow the controls and update the projection; keep the alignment              |
| Process death, browser reload or session end | Restore logical drafts only; never XR tracking                                 |
| A home or model change                       | Keep the drafts, stop pose-dependent actions, locate again in the new revision |

Back in the camera closes its top panel first, then returns to the viewer with a ready capture
kept. In Chrome, Back closes the top surface first, leaves XR on an explicit exit, then leaves the
viewer; the launcher cannot intercept every Back. If the caller was reclaimed, the camera offers
"Return to viewer" through the launcher with the safe route and the operation id; neither returning
nor reconnecting repeats the shutter, and no dismissed screen reopens by itself.

## Gates

Checks go into CI; device evidence is the measurement page's Markdown and model renders only, never
a camera frame, a photo or a screen recording of the home.

| Gate                | Evidence                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Binding and sign-in | expired sign-in keeps drafts; an account switch hides them, also the browser-storage records written on a lost app     |
| Durable capture     | the app killed at each file and ledger step, low storage, reboot and upgrade: a complete draft recovers once           |
| AR features         | both experiences on the S23; a missing required feature fails clearly; optional ones are reported as granted or not    |
| AR photo            | the saved image has real camera pixels, the matched pose, projection and roll; shutter and review keep the alignment   |
| Furniture Save      | model coordinates and rotation, mounting validation, explicit action, the draft kept on conflict and on a new revision |
| Upload              | a lost answer after the commit makes one photo and one fulfilment; a rolled-back api holds the drafts                  |
| Return paths        | camera, permissions, picker, share, sign-in, rotation, Back, Home, task switch and process death                       |
| Power and access    | the idle viewer stays idle; camera and wake lock released; haptics preference, reduced motion, 44 px targets           |

The S23 record covers portrait and both landscapes, a capture while rotating, a short tracking loss,
a full session restart and a walk between two rooms with check points before and after, with the
Chrome version.
