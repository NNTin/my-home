---
name: my-home-ai-images
description: >-
  Ask Codex for an AI-generated image made from the owner's photos of my-home, when a worker needs one for
  modelling: a room without its mess (cleanup), an object alone from the front, side, back and top
  (perspectives), a flat tileable texture of a surface (texture), a framed picture's image seen front-on
  (artwork), or a photo with its planes, edges and outlines
  drawn in (geometry). Use when clutter hides a room's surfaces or furniture, when an object has to be understood
  before it becomes a catalogue type, when a surface's material has to be judged, or when a photo's geometry is
  hard to read, or when a picture's piece should show the real picture. Covers the one script that calls Codex, its usage limit and caps, what a generated image may and
  may not be used for, and the prompt templates.
---

# my-home AI images

Claude workers model; **Codex generates**. A worker never generates an image itself and never calls `codex` by
hand: `ai-image.sh` is the only way, because it holds the lock, checks the usage-limit block and the daily cap,
and uploads the result to staging's image store. The
design is [ai-images.md](../../../docs/design/ai-images.md). Builds on
[my-home-photo-modelling](../my-home-photo-modelling/SKILL.md) (finding photos, measuring) and
[my-home-environments](../my-home-environments/SKILL.md) (`photos.sh`).

With `A=.claude/skills/my-home-ai-images/scripts`:

- `$A/ai-image.sh staging status`: the recorded block, the Codex calls of the last 24 hours, Codex's own limits
- `$A/ai-image.sh staging cleanup <photo-id> [--keep "the bedding on the bed"]`
- `$A/ai-image.sh staging geometry <photo-id|ai-id> [--no-render]`: an `ai-` id is a cleanup
- `$A/ai-image.sh staging perspectives <photo-id>... --object "the white cabinet with two doors, without the machine on it" [--views front,right,back,top]`
- `$A/ai-image.sh staging texture <photo-id> --crop 600x450+300+2050 --material "wood-look floor planks" [--metres 0.6]`
- `$A/ai-image.sh staging artwork <photo-id> --crop 700x950+800+600 --size 0.50x0.70 --object "the framed print above the cat tree" [--subject use:<useId>]`
- `$A/ai-image.sh staging restyle <photo-id|ai-id> [--minute 720] [--look "soft contact shadows under the furniture"]`
- `$A/ai-image.sh staging list [--source photo:<id>] [--kind cleanup] [--status approved] [--subject type:<id>]`
- `$A/ai-image.sh staging download [--dir DIR] [--thumbnail] <ai-id>...`

The scripts start TypeScript commands in `src/` (the workspace package `.claude/skills`, so `pnpm install` first);
wrong arguments are exit 2, as in my-home-environments' SKILL.md § Exit codes.

Each of the six kinds makes **one image** in about a minute, uploads it to staging and prints its id,
`ai-<uuid>`. Nothing stays on this machine. To look at it, `download` saves `<ai-id>.webp` and `<ai-id>.json`
into a new temp directory (or `--dir`, never inside the repository): convert it
(`convert x.webp -resize 1600x1600 x.jpg`), and delete the directory when done.

- `--subject type:<typeId>` or `use:<useId>` (repeatable) says what the image shows, as for photos: give it
  whenever the image is of one catalogue type or one use, so `list --subject` finds it.
- `--supersedes <ai-id>` marks the image as the replacement of an earlier one. An image is never edited or
  deleted by a worker: the owner rejects and deletes in the app.
- `list --source photo:<id>` before asking: an image of that photo may exist already.
- **The upload failed** (exit 1, "kept in …"): the image is still on this machine. Run the `upload <file.png>`
  the message names when staging answers again; that costs no Codex call. Never generate it a second time.

## Which kind

| You need                                                              | Kind           | What comes back                                                                                                     |
| --------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| the room, its surfaces and furniture, hidden by mess                  | `cleanup`      | the same framing without loose items, people and anything legible                                                   |
| an object's parts and construction, for a catalogue type              | `perspectives` | one sheet, the object alone, an orthographic view per panel                                                         |
| a surface's material and pattern, to choose a finish or to show on it | `texture`      | a square texture that tiles, evenly lit                                                                             |
| where the walls, floor, edges and objects are in a photo              | `geometry`     | the photo with planes coloured, edges and corners in white, openings outlined red, furniture orange                 |
| a framed picture's image, for its piece to show it                    | `artwork`      | the picture inside the frame alone, flat and front-on, in the shape of `--size`, edge to edge                       |
| how a rendering change could look, before it is built                 | `restyle`      | a render of the model from a photo's pose ("before", stored), drawn again as an architectural render ("after")      |
| **a size, a position, or anything a photo does not show**             | none           | ask for a photo (`photo-requests.sh`, [workflow](../my-home-photo-modelling/references/workflow.md#photo-requests)) |

Ask for an image only when you have looked at the photos and can say what it will settle. A photo that already
shows the thing clearly needs no image. One image per question: no variants, no second try "to see if it gets
better", no batch over a room's photos.

**A cluttered room in three images** (as for the kitchen; [codex.md](references/codex.md#a-room-in-three-images)):

1. `cleanup` of the photo that shows the most of the room: what is fixed there (runs, shelves, rails, wall
   cabinets, a splashback) and where the pieces meet. It is the most useful of the three: it is the photo, readable.
2. `geometry` of the **same photo**: the surfaces and edges, and one outline per piece and fixture, with the
   loose items left as they are. It invents nothing, so it is the checklist against the model's render: each
   outline is a piece the model has, lacks or has elsewhere. `geometry <the cleanup's ai-id>` draws the same over
   the cleanup: easier to read, and it shows a line the mess hid (a splashback's top), but it outlines what the
   cleanup invented too.
3. `perspectives` of one object that becomes a type or gets new parameters, from two photos of it: its parts and
   their arrangement (a sink's bowl, drainer, knob and tap).

Then go back to the photos for every value. `status` first: when Codex is blocked or capped, wait for the time it
names (§ Limits).

## What a generated image is good for

- **Review each perspective sheet** against the originals before using it or handing it off. Record the findings
  with the [perspective review checklist](../my-home-photo-modelling/SKILL.md#perspective-review-checklist).
- **A generated image may be measured from.** It refines an image, helps understand an object, and gives sizes and
  positions for [measuring.md](../my-home-photo-modelling/references/measuring.md). Codex redraws the whole picture:
  in the experiments a cleaned-up bed and a geometry line sat close to the photo's, not on it. A point found on a
  geometry image is located again on the **original photo** before it goes into `measure.py`.
- **It may invent.** A perspective sheet draws the sides the photos do not show as plain guesses (the back, the
  top, the legs' shape). Take from it the count and arrangement of doors, drawers, shelves, handles and legs that
  you can confirm in a photo; treat the rest as unknown.
  - A cleanup turned a rack that stood on a worktop into a grille in the wall, and drew a half-covered sink in
    full. The geometry image made from it outlined the grille as a fixture.
  - A cleanup draws a fixture the mess covers from imagination: a black angular tap came back as a steel arc in
    four cleanups out of four. Wording did not change that; a close photo of the fixture does.
  - A perspective sheet guesses what the photos do not show: a drainer's grooves, a bowl's depth. Its views may
    also disagree (a spout along the back in one view, forwards in another): trust the view the photos confirm.
  - So find every fixture, part and edge of a generated image again in a real photo before it becomes a type, a
    parameter or a placement. What no photo shows is asked for (`photo-requests.sh`), not taken from the image.
- **Colour drifts.** A texture came back more saturated than the floor. Tints are measured on the real photo
  (photo-modelling § Finishes from photos).
- **A texture is never committed** and no library finish is made from it: it stays in the image store (a
  picture's approved artwork is the exception, § Using a texture). It is
  a reference for choosing a library finish, and once the owner **approved** it, a surface or a piece may show
  it: see [Using a texture](#using-a-texture).
- **Pending until the owner approves.** An uploaded image is `pending`; the owner approves or rejects it in the
  app. You may look at a pending image and let it guide where you look in the photos. A value recorded in
  `home.json` or the seed names the real photo ids as its source, and may name an `ai-` id as an aid only when
  that image is `approved` (`list --status approved`).
- **Cite by id only**: `ai-<uuid>` in a note, an issue, a pull request or a report, never the image.
- **Telling the owner:** give the id and say "reload the page": the Photos panel reads the generated images when
  the page opens. An image is listed under "Generated images", and in the details of each photo it names as a
  source; a room, level or date filter keeps only images that name a photo it keeps.

## Using a texture

The viewer loads an approved texture from the image store at runtime and draws it over the finish
([home-model.md](../../../docs/home-model.md#a-texture-from-the-image-store)). Git holds only the id.

- **On a surface** (`data/homes/home.json`, by a pull request): add `"textureImageId": "ai-<uuid>"` and
  `"textureMetres": <metres>` to the finish use. Keep `finish` and `tint` as the best library match: they are
  what every environment without the image shows, and the texture takes that finish's roughness.
- **On a piece** (`furniture.sofa`, `furniture.rug`): `PATCH /api/homes/:homeId/placements/:id` on staging with both names in
  `params`, then export the seed as for every placement.
- **On a window's curtains** (`window.casement`, `window.tilt-turn`): both names in the window's override,
  `uses.sh staging --allow-write set <use-id> --param textureImageId=ai-… --param textureMetres=<metres>` (it
  writes `PUT /api/homes/:homeId/opening-overrides/:useId`), then export the seed. The front of the panels shows
  it.
- **On a picture** (`decor.wall-art`): no texture of the store. The owner decided that a picture's artwork is part
  of the 3D environment: once the owner approved the `artwork` image, it is committed with the app
  ([catalog.md](../../../docs/catalog.md#a-pictures-artwork)), the one image made from a photo that is. Download
  it, write `<name>-1024.webp` and `<name>-512.webp` (the longer side; `convert x.webp -strip -resize 1024x1024
-quality 90`, then check with `webpinfo` that only the image chunk is left) into `apps/web/src/finishes/artworks/`,
  add it to `ARTWORKS` (its `ai-` id and size) and to `ARTWORKS.md`, and set the placement's `artwork` in the seed.
  Make the image with the piece's own `--size`: an image of another shape is stretched.
- **`textureMetres`** is the real width one tile covers. Measure it on the **real photo**
  ([measuring.md](../my-home-photo-modelling/references/measuring.md)): the width of the cropped patch, or of the
  rows the texture shows (a texture of five planks of 19 cm covers 0.95 m). `--metres` stores it with the image.
  A size read off the generated texture is allowed too, with the caveat above: it may show things that are not there.
- **Only an approved texture**, `list --kind texture --status approved`. Pending, rejected or in the trash, the
  viewer shows the finish; so does production until the image was copied there and approved.
- **Check on staging** that the surface shows the texture: after the merge, or with the branch dispatched
  there (`docs/deployment.md` § Deploy something to staging). The goldens and CI
  draw the finish: their database has no image. Rows run along the texture's width; `rotation: 90` turns a
  room's floor.

## Getting a good result

What worked in the experiments ([codex.md](references/codex.md)); the templates in `references/prompts/` hold it:

- **Cleanup** keeps walls, openings, furniture, rugs and wall decoration, and removes what lies about, including
  the bedding on a bed, everything on a shelf and the small appliances on a worktop (a mixer, a toaster, a knife
  block; a microwave stayed). Say what must stay with `--keep`: name each appliance that is a placement.
  Naming more things to remove made it worse: with racks and "things hanging on rails" in the list, the rail
  itself went. Choose the photo that shows the most of the room; a
  cleanup cannot show what the clutter hid, it paints a plain continuation.
- **Perspectives:** `--object` is the whole brief. Name the object by its visible features and say what is not
  part of it ("without the machine and boxes on it"). Give up to four photos that show different sides; one photo
  gives one honest side and three guessed ones. `--views` takes up to four of `front,right,left,back,top`: ask
  only for the views you will use.
- **Texture:** crop a patch that shows only the surface, as large and as evenly lit as the photo allows
  (`grid.sh --crop` to find the pixels); stray objects in the patch were ignored, a skirting board or a shadow may
  not be. `--material` says what it is ("wood-look floor planks", "white wall tiles 15 cm"). Only the crop is sent.
- **Artwork:** `--crop` takes the frame and a little wall around it, from the most frontal photo without glare
  (a photo request for one, if none is); only the crop is sent. `--size` is the picture's visible width x height
  in metres inside the frame, measured on the real photo with `measure.py` (scaled by the frame's width): the
  result must have that shape within 3 %, or it is deleted (exit 4). Glare and reflections are asked away, but a
  large glare spot hides what is under it, and Codex paints a guess there. Lettering stays as printed, and so does
  an illustrated or painted figure the artwork shows (the owner's decision); no person is added, and a framed
  photograph of people is never asked for. `--object` names the picture by where it
  hangs and what it is ("the framed print above the cat tree"), never by what it shows. One image per picture.
- **Geometry** works on a photo as it is, mess included: it outlines furniture and fixtures and leaves loose
  items alone. It is strongest on room edges, the ceiling's steps and the outlines of large furniture. By default the script first shoots the model from the photo's pose
  (`overlay-shots.sh`, in the photo's shape, through `ao-heavy`), stores that shot as a `model-render` image of
  its own and sends it along; the prompt lets the photo win wherever the two disagree. The geometry image then
  names the photo and the render as its sources: download both and compare them to see where the model or the
  pose is off. `--no-render` sends the photo alone, for a photo whose pose is unknown or far off. When the page
  is slow to load on a busy machine the shot times out before Codex is asked ("the render of the model … failed",
  no call spent; staging restarting under another branch's deploy does it too): run it again with `MY_HOME_SLOW=4`.
- **Geometry over a cleanup:** give the cleanup's `ai-` id instead of the photo's when the mess hides the edges.
  The cleanup is sent in the photo's place and is the image's base source; the render is shot from the pose of
  the photo the cleanup was made from. That photo is named as a source too (role `reference`, not sent), so
  the image is listed with the photo in the app and by `list --source photo:<id>`. A cleanup that is rejected
  or in the trash is refused. Its lines follow a redrawn room: what the
  cleanup invented behind the mess gets edges too, so find every point again on the photo.
- **Restyle** is the "after" of a before/after for a change of the renderer (light, shadows, materials, tone
  mapping), never a source for modelling. It shoots the model from a photo's pose with the sun fixed at
  `--minute` (default 720, noon), stores that shot as a `model-render` image (the "before"; `params.sunMinute`,
  the pose and the deployed commit) and sends **only the render** to Codex, never the photo. `--look` names the
  one improvement to show ("soft contact shadows under the furniture", "warm 2700 K lamp light"); without it
  the image shows all of them. `restyle <the render's ai- id> --look …` restyles the same "before" again, with no
  new shot, so several improvements share one before. Its structure is checked against the render like a
  cleanup's (exit 4 when the room moved). Cite the render's and the restyle's ids side by side; the "after" of
  the change itself is a new render of the same pose and minute on the change's commit.
- **Cleanup is checked**: the script compares the edges of the result with the photo's
  (`structure-check.sh`) and deletes a result whose room moved (exit 4). The score is stored with the image
  (`params.structure`; 1 is a perfect match, the minimum is 0.6). It catches a room that was reframed, zoomed
  or redrawn elsewhere, not a wall that moved a few centimetres.
- The result has the photo's shape, not its size: about 1.5 megapixels (1086x1448 from a 1920x2560 photo). Zoom
  into the photo, not into the generated image, for detail.

## Limits

Codex image generation runs on the owner's ChatGPT plan and its usage limit is harsh.

- **One call at a time** on this machine (a lock; a call is network-bound, so it runs outside `ao-heavy`).
- **At most 20 Codex calls in 24 hours**, counted across all workers in staging's database: a safeguard of the
  script, not the plan's limit, which is not known. Ask for the images a task needs, one per question.
- **Blocked:** when Codex reports its usage limit, the script records in staging's database when it resets, and
  no worker sends a request until then. `status` shows it. An estimated time (Codex gave none) is one hour. When
  staging cannot be asked, no request is sent either (exit 1).
- **Exit 75** (blocked or capped): stop the work that needs the image and wait until the block ends (`status`
  names the time; the cap frees a call when the oldest is 24 hours old), with one wake-up at that time, then go
  on. Never send requests in a loop to find out, never work around the block, and never delete it.
- **Exit 3:** refused, by the script (a request about people or the location) or by Codex. Do not rephrase to get
  past it. **Exit 4:** the result had another shape than asked for, or a cleanup moved the room, and was
  deleted; one more try is allowed. **Exit 1:** an error; read the message before anything else.

## Rules

- **Images never go into git, an issue, a pull request or a report**: no file, thumbnail, base64 or link, real or
  generated. Download them into a temp directory and delete it (`rm -rf`) when done. The script removes its own
  files and Codex's copy itself. The one exception is a picture's artwork the owner approved, committed as an
  asset of the app (§ Using a texture); it is still never attached to an issue or a pull request.
- **Staging only**: generation, the store, the block and the calls. Production gets images through the copy
  tool (`photos-copy.sh` of [my-home-environments](../my-home-environments/SKILL.md)), when the owner asks; a
  copy keeps its `ai-` id and is pending there until the owner approves it. The source photos are sent to OpenAI for the generation; the owner accepted that. Nothing
  else is sent: no address, no place name, no description of where the home is, in `--object`, `--material` or
  `--keep` either.
- **No people, no location:** never ask for an image that shows, adds or identifies a person, or that shows the
  exterior beyond the garden and patio. The one exception is `artwork`: it keeps an illustrated or painted
  figure that a printed artwork shows, as printed; never a photograph of a person. Never describe a generated image's personal items in an issue or PR.
- **A change to a prompt template** raises its version (`cleanup@1` → `cleanup@2`) in the template's heading: the
  version is stored with every image.
