# Workflow details

## Finding photos

- `photos.sh <env> list` returns metadata, newest first.
  - `pose.position` is the eye (floor + 1.6 m in walk mode). `yaw` is in radians, counter-clockwise from −z;
    heading = −yaw in degrees, clockwise from plan north (`fetch.sh` prints it).
  - `sensors.source` is `manual` when the owner set the heading by hand, which so far is every photo.
- Search by place, not only by the ids an issue lists: `--near X,Z,R` and `--level`. Photos taken for one issue
  (e.g. windows) often show the room of another (e.g. the corridor) from new angles.
- `photos.sh <env> get <id>` and `sensors <id>` give the full record. There is **no EXIF**: the server strips it,
  so the focal length comes from the stored `fovH` or from calibration.
- Uses to work on: `uses.sh staging list --home home` (filter by `typeId`) gives the ids, names, rooms and
  `effective` params.

## Looking at photos

- `fetch.sh --grid` writes `<id>.jpg` (long side 1600) and `<id>.grid.png`. The grid has a line every 100 px,
  every 5th red, labelled in **original** pixels.
  - The image reader shows big images scaled down (e.g. 1920×2560 as 1500×2000). Read positions through the grid
    labels, not the displayed pixel position, so the numbers can go straight into `measure.py`.
- `grid.sh --crop WxH+X+Y --zoom 200` shows small details (hinges, handles, unit joints) at full resolution, with
  labels still in original pixels. `convert a.jpg b.jpg +append side.jpg` puts several crops side by side.
- Mirror check: facing south (+z), plan east (+x) is on the **left** of the image; facing north, it is on the
  right. Write down "left = larger x" or "left = smaller x" before matching openings to model ids.

## The app's model render

A photo taken in walk mode has a picture of the model from its pose, made by the app at the shutter
(`docs/photos.md` § The model's picture of a walk photo). It is the same view as `overlay-shots.sh`'s
`<id8>-model.png`, and it is there already.

- **Find it:** `ai-image.sh staging list --source photo:<photo-id> --kind model-render` (the my-home-ai-images
  skill's script). Take the newest; `download <ai-id>` saves `<ai-id>.webp` and `<ai-id>.json`.
- **Use it only while it still shows the model you are judging.** Its `params.commit` is the commit that drew
  it. Compare it with the deployed one (`env-status.sh staging`): when the model of the photo's surroundings
  changed in between (`git log <commit>..HEAD -- data/homes apps/web/src/builder`), shoot with
  `overlay-shots.sh` instead.
- **Use it only for the pose it was drawn from.** `params.pose` must equal the photo's pose now
  (`photos.sh staging get <photo-id>`); after a `pose.sh set` it is stale. The app's gallery says so too.
- **What it is not:** it is no overlay (compare it side by side with the photo, or shoot the overlay), it is
  always the `fast` tier (no ambient occlusion, plain edges), and a photo from before the feature, or one whose
  render failed, has none.

## View from here and the overlay

- There is no URL parameter for it. `overlay-shots.sh` drives the gallery: `/?home=…&panel=photos&hints=off`,
  the thumbnail `.thumbnails .thumbnail:has(img[src*="<id>"])`, **View from here**, then **Lay the photo over the
  3D view** at an opacity of 0.5. Both shots show the 3D view alone: the whole interface is hidden.
- Use a desktop viewport (1440×1080, the default). Below about 900 px wide, the phone sheet covers half the view.
  SwiftShader needs long screenshot timeouts, which the script sets.
- On the agents' machine `overlay-shots.sh` takes about 6 minutes a photo and holds the heavy slot all along: a
  batch of 20 blocks every install and test for two hours. Shoot only the poses that settle a question, a few at
  a time; a night photo or a pose far off measures nothing.
- The overlay is good for gross errors (an opening missing, a wall in the wrong place, a door on the wrong side).
  It is not good for centimetres: the opacity is low-contrast, and the stored poses are hand-set (heading, pitch
  and the default `fovH` are often off by 10–20°; see [measuring.md](measuring.md#stored-poses)). If the overlay
  is off everywhere by the same amount, suspect the pose, not the model. Calibrate it with `measure.py`, store
  the result with `pose.sh` (an agent edit with a reason, undoable) and shoot again; name the change in the
  report.

## Photo requests

`photo-requests.sh staging create --reason TEXT --at X,Z --heading-deg H [--pitch RAD] [--level ID] [--room ID]
[--subject use:<id>|type:<id>]`

- **Inside:** add `--level` and `--room`. Stand about 1.7–2 m from the inner wall face, facing the subject. The
  pitch is about atan((target height − 1.6) / distance). Use pitch ≈ +1.2 to look at the ceiling (downlights).
- **Outside:** **no `--level`**. The walking figure has no level outdoors, so a request with one never matches by
  spot.
  - Only use places the owner may stand: areas with `ownerApartmentId == apt-souterrain`, the street or the lane.
  - Check the line of sight against outbuildings.
  - Never request photos inside the ground floor or attic.
- **Heading sign check:** the view vector is `(sin h, −cos h)` in (x, z). From the north garden, the house is to
  the **south** (180°).
- **One subject per request.** For a shot covering several items, take the first one as the subject and name the
  others in the reason. Link the rest to the answering photo later
  (`photos.sh annotate <photo> --subject use:… --subject use:…`, which adds).
- Requests can't be edited. For a wrong one: `close <id>` (cancel, never delete), then create a new one.
- A good reason says where to stand, what must be in the frame, and why. For example: "door open, whole frame and
  both wall ends visible: position, width, hinge side", or "lay a folding rule along the floor by the south wall".
- **When to ask instead of guessing:**
  - the uncertainty stays above ±0.2 m;
  - two photos or two scale references disagree;
  - the item is hidden or ambiguous (a niche where the model has a door, a window type with no sash open);
  - an item that matters is only visible far away (more than 5 m) or edge-on.
- Link every answering photo, and the extras the owner took unasked, to the uses they show, so the piece pages
  list them.
- **After the answers come in:**
  - `photo-requests.sh list --status all` shows which requests are fulfilled.
  - `fetch.sh <env> -- --since <time>` gets everything taken since you asked, including extras that answer no
    request (e.g. ceiling shots tilted upwards).
  - Read every photo's `note`. The owner answers questions there ("there is a door to the boiler room…").
  - The stored position of an answer is the request's spot, not necessarily where the owner stood
    ([measuring.md](measuring.md#stored-poses)).
  - Write the new values as an addendum to your report, saying which earlier values they replace.

## Where results go

| Result                                                                                   | Goes to                                               | How                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rooms, interior walls, doors, interior openings, stairs, ceilings, pillars, floor levels | `data/homes/home.json` (git)                          | A PR to `data/homes` (deploys replace the stored homes from git). Set `value`, `source: "estimated-from-photo"` and a `note` naming the photo id and the ±. An interior wall change rescales the rooms beside it.                                 |
| Finishes: a room's floor, walls and ceiling, the facade, the roof, outdoor areas         | `data/homes/home.json` (git)                          | A PR to `data/homes`: a finish use with `source`, `photos` and a `note` (SKILL.md § Finishes from photos). Appearance only.                                                                                                                       |
| Exterior: footprint, outer walls, roof, and openings in outer walls (position, size)     | nowhere                                               | Report it as a **conflict** in the issue (the owner decides). Classifying an exterior opening's `typeId` (e.g. tilt-turn) from inside photos is fine, but say how sure you are.                                                                   |
| A new kind of furniture or fixture                                                       | a catalogue type in git (`docs/adding-piece-type.md`) | A PR reviewed like code: design params in the type, basic params (colour, sizes) per use.                                                                                                                                                         |
| Where an item stands, its colour and sizes; window and door basic params                 | the seed in git: `data/homes/home.seed.json`          | Place on staging (`uses.sh staging --allow-write place` / `set` / `move`), then `seed.sh staging export` and your own entries from it in a PR (§ Beside other workers); the merge's deploy brings it to production. Never by hand in `home.json`. |
| Photo ↔ use links                                                                        | the photo store                                       | `photos.sh annotate --subject`, only for an owner-requested refinement.                                                                                                                                                                           |
| Notes on types and uses                                                                  | the seed in git (like placements)                     | `uses.sh staging --allow-write note-add`, then export as above; only for an owner-requested refinement (never test notes).                                                                                                                        |

**A value staging cannot take yet:** when the same pull request adds the parameter to the type (a sink's width,
a rail's length), staging refuses it until that pull request is deployed. Write the placement's values into
`data/homes/home.seed.json` by hand, keeping its order (ids sorted, parameter names sorted), run
`pnpm check:seed` (the catalogue's limits and the geometry check), and look at the result locally
([my-home-environments](../../my-home-environments/SKILL.md) § Playwright, "A local look"). The merge's
deploy brings it to staging; `seed.sh staging diff` is empty afterwards.

Staging is shared and every deploy (of `main`, a tag or a dispatch) makes it match that commit's seed: export
right after placing. A placement a deploy removed is in the trash (`uses.sh staging list --include removed`,
`restore`), with a `seed` entry (actor `system`, name `seed`) in its history.

Ids are permanent (`docs/home-model.md` § Naming). Give every new use a human name that says where it is
("Kitchen · microwave", "Corridor · downlight 3").

## Beside other workers

Other workers place pieces on staging and change `data/homes` at the same time, each in a room of its own.

- Place and change only your own pieces. Never import or reset staging's seed.
- `seed.sh staging export > data/homes/home.seed.json` holds everyone's edits. Commit the entries of your own
  ids only (`git add -p data/homes`, then `git restore data/homes`), and check that
  `git diff --cached data/homes` shows no other room.
- Another worker's merge deploys a seed without your pieces, which moves the ones you have not merged to the
  trash and empties your overrides: restore the pieces (`uses.sh staging --allow-write restore`) and set the
  overrides again.
- In a conflict in `home.json` or the seed keep both sides. For the visual baseline see `docs/ci.md` § A pull
  request that changes views.

## Reporting

- Value tables: value, ± uncertainty, source photo ids, method or reference. Mark standard sizes as _assumed_.
- Keep the model-vs-photo mismatches, the exterior conflicts and the open photo requests (ids) in separate lists.
- Issue and PR comments carry numbers and lists only: no images, no location.
