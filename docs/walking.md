# Walking and taking photos

A virtual figure walks through the home. The owner steers it on the phone to where they really stand, turns it
the same way, and takes a photo: the photo is stored with the figure's pose ([photos.md](photos.md)).

Start with **Walk** (its name is "Walk and take photos") in the desktop's upper left corner or the phone's top bar
([mobile.md](mobile.md)),
or open the viewer with `?walk=first` or `?walk=third`.

## Controls

|              | Phone, By hand                                 | Phone, Sensor mode       | Desktop                                    |
| ------------ | ---------------------------------------------- | ------------------------ | ------------------------------------------ |
| Walk         | movement pad: push up or down                  | the same                 | `W` `S` or `↑` `↓`                         |
| Turn         | movement pad: push left or right               | turn the phone           | `Q` `E` or `←` `→`                         |
| Sidestep     |                                                | movement pad: left/right | `A` `D`                                    |
| Look around  | drag on the view (first person)                | tilt and turn the phone  | drag on the view with the mouse            |
| Switch view  | **Overview** / **First person**                | the same                 | the same                                   |
| Take a photo | the camera button (the camera inside the page) | the same                 | the camera button (webcam or file chooser) |

The pad both walks and turns in By hand, so one thumb is enough in portrait. In first person the camera is
the figure's eyes; the whole building is drawn and room names are hidden. In the overview the camera orbits the
figure (drag and pinch as usual) and the **cutaway follows the figure's level**, so you look into the floor it is
on; outdoors the whole building shows.

On a phone, one switch in the bar, **📱 Sensors** ⟷ **✋ By hand**, says who sets the view's angle; see
[Camera modes](#camera-modes-sensors-and-by-hand). The walk options show the current tilt as plain text,
"Tilt level", "Tilt 20° up" or "Tilt 20° down". A [minimap](#minimap) in the bottom right corner shows where the
figure is and which way it looks.

## Camera modes: Sensors and By hand

Two exclusive modes, chosen with one switch in the bar. The switch is there on phones and tablets with
orientation sensors; a desktop is always in By hand (keys and mouse) and shows no switch.

- **✋ By hand** (the default): the phone's motion sensors are **not listened to at all** (no listeners, no
  battery cost). The view is turned and tilted by hand: drag on the view and the pad's left and right
  turn; up and down walk.
- **📱 Sensors**: the phone's orientation sets **heading and tilt**, so facing a wall in the real room faces it
  in the model, and tipping the phone up looks up. Touch can **only walk**: dragging the view changes nothing
  (sideways or up and down), the pad's up and down walk where the phone points and its left
  and right **sidestep**; nothing turns the figure by hand (not the turn keys either). Calibration is in the
  **Calibrate** sheet only.

The choice is remembered per device (localStorage). On an iPhone the tap on **Sensors** asks for permission to
read the motion sensors. Switching to Sensors eases the view to where the phone points over about 0.3 s instead
of snapping. The view follows a turn within that time, and ignores changes under 1.5° while at rest, so a phone
held still gives a still view. When the permission is refused, or no compass and tilt data arrive within 2 s,
the switch falls back to **By hand** and the bar says why. Sensor mode needs a **compass**: a device that
reports only its tilt (no absolute orientation and no `webkitCompassHeading`) falls back to By hand too, since
the heading would otherwise be left without any control. The sensors pause while the page is in the background
and resume by themselves.

When the walk starts in Sensor mode (remembered, or restored after a reload), it switches on by itself where the
browser grants the sensors without a tap (Chrome on Android); an iPhone starts in By hand until the switch
is tapped.

### From the sensors to the plan

One chain, in [`apps/web/src/walk/orientation.ts`](../apps/web/src/walk/orientation.ts), each step unit-tested:

1. **Camera direction.** The browser describes the phone by `alpha`, `beta`, `gamma`: the rotation
   `Rz(alpha) · Rx(beta) · Ry(gamma)` from the phone's axes (x right, y to its top, z out of the screen) to
   the earth's (east, north, up). The back camera looks along the phone's −z. Its direction gives the
   **bearing** (degrees clockwise from north) and the **pitch** (positive looking up). Using the whole rotation
   keeps the bearing steady when the phone is tilted, and makes landscape work without a special case: the
   screen orientation (`screen.orientation.angle`) only matters for the roll and for a phone lying flat.
2. **Which events count.** For the heading only an **absolute** event (`deviceorientationabsolute`, or
   `deviceorientation` with `absolute === true`): a relative `alpha` is never used as a compass. Safari reports
   the heading itself (`webkitCompassHeading`, for a phone upright in portrait), which is corrected by adding
   the screen angle; its accuracy (`webkitCompassAccuracy`) shows in the bar as "±12°". The tilt is taken from
   any event.
3. **Magnetic to true north.** true bearing = magnetic bearing + **declination** (east positive) +
   **calibration offset**.
4. **True north to the plan.** plan heading (clockwise from the plan's −z) = true bearing +
   `building.northBearing`. The figure's yaw is its negative, in radians.

The **declination** is a setting of the home, `building.magneticDeclination`
([home-model.md](home-model.md#orientation)). Enter it once in the **Calibrate** sheet from a declination chart
for your area; it is 0 until then. The sheet also asks where the value is from (a chart or model, or measured on site), which is stored as its provenance. Saving stores it as the home's setting (`PUT /api/homes/:homeId/settings`, [userdata.md](userdata.md#home-settings)), on top of the home file from git, so the sync on every deploy keeps it; it shows in the home's history and can be undone. The app never works it out from a location, and never asks for one.

### Calibrating

Steel, appliances and wiring bend a compass indoors, often by several degrees and differently from room to
room. **Calibrate** (in Sensor mode) corrects for it: point the phone at one of the listed doors or windows of
the room and tap its name, and the offset becomes the difference between where the compass says you look and
where that opening is in the model. Dragging the view never changes it.

The offset is shown in the bar, kept **per device** (in the browser's local storage, not in the home), and
**Reset** clears it. On a phone the sheet opens at the bottom, over the movement pad; its head with the offset,
**Reset** and **Done** stays in reach while the rest scrolls.

### What is stored with a photo

In Sensor mode, the photo's view is the one at the **tap on the shutter** (or, with the camera
app, on the button that opens it). The camera app hides the page, and afterwards the phone is usually tipped towards you while you read the
sheet and type a note; so the view goes back to where it was at the tap and the phone stops driving it until
the sheet is closed; the bar says "held for the photo" meanwhile (not "paused", which is the page in the
background). The arrow buttons in the sheet adjust the pose from there.

Every photo taken while walking stores a **sensor snapshot** next to its pose
([photos.md](photos.md#sensor-snapshot)): whether the heading was measured by the compass or set by hand,
whether the tilt came from the phone, the raw angles, the accuracy, and the declination and offset that were
applied. Only orientation: nothing about where the phone is. A photo taken in By hand stores
`source: manual` and no tilt.

### Checking it on real phones

`compass-smoke.sh` (see the end of this page) covers all of this with mocked sensor events. What only a real
phone shows is this list, to be run on **Android Chrome** and **iPhone Safari** at `?walk=first`, standing in
the home:

1. **Switch and permission.** Is there one **📱 Sensors / ✋ By hand** switch, on By hand? Tap **Sensors**.
   iPhone: a permission prompt must appear; allow it. Android: note whether one appears. Is Sensors lit?
2. **Tilt.** Hold the phone upright: the walk options should show "Tilt level" or a few degrees. Tip it down towards the floor and up
   towards the ceiling. Does the view follow, the right way round, and stop near straight up and down?
3. **At rest.** Hold it still for ten seconds. Does the view tremble?
4. **Heading.** Turn slowly through a full circle. Does the view turn with you, the same way, without jumps,
   also when passing north?
5. **Does it face the right way?** Stand in the corridor and point the phone at a door you can identify in
   the model. Is that door in the middle of the view? Note how many degrees it is off and to which side.
6. **Calibrate.** Open **Calibrate**, point at that door, tap its name. Is it centred now? Walk to a second
   room and check another door: how far off is it there?
7. **Touch only walks.** In Sensor mode, drag on the view sideways and up and down: does the view stay put?
   Push the pad up: do you walk where the phone points? Left and right: do you sidestep,
   without turning?
8. **Landscape.** Turn the phone to landscape, both ways. Does the view still face where the camera points,
   and does tilting still work? Does nothing overlap (bar, switch, minimap, pad, camera button)?
9. **Compass rose and minimap.** Do the compass rose and the minimap turn as you turn?
10. **By hand.** Tap **By hand**. Move and turn the phone: does the view stay still? Do dragging and
    the pad's left and right turn and tilt the view?
11. **Accuracy.** iPhone, Sensor mode: is "±N°" shown, and does it change when you wave the phone in a figure
    of eight?
12. **Away and back.** Switch to another app and back, and lock and unlock the phone. Does Sensor mode
    resume?
13. **Capture.** In Sensor mode, take a photo and save it. In the gallery, does its detail say "Heading
    measured by the phone", and does its view cone (with a ring) point the way you faced?
14. **Refused.** iPhone, in a fresh tab: tap **Sensors** and refuse the permission. Is there a clear message,
    is the switch back on By hand, and does dragging work?
15. **Remembered.** Leave walk mode and enter it again, and close and reopen the tab: Android should come back
    in Sensor mode by itself; an iPhone in By hand until **Sensors** is tapped.
16. **Minimap.** Walk through two rooms and up or down the stair: does the map show the right level, room
    (highlighted), position and facing? Tap it: does it enlarge, switch between **⬆ Heading** and **N North**
    (and remember it), and shrink on a tap? With **📍 Move**, tap a free spot: does the figure go there, and is
    a wall refused?
17. **Camera in the page.** Tap the camera button: is the browser's camera prompt shown once, then the back
    camera's picture, the right way up, also in landscape? Take a photo and save it: is it sharp, and does
    the gallery show it with its pose? Then try **📱 Camera app** and **🖼 Gallery** from the viewfinder.
18. **Back from the camera app.** In Sensor mode, walk somewhere, open **📱 Camera app**, take a photo and
    press OK. Does the sheet show the photo? If the browser reloads the page instead, does it come back
    walking at the same spot, in Sensor mode (Android), with a message to take the photo again?

## Sharing and moving

Walk always shares where it is: from the moment walk mode opens, the figure's floor position, heading and level go
to the live feed of the home ([live.md](live.md)), so other signed-in viewers see a marker move with it, in Orbit
and in Walk. There is no button for it. Leaving walk mode removes the marker at once; a closed tab or a lost
connection removes it within 5 s. When the feed cannot be reached, walking goes on and the bar says "Sharing is
not available right now".

**Moving** in the walk bar (`walk/WalkMoving.tsx`) has two modes, shown only where the browser offers WebXR AR
(Chrome on an ARCore phone):

- **Pad**, the default: the touch pad, the keys and the drag to look, as above.
- **Automatic**: the phone's camera walks the figure. It starts the same AR session as Locate on the measurement
  page ([android.md](android.md#locate-the-measurement)) from the figure's place, without its measurements:
  the screen shows the home as Locate draws it, with the cats and the doors. The phone's walking position, its
  cats and the doors it sees are shared as in Locate with sharing on.

### The HUD in Automatic

Automatic shows the HUD of Pad over the camera picture, without the touch pad:

- **Top left:** Orbit, Walk options and the Moving switch, then where the figure is and one line of guidance
  from the session (point at the floor, walk on, the room, whether the position is shared).
- **Top right:** the minimap, with the scene clock below it.
- **Bottom:** Overview and the camera button. There is no touch pad and no drag to look: the phone's tracking
  gives the position, and a tap on the enlarged map places nothing.

How it works:

- **One element shows during AR.** WebXR's DOM overlay shows one element and its subtree over the camera and
  hides the rest of the page. That element is the HUD's own root (`.walk-hud`, `root` in `LocateOptions`); the
  session's guidance goes into `.walk-ar` inside it. The scene clock is the viewer's, so while walking it is
  drawn into the HUD's `.walk-clock` (`hud/clockOutlet.ts`, a portal): it keeps its place below the minimap and
  is inside that root too. It is not drawn while the camera inside the page is open (`hideClock`), and it is
  hidden under the enlarged map and, on a phone held upright, under the Requests list.
- **The figure follows the phone.** Every frame with a tracked position, the session calls `onPose` with the
  figure there: position and heading from the tracking, the tilt from the phone. `walk.track()` puts the figure
  there and tells the HUD at most every 250 ms, by itself (`walk/figureFeed.ts`): it does not wait for a page
  frame, which a browser may hold back during AR. While poses come, the walk's own frame announces nothing, so
  the HUD renders four times a second, not with every pose. The minimap, the place in the bar and the HUD's
  `data-x`, `data-z` follow. While the
  position is not tracked the figure stays at the last tracked one. The compass and tilt sensors are held for as
  long as Automatic runs.
- **Pad in the switch ends the session,** and so does leaving for Orbit. Walk goes on in Pad from where
  the phone was last tracked. A session the browser ends (the back gesture, 15 minutes, an error) does the
  same, and after an error the bar says why it stopped.
- **Overview ends the session first,** then switches to the overview: the 3D view is not visible during AR.
- **The 3D view draws nothing during AR.** While an AR session covers the page (`scene/arCovers.ts`, counted from
  the session's start to its end), the page's viewer holds its frame loop (`scene/pauseFrames.tsx`) as for the
  camera inside the page, and draws one frame when the session ended.
- **The camera button takes the photo from the session's camera picture** (`camera-access`, `walk/arPhoto.ts`,
  `android-measure/locate/xr-photo-camera.ts`): one tap, no viewfinder. Its pose is the tracked pose
  at the tap, and its field of view is the one of the session's view, not a guess from the lens. While the
  capture sheet is open the figure holds still, so the pose can be adjusted; it follows the phone again when
  the sheet closes. A session without `camera-access` says "No photo: the AR session gives no camera picture" in the bar. So does a tap that gets no camera frame within 3 s, as while tracking is lost.
  The photo's height is the figure's eye height, as for every photo, not the phone's.

On a phone (ARCore, Chrome), check: the HUD stays where Pad has it, also in landscape and beside the camera
cut-out; the minimap's dot and the place follow while walking; a photo is upright and its overlay fits; Pad,
Orbit and Overview each end the camera picture; the sound-effect drawings of a pressed control may be missing
during AR, the controls work without them. After **Save photo** the sheet says that the model's picture is kept
while the camera picture and the tracking go on, and the gallery then shows the pair.

## Minimap

A small top-down map of the figure's level in the bottom right corner, above the camera button, in first
person and in the overview. It is drawn as SVG from the plan (the same rooms, walls, doors, windows and stairs
the 3D view is built from), so it costs no second 3D render and draws nothing while the figure stands still.

- **What it shows:** the room outlines with their names, the room the figure is in highlighted, walls, doors
  (brown), windows (blue), the stairs that start or end on this level, fences and gates on the ground level,
  the figure as a dot with a cone for where it looks, and the open photo requests as camera icons turned the way the
  photo should look (the one being answered filled).
- **Which level:** the figure's level; it changes half-way up the stair, together with the cutaway. Outdoors it
  shows the level nearest to the ground.
- **Tap it** to enlarge it to the whole level. The enlarged map fills its sheet: the level is fitted to the
  sheet's own width and height as the map is turned, with a small margin, and the room names are drawn over the
  request marks, the photos' cameras and the pets, never under them. There: **Heading up** (the map turns so the figure always looks
  up) or **North up** (true north up, from `building.northBearing`; the arrow in the corner always points
  north), remembered per device; the **Photos on the map** button shows the cameras of the level's photos; **Move** then a tap on the
  map puts the figure there, only on a free spot of a floor (the same rules as walking; a wall or a void is
  refused). A tap on the map or **✕** makes it small again.
- **Placement:** above the camera button, so it never covers the pad, the camera button,
  the bar with the mode switch, or the compass rose, in portrait and landscape and within the safe areas. It
  steps aside while the capture, calibration and request sheets are open; the request hint moves above it.

## Photo requests

The **Photo requests** switch in the walk options (Pad and Automatic; on by default, remembered per device) shows
or hides the request cameras and their cones, the request marks on the minimap and the request hint. The list of open
requests stays in the HUD; with the switch off, the request chosen there (**Go there**, **Answer this**) is shown
again, and the capture sheet offers only that one. Switched off, the **Requests** button stays and is crossed
out, named "Requests (n), hidden", with the tooltip "Photo requests hidden: the list still opens", so the state
shows without opening the walk options.

The **Requests** button beside the camera button carries the number of open requests as a badge. It opens the
list, titled **Photo requests (n)**, with an ✕ named "Close photo requests" at its upper right; the ✕, the
button pressed again and **Go there** close it. The list lies beside the controls and never on them: above the
movement pad and the buttons upright and on a desktop, between the pad and the buttons on a phone held across.
Each request shows its reason in normal weight with its first line bold, shortened to two lines; **more**
beside a longer one shows it whole and **less** shortens it again. A long list scrolls under its title, and the ✕
stays in reach. The list and the walk options are open one at a
time; held across, the walk options open beside the movement pad.

## Escape while walking

Escape closes one layer of walk mode at a time, the top one first, and gives the focus back to the control that
opened it: the camera inside the page, then the compass calibration, then the Requests list, then the walk
options (and the enlarged map, which is never open with one of these). Only with none of them open does Escape
leave walk mode. A photo just taken is a task, not a layer: while its sheet is open Escape neither discards the
photo nor leaves walk mode; **Save photo** and **Discard** end it. **Discard** of a photo not yet saved asks
first, with the paper question "Discard this photo?" (`hud/ask.tsx`): **Keep it**, the button with the focus,
keeps the sheet, and only **Discard** in the question drops the photo. The order is `topWalkLayer` in
[`apps/web/src/walk/walkLayers.ts`](../apps/web/src/walk/walkLayers.ts); its place among the viewer's other
layers is `escapeLayer` in [`apps/web/src/keys/escape.ts`](../apps/web/src/keys/escape.ts).

## What blocks the figure

The rules live in [`apps/web/src/walk/world.ts`](../apps/web/src/walk/world.ts), pure geometry with unit tests on
the real home:

- **Surfaces carry it**: level floors, stair treads, terrain patches and outbuilding floors. It stands on the
  highest surface within one step (0.4 m) of its feet. That makes stairs, outdoor steps and gentle slopes work;
  a higher drop, a void (the stairwell seen from above) or a slope steeper than about 31° stops it. Under a stair
  flight it needs headroom: it goes under the upper flight as far as the treads overhead are higher than it is
  tall.
- **Blockers stop it**: walls, fences, a stair's railing, outbuilding walls and the home's furniture standing on the floor,
  wherever they overlap its body in height (a raised piece from its elevation up: the microwave on the worktop).
  Pieces on a wall or under the ceiling (wall cabinets, shelves, the radiator, lights) never block it: it walks
  under them. **Doorways are open** (`door` and `french-door` openings; windows and garage doors
  are not), a boundary without a wall (kitchen to corridor) needs nothing, and a fence of kind `gate` is open.
- A piece blocks with its **footprint's shape** ([adding-piece-type.md](adding-piece-type.md)), not its box: a round
  table is round, and the corner bathtub leaves the floor in front of its rounded apron free. The shower blocks
  with its glass, whatever its step.
- It slides along what it touches instead of sticking.

The figure is 0.44 m wide and 1.7 m tall with its eyes at 1.6 m. It starts just inside the first entrance that
is a door (`apartments[].entrances`), else at an entrance stair, else in a room of the lowest level.

Level changes come from the stair treads alone: half-way up, the figure counts as being on the upper level, and
the cutaway and the photo's `levelId` follow.

## Taking a photo

1. Walk to where you stand and look the way you look. Press the camera button: the camera opens **inside the
   page** (the browser asks once for the camera). Press the round shutter. **📱 Camera app** and **🖼 Gallery**
   are there too, and are what is left when the camera is not allowed or the browser has no camera access.
2. The sheet shows the photo, where the figure is, a note field and tags. The arrow buttons move the figure by
   10 cm or turn and tilt it by 5°, for fine corrections.
3. **Save photo** uploads it with the figure's pose **at that moment**: position (eye height), yaw, pitch, level
   and the camera's horizontal field of view. A progress bar shows the upload; if it fails, the photo and the
   note stay and **Try again** repeats it.
4. Afterwards **Update pose** corrects the pose of the saved photo from the figure's current pose.
5. The sheet then says that [the model's picture](#the-models-picture) from there is kept, or why it was not.

### The model's picture

Every photo saved in walk mode keeps a second picture: the 3D model drawn from the photo's pose, with its field
of view and in its shape, so the two can be compared side by side in the gallery
([photos.md](photos.md#the-models-picture-of-a-walk-photo) has what is drawn and how it is stored).

- **The pose is the photo's.** The render is made from the pose the photo was saved with: the pose kept at the
  tap on the shutter (`shutter()`, also for the camera app and the gallery, `keepPending`), plus what the
  sheet's arrow buttons changed before **Save photo**. Where the figure is afterwards does not matter.
- **After the photo, never before.** The render starts when the photo's upload has answered. It takes a moment
  on a phone, and the walk goes on meanwhile; **Done** does not cancel it.
- **The 3D view is held for one frame.** For the shot the whole building is drawn as in first person, the
  markers and the figure are hidden, the canvas is sized to the photo's shape and drawn once at the `fast`
  tier, then everything is put back. In the overview the cutaway is gone for that moment.
- **In Automatic the same render runs while the AR session goes on.** The session draws into a canvas and a
  WebGL context of its own (`android-locate`), so the viewer's renderer is free under it. The shot is drawn
  into the viewer's canvas by one direct call (`drawNow`), not by a page frame, which a browser may hold back
  during AR; its wait for the viewer's GPU polls a timer for the same reason; nothing of the session is touched. The alternatives were worse: a render after AR ends would
  come minutes later or never (a closed tab), and a second renderer would build the whole home twice in a
  phone's memory. A render that fails says so in the sheet; the session and the photo stay.
- **A failure is shown, the photo is kept:** in the sheet with **Try the model's picture again**, and in the
  walk bar once the sheet is closed.

### Why the camera is inside the page

A phone browser may throw a tab away while it is in the background, and a camera app in front of a heavy 3D
page is exactly that. When the camera app returns, the browser loads the page afresh: the photo it handed back
is gone, and so was the walk (seen with Samsung Internet on a Galaxy S23). So:

- the camera button opens the camera **inside the page** (`getUserMedia`, `CameraView.tsx`): the page never
  goes to the background. The shutter takes the camera's full-resolution still where the browser offers
  `ImageCapture` (Chrome, Samsung Internet), otherwise the video frame at the stream's full size;
- while any camera is open the 3D view stops drawing, which leaves the phone more memory;
- walk mode is kept for the tab in `sessionStorage` (`walkSession.ts`): the view, the figure, the camera
  mode, the note and tags being typed, and, while the camera app is open, the pose and sensors of the tap.
  After a reload the page comes back walking there (also over `?walk=` in the address, which a reload keeps)
  and, if a photo was on its way, says that it was lost and asks to take it again. Leaving walk mode forgets
  it. Sensor mode comes back by itself where the browser grants the sensors without a tap (Android); an
  iPhone needs a tap on **Sensors** again. A walk kept before the camera modes existed reads its Heading or
  Tilt as Sensor mode.

If an upload fails, the sheet keeps the photo, says why (no connection or an expired sign-in included) and
offers **Save a copy on the phone** before trying again.

When an agent or the owner has [asked for a photo](photos.md#photo-requests), the spot shows as a camera on a
tripod with its view frustum and the request's question appears when the figure reaches it. The sheet then offers "Answers the
request"; saving with it ticked fulfils the request. See [Browsing photos](photos.md#browsing-photos).

Before the upload the browser scales the photo to at most 2560 px and re-encodes it, which keeps uploads around
1 MB and already drops the file's metadata; the api strips metadata again. A see-through PNG is put on white. If the browser cannot decode or encode the photo, the file itself is uploaded: its metadata then travels to the api (over HTTPS, behind the sign-on), which strips it before anything is stored. The photo's time is the file's own time, which the camera sets at the shot. The field of view comes from the
35 mm focal length in the photo's EXIF data when present (the only value read from it), otherwise from this
phone's last photo taken here with a main-camera value (never a gallery pick) or a typical phone camera (26 mm), and from the picture's size as shown (upright or
across; [photos.md § Field of view](photos.md#field-of-view)).

## Code

| Part                                  | Where                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------- |
| Walkable world, collision, start pose | `apps/web/src/walk/world.ts`                                              |
| Figure, input mapping, pose maths     | `apps/web/src/walk/figure.ts`                                             |
| Frame loop, keyboard, follow easing   | `apps/web/src/walk/useWalk.ts`                                            |
| Sensor maths, camera modes            | `apps/web/src/walk/orientation.ts`, `useCompass.ts`, `calibration.ts`     |
| Minimap                               | `apps/web/src/walk/minimap.ts`, `Minimap.tsx`                             |
| Controls                              | `apps/web/src/walk/WalkHud.tsx`, `WalkControls.tsx`, `Joystick.tsx`       |
| Requests list, what Escape closes     | `apps/web/src/walk/WalkRequests.tsx`, `walkLayers.ts`                     |
| Capture sheet (lazy chunk `capture`)  | `apps/web/src/capture/CaptureSheet.tsx`                                   |
| The model's picture of a photo        | `apps/web/src/capture/poseRender.ts`, `scene/useModelShot.ts`             |
| Camera inside the page                | `apps/web/src/capture/CameraView.tsx`                                     |
| Walk kept across a reload             | `apps/web/src/walk/walkSession.ts`                                        |
| Figure and camera in the 3D scene     | `apps/web/src/scene/WalkRig.tsx`                                          |
| Rooms seen, furniture left out        | `apps/web/src/scene/roomVisibility.ts`, `roomSight.ts`, `RoomCulling.tsx` |

The frame loop runs outside the canvas and only the controls re-render while the figure moves; the 3D scene
reads the figure from a ref every frame.

**Light.** In first person the rooms are lit by their own lamps: the lamp pool (`docs/mobile.md` § Battery and
heat) gathers around the figure's eyes, and the daylight of the studio environment is lowered to 0.3 under the
ceiling. **No light follows the figure:** a room is lit by the daylight that reaches it and by its placed
fixtures, and a room without a fixture stays as dark as that leaves it. Through the windows the backdrop is a
vertical gradient. The sun, the environment and the exposure are the same wherever the figure stands. Walking
from room to room dims the lamps that fall out of the pool and brightens the ones that come in, by where the
figure is and never by a timer, so nothing switches at a doorway or on the way out of the house, and no shader
is compiled (`docs/design/realistic-render.md` §6.4).

**What is drawn.** In first person the furniture of rooms behind walls is left out of the view's draw: the
eye's room, the rooms it sees through open doors and openings, and from the staircase its rooms on every level
with their neighbours (`docs/design/realistic-render.md` §10.5). Walls, doors, windows and everything outside
are drawn as in the orbit view, and shadows and room reflections see every piece.

**Tiers.** Walking moves the view, so in "Automatic" (a phone's default) its frames are fast ones; when the
figure stops, one beautiful frame refines the view (`docs/mobile.md` § Battery and heat). `walk-smoke.sh` checks
both.

## Testing on an environment

With `S=.claude/skills/my-home-environments/scripts`:

- `$S/walk-smoke.sh staging`: the movement pad, the minimap and the stair
- `$S/compass-smoke.sh staging`: Sensors and By hand with mocked sensor events
- `$S/camera-smoke.sh staging`: taking a photo with a fake camera, each shot's photo and then its model render
  (both answered in the browser, nothing stored), and a reload
- `$S/light-smoke.sh staging`: the light through an inner door and out of the apartment, at noon and at dusk:
  the picture's brightness and its stops a metre between stops, the settled frame against the last one drawn
  while moving, no light at the eye (the limits that block are in `brightness.mjs` `BLOCKING`)
- `$S/mobile-smoke.sh staging`: the phone layout around it (docs/mobile.md), and the Requests list and the walk
  options upright and held across (`walk-requests.mjs`, with six requests answered in the browser)
- `$S/screenshot.sh staging --viewport 390x844 --path '/?walk=first' --pad 0,-44,3m`
