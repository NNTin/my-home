# Furniture

Each home has **one set of furniture**: its placements, stored per environment in the database (`userdata.placements`,
[userdata.md](userdata.md)) and **versioned in git as the home's seed** (`data/homes/home.seed.json`). The viewer
saves each change of a piece at once ([§ What an edit saves](#what-an-edit-saves)). Every saved change of a piece
is a history entry with its actor, so agents can read, change and undo it too (`uses.sh`, see `SKILL.md`). New furniture and fixtures are catalogue types in git ([adding a
type](adding-piece-type.md)), reviewed by PR; their placements and basic parameters never go into `home.json`.

## A placement

```json
{
  "id": "souterrain-bed-1",
  "homeId": "home",
  "typeId": "furniture.bed",
  "name": "Bedroom · Bed",
  "levelId": "souterrain",
  "roomId": "souterrain-bedroom",
  "position": { "x": -4.05, "z": 2.06 },
  "rotationY": 0,
  "mounting": "floor",
  "elevation": 0,
  "params": { "width": 1.8 },
  "version": 3,
  "createdAt": "2026-11-18T00:00:00.000Z",
  "updatedAt": "2026-11-18T00:00:00.000Z",
  "trash": null
}
```

- `roomId` is derived from the position; a create or update body takes none. `trash` is `null`, or
  `{ "removedAt", "purgeAt" }` for a placement in the trash. Under the ceiling (`mounting: "ceiling"`) a body takes
  no `elevation`, or 0.

- `position` is the centre on the plan in metres (x east, z south, as in the [home model](home-model.md));
  `rotationY` is in radians, counter-clockwise seen from above.
- `mounting` (`floor`, `wall` or `ceiling`) and `elevation` (the height of the bottom above the level's floor, in
  metres) say how it hangs ([§ Mounting](#mounting-walls-and-ceilings)); an api from before them answers neither,
  read as `floor` and 0.
- `typeId` is a catalogue type ([adding a type](adding-piece-type.md)); `params` holds only its basic-parameter
  overrides (sizes, colour). Invalid or stale ones are ignored when drawing.
- The server gives the id (`<apartment>-<type>-<n>`, never reused) and, unless one is sent, the name
  ("<Room> · <Type>", numbered when taken). The room is derived from the position.
- Placements reference the building **only by id**. One whose type, level or room is gone is **kept**: the panel
  lists it under **Needs attention** (as where-used does: `needs-attention`); one on a missing level is hidden
  from the 3D view and can be moved to the current level with one click.

The API (`/api/homes/:homeId/placements`, history and undo) is in [userdata.md](userdata.md).

## Outdoor pieces

Patio and garden pieces (kind `outdoor`: the pergola, garden table and chairs, planters, shrubs and rose bushes,
dry-stone piles, stepping stones, …; [adding a type](adding-piece-type.md)) are placements like furniture, outside the
rooms:

- `levelId` is the level of the apartment whose garden or patio it is (`souterrain` for the souterrain patio);
  `roomId` is `null`. The server names it after the outdoor area it stands in ("Souterrain patio · Lean-to
  pergola"; outside every area, the level's name) and gives the usual id (`souterrain-pergola-1`).
- It **stands on the ground at its position**: the terrain's surface there (the patio, a step of the sunken entry,
  the slope of a bank), not the level's floor. Its `elevation` lifts it from there. Nothing is too high outdoors:
  there is no ceiling over it.
- It shows whatever the cutaway, as the terrain does, blocks the walking figure like furniture (an open piece, a
  pergola or a stepping stone, does not), and moves within the outdoor areas (not on the roads) in edit mode.
- The **Add** panel starts in the room it was asked for, else the selected room, else the room the view is
  centred on, else the level's first; the new piece is selected and the camera frames it, as `?focus=` does.
- The **Add** panel and **Place** on the piece page put a new piece in a room, so they do not offer outdoor types
  yet: agents place them (`uses.sh staging --allow-write place --type garden.pergola --level souterrain --at X,Z
--rotation-deg D`) and export the seed, as for any placement.
- No database change: placements already allowed `roomId: null`.

## What an edit saves

One chair in a Git-managed home, step by step:

| You               | In the viewer                | In the database                           | After a reload of the page   | After the next deployment |
| ----------------- | ---------------------------- | ----------------------------------------- | ---------------------------- | ------------------------- |
| move the chair    | the chair is at the new spot | the new spot, and an entry in its history | the chair is at the new spot | **the seed's spot again** |
| `Ctrl+Z` (↶ Undo) | the chair is back            | the old spot, and an undo entry           | the chair is back            | the seed's spot           |

A change of a piece in the viewer is saved at once, one piece at a time, as every write of a piece is: the
viewer's Edit mode, a piece page's **Save**, **Place**, **Remove**, **Restore** and **Undo**
([catalog.md](catalog.md#uses-on-the-piece-page)), and a direct call of the api (`uses.sh`, `POST`/`PATCH`/
`DELETE /placements`). There is no furniture review: **Review changes** is the
[layout geometry's](userdata.md#layout-revisions) only. Saved is not kept: on staging, as on any Git-managed
home, a saved edit is lost at the next deployment unless it is exported (`seed.sh staging export`) into a pull
request to `data/homes`. For a home whose layout is app-managed the last cell is different:
[what survives a deployment](deployment.md#what-survives-a-deployment).

## Saving in the web app

`apps/web/src/placements/`: `usePlacements` loads `GET /placements?include=removed` into the editor and hands
every edit to `PlacementSync` (`sync.ts`), which writes it through
[the save path](userdata.md#the-save-path-of-the-page): a create, an update with only the fields that changed
and the `version` it read, or a removal. Every edit of the panel and the scene goes this way: place, move,
rotate, mount, height, duplicate, delete and a piece's parameters (an update with only `params`).

- A drag is saved when it ends, not while it moves.
- A new piece gets the server's id and name; a removed one goes to the 30-day trash.
- Until its write is answered, a change waits in an outbox in localStorage (`my-home:placement-ops:<homeId>`):
  offline it is tried again, signed out it waits for the sign-in, and a reload sends what the outbox holds.
- A piece changed elsewhere since (another tab, an agent) is not overwritten: the stale `version` is refused,
  the viewer shows the piece as it is now and says "Changed elsewhere". The same holds for an outbox change on
  load.
- When the tab becomes visible again and nothing is waiting to be saved, the placements are reloaded, so an
  agent's edits show up.

### History and undo

Every saved change of a piece is an entry of its history on the server (`uses.sh history <id>`, the piece
page's History). The viewer's undo and redo (`Ctrl+Z`, `Ctrl+Shift+Z` or `Ctrl+Y`, ↶ ↷) walk this tab's own
saved changes, newest first (`placements/sessionUndo.ts`): an undo is `POST …/history/:entry/undo`, itself an
entry (`action: undo`), and a redo undoes that undo. One undo is one saved write of a piece: a duplicate and its
move are two. A change made elsewhere later on the same fields is not undone: the viewer says "Changed again
later" and shows the piece as it is. Undo across sessions is on the piece page.

## Opening overrides in the house

`placements/useOpeningOverrides.ts` loads `GET /api/homes/:homeId/opening-overrides` and passes them to
`buildHome(model, overrides)`: a frame colour or a sash count set through the API (`uses.sh set`) shows in the house.
Invalid or stale overrides are ignored by `effectiveParams`.

## Selecting pieces, piece pages and `?focus=`

- A tap or click on a window, door, roof window or gate (not in walk mode) selects it: the furniture panel's
  **Selected** area (on a phone, a chip at the top of the 3D view) shows its name, its type and **Open piece
  page** → `/catalog/<kind>/<typeId>?home=<id>#use=<useId>`. It glows for 2 s. Only what is in front counts: a
  click on a wall does not pick the window behind it.
- A selected piece of furniture has the same link (desktop: in the panel; phone: ⓘ in its floating toolbar).
- `/?focus=<useId>` frames a use: the cutaway goes to its level (with the roof for a roof window), the camera looks
  at it (from outside for exterior pieces, from above into the cutaway for interior doors and furniture), and it is
  selected. An exterior door or window is looked at straight along its wall, from outside at 25°; where the ground
  rises above that line within 4 m (a souterrain window in a light well), it is looked at from its room instead, as an
  interior use. An interior use is looked at from a side where no wall of its level stands in front of it
  (`placements/clearSide.ts`): the nearest such side to the usual one at 60°, else from 75°. An unknown id shows "Not found in this home". `?walk=` wins when both are given.
- A selected **camera** shows its PTZ panel in the **Selected** area, in view mode too: its pan, tilt and zoom
  change no stored data. `?camera=<useId>` selects it as `?focus=` does, and `&ptz=<pan>,<tilt>,<zoom>` also sets
  its state; **Tools** lists the cameras ([cameras.md](cameras.md#selecting-a-camera-and-its-panel)).

```sh
S=.claude/skills/my-home-environments/scripts
$S/screenshot.sh staging --path '/?focus=souterrain-kitchen-window&hints=off'
```

### Curtains

- A click or tap on a curtain selects its window, as one on the window does. The **Selected** area of a window
  with a curtain (on a phone, a second row of its chip at the top of the 3D view) has a **Curtain** slider from
  Open to Closed, in view mode and in edit mode; `C` ("Open or close the curtain") opens or closes the selected
  window's curtain, in walk mode too. One window use is one curtain: a pair of panels (`curtain: both`) moves
  together, two uses move each on its own.
- A selected window's curtain also slides by hand in the 3D view (not in walk mode): press one of its panels
  (the left button, or one finger) and drag it along the rod. Its leading edge moves with the pointer, projected
  onto the rod's line on screen, from where it was grabbed, between open and closed; the folds follow, and the
  release keeps the value. The first click or tap only selects the window, so a stray touch while looking around
  moves nothing; a panel behind a wall, or another window's, leaves the press to the orbit. The cursor over a
  selected window's panel is `ew-resize`. While it slides the orbit is held (`scene/orbitHold.ts`, beside what
  turns the orbit off for a walk or a look through a camera). The slide ends, and lets the orbit go, when its
  pointer lifts or is cancelled anywhere, a second finger touches, the window is deselected (Escape, a walk,
  measuring, a look through a camera), or the window changes or goes (an undo, a delete).
  The canvas's `data-curtain` gives the selected panel's open and closed leading edge and a point to press on it,
  in CSS pixels of the canvas (`x,y x,y x,y`), for the smokes (`scene/curtainPressReadout.ts`). It is there only
  while the panel rests, with `data-curtain-at` the closed fraction it rests at; the check aims once that is the
  state the slider shows. Its
  `data-curtain-press` says what the last press did: `slid the panel`, `covered by …` (what is drawn in front of
  the panel and how far), `never reached the panel` (it missed, or a nearer piece took it), `not a primary press`,
  `not on the canvas`, `no travel near the press`, or `cancelled by the browser`; the curtain check names it beside the slider's label.
  `never reached the panel` goes on with what the ray under the pointer met:
  - the first thing drawn and not cut away by the section: a piece's id and type, furniture's placement id, or a
    shell batch's key, with its finish, distance and point; and how many hits the section cut away;
  - where the ray meets the panel, or that it misses it; the panel's world bounds and how far it is closed;
  - the press in CSS pixels, the camera's pose, and for how many frames the camera and the panel held still;
  - the aim the check pressed at (`data-curtain-aimed`, which the check writes): how many frames ago the page
    showed it, the camera's pose then, and whether the panel's points moved since;
  - the published states `boot`, `view`, `models`, `nav`, `curtains` and `tier`.
- The panels follow a drag of the slider, and spring to a value the key sets in about 0.6 s; with reduced motion
  (`docs/graphics.md`) they jump. They are meshes of their own beside the window's: a change builds only those
  panels again, from the fold function, never the house. The frame governor is `moving` (source `curtains`)
  while one moves, and `data-app-curtains` says `moving` or `still` (`docs/published-states.md`).
- It is not saved: `apps/web/src/curtains/curtainState.ts` keeps `useId → closed` for the page's life, from the
  effective `curtainClosed`, and writes no override, placement, history entry or local setting. A reload starts
  from the seed again; the seed's value changes as every seed value does (`uses.sh set`, the export, a pull
  request), so staging stays as git has it while the views are shot.

## View mode and edit mode

Every visit starts in **view mode**, so a stray click, drag or touch cannot change anything. There an item (or a
window, door or gate) can still be selected to inspect it (name, type, link to its piece page, photos), the camera,
walk mode and the photo tools work as always, but nothing is dragged, rotated, placed, removed or changed: the
Furniture panel offers no "Add to …", Undo, Redo, rotate, duplicate, delete, height, mounting or parameters, the keyboard
shortcuts below do nothing (except `Escape`), the phone has no floating tools, and the piece page (see
[the catalogue](catalog.md)) has no editor, Place, Remove, Restore or Undo. **View mode writes nothing**: notes
(add, edit, delete), photo links (**Link a photo…**, **Unlink**) and a photo's note and tags in the photos panel
are shown read-only, with "Press Edit to …" where their controls are in edit mode.

**Edit** (the painted switch in the desktop's lower right corner, in the stage tools on a phone, and in the header
of a piece page: one `EditToggle`, with one look) turns **edit mode** on; on the desktop the furniture panel opens
with it. While it is on, a pink frame around the view (a border on a layer over the 3D view, `.viewer.editing .stage::after`)
and an "Edit mode" badge at the top centre say so. **Done** leaves it (a drag in progress is put back).

The mode is not stored: a reload or a new visit starts in view mode again. Moving around inside the app
(viewer, catalogue, a piece page and back, which are no reload) keeps it. It is a UI safety, not authorization:
the api is unchanged (an agent with the right scope still writes notes, links and tags). The state is `editMode/editMode.ts`; the scene's `editable` prop and the viewer's
`editing` gate dragging, and every editing command checks it as well.

## Editing

In [edit mode](#view-mode-and-edit-mode), the **Furniture** panel (the Furniture tab of the sheet [on a phone](mobile.md)) adds items to the highest
level shown by the cutaway ("Add to …"), in the selected room. It offers every furniture and fixture type: on the
floor (furniture, kitchen units, the fridge, the microwave at its worktop height), on a wall (wall cabinets, the
wall shelf, the radiator) and under the ceiling (downlights), as [§ Mounting](#mounting-walls-and-ceilings)
says. A search field over the list keeps the types whose name, category or id holds what is typed, as the
catalogue's search does. Click an item to select it, drag it to move it (a wall piece along its wall) and drag the blue ring to
rotate it (in the chosen step, or freely). Touch works the same way;
[on a phone](mobile.md#touch) the ring is wider, the selected item's tools (rotate, duplicate, delete, piece page)
float next to it, and a long press on an item opens the panel.

| Key                       | Action                                     |
| ------------------------- | ------------------------------------------ |
| `R` / `Shift+R`           | rotate by one step (⟲ / ⟳)                 |
| `Delete` / `Backspace`    | delete the selected item                   |
| `Shift+D`                 | duplicate the selected item                |
| `Ctrl+Z`                  | undo                                       |
| `Ctrl+Shift+Z` / `Ctrl+Y` | redo                                       |
| `Escape`                  | one layer: close what is open, or deselect |

The keys come from the viewer's one action list (`apps/web/src/keys/actions.ts`, `docs/design/hud-v2/hotkeys.md`):
`Ctrl+D` is left to the browser (a bookmark); `Backspace` deletes too (a Mac laptop has no forward `Delete`). Tools →
Keyboard shortcuts lists them all and changes them; `?` opens it. The table gives the defaults.

(`Cmd` instead of `Ctrl` on macOS.) Moves are constrained and snapped in this order:

1. **Grid** (optional, 10 cm).
2. **Walls** (optional): within 25 cm of a wall face the item moves flush against it, and a
   `back`-snapping type that is within 12° of facing away from the wall is turned to line up; a
   second wall at an angle pulls it into the corner.
3. **Stay inside the apartment**: the footprint must stay within the rooms of the apartment it is
   in (the building footprint on levels without rooms); a move that would leave it slides along the
   boundary.
4. **Nothing impossible**: an operation whose result the geometry check refuses
   ([§ The geometry check](#the-geometry-check)) does not happen. A drag stops where the piece last could stand, and slides along a wall or a piece that blocks one direction; a
   duplicate with no place next to the original takes the nearest free one;
   placing, turning, duplicating, a new height or mounting change nothing. The viewer says why in a notice (for
   a drag, when it ends): "The bed stands in the wall …". A piece that already stands wrong (written past the
   editor) can still be moved, as long as the move adds no new problem, for it or for another piece.
5. **A raised piece rests**: one that stands on the floor at a height (a microwave, a rack on the stair landing)
   takes the height of what is under it when it moves, a worktop, another piece or a stair, and comes down to the
   floor where nothing is.

Items whose footprint overlaps a wall or another item **at the same height** are highlighted in red (they can
only come from outside the editor): a wall cabinet above a base cabinet is fine, one lowered into it is not.
Window parapets count as walls for what stands on the floor; doorways do not. A raised piece bumps into the
wall pieces that reach into its lowest 40 cm (the lintel over a window, not the window).

### A loose piece

A type may have a **loose piece** ([adding a type](adding-piece-type.md)): the nesting coffee tables are one
placement whose square table moves on its own. It is selected, listed, saved, exported and undone with the
set, as one placement.

- In edit mode, dragging the loose piece moves only it; the small ring round it turns it (in the rotation step,
  or freely). The rest of the set stays put. Dragging the rest moves the whole set, and the big ring turns it.
- The move writes the loose piece's offset (centimetres) and turn (whole degrees) relative to the set into the
  placement's parameters (`sideX`, `sideZ`, `sideTurn` for the tables), like any other change of
  parameters, so once saved, the seed's export keeps it. The piece page's per-use editor shows them as sliders.
- The geometry check takes each part of the set: the loose piece may not stand in a wall or in another piece,
  but the two parts of one set may stand over each other.

### A piece's parameters

In edit mode the Furniture panel of a selected piece shows its basic parameters (colour, size, count, choice, …):
the fields of the piece page's per-use editor (`apps/web/src/panels/ParamControls.tsx`, with the type's labels), each
with "Type default", or "Overridden" and **Reset to type default**. The RGB light colour keeps its own button
([§ The colour of an RGB light](#the-colour-of-an-rgb-light)), the only parameter of the phone's compact
inspector. The fields are a lazy chunk of their own (`param-controls`, `apps/web/src/panels/param-controls.ts`),
which the viewer loads when a piece is selected in Edit and the piece page when it opens.

- A change shows in the scene at once and is saved like a move: a slider or a colour dragged is saved once, when
  it is let go, as an update of the placement's parameters, and one `Ctrl+Z` undoes it
  ([§ Saving in the web app](#saving-in-the-web-app)).
- A value set back to the type's default is dropped from the placement's parameters.
- The shared schema of the type's basic parameters (`basicOverridesSchema`) judges each value in the viewer before
  it is saved (`apps/web/src/panels/paramValue.ts`; a refused one is said under the fields) and again in the api when the
  change is saved: a parameter the type does not have, or a value outside its range, changes nothing.
- The piece page's per-use editor stays; it saves at once too.

### The colour of an RGB light

A type whose light is RGB names its colour parameter in its catalogue metadata (`light: { rgb: 'lightColor' }`,
[adding a type](adding-piece-type.md#an-rgb-light)); the hutch's and the low cabinet's LED strips are such lights.

- In edit mode the Furniture panel of a selected RGB light shows its colour: a button with a swatch opens the
  colour wheel (a hue ring around a saturation and brightness square, and a hex field). It loads with its own
  lazy chunk the first time it opens.
- A drag on the wheel colours the strip and its light live and is one step of the history ("Light colour") when
  it ends; each key on the wheel's sliders and a hex confirmed with `Enter` (or by leaving the field) is a step
  of its own. A hex that is not `#rgb` or `#rrggbb` is refused and changes nothing.
- The colour is a parameter of the placement: saved like any other, kept by the seed's export,
  shown on the strip (it glows in that colour) and in the light it casts.
- The piece page's playground and per-use editor show the same wheel for that parameter; the preview there is
  lit by the piece's own lights.
- Keys: the hue slider turns by 1° (`Shift`: 10°, `PageUp`/`PageDown`: 15°); the square's slider moves
  saturation with `←`/`→` and brightness with `↑`/`↓` (`Shift`: 10 %). With Effects off or reduced motion the wheel
  works the same, without its reactions.

## Mounting: walls and ceilings

A placement is fixed to the **floor**, a **wall** or the **ceiling** (`mounting`), at an `elevation`: the height of
its bottom above the level's floor. A new one gets its type's (`mountingsFor`, `defaultElevation` in
`packages/shared/src/model/mounting.ts`): a wall cabinet hangs on a wall at 1.33 m, the microwave stands on
the floor at 0.90 m (on the worktop), a downlight hangs under the ceiling. A ceiling piece only hangs under a
ceiling; every other piece may stand on the floor or hang on a wall.

- **On a wall**: its back (local -z) is against a wall's face. The editor hangs it on the nearest wall within
  1 m, turned to it (and pulled into a corner within 25 cm), whether or not "Snap to walls" is on; a drag
  slides it along its wall and moves it to another wall only when that one is clearly nearer; it never leaves a
  wall. A duplicate goes next to it on the same wall. Switching a piece to **On a wall** hangs it on the
  nearest wall, or, with none within 1 m, at the first free spot on a wall of its room (else nothing changes).
- **Under the ceiling**: it hangs at the ceiling over its position: the level's clear height, or a lowered
  ceiling or a box where the home model has one (`ceilingHeightAt`, [home-model.md](home-model.md)): 2.15 m
  under the corridor's suspended ceiling, 2.00 m under the box. It has no elevation of its own (always 0).
- **Height**: the selected item's **Mounting** (floor or wall) and **Height above the floor** in cm are in the
  panel (Enter or leaving the field applies it; one undo step); on a phone the toolbar's **▲ ▼** move it 5 cm. A
  piece must not reach above the ceiling over it: the editor raises it at most until its top meets the ceiling,
  a drag stops before a lower ceiling, and the api refuses a create or a change that would (422, unless it
  already did). A piece outside every room of its level (a satellite dish on the facade) has no ceiling over it.
- **Walking**: pieces on a wall or under the ceiling never block the figure ([walking.md](walking.md)).
- **Ceiling lights** (the Views panel's View tab; off by default, remembered per device): a ceiling light is a
  piece under the ceiling whose type gives light (the downlight). While the switch is off its body is not drawn,
  casts no shadow, hides nothing and cannot be picked, in the 3D view and in a rendered still; its light, the
  lamp's colour, a room switched off and the room probe stay as they are (the probe's and the reflections'
  captures still see the body). A selected ceiling light (a piece just placed, one chosen in the list) is drawn
  anyway, so it can be edited.
- **Needs attention** (panel and where-used): a wall piece whose back no longer touches a wall ("hangs on no
  wall (its wall is gone or moved)", e.g. after a git change of the floor plan), a ceiling piece outside every
  room ("no ceiling over it"), a piece reaching above the ceiling. Nothing is moved by itself.
- **API and seed**: `POST`/`PATCH /placements` take `mounting` and `elevation` (0 to 10 m); a mounting the type
  does not allow or an elevation under the ceiling is a 400. The api does **not** check that a wall piece's back
  touches a wall (agents place it flush themselves, `uses.sh`); one that does not is saved and listed under
  needs attention ("hangs on no wall"). Both are in the history ("raised to 145.0 cm above
  the floor", "mounted on a wall → on the floor") and are undone like the position. The seed has them only when
  not on the floor at 0 ([deployment.md](deployment.md#the-seed-comes-from-git)). Agents: `uses.sh … place|move
--mount M --elevation-cm CM`.

The logic is plain TypeScript in [`apps/web/src/editor/`](../apps/web/src/editor/) (`item`, `placement`,
`snapping`, `history`, `editorState`, `operations`), unit-tested without three.js; the plan maths, the floor
plan and the collisions are the shared check's ([§ The geometry check](#the-geometry-check)). The R3F layer in `scene/FurnitureLayer.tsx` only turns
pointer events into floor-plane coordinates. `furniture.resolve()` (`catalog/furniture.ts`) is cached per type
and params, since collision checks and snapping resolve every item on each pointer move.

## The geometry check

A position comes from photos, and no rule can say where a sofa belongs. What can be checked is that it is
**possible**. One check does that, `createGeometryCheck(model)` in
[`packages/shared/src/model/placement-check.ts`](../packages/shared/src/model/placement-check.ts), for the seed in
CI, the commit hook, `seed.sh export`, the api and the editor. Each finding names the placement, its type, the
rule and what it hits (`describeGeometryIssue`).

| Rule            | A placement fails when                                                                                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `room`          | an indoor piece's footprint, turned as it is, is not wholly inside the rooms of its level (a wall piece on the outer face of the facade is in none); a raised piece at a window board's height may stand on that board, in the window's niche |
| `wall`          | its footprint overlaps a wall by more than 5 mm (`COLLISION_TOLERANCE`); a doorway is no wall, a parapet is                                                                                                                                   |
| `overlap`       | two pieces overlap in plan and in height, unless the catalogue lets the two types share space or one stands wholly in a cell of the other                                                                                                     |
| `wall-mount`    | a wall piece's back is not against a wall's face (`wallBehind`: within 3 cm, turned to it); the message gives the nearest wall within 1 m (`WALL_MOUNT_REACH`)                                                                                |
| `ceiling-mount` | a ceiling piece is outside every room, so under no ceiling                                                                                                                                                                                    |
| `support`       | a piece on the floor at a height has nothing under it: no piece, no cell's floor, no window board and no stair step or landing whose top is at its bottom, within 3 cm                                                                        |
| `ceiling`       | a piece reaches above the ceiling over it (`heightFitIssues`)                                                                                                                                                                                 |
| `ground`        | an outdoor piece is not wholly on the home's outdoor areas (a road is ground too: a kerb stands on its edge)                                                                                                                                  |
| `building`      | an outdoor piece reaches into the footprint of the building or of an outbuilding                                                                                                                                                              |
| `opening`       | **warning**: a piece stands in a door's opening                                                                                                                                                                                               |
| `door-swing`    | **warning**: a piece stands where a hinged door's leaf swings (the quarter circle of its width, on the side and the hinge of the door's parameters)                                                                                           |

A window board is part of its window, not a piece: `windowBoards`
([`window-boards.ts`](../packages/shared/src/model/window-boards.ts)) gives each wall window's board in plan as its
piece draws it, from the frame to 3 cm past the wall's room face, its top 2 cm over the sill. A pot on it stands in
the window's niche, outside the room's outline, and passes `room` and `support` at that height; the editor offers
the height (`restingHeights`) to a piece whose centre is on the board, not to one that only reaches its edge.

A **cell** is the inside of a piece that other pieces stand in, declared on its catalogue type (`cells`,
[adding-piece-type.md](adding-piece-type.md)): each cube of a cube tower (`furniture.cube-tower-doors`,
`furniture.cube-tower-open`) and the inside of the storage tray (`furniture.storage-tray`). A cube behind a glass
door is two cells, below and above its glass shelf, both behind the door's pane; a cube with a drawer or a door
insert is none, the insert fills it. A cell is a box: the cube less its boards, from its floor to the board or
shelf over it. The tray's cell is its inside, from its bottom up, open above: what stands in it may rise past its
rim, and the cube around the tray still bounds it.

- `support`: a piece whose bottom is at a cell's floor stands on it, like on a worktop.
- `overlap`: a piece that fits wholly in a cell, inside its walls, on or over its floor and under its top (within
  5 mm), does not overlap the piece the cell belongs to. One that reaches out of it, sideways, through the front
  or through the shelf over it, still does. A piece in a tray in a cube overlaps neither.
- `restingHeights`: a piece that fits in a cell in plan and whose bottom is within the cell's height rests on the
  cell's floor, not on the top of the piece around it nor on anything at or over the cell's top; so a piece moved
  within a tower stays in its row. One wider than a tray rests on its rim.

It is a rule of the catalogue: there is no list of placement ids.

A piece cannot sink under its floor: the schema refuses a negative `elevation`. A piece without a footprint (a
rug, a pergola, a kerb) overlaps nothing, as in the editor.

- **Two types that share space** are declared on the catalogue type, `sharesSpaceWith: [{ with:
'furniture.dining-table' }]`, with the reason in its texts (`shares`, [adding-piece-type.md](adding-piece-type.md#the-texts)),
  and reviewed like any type.
  It holds both ways. There is no list of placement ids anywhere: a placement that fails is moved, or the rule
  is wrong and is changed for every placement.
- **CI**: `home-seed.test.ts` runs the check over every `data/homes/*.seed.json` and fails on an error;
  `placement-check.test.ts` has a failing and a passing placement per rule on the fixture home, and the dry-stone
  pile as it once stood in the east facade (`test-fixtures/rock-pile-in-the-facade.json`).
- **`pnpm check:seed`** (`packages/shared/scripts/check-seed.ts`, about 2 s) is the same check as a command: it
  is part of `pnpm lint`, and the commit hook runs it when a file of `data/homes` is staged. It prints warnings and
  exits 1 on an error.
- **`seed.sh <env> export`** runs it on what it exported and prints the findings on stderr (exit 6 on an error),
  before a pull request is opened.
- **The api reports and does not refuse**: `PUT /api/homes/:homeId/seed` answers the findings as `geometry` in
  the home's entry of its report, and the release job logs each as a warning
  (`release: home "home" seed geometry error (reported, not refused): …`). Production never fails a deploy on a
  seed that CI accepted. The import may refuse once a release has shown no finding on staging and production;
  the deploy sync stays a report, since CI is its gate.
- **The editor** asks the check before every operation ([§ Editing](#editing)); a property test
  (`operations.property.test.ts`) runs random operations and holds that each is refused with a reason or adds no
  finding.
- **Warnings**: no placement of the seed stands in a door's opening or in a leaf's swing. They become
  errors when that has held over the next seed changes.

What it cannot tell: that a piece stands at the wrong wall. That is the photo workflow (`my-home-photo-modelling`).
