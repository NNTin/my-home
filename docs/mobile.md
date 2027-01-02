# The viewer on a phone

On a phone the 3D view fills the screen and the controls stay out of its way: a **top bar** for what is used
most, and one **sheet** with the panels. A desktop screen rests on its corners and opens one surface at a time
(HUD v2, [`docs/design/hud-v2/layers.md`](design/hud-v2/layers.md) § Primary; below, § The desktop).

## When the phone layout is used

`useLayoutMode()` ([`apps/web/src/hud/useLayoutMode.ts`](../apps/web/src/hud/useLayoutMode.ts)) follows
two media queries:

| Layout      | When                                                                  | Sheet                  |
| ----------- | --------------------------------------------------------------------- | ---------------------- |
| `desktop`   | none of the conditions below                                          | none: the corners      |
| `portrait`  | at most 768 px wide, at most 500 px high, or a coarse (touch) pointer | at the bottom          |
| `landscape` | the same, and the screen is wider than it is high                     | at the right-hand side |

A phone held across is wider than 768 px, which is why a low screen counts as well. The layout follows the
screen while the page is open (turning the phone, resizing a window), and what was chosen stays chosen.

## Top bar

The top bar has two rows and keeps them in every view: the mode and **Walk** in the first, the level button, on its
card, alone in the second.

- The mode, read ("Orbit"), and **Walk**, which starts [walking](walking.md) (its name is "Walk and take photos").
- The **level button** is the one place to choose a level. It shows the level shown up to by its short name
  ("First floor (attic)" is "Attic", "Ground floor" is "Ground"; `shortLevelName()`), and its accessible name is
  "Level: " and the full name. It opens the level switcher under it, a segmented control: Roof and then the
  levels from the top down, by their short names, each with the full name as its accessible name. The arrow keys
  move through it like a radio group, and a press outside closes it. In a cutaway it chooses the cutaway's level
  ([named views](views.md)). Held across, it stays in the space beside the sheet, and opening it brings a full sheet
  back to half. The desktop's upper left corner has the same control (`LevelControl.tsx`).

## Stage tools and Tools

At the foot of the 3D view, within thumb reach, in the same order as a desktop's lower right corner
(`STAGE_TOOLS` in `StageTools.tsx`): the status chip, **Reset view**, **Views**, **Edit** (the painted switch that
turns [edit mode](furniture.md#view-mode-and-edit-mode) on; an "Edit mode" badge shows while it is on, at the
right of the top bar's second row, clear of **Walk**) and
**Tools**. Views and Tools are icons with a HUD tooltip that names them (a long press shows it). **Tools** opens a
menu above them: the home selector and the save status at its top, then four groups with small headings: **Go
to** (**Photos**, **Catalogue**, **Connect AI**, **Furniture controls**, **Views**, **Requests**, and **Measure a
distance** a step below them), **Settings** (the scene clock, where the scene has one), **Help** (gestures, keyboard
shortcuts, the Android app) and **Diagnostics** (the measuring pages). A choice of a
panel opens its sheet and closes the menu. Escape or Tools again closes the menu and returns focus to Tools.

A selected camera's picture ([cameras.md](cameras.md#the-cameras-picture)) shows on a phone held sideways, in
the lower right corner above the stage tools; held upright it is not shown, and **Look through** gives the full
view.

Every measuring page (`?render=measure`, `?hud=measure`, `?perf=measure`, `?android=measure`) has the paper
**← Home** of the other pages at its top (`overlay/HomeBack.tsx`).

## The desktop

The compass is at the upper right (the orientation area), as on a phone; the surfaces open below it.
Under the compass, **Floor overview** opens the level in view from above, north up (the walking figure is never
moved): on a desktop as the open surface, on a phone in the space at the foot of the view.

Full-bleed at rest: the mode, **Walk** and the level switcher at the upper left; **Reset view**, **Views**,
**Edit** and **Tools** at the lower right, in the phone's order, clear controls on the scene (`HudCorners.tsx`).
Every icon without text in the corners (Reset view, Views, Tools, Floor overview, Undo, Redo) has a HUD tooltip
that names it, with its key, on hover and on keyboard focus (`tip` of `sakuga-icon-button`, `docs/hud.md`). The corners take no input themselves, so drags,
clicks and the wheel reach the 3D view between the controls. One surface opens at a time, at the right: **Views**
(the Views panel: its View tab has the named views, Save image, Render, room names, plan colours and the
show/hide groups; its other tabs are the graphics settings, `docs/graphics.md`), **Tools** (the menu above), the photos (from Tools; Tools over them goes back to its menu) and the
furniture panel, which opens with Edit and is the selection's inspector: a selection shows a short label at the
lower left ("Bed ›"), which opens it; a `?focus=` link opens it at once; selecting a camera opens it with the
camera's PTZ panel ([cameras.md](cameras.md#selecting-a-camera-and-its-panel)); outside Edit it closes when the selection
ends. On a phone the selected window, door, gate or item shows a chip at the top, under the level button: its name
opens the sheet on that selection. A selected window with a curtain adds a second row to the chip, the compact
**Curtain** slider, with its 44 px hit area ([furniture.md](furniture.md#curtains)). In view mode a click or tap on a room's floor selects the room: its floor is outlined,
its label shows, and its inspector says its level and offers **Focus room**. A selected door or window says which
spaces it links. A trigger
pressed again, the surface's ✕, or Escape, closes the surface and gives the focus back to the trigger.

## Sheet

Tools opens one panel at a time.

- **Views** contains named views, plan colours, quality, and show/hide groups.
- **Furniture controls** contains the [furniture settings and selection details](furniture.md). **Add** remains
  its own picker in Edit mode. Selecting a camera opens it on the camera, with its PTZ panel.
- **Photos** opens the [gallery](photos.md#browsing-photos), with **Trash** at its end. **Requests** opens the photo
  requests.

The sheet has three positions. **Collapsed** gives the canvas the whole stage. **Half** makes room for the sheet
below the view in portrait or at the right in landscape. **Full** lets the sheet extend over the view. Drag its
header to resize, use the expand button to switch between Half and Full, or use Close to return to the view.
Its header row holds the panel's title beside the size button and the ✕, for every panel: "Views", "Furniture" (or
the selection's name in the shallow inspector), "Add furniture", "Photos" and "Requests"; a panel's own title row
steps aside inside the sheet (`SurfaceHead`). The sheet lies over the top bar: upright, a full sheet covers the
whole screen, top bar included; held across, the top bar stays in the part of the view beside the sheet and wraps
there. What a full sheet covers is `inert`, out of the Tab order and the accessibility tree: upright the top bar and
everything on the 3D view, held across the controls on the 3D view (`overlay/phoneChrome.ts`); the strip of the
view beside the sheet still turns. A label in a panel never breaks
inside a word; only free text (a note, a request's reason, a tag) breaks where it must.
Photos scroll vertically inside the panel, with a scrollbar that reacts to scrolling when effects are enabled.

Walking takes the whole screen: the top bar and the sheet are gone until **Exit**, and come back as they were.
Its Requests list lies beside the movement pad and the buttons, never on them
([walking](walking.md#photo-requests)).

## Touch

- **The 3D view**: one finger turns it, a pinch zooms, two fingers move it. The page itself never zooms or
  scrolls under these (`touch-action`), and **⟲ Reset view** at the foot of the view puts the camera back where
  it started, fitted to the view as it is now. It is hidden while looking from a photo ("View from here") or
  through a camera ([cameras.md](cameras.md#looking-through-a-camera)).
- **Furniture**: in view mode a tap selects an item and shows its name and piece page link, nothing moves. In
  [edit mode](furniture.md#view-mode-and-edit-mode) tap an item to select it and drag it to move it. The rotate ring is wide enough for a finger.
  The selected item's tools float above it, its foot over the item; their top stays under the top bar, whose Walk
  and level buttons lie over them, and their foot above the row of controls at the bottom (`toolbarPosition`).
  The item's name is whole in a row of its own above the buttons: rotate left and right, **▲ ▼** (raise or lower it by 5 cm; for a
  piece on a wall or raised), duplicate, delete, and **⋯** for the furniture panel (its mounting and height in cm). A **long press** on an item (0.45 s without moving) opens that panel too.
- **Curtains**: one finger on a selected window's curtain panel drags it along its rod
  ([furniture.md](furniture.md#curtains)); two fingers still pinch and turn the view. A long press on a panel
  opens nothing.
- **Photos**: camera markers have a tap target larger than the camera they show.
- In the panels, on/off settings are switches and every control is at least 44 px high.

The toolbar is DOM floating over the canvas (drei `Html`). R3F listens for pointer events on the element around
the canvas, so events on such DOM reach the scene too: handlers in the scene check `onCanvas()`
(`scene/canvasEvent.ts`) first, or a tap on a toolbar button would also clear the selection.

## Editing the layout

In Edit mode, **Edit layout** opens the layout editor full screen ([layout revisions](userdata.md#layout-revisions)).
On a phone it shows one view at a time:

- **Plan / 3D** switches between the floor plan and the 3D draft; in review, **Before / After** switches between
  the saved layout and the draft, both with the same camera.
- On the plan, a first tap selects a room, wall, door or window; dragging then works on the selected one only, so a
  scroll or a stray touch never moves anything. Handles take a touch 44 px across. Pinch zooms the plan around the
  fingers (up to 6×), two fingers pan it, and pinching back out returns to the whole floor.
- **Dimensions and AR import** holds the selected feature's values; every value has **−1 cm** and **+1 cm**
  buttons, and a room's sides move in 5 cm steps. Each step is one layout operation and is refused, with the reason
  under the field, when the layout would no longer be valid. Opened, it is a sheet over the plan, from the bottom
  in portrait and from the right in landscape, so the plan keeps its size; tapping its title closes it.
- **Review changes**, **Undo last layout change**, **Accept** and **Reject** are at least
  44 px high. In portrait they stay at the bottom of the screen and take at most 40 % of its height, so the view
  keeps the rest; in landscape the view takes the full height and the title, messages and buttons sit in a column
  at its right.

## Hints and status

- **First-run hints** show once per browser on a phone: how to move the view, where the panels are, how to start
  walking. Their ✕ (**Close the hints**) closes them for good (`localStorage` key `my-home.hints.seen`). A notice
  that comes while they show ("Showing a faster view on this device") waits until they are closed, so nothing
  lies on them.
- A **status chip** next to "Reset view" says what the closed panels cannot: "Loading furniture…", "Saving…",
  "Saved" (fades out), and what needs attention ("Offline: changes kept on this phone", "Changed elsewhere: see
  Furniture").

## The on-screen keyboard

The open sheet must not end up under the keyboard. Where the browser resizes the page for the keyboard
(`interactive-widget=resizes-content`, Chrome on Android), the layout simply shrinks. Where only the visual
viewport shrinks (Safari on iOS), `useKeyboardViewport()` puts the visible height into `--app-height` and sets
`keyboard-open` on the root element; the open sheet then takes all the room that is left and the focused field
is scrolled into view.

## Opening a panel from the address

For links, screenshots and tests:

- `?panel=view`, `furniture`, `photos` or `requests` opens the viewer with that panel showing (on a desktop
  screen, `view` opens the Views surface, `furniture` the furniture panel, `photos` and `requests` the gallery).
- `?sheet=collapsed`, `half` or `full` sets the size of the sheet; it is `half` when a panel is named.

- `?hints=off` leaves the first-run hints out, without marking them as seen.

They combine with `?home=` and are read once when the page opens. `?walk` wins over the panel parameters.
They mean something on `/` only: the [catalogue pages](catalog.md#query-parameters) keep just `?home=`.

## Screen edges and browser bars

- The page uses `viewport-fit=cover` and pads the top bar, the sheet and the walking controls by the safe-area
  insets (`env(safe-area-inset-*)`), so nothing sits under a notch or the home indicator: a full sheet's header,
  and a side sheet's, start below the top inset.
- The app is `100dvh` high: the height that is really visible while the browser's bars come and go.
- `overscroll-behavior: none` on the page: no pull-to-refresh and no rubber-band scrolling under a drag.
- Controls in the top bar and the sheet are at least 44 px high, and fields are 16 px so iOS does not zoom the
  page when one is focused.

## Battery and heat

On **every device**, a phone and a desktop alike, the 3D view renders **on demand**: a new frame only when
something changed (the camera, the scene, the size of the view), not sixty times a second. Orbiting, dragging
furniture and the panels ask for frames by themselves. While walking, the walk loop runs outside the canvas, so
`WalkRig` watches the figure and asks for a frame whenever it has moved, and once more while the figure still eases
to a new height. The walk [minimap](walking.md#minimap) is SVG outside the canvas and asks for no frames. At rest
nothing is drawn. The frame loop is `apps/web/src/scene/Frame.tsx`; the frame governor
(`apps/web/src/quality/governor.ts`) marks the canvas with `data-frame="moving|settled"` and
`data-tier="fast|beautiful"` (the tier of the frame on screen), so a smoke or a screenshot can wait for a
settled frame. Settled means the GPU has drawn it: the settle waits for a fence placed after the view's last frame
(`gpuIdle`), not for a set time. At most two frames are on the GPU at once (fences,
`FRAMES_IN_FLIGHT` in `apps/web/src/scene/frameFence.ts`): a frame that answers input (a walk, an orbit, a drag,
a measurement, the cut, a view change, a curtain: `INTERACTIVE` in `apps/web/src/quality/governor.ts`) draws at
once while the last frame is still being drawn, and the one after waits for the older one to finish, however long
that takes. Every other frame waits for an idle GPU: a frame at rest (a refine, a frame the settle owes, a live
agent's idle loop) and a frame of what moves by itself (a walking pet or live agent, the lapse, textures and
models loading). So the second place is always free for the first frame of a move, and on a slow GPU what moves by
itself runs at the GPU's pace. An image export, a capture of the MCP App and a model's picture from a pose wait
for an idle GPU too (`FrameControl.idle`) and hold back every other frame meanwhile, a move's too, so they wait
only for the frames already on the GPU and never stack on them. So a slow GPU holds two frames of work, and
closing the page waits for no more than that. Every wait for the GPU (a frame's fence, the settle, the warm-up,
the still's time, an export's wait) ends on a lost context or after 10 s (`GPU_WAIT_MS` in
`apps/web/src/scene/gpuIdle.ts`), so only a lost context, or the GPU's current frame still open after 10 s, lets
another frame through; a cap of a second let SwiftShader fall a minute behind, and one frame in flight left a drag
on it without a frame. The AR home view
([android.md](android.md#locate-the-measurement)) waits for no fence (`pacedByXr`): the XR compositor paces its frames, and a frame it
skips shows the simple shapes instead of the home. Its diagnostics count the frames still on the GPU after each.

The sun's **shadow map is static**: it is drawn again only when what casts shadows changed (the home, what is
shown, a furniture item, the walking figure in the overview) or when its fit changed. A settled view fits it to
the part of the home its frustum holds, and from a room at eye level to the house's inside and what its windows,
doors and roof windows show (`lighting/sunShadow.ts`), so the texels are smaller where the view looks; a view
that jumps fits it at once. While the view moves and leaves that part, the map is fitted to the view grown by 2 m a
side, up to 4 times a move, and then covers the whole home until the view settles again: a move draws it at most
six times, and never once a frame.

The scene is lit by a **light rig** (`apps/web/src/lighting/`, `docs/design/realistic-render.md` §6): a studio
sun, a neutral studio environment drawn once in the browser, and the **lamps**. Fixtures that emit light (the
downlights) are lit by a **fixed pool of point lights**, created once: **6 on a phone, 12 on a desktop**. A
frame moves the pool to the emitters that come first for the view's focus (the nearest, a room's own lamps
before the next room's); it never adds or removes a light, so moving between rooms compiles no shader. With
more emitters than lights, a lamp dims to nothing before it loses its light and the one that takes it starts
dark, so a light changes its lamp only while both are dark. No light is at the viewer. On a
desktop the 4 nearest lamps cast shadows; **a phone never draws a lamp shadow**: the sun's is its only shadow
map. A lamp's light ends at the bounds of its room. `?backdrop=sky|studio-light|studio-dark` sets what is
behind the scene for one visit.

On a phone (the same condition as the phone layout) the 3D view also:

- caps the **device pixel ratio** at 1.5 (2 on a desktop screen): a phone with a ratio of 3 would otherwise
  shade four times as many pixels for little visible gain;
- uses a **1024 px shadow map** instead of 2048 px;
- draws its frames **without multisampling** and smooths the edges with one **FXAA** step after the output pass
  (a desktop's frames have 4 samples).

The **Views** group of the Views panel opens the named views (the isometric cutaway focused on its level, the
cross-section with its slider, eye level in a room), and saves the view as an image; **Reset view** goes back to
the free view (`docs/views.md`).

The **Quality** control of the Views panel's Rendering tab (`fast`, `auto`, `beautiful`: "Fast", "Auto", "Beautiful", the same
words on a phone and a desktop) says which tier is drawn when; a phone starts on "Auto". It is one of the graphics
settings, remembered on the device (`docs/graphics.md`), and `?quality=` sets it for one visit
(`docs/design/realistic-render.md` §3):

- **Fast** draws fast frames always.
- **Auto** (a phone's default) draws fast frames while a finger moves the view, and **one beautiful frame**
  200 ms after the last frame, when nothing moves any more: ambient occlusion, 4 samples of anti-aliasing, a
  softer sun shadow, and grass tufts on the lawns (along their edges and within 6 m of the camera). Then it stops:
  at rest only a live agent's idle loop draws, at the tier on screen.
- **Beautiful** (a desktop's default) draws every frame that way.

The beautiful tier's code is a **lazy chunk** (`render-beautiful`), asked for after the first frame; until it
has arrived every frame is a fast one, and if it does not arrive the viewer stays fast and says so. Fast and
beautiful frames draw the same scene with the same lights and shader programs, so switching tier compiles
nothing and a view does not change brightness when it settles.

The viewer **steps down** by itself for the rest of a visit: from "Beautiful" to "Auto" when the
median of 30 consecutive moving frames is above 40 ms, and from "Auto" to "Fast" when a refined frame
takes longer than a second. It says so once ("Showing a faster view on this device"); choosing a value in the
control clears it. `?stepdown=off` turns this off, for captures under software rendering. `?perf=1` shows, at the top centre below the "Edit mode" badge, what a frame costs on the
device: the tier and whether the viewer stepped down, draw calls, triangles, lit lamps, lights with shadows,
shader programs, frame times and the refined frame's time. Its **Copy** button puts the readout on the
clipboard as a markdown table, with the commit, the mode, the viewport, the graphics preset and the settings that differ from it
(`docs/graphics.md`), this device's budgets and how often
the `Viewer` component has rendered (a camera move renders it never) and what each step of the scene's build
cost (`Scene build`: runs and milliseconds of the house, the furniture, the shell, the walking world and the
collision flags; each run is also a `scene:` measure of `performance.measure` for the browser's own tools), the
GPU time of a frame of each kind (moving, refined, at rest, and one that captured a room's light probe or
reflections; timed by each frame's fence, to within half the time between two looks at it, a frame turn or
25 ms at rest) and the last move a person made (the frame loop's turns to its first frame, what held them, and
the frames on the GPU at its start; `window.__myHomePerf` keeps the last 16 moves), to
paste into an issue; **Perf** folds it to the two buttons (it starts folded on a phone held sideways, and stands clear of
the walk controls).

### The measuring page: `/?perf=measure`

What a frame costs on a device, and what it would cost drawn otherwise, can only be measured on that device.
**Tools → Measure frame time** opens the page (the Android app has no address bar); leave it in front and
untouched. It is a lazy chunk (`perf-measure`) and changes nothing for a visit that does not open it.

- It loads the viewer **four times** (`step=0` to `3`): the fast tier, the fast tier walking, the beautiful
  tier, the beautiful tier walking, each with `stepdown=off`. The results of the earlier loads wait in
  `sessionStorage`; a browser that keeps nothing there gets the table of the first load alone.
- Each load times itself (the first frame, the settled view, the shader compile, the texture uploads made after
  the page attached, the room reflections captured, the room light probes captured, the JS heap) and then makes **runs** of 4 s (`run=`, 1 to 30): the first view turning, the
  whole house turning, or a walk forward and turning. A run starts once no new shader program has been linked
  for 400 ms, records on after its seconds until it has drawn 4 frames (a desktop's walk on a software
  renderer draws one in 10 to 13 s), at most 60 s in all, and gives the time from one drawn frame to the next (median, 95th percentile, worst), the GPU
  time of a frame where the browser has `EXT_disjoint_timer_query_webgl2`, the draw calls, the triangles and
  the lights.
- In the fast tier the first view is run again with one thing changed, **what if**: the shadows off, two lamps
  instead of the pool, no lamps, pixel ratio 1, the render scale at 0.75 (the phone's fast frame at the
  `renderScale` Performance may choose), the antialiasing (FXAA) off, the environment light off, the output
  pass's grading off (Neutral at the rig's exposure, no white balance, contrast or dither: its row is what the
  grading costs), the surface noise off (where Surface variation is on: its row is what the noise costs), the room
  reflections off (the maps reflected: its row is what the room's cube costs), the room light probe off (the
  studio's diffuse light under a ceiling: its row is what the room's irradiance costs), and the lamp light baked as
  the Interior preset draws it (`lampLight` `baked`, `shadowLamps` 0: its row against now is what the baked light
  costs, and it is run in the beautiful tier too). In the
  beautiful tier it is run with the sun's contact-hardening edge drawn with the fixed soft filter instead
  (`contactHardening` off for the run; without contact hardening the row matches now), and without bloom
  (the row is what the bloom costs; without `bloom` it matches now). A light what-if asks the
  frame loop for that graphics setting, which the lights the view has show at once
  ([graphics.md](graphics.md#what-each-option-changes)). Each is put back after its run, and its row says what the
  change cost in its first frame and how many shader programs were linked from the change to the start of its run.
  A run waits for the lamp bake the change started to end (at most 60 s), and its row gives the bake's slices on
  the main thread: how many, their time in all and the longest (**none** for a change that bakes nothing).
- Then the view turns for 120 s without a pause (`soak=`, 0 to 600) and is run once more: a device that
  throttles when warm shows it there.
- The page ends with a **markdown table** and **Copy the table**, its first rows the commit, the device, the GPU,
  the screen, the pixel ratio and the graphics preset with the settings that differ from it; where the clipboard is not available the text
  is selected by touching it. A value the device or the browser cannot give reads **not available**, never a
  guess; long animation frames are listed where the browser reports them. A beautiful load waits up to 90 s for
  the beautiful tier's chunk and its compile; a run that was not drawn in its tier from start to end is left
  out, so a row never holds the other tier's frames.
- `scenes=` runs only the scenes listed, by id: `fast-first`, `fast-house`, `fast-walk`, `beautiful-first`,
  `beautiful-house`, `beautiful-walk`, `what-ifs` (the what-ifs of both tiers on the first view), `walk-what-ifs` (the render
  scale what-ifs of both tiers on the walk) and `soak` (the motion and the run after it). The what-ifs and the soak
  run the plain first view or walk of their tier too, as what they are compared with; each walk starts where the
  load's walk starts. Only the loads the listed scenes need are opened; the table leaves out the tables and
  rows of the scenes not listed and names those it ran in its first table (**Scenes**). An id the page does not
  know is refused with a message (`data-measure=refused`), never ignored. Without `scenes=` it runs everything.
- When done, the page also gives what it kept and the context as **JSON** in a second text field, as
  `MeasuredPerf` of `@my-home/shared/perf-measure` takes it.

The staging checks run the page once on a phone's screen with runs of 2 s (`perf-smoke.sh`, the part
`measure`): the table must be complete and its light what-ifs must link no program (a counted budget), and the
first frame after each light change is a timed value. Without a GPU its other times mean nothing.

Anything new that moves the camera or an object from outside React and the orbit controls (a timer, a sensor)
must ask for a frame (`useFrameRequest(name)()`), or the picture stays as it was until the next input. Anything
new that casts a shadow and moves must also tell the frame loop (`useFrameControl().castersChanged()`), or its shadow stays behind.
Never add a light to the viewer's scene or remove one while it runs: the number of lights is part of every
shader program. A piece that should light the room declares it (`emits`, `docs/adding-piece-type.md`).

## Installing it

The app can be installed to the home screen ("Add to Home Screen" in Safari, "Install app" in Chrome) and then
opens in its own window without the browser's bars.

- [`apps/web/public/manifest.webmanifest`](../apps/web/public/manifest.webmanifest): name, `display:
standalone`, start and scope `/`, the theme colour, and the icons in `apps/web/public/icons/` (192 and
  512 px, a maskable 512 px one, the SVG they are drawn from, and the 180 px `apple-touch-icon.png` for iOS).
- **Behind the sign-on**: browsers fetch a manifest without cookies unless told otherwise, and the sign-on would
  answer that with a redirect to its login page. The page links the manifest itself (`api/session.ts`), with
  `crossorigin="use-credentials"`, and only while it knows the sign-in holds: after a request of the page was
  answered since the page was last shown. A hidden page drops the link, since the sign-in may expire meanwhile,
  and a page that knows it is signed out has none, so the browser never asks for it to be redirected. When the
  session has expired, the installed app opens the sign-on page first, like the browser does, and then the
  viewer.
- There is **no service worker**: nothing is cached for offline use, on purpose. Cached pages behind a
  sign-on show stale content after a deploy or a sign-out, and furniture edits already survive a lost
  connection ([furniture.md](furniture.md#saving-in-the-web-app)).
- nginx serves the manifest as `application/manifest+json`, revalidated on every load; CI checks that the image
  serves it and every icon.

To redraw the icons, edit `icons/icon.svg` and render it to the PNG sizes (any SVG renderer; they were made
with headless Chromium at 192, 512 and 180 px, the maskable one from the same drawing, which keeps its subject
inside the middle 80 %).

## Accessibility

- Every control has an accessible name: icon-only buttons (the toolbar, the sheet's arrow and size buttons)
  carry `aria-label`s, the level switcher's short labels keep the level's full name.
- The level switcher is a radio group and the sheet's tabs a tab list: one stop in the tab order each, moved
  through with the arrow keys (Home and End for the tabs); Enter or Space opens a tab.
- Focus is visible on every control: a pink outline (`--sk-focus`), 3:1 or more against the paper, the tinted
  page and the dimmed backdrops. Secondary text (`--sk-dim`) has 4.5:1 or more on every paper it is written on.
  `hud/tokens.test.ts` computes both from `hud/tokens.css`.
- The pets' keyboard list is the last stop of the Tab order, after every control of the viewer.
- Status changes are announced (`role="status"` on the status chip and the save state, `role="alert"` on
  errors), and `prefers-reduced-motion` switches the sheet's and the switches' transitions off.
- Reduced motion (the system's `prefers-reduced-motion`, or "Always calm" in the Views panel's Advanced tab)
  also calms the camera: the view stops when the finger lifts instead of gliding on, and the walking camera
  takes a new floor's height at once (`graphics/calm.ts`, `docs/graphics.md`).

## Code

| Part                                   | Where                                                                                                                      |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Which layout, media queries            | `apps/web/src/hud/useLayoutMode.ts`                                                                                        |
| Sheet: tabs, sizes, dragging           | `apps/web/src/overlay/Sheet.tsx`                                                                                           |
| What a full sheet covers               | `apps/web/src/overlay/phoneChrome.ts`                                                                                      |
| Top bar and level switcher             | `apps/web/src/overlay/TopBar.tsx`, `apps/web/src/overlay/LevelControl.tsx`                                                 |
| Tools menu                             | `apps/web/src/overlay/ToolsMenu.tsx`                                                                                       |
| The desktop's corners                  | `apps/web/src/overlay/HudCorners.tsx`                                                                                      |
| Views panel                            | `apps/web/src/overlay/ViewPanel.tsx`                                                                                       |
| Stage tools, their order, status chip  | `apps/web/src/overlay/StageTools.tsx`                                                                                      |
| First-run hints                        | `apps/web/src/overlay/Hints.tsx`                                                                                           |
| Furniture toolbar, long press          | `apps/web/src/overlay/FurnitureToolbar.tsx`, `apps/web/src/scene/ItemToolbar.tsx`, `apps/web/src/scene/FurnitureLayer.tsx` |
| Keyboard                               | `apps/web/src/overlay/useKeyboardViewport.ts`                                                                              |
| What is on screen, `?panel`, `?sheet`  | `apps/web/src/home-viewer/Viewer.tsx`                                                                                      |
| Styles (`.viewer.mobile`, `.sheet`, …) | `apps/web/src/styles.css`                                                                                                  |

The size of a sheet being dragged stays in the DOM and never reaches React state: a re-render of the viewer per
pointer move would rebuild the whole scene description.

A window `keydown` listener re-added on every render misses the key that re-rendered: React renders a key's update
at once, and a listener taken off mid-event is not called. The viewer has one listener that calls the latest
handler through a ref (its Escape). jsdom's `fireEvent` does not show the difference; a real key does.

Tests: `apps/web/src/Mobile.test.tsx` (the furniture through the app, with `stubScreen()` from
`src/test/screen.ts` standing in for `matchMedia`), `apps/web/src/overlay/Sheet.test.tsx` and
`apps/web/src/overlay/Touch.test.tsx` (toolbar, long press, reset view, status chip, hints, keyboard),
`apps/web/src/overlay/StageTools.order.test.tsx` (one order of the stage tools, the corners' tooltips).

## Testing on an environment

With `S=.claude/skills/my-home-environments/scripts`:

- `$S/mobile-smoke.sh staging`: phone layout, touch, upright and across
- `$S/screenshot.sh staging --viewport 390x844 --touch --path '/?hints=off'`: the default view on a phone
- `$S/screenshot.sh staging --viewport 390x844 --touch --path '/?panel=furniture&sheet=full'`
- `$S/screenshot.sh staging --viewport 844x390 --touch --path '/?panel=view'`

`mobile-smoke.sh` opens the View, Photos and Furniture panels to the full height, upright and across (the Photos
sheet once with its Filter fold open and once with a photo's details open), and checks that nothing is drawn over
the sheet, that it cuts no control of the top bar in half and that no label in it
breaks inside a word (`full-sheet.mjs`). Under an emulated notch, upright and across, it checks that nothing lies
under the top inset with the sheet closed and full, that no control a full sheet covers takes the focus, and that
the open level switcher stays beside the sheet; on first run, that nothing covers the hints' ✕; in edit mode, that
the piece bar shows a 20-character name whole on the screen and that the Edit mode badge clears **Walk**
(`phone-layout.mjs`). In walk mode it opens the Requests list and the walk options, upright and
across, and checks that the list has its title and its close control on the screen, covers no control of walk mode
and has nothing drawn over it, that the movement pad is clear of the walk options, and that Escape closes one of
them at a time before it leaves walk mode (`walk-requests.mjs`). It checks that a fresh visit is in view mode and that a drag there moves nothing, then taps Edit, places, drags, rotates, duplicates and deletes a furniture item with real touch events. Every
placement write is answered inside the browser (route interception), so it changes nothing on the environment. Headless Chromium says nothing
about how smooth the view is on a real phone, or about browser bars: those need the phone.

- **The desktop rests with no panel open:** a test or smoke opens **Views** or **Tools** first.
- **The mobile smoke turns the desktop view with the wheel at (720, 360) of 1440×900:** a HUD box that grows over
  that point takes the input ("input draws fast frames: 0 frames"). Staging's texts are longer than a local
  PGlite's (the photo count widens the control panel): probe staging's `document.elementsFromPoint` before
  blaming the renderer.
- **Compact controls side by side need 12 px between them and must not be stretched:** their 44 px hit areas
  overlap when closer, and a host stretched by its row (`align-items: stretch`) keeps its face at the top, so the
  hit area misses its own box. Centre rows; `missedTouches` (`scripts/scene.mjs`) finds both.
