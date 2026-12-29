# Named views

Three views of the home are one link away (design: `docs/design/realistic-render.md` §7). Each is a camera, what
is shown, a light rig and a backdrop. They are in the **Views** control of the **Views** panel (the eye in the
lower right corner of a desktop and in a phone's stage tools, or **Views** in Tools; the same name for its button,
its title and its sheet) and in the address.

| View              | URL                                                  | Camera                                                    | Shows                                              |
| ----------------- | ---------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------- |
| Isometric cutaway | `?view=cutaway&level=<levelId>`                      | Perspective, 20°, from high in the south-east of the plan | The levels up to that one; cut walls capped dark   |
| Cross-section     | `?view=section&look=north\|east\|south\|west&at=<m>` | Perspective, 25°, level with the middle of the house      | The whole house and plot, cut by a vertical plane  |
| Eye level         | `?view=eye&room=<roomId>&look=<degrees>`             | Perspective, 70°, 1.6 m above the floor                   | The room from inside, the whole house, ceilings on |

- A parameter that is missing or names nothing of the home takes its default: the lowest level; the first room
  of the level that is modelled inside, looking to its farthest corner. `look` is in degrees clockwise from plan
  north (`-z`).
- The eye stands back from the middle of its room, towards the wall behind it, so the view takes in the room.
  Dragging looks around.
- A view, a focus and a level are shown at once, without a camera flight; with reduced motion the drag stops
  when the finger lifts (`docs/mobile.md` § Accessibility).
- A named view hides the compass letters and the room names, stands in a white studio (`studio-light`) and puts
  the plot on a neutral ground that fades into the backdrop. Nothing beyond the plot is modelled.
- **The level of a cutaway** is chosen on the level button (`LevelControl.tsx`, the one place to choose a level):
  in a cutaway, also one left by orbiting, it cuts again at that level and writes `level=`; opening a cutaway
  link shows its level on the button. **Roof** leaves the cutaway and shows the whole house. **Cutaway** opens on
  the level the button shows, and **Free** keeps that level on the button.
- **Leaving a view:** turning or zooming the camera, or changing what is shown under Show / hide (such as
  **Hide a level**, which hides single levels), leaves the view: the address drops its parameters, and the
  letters and names return. Its light, backdrop, ground and cut stay until **Free** in the Views control or
  **Reset view** beside Views, which also show again what was shown before.
- `?view=` combines with `?quality=`. With `?focus=<useId>` the view gives its look and its field of view and
  the camera frames the use. With `?walk=` the walk comes first and the view opens when the walk is left.

## The cutaway's focus

A cutaway is always focused on its level, on every level; there is no switch and no parameter for it.

- The camera fits the level's walls with 0.6 m around them, from the same side. The outer walls that face the
  camera end 0.9 m above the floor, the inner walls at 1.2 m, and the outer walls behind keep their height. Every
  top and every wall end the cut opens is drawn pale. A window or door in a lowered wall ends at the cut: its
  parts are shortened to it, and those above it are not drawn.
- The site is not shown: the terrain, the outdoor areas, the fences, the outbuildings and what is placed outside
  the level's walls. The Souterrain is below the ground on the camera's side, so the ground would stand in front
  of its lowered walls.
- Furniture is never cut. What hangs on a wall is shown where a wall still stands behind its foot, and what
  hangs from the ceiling is not shown.
- It is a way of drawing only: the house, the seed and what is saved are not changed, and the builder draws the
  lowered walls from the same model (`buildHome`'s wall cuts).

## The section

`look` is where the camera looks; `at` is how far the cut is from the building's near face along that
direction, in metres (the middle when omitted). The **Cut at** slider of the Views control moves it; the camera
stays. Looking from another side keeps the cut the same share of the way through the house.

- One clipping plane cuts every material of the home, shadows included. The programs with the cut and those
  without are each compiled ahead the first time they are needed, while the frame before stays on screen (a
  section link compiles the cut ones first); after that, switching the section off and on compiles nothing.
- **Caps:** what the plane cuts open is closed by a stencil cap: `cut.dark` for walls, slabs, the roof, stairs,
  fences, outbuildings and furniture, `soil.plain` for the terrain. Where a wall stands in soil the wall's cap
  wins. Glass is cut and stays open; floors and lawns are flat and need no cap. A level that is hidden is not
  capped.
- The cut and its caps stay when the view is left by orbiting, until **Free** or **Reset view**.

## Save image

**Save image** in the Views control draws the view as it is once, in the beautiful tier (whatever the quality
setting), at twice the canvas size and at most 3840 px wide, without compass letters, markers or handles, and
downloads `my-home-<view>-<yyyymmdd-hhmm>.png` (`<view>`: `cutaway`, `section`, `eye` or `free`). An exported
image is a render of the model: it holds no photo and no location.

## Render

**Render**, next to it on a desktop, makes a path-traced still of the view: the one tier with bounce light. While
it is on, **Save image** saves the still. `docs/render-mode.md` has what it needs and what it does.

## Backdrop

`sky` (the flat blue of the free view), `studio-light` (white, the named views' default) and `studio-dark`
(charcoal: daylight on a dark ground, not an evening). Chosen in the Environment tab of the Views panel, where it is one of
the graphics settings remembered on the device (`docs/graphics.md`), or by `?backdrop=sky|studio-light|studio-dark`
for a visit. Without a choice each view has its own: the named views `studio-light`, the free view `sky`.

## Cut caps

The top of a wall is a cut face: it is drawn with the `cut.dark` finish. It is drawn while the level above (or
the roof) is hidden, a cutaway, and hidden under it: the tops are a draw group of their own (`cut`), so nothing
is rebuilt when the cutaway changes. Drawn under the wall above, a dark top lay edge-on in the facade and
showed there as a dotted line at every floor. A window sill is not a cut. The builder gives each wall its top
faces (`WallFace` with `part: 'top'`, items `<wall id>/top-<n>`).

## Info-tip images

Each control of the Views panel with a visual effect has two comparison images of one pose, its setting off (or
low) and on (or high). They are renders of the model, never photos, made by CI for each release and served by
its web image as static files under `/info-tips/<control>.off.webp` and `.on.webp`, 640 × 400; nothing of them is
in git or in the first load.

- **The poses** are one list, [`apps/web/info-tips/poses.json`](../apps/web/info-tips/poses.json): per control
  a named view (the camera), why it shows the effect best, and each side's label and the graphics settings (or
  stored choices) it sets over the base. Every pose renders from the same base (a preset, the beautiful tier, a
  fixed time of day unless the pose sets its own, the step-down off) at 800 × 500 pixels on a day fixed by
  `day`, so a release's images change only when its rendering does.
- **Which controls have one:** `image` in [`apps/web/src/info-tips/controls.ts`](../apps/web/src/info-tips/controls.ts),
  the list of every control of the five tabs. A control whose effect is not in the 3D view (the graphics card,
  the Advanced tab), is seen only in a Render (the render mode's settings) or only after a move (dynamic
  lighting) has none, and so has one the runner cannot draw (below).
- **The shooter**, [`tools/info-tips/shoot.mjs`](../tools/info-tips/shoot.mjs), runs the built api on PGlite
  (migrated and released with `home.json` and its seed first, so the furniture and lamps are there) and the web
  app (`vite preview`) on the runner, opens each view once in Chromium on SwiftShader, and for each side
  writes its settings to the browser's storage: the open view follows it as it follows another tab, and is
  loaded again only when it draws nothing new within 5 s. It waits for the settled frame, shoots the viewport
  with everything but the 3D view hidden and writes WebP into the folder info-tips of `apps/web/public/`, which git ignores. `--only a,b` shoots
  single poses.
- **In CI** the action [`info-tips`](../.github/actions/info-tips/action.yml) runs it in `publish`, before the
  web image is built, and in the pull request's job `info-tips` ([ci.md](ci.md#what-a-pull-request-runs)).
- **The offline checks:** `apps/web/src/info-tips/poses.test.ts` (every control with an image has one pose, and
  each pose sets only settings that exist, in a view of the home), `node tools/info-tips/check.mjs <folder>`
  (both images of every pose, WebP at the size of the list, the two not the same picture, nothing else; run by
  the shooter and by the web image's build with `INFO_TIPS=required`), and the tests in `tools/info-tips/`.
- **A pose whose two images come out the same** fails the check: move it where the effect shows. A picture with
  almost no variation (a spread under 0.03: a white or black frame) fails the shooter.
- **Contact-hardening shadows** have no image: the runner's software GPU draws a blank frame with them on.
- The poses stand in the kitchen, the bath room, the corridor, two cutaways and the section, not in the living room:
  there the runner draws a white frame once the room's own light is on.

## Info tips

Every control of the five tabs has an ⓘ beside it, `InfoTip` in
[`apps/web/src/info-tips/InfoTip.tsx`](../apps/web/src/info-tips/InfoTip.tsx), on `sakuga-tooltip`. It opens on
hover with a mouse, on keyboard focus and on a tap; Escape closes it, and a screen reader reads its text as the
button's description.

- **The text** ([`tips.ts`](../apps/web/src/info-tips/tips.ts)) says what the control does and what it costs, and
  for an option a preset sets, what each preset sets (from `PRESET_VALUES`).
- **A control with a visual effect** shows its two images side by side, each with its label; they load the first
  time the tip opens. On a large screen (at least 1000 × 700) a Split wipe switch lays one over the other with a
  line to drag or a slider to move. A control without a visual effect shows its text only.
- `apps/web/src/overlay/ViewPanel.tips.test.tsx` opens all five tabs and fails on a control without a tip.

## Where the code is

| Part                                               | File                                                         |
| -------------------------------------------------- | ------------------------------------------------------------ |
| The views: URLs, cameras, what is shown            | `apps/web/src/views/named.ts`                                |
| The Views control                                  | `apps/web/src/views/ViewsControl.tsx`                        |
| The ground, the depth range of a far camera        | `apps/web/src/views/Stage.tsx`                               |
| The section's plane, held by every material        | `apps/web/src/finishes/planes.ts` (main chunk)               |
| The cut and its caps                               | `apps/web/src/views/SectionCut.tsx`, `views/caps.ts`         |
| The cutaway's focus: walls, openings, furniture    | `apps/web/src/views/focus.ts`                                |
| The image export                                   | `apps/web/src/views/exportImage.ts`, `views/ImageExport.tsx` |
| The lazy chunk `render-views` (all of the above)   | `apps/web/src/views/render-views.ts`                         |
| Opening, leaving and resetting a view, the address | `apps/web/src/home-viewer/Viewer.tsx`                        |
| Wall tops as cut faces                             | `apps/web/src/builder/wallFaces.ts`, `builder/drawList.ts`   |
| The info-tip images: poses, shooter, check         | `apps/web/info-tips/poses.json`, `tools/info-tips/shoot.mjs` |
| The info tips: controls, texts, the tip            | `apps/web/src/info-tips/`                                    |

The chunk is asked for when the viewer opens and is not part of the main chunk
(`apps/web/bundle-budget.json`). Until it is here the viewer is complete without named views; a capture of a
`?view=` link waits for it (`canvas[data-frame="settled"]`).
