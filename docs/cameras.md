# Cameras

A PTZ camera is a catalogue type drawn from a model ([catalog.md](catalog.md#a-type-drawn-from-a-model)) whose
head pans and tilts, with a digital zoom. The first is `electric.emeet-pixy`, the EMEET PIXY webcam. The view
from a camera, its panel and its frustum build on what this document describes.

## The capability

A camera type carries `camera` (`CameraCapability`, `packages/shared/src/catalog/camera.ts`):

| Field         | The PIXY's       | What it is                                                                       |
| ------------- | ---------------- | -------------------------------------------------------------------------------- |
| `pan`         | −150° to +150°   | how far the head turns either side of the base's front                           |
| `tilt`        | −80° to +90°     | how far the head tilts below and above the horizontal                            |
| `zoom`        | 1.0 to 1.5       | the digital zoom, as a factor of the widest view                                 |
| `fovDiagonal` | 73°              | the diagonal field of view at 1.0×                                               |
| `aspect`      | 16:9             | the picture's width over its height                                              |
| `lensNode`    | `lens`           | the model's node the camera looks from                                           |
| `pivots`      | from the GLB     | where the model's `pan`, `tilt` and `lens` nodes sit, in metres in its own frame |
| `sources`     | the public specs | where each number comes from (below)                                             |

A second camera model is a second type with its own capability, not a code path. The catalogue refuses a camera
without a model, a range that is none, a zoom below 1, a field of view outside 0° to 180°, and a home parameter
that is missing or does not span the camera's own range. A test holds the pivots to the manifest's nodes
([models.md](models.md#a-rigid-model-with-nodes)).

## The state

The PTZ state is `{ pan, tilt, zoom }` (`PtzState`, `packages/shared/src/model/ptz.ts`):

- **pan** in degrees from the base's front, which is the placement's facing, positive clockwise seen from above,
  as the plan's headings are ([home-model.md](home-model.md));
- **tilt** in degrees above the horizontal, negative below it;
- **zoom** as a factor, 1 the widest.

`ptzWithin(camera)` is the schema of one camera's states and refuses one beyond its limits; `clampPtz(state,
camera)` brings a state within them. `fovAt(zoom, camera)` gives the horizontal, vertical and diagonal field of
view: 73° read as the diagonal at 16:9 is 65.7° × 39.9° at 1.0×, and a digital zoom z narrows it as
fov(z) = 2·atan(tan(fov/2)/z), 46.6° × 27.2° at 1.5×.

## Where the state lives

At **runtime only**, per viewer: `ptzStore` (`apps/web/src/cameras/ptz-store.ts`) keeps a state per camera, keyed
by its use id, clamps what it is given, and starts each camera at its home position. Nothing saves it, and a
reload starts again at the home position: until the real camera reports its state, a saved one would be a
fiction every viewer shared.

## The home position

What is saved is the **home position**, as the type's basic parameters `homePan` (an angle), `homeTilt` (an
angle) and `homeZoom` (a factor), 0°, 0° and 1 by default, each spanning the camera's range. They are saved with
the placement like any other parameter, validated by the `@my-home/shared` schemas on the web and in the api, and
exported into the seed: no route of their own. The piece page's playground turns its preview's head to them.

## Selecting a camera and its panel

- **Select:** a click or tap on a camera selects it, as on any piece; **Cameras** in Tools lists the home's
  cameras by name and selects one without finding it in 3D, from the keyboard too; `?camera=<useId>` selects it
  and opens its panel like `?focus=`, and `?camera=<useId>&ptz=<pan>,<tilt>,<zoom>` also sets its state, for links
  and checks (three numbers, the zoom positive, clamped to the camera's limits). An unknown id shows "Not found in
  this home" (`home-viewer/focusLink.ts`).
- **Where:** selecting a camera opens the furniture panel's inspector, its **Selected** area, on the desktop, and
  the Furniture sheet on a phone ([mobile.md](mobile.md#sheet)), upright and sideways.
- **The PTZ panel** (`overlay/PtzPanel.tsx`) works in view mode: it changes only the runtime state. Each axis has a
  slider and two step buttons: **Pan** −150° to 150° with ◀ ▶ in 5° steps, **Tilt** −80° to 90° with ▼ ▲ in 5°
  steps, **Zoom** 1× to 1.5× with − and + in steps of 0.1. Each reads as a number and a unit ("Pan 35° right",
  "Tilt 10° down", "Zoom 1.2×"). A step button at its limit is disabled. **Home** returns to the home position;
  in edit mode **Set as home** saves the current state as the placement's `homePan`, `homeTilt` and `homeZoom`
  (whole degrees, the zoom in its 5 % steps), an edit with its undo like any other.
- **Keys,** while the panel has the focus: ← → pan, ↑ ↓ tilt (a focused slider takes its own arrows), `+` and
  `−` zoom, `Home` returns home. Escape closes the panel as it closes any surface; while the camera is looked
  through, it first leaves the view.
- **HUD:** the panel is made of the HUD's slider, icon button and button, so every control works with the effects
  off and with reduced motion, and each is a target of at least 44 px.

## Looking through a camera

- **Look through,** in the PTZ panel, shows what the camera sees, rendered from the 3D model: the viewer's camera
  goes to the lens (`lensView` in `cameras/look.ts`, from the lens pose and `fovAt` of the zoom), through the same
  rig as a photo's **View from here** ([photos.md](photos.md)). The frame is 16:9, letterboxed in the stage, and
  the field of view is fitted to it (`matchingVerticalFov`), so what the frame shows is what the camera would see
  at any window size: 65.6° across at 1× and 46.5° at 1.5×.
- **Inside the cabinet:** the near plane is 2 cm, so a camera standing in a glass-door cell sees the cell's glass,
  its frame and its shelf, and the room through the glass; the glass panes are closed boxes, drawn from inside too.
  The camera's own selection is not drawn while it looks, and the photo markers are hidden.
- **Turning it:** the PTZ panel stays in use over the view. A drag in the frame pans and tilts by the field of
  view it covers, and the view follows the hand; a pinch or the wheel zooms; all within the camera's limits. On a
  phone the sheet folds down and a compact bar of step buttons and **Home** lies over the view.
- **Leaving:** its ✕ ("Close camera view"), Escape, or **Leave this view** in the panel. One first-person view
  at a time: a walk, a photo's **View from here**, a named view chosen, a link or **Cameras** entry that focuses a
  piece, or the camera deleted or undone leaves it too, and **Look through** ends a photo's view. A named view
  shown before it waits and comes back after it. The viewer's camera goes back where it was.
- **Cost:** one view of the same scene, no second render target; it draws on demand, so a still view costs
  nothing.
- **Links:** `?camera=<useId>&look=through` opens the view, with `&ptz=` for its direction.

## The camera's picture

- **The picture:** while a camera is selected, a picture of its view sits in the lower right corner of the stage,
  above the corner's controls (`overlay/CameraInset.tsx`), so the head can be steered and its view seen at once,
  without leaving the orbit view. It is 16:9, up to 320 px wide and 30 % of the stage on a desktop, up to 224 px
  and 35 % on a phone held sideways, and never taller than 40 % of the stage (`insetRect` in `cameras/inset.ts`);
  where that leaves it under 120 px wide, it is not shown.
- **Where it is off:** on a phone held upright, where **Look through** fills the view instead
  ([mobile.md](mobile.md#stage-tools-and-tools)), on the fast quality tier ([graphics.md](graphics.md)), and
  while a camera is looked through.
- **Controls:** a click on it opens **Look through**. Its ✕ ("Close camera picture") hides it, and **Picture** in
  the PTZ panel shows or hides it; the device remembers the choice as the stored value `my-home.camera-inset` (`cameras/insetChoice.ts`)
  (version 1, a boolean, shown when unset or unreadable).
- **Drawing:** the same scene is drawn from `lensView` into a target of the picture's size with its own depth
  buffer, since the frame's shaded and still targets have none, and copied into a scissored corner of the frame's
  render target with the still sum's shader (`scene/cameraInset.ts`), before bloom and the output pass, so it is
  graded as the view is and links no new
  program. The camera's frustum is hidden while it is drawn. It draws only in frames the view draws anyway, and
  asks for one only when the camera's state, the stage's size or the choice changes, never on every frame.

## Which camera is which

A camera's id is its **use id** (`souterrain-emeet-pixy-1`), and its name is the placement's name. A link to a
real camera maps its id to a use id in that bridge's configuration, outside the repo
([AGENTS.md](../AGENTS.md#privacy)).

## The lens pose

`lensPose(placement, state, camera)` gives the lens's position and its forward, right and up vectors in the
home's coordinates. It goes through the model's chain: the placement's turn and the model's half turn
([catalog.md](catalog.md#a-type-drawn-from-a-model)), then `pan` about its pivot, `tilt` about the head's axis,
and the `lens` node. At rest the camera looks along the placement's front. The head in 3D, the view from a
camera and its frustum all use this one function; a test holds the model layer's turned nodes to it.

## In 3D

The model layer turns each camera's `pan` node about y and its `tilt` node about the head's axis to the camera's
state in `ptzStore`, or to its home position while it has none. A change draws one frame on demand.

While a camera is selected, its **view frustum** shows what it sees in the scene (`scene/CameraFrustum.tsx`): four
edges from the lens in the HUD's accent and translucent sides in its ink, 1.5 m long, from the lens pose and
`fovAt` of the zoom, as wide and high as the camera's frame. It follows pan, tilt and zoom live and is rebuilt
only when the state or the placement changes, with the photo markers' line and basic materials, and it takes no
clicks. While the home has a camera, the same two materials stay in the scene on empty geometry, so the view's
warm-up links their programs and selecting or turning a camera links none. It stops at its length, not at the first wall. Deselecting hides it, and so does any view from a lens: a
camera looked through or a photo's **View from here**.

## The numbers and their sources

They are named constants (`PIXY_PAN_DEGREES` and the others in `camera.ts`) with each one's source in
`sources`. Measurements on the real camera replace them when they are taken.

- **Pan:** 310° in all
  ([Digital Camera World](https://www.digitalcameraworld.com/tech/webcams/emeet-pixy-dual-camera-ptz-4k-webcam-review-keeps-you-in-the-picture-at-all-times),
  [Mighty Gadget, launch specs](https://mightygadget.co.uk/emeet-launches-pixy-worlds-first-dual-camera-ai-ptz-4k-webcam/));
  the control daemon documents −150° to +150° ([emeet-pixyd](https://github.com/LarsArtmann/emeet-pixyd)).
  The type uses ±150°.
- **Tilt:** 180° in all (launch specs); the daemon gives −90° to +90°, and below about −80° the head covers its
  own lens, as the daemon's evaluation of the camera found. The type uses −80° to +90°.
- **Zoom:** 1.5× digital, none in 4K mode (launch specs); the daemon gives 100 to 150 %. The type uses 1.0 to 1.5.
- **Field of view:** 73° ([Gadget Flow spec sheet](https://thegadgetflow.com/product/emeet-pixy-4k-ai-webcam/specs/)),
  not said whether horizontal or diagonal. Webcam specs usually quote the diagonal, so the type reads it as the
  diagonal at 16:9.
