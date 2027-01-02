# Published states: what a smoke or a test waits for

A smoke asks the app whether it is ready; it never guesses with a fixed time. The app publishes its states as
attributes of the root element (`<html data-app-…>`), in every build, and the scripts wait on them with the
helpers of `.claude/skills/my-home-environments/scripts/waits.mjs`.

## The states

`apps/web/src/published/states.ts` is the one module that writes them (layer 0: it imports nothing). A state
that is not known has no attribute.

| Attribute             | Values                                                                                                                                                                                                                                                                                                                                                               | Written by                                                                                                                                                              |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data-app-boot`       | `loading`, `ending`, `gone`                                                                                                                                                                                                                                                                                                                                          | the loading screen (`loading/loading.ts`): `ending` from a full bar, `gone` when `#boot` is removed                                                                     |
| `data-app-view`       | `moving`, `settled`                                                                                                                                                                                                                                                                                                                                                  | the frame governor through `scene/frameMarks.ts`, with the canvas's `data-frame`; on a piece page the inspector (`piece-page/rest.ts`)                                  |
| `data-app-tier`       | `fast`, `beautiful`                                                                                                                                                                                                                                                                                                                                                  | the same: the tier on screen                                                                                                                                            |
| `data-app-held`       | what holds the view `moving`, separated by spaces: the sources (`orbit`, `textures`, …), `owed`, `refine`, `frame` (one on its way at the settle), `gpu` (the settle waits for it), `settling`, `ahead` (a frame still to come over a settled governor), `compile`, and `cut=N` when frames cut N waits for the GPU short since the last settle; absent when settled | the same, through `scene/frameMarks.ts`                                                                                                                                 |
| `data-app-save`       | `saved`, `pending`, `saving`, `offline`, `signed-out`, `rejected`, `conflict`                                                                                                                                                                                                                                                                                        | the placement sync (`placements/sync.ts`)                                                                                                                               |
| `data-app-session`    | `signed-in`, `signed-out`                                                                                                                                                                                                                                                                                                                                            | the api client (`api/session.ts`), from the first answer: `signed-out` once a request was redirected to the sign-on                                                     |
| `data-app-figure`     | `moving`, `still`                                                                                                                                                                                                                                                                                                                                                    | the walk (`walk/useWalk.ts`), while walk mode is on                                                                                                                     |
| `data-app-live`       | `moving`, `still`                                                                                                                                                                                                                                                                                                                                                    | the live layer (`live/live-layer.tsx`), while a remote entity is shown: `moving` while a marker glides to a new pose                                                    |
| `data-app-feed`       | `open`, `connecting`, `closed`                                                                                                                                                                                                                                                                                                                                       | the live stream (`live/follow.ts`): `connecting` until it opens and while the browser reconnects, `closed` after the browser gave up on it                              |
| `data-app-share`      | `starting`, `sharing`, `unavailable`                                                                                                                                                                                                                                                                                                                                 | Walk's own sharing (`live-feed/publish.ts`), while it shares: `starting` until its lease is answered, `unavailable` while it cannot lease or write                      |
| `data-app-map`        | `open`, `closed`                                                                                                                                                                                                                                                                                                                                                     | the map (`walk/Minimap.tsx`), while one is shown                                                                                                                        |
| `data-app-sheet`      | `collapsed`, `half`, `full`, `moving`                                                                                                                                                                                                                                                                                                                                | the phone's sheet (`overlay/Sheet.tsx`)                                                                                                                                 |
| `data-app-phone`      | `none`, `tools`, `map`, `clock`, `level`, `connect`, `furniture-add`, `furniture-inspector`                                                                                                                                                                                                                                                                          | which of the phone's surfaces is open (`overlay/phoneSheet.ts`), while the viewer is shown; the smokes' trace keeps its changes                                         |
| `data-app-native`     | `absent`, `binding`, `bound`, `lost`                                                                                                                                                                                                                                                                                                                                 | the page's end of the Android app's channel (`native/port.ts`): `binding` once the app handed over a port, `bound` once it spoke, `lost` when a request went unanswered |
| `data-app-models`     | `loading`, `ready`, `failed`                                                                                                                                                                                                                                                                                                                                         | the scene's slot for actors (`scene/ActorSlots.tsx`), while the home has an actor                                                                                       |
| `data-app-actors`     | `moving`, `still`                                                                                                                                                                                                                                                                                                                                                    | the model layer (`models/model-layer.tsx`): `moving` during a trip or gesture                                                                                           |
| `data-app-curtains`   | `moving`, `still`                                                                                                                                                                                                                                                                                                                                                    | the window curtains (`scene/CurtainPanels.tsx`), while a curtain is shown: `moving` while a panel follows a new value                                                   |
| `data-app-nav`        | `building`, `ready`                                                                                                                                                                                                                                                                                                                                                  | the agent layer (`agents/live-agents.tsx`): its nav grid is being built in idle slices after a live agent's first move, then `ready`, when its figures walk             |
| `data-app-thumbnails` | `worker`, `page`                                                                                                                                                                                                                                                                                                                                                     | the catalogue's thumbnails (`catalog-page/thumbnails.ts`), once one was rendered: `page` from the first one the page's thread had to draw                               |
| `data-app-chunks`     | the lazy chunks that ran, sorted, separated by spaces                                                                                                                                                                                                                                                                                                                | each lazy entry, when its module runs                                                                                                                                   |

What each one means:

- **`boot` ending:** the bar is full (the viewer drew its first frame, or a page's chunk arrived), and the page
  can be used while the card plays its end and leaves. What waits for the loading screen (the pets, the toggle's
  frames) waits for `gone`.
- **`view` settled:** the GPU has drawn the view's last frame, no frame is pending, no source moves the view
  (orbit, a view's flight, the walk, a drag, a section cut, the measuring HUD) and every texture asked for has
  been uploaded and drawn, or has failed: one
  that arrives waits for its turn to be uploaded, one per task between frames
  ([loading.md](loading.md#it-shows-real-progress-only)). The camera moves only by
  drawing frames, so a settled view is also a camera at rest. A step down to "Fast" after a slow refined frame
  draws one more frame: the view settles after that frame, never between the two. A live agent's idle loop, such
  as typing, and its walk draw ambient frames at their own rates (`LOOP_FPS`, `WALK_FPS`): they neither unsettle a
  settled view nor put off a settle; while something moves the view, and for the frame a new setting or the
  beautiful chunk asks for, they are frames like any other. Each ambient frame marks the view anew, so a settle
  told while a frame was still to come is told again once it is drawn. They are drawn at the tier on screen: in
  `auto`, fast until the refine, which they do not put off, and beautiful after it, so a looping agent keeps a
  refined view beautiful. A keepalive that repeats what a figure shows asks for no frame.
- **`view` settled on a piece page:** the inspector's canvas drew a frame and the next animation frame passed
  without another one asked for (orbit damping asks for one each frame). A texture that arrives later draws again.
- **`figure` still:** the figure did not change in the last frame, and the walk HUD's `data-x`, `data-z`,
  `data-yaw`, `data-level` show that figure. The HUD shows the figure at most every 100 ms; a script that reads
  it right after a tap on the map reads the figure before it moved. `still` comes one frame after the HUD shows
  the last figure.
- **`live` still:** no marker of another person is gliding, and the list `[data-testid=live-roster]` shows each
  one where it is drawn (`data-x`, `data-y`, `data-z`, `data-yaw`, `data-level`, `data-shown`) and the last pose
  received (`data-to`). With no remote entity the attribute is absent.
- **`models` ready:** every model the home's actors need is parsed, its atlas uploaded, its programs linked and
  a frame drawn with it. While it is `loading` the view is not settled; `failed` lets it settle without the actor.
- **`actors` still:** all actors have settled into a pose, including a steady lean. The list `[data-testid=actor-roster]`
  shows each one where it is (`data-x`, `data-z`, `data-yaw`, `data-state`, `data-level`). A cat wanders by
  itself unless `my-home.pets` holds `rest`, which every check's browser sets: a check waits for a cat when it
  asks her to move or pets her.
- **`curtains` still:** no curtain panel is on its way to a new value: each shows the value its slider shows (the
  slider's label, "Curtain, 60% closed"). A drag of the slider moves the panels at once; the key `C` springs them
  there in about 0.6 s. With no curtain in the scene the attribute is absent.
- **`sheet` at a snap:** the Sakuga sheet springs its size to a new snap and holds an inline size while it does;
  the state is the snap once the spring let go and no finger drags it, and `moving` before.
- **`map` closed:** a walk map that is not enlarged. With no map on the page the attribute is absent; the
  helper counts that as closed too.
- **`save` saved:** nothing is waiting to be written and no write is out.
- **`session` signed-out:** a request was redirected to the sign-on. The page sends nothing more but one
  `/api/whoami` each time it is shown or focused, and `signed-in` comes back with its first answer.

A state is written only when it changes. A component that unmounts removes what it wrote, unless a newer one
wrote it since (`publisher(name)`).

## The helpers for the scripts

`waits.mjs`, each built on `page.waitForFunction` (Playwright polls on the page's frames), each with its default
timeout from `timeouts.mjs`, each failing with what it waited for and what the states were:

| Helper                                     | Waits for                                                                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `settled(page, { tier })`                  | `view` settled, and the tier if one is given                                                                     |
| `saved(page)`                              | `save` saved                                                                                                     |
| `figureAt(page, what, predicate, arg)`     | the figure still and `predicate(figure, arg)` true, in the page                                                  |
| `figureStill(page)`                        | the figure still, anywhere                                                                                       |
| `curtainsStill(page)`                      | `curtains` still                                                                                                 |
| `mapIs(page, 'open' \| 'closed')`          | the map                                                                                                          |
| `sheetAt(page, snap)`                      | the sheet resting at a snap                                                                                      |
| `chunkLoaded(page, name)`                  | a lazy chunk                                                                                                     |
| `holding(page, key, what, predicate, arg)` | holds a key until the predicate is true, and lets go in any case                                                 |
| `until(page, what, predicate, arg)`        | anything else the page can answer                                                                                |
| `imagesShown(page)`                        | every image in view loaded, every catalogue card in view with its thumbnail                                      |
| `stateIs(page, name, values)`              | any published state                                                                                              |
| `watchDuring(page, ms, sample)`            | nothing: counts how often `sample()` changed over `ms` of the page's clock, and returns the first and last value |
| `drawnDuring(page, ms, counter)`           | `watchDuring` for a counter: what is drawn over `ms`                                                             |

`settled` and `imagesShown` first give the page two animation frames (`reacted(page)`) to react to what the script did, so a view that was settled before a click is not taken for the view after it. `watchDuring` is the one wait for a time: it proves that something does not happen ("no draw call in 2 s
while nothing moves"). `appStates(page)` and `figure(page)` read the states and the figure once.

`loadingScreenGone` and `SCENE` stay in `scene.mjs`.

### When the view does not settle

`settled` adds a readout of the frame loop to its timeout, from `window.__myHomeFrameReadout`
(`scene/frameReadout.ts`): the frames drawn while it waited, each source that asked for one in that time with its
count and the time of its last request, the camera's motion and where it stands, and the loop's state (frames owed,
`held`, the governor's state). A frame is asked for by name: `useFrameRequest('<name>')` instead of the store's
`invalidate` (`graphics/frameRequests.ts`). Frames drawn beyond the named requests come from a source without one,
such as three.js props React changes.

## Timeouts

`timeouts.mjs` names them by what is waited for: `PAGE` (a page loads), `APPEARS` (an element or the HUD
appears), `ANSWER` (the app answers an action: a save, a figure that walks), `PHOTO` (a full-size photo is prepared and saved), `REACTS` (a control
reacts), `SHOT` (a screenshot), `SETTLE` (the 3D view settles in software rendering), `RENDER` (render mode).
`MY_HOME_SLOW=2` makes every one twice as long, for a slow machine. A timeout is a limit, never a wait: a state
that comes early ends it early.

## The lint rules

`tools/eslint/waits/`: one file and one test per rule, errors in `pnpm lint` for the browser scripts of both
skills (`.claude/skills/*/scripts/*.mjs`), and the last two for the unit tests. Each test fails on a real past mistake and passes on its fix.

| Rule                           | Fails                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `waits/no-fixed-wait`          | `waitForTimeout`, on any receiver                                                                                         |
| `waits/no-sleep`               | a promise around `setTimeout`                                                                                             |
| `waits/no-polling-loop`        | a loop that sleeps, or runs to a `Date.now()` deadline and awaits                                                         |
| `waits/no-timeout-literal`     | a number as `timeout:`, but in `timeouts.mjs`                                                                             |
| `waits/no-bare-canvas`         | a selector that starts with `canvas` (use `SCENE`)                                                                        |
| `waits/answers-infrastructure` | a script that goes to a page of the site and never calls `answeredInfrastructure`                                         |
| `waits/no-real-timer`          | a call of `setTimeout` or `setInterval` in a test of the apps or the shared package (use fake timers, or await the state) |
| `waits/no-skipped-test`        | `.skip`, `.only`, `.todo` on a test, and a `retry`, in the tests and the vitest configurations                            |
| `waits/no-disable`             | an `eslint-disable` of one of these                                                                                       |

`tools/eslint/waits/config.test.mjs` checks that the rules are errors for every script and that the scripts as they
are pass them.

A Testing Library wait (`findBy…`, `waitFor`) in the web tests ends as soon as its state comes. Its limit is
`STATE_WAIT_MS` (4 s), set once in `apps/web/src/test-setup.ts`, under the test's own 5 s.
