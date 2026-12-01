---
name: my-home-ai-images
description: >-
  Ask Codex for an AI-generated image made from the owner's photos of my-home, when a worker needs one for
  modelling: a room without its mess (cleanup), an object alone from the front, side, back and top
  (perspectives), a flat tileable texture of a surface (texture), or a photo with its planes, edges and outlines
  drawn in (geometry). Use when clutter hides a room's surfaces or furniture, when an object has to be understood
  before it becomes a catalogue type, when a surface's material has to be judged, or when a photo's geometry is
  hard to read. Covers the one script that calls Codex, its usage limit and caps, what a generated image may and
  may not be used for, and the prompt templates.
---

# my-home AI images

Claude workers model; **Codex generates**. A worker never generates an image itself and never calls `codex` by
hand: `ai-image.sh` is the only way, because it holds the lock, the usage-limit block and the daily cap. The
design is [ai-images.md](../../../docs/design/ai-images.md). Builds on
[my-home-photo-modelling](../my-home-photo-modelling/SKILL.md) (finding photos, measuring) and
[my-home-environments](../my-home-environments/SKILL.md) (`photos.sh`).

With `A=.claude/skills/my-home-ai-images/scripts`:

- `$A/ai-image.sh staging status`: the recorded block, the Codex calls of the last 24 hours, Codex's own limits
- `$A/ai-image.sh staging cleanup <photo-id> [--keep "the bedding on the bed"]`
- `$A/ai-image.sh staging geometry <photo-id>`
- `$A/ai-image.sh staging perspectives <photo-id>... --object "the white cabinet with two doors, without the machine on it" [--views front,right,back,top]`
- `$A/ai-image.sh staging texture <photo-id> --crop 600x450+300+2050 --material "wood-look floor planks"`

Each call makes **one image** in about a minute and prints its path: `<kind>-<time>.png` in a new temp directory
(or `--dir`, never inside the repository), with `<kind>-<time>.json` next to it (kind, template, prompt, source
photo ids, size). Convert it to look at it (`convert x.png -resize 1600x1600 x.jpg`), and delete the directory
when done.

## Which kind

| You need                                                  | Kind           | What comes back                                                                                                     |
| --------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| the room, its surfaces and furniture, hidden by mess      | `cleanup`      | the same framing without loose items, people and anything legible                                                   |
| an object's parts and construction, for a catalogue type  | `perspectives` | one sheet, the object alone, an orthographic view per panel                                                         |
| a surface's material and pattern, to choose a finish      | `texture`      | a square texture that tiles, evenly lit                                                                             |
| where the walls, floor, edges and objects are in a photo  | `geometry`     | the photo with planes coloured, edges and corners in white, openings outlined red, furniture orange                 |
| **a size, a position, or anything a photo does not show** | none           | ask for a photo (`photo-requests.sh`, [workflow](../my-home-photo-modelling/references/workflow.md#photo-requests)) |

Ask for an image only when you have looked at the photos and can say what it will settle. A photo that already
shows the thing clearly needs no image. One image per question: no variants, no second try "to see if it gets
better", no batch over a room's photos.

## What a generated image is good for

- **Never measure from a generated image.** Sizes and positions come from the real photos
  ([measuring.md](../my-home-photo-modelling/references/measuring.md)). Codex redraws the whole picture: in the
  experiments a cleaned-up bed and a geometry line sat close to the photo's, not on it. A point found on a
  geometry image is located again on the **original photo** before it goes into `measure.py`.
- **It may invent.** A perspective sheet draws the sides the photos do not show as plain guesses (the back, the
  top, the legs' shape). Take from it the count and arrangement of doors, drawers, shelves, handles and legs that
  you can confirm in a photo; treat the rest as unknown.
- **Colour drifts.** A texture came back more saturated than the floor. Tints are measured on the real photo
  (photo-modelling § Finishes from photos).
- **A texture is a reference only**, for choosing and tinting a library finish. It is never committed and no
  finish is made from it: AGENTS.md forbids a texture made from a photo. Approved generated textures loaded by the
  app at runtime are a later phase with its own rule change.
- **Not yet stored, not yet approved.** Until the image store exists (the design's phases 1 and 2) an image is a
  local aid without an id: it cannot be cited, so no value in `home.json` or the seed names it as its source. Name
  the real photo ids. Once uploaded, images are cited by their `ai-` id only, and a recorded value may cite only
  one the owner approved.

## Getting a good result

What worked in the experiments ([codex.md](references/codex.md)); the templates in `references/prompts/` hold it:

- **Cleanup** keeps walls, openings, furniture, rugs and wall decoration, and removes what lies about, including
  the bedding on a bed. Say what must stay with `--keep`. Choose the photo that shows the most of the room; a
  cleanup cannot show what the clutter hid, it paints a plain continuation.
- **Perspectives:** `--object` is the whole brief. Name the object by its visible features and say what is not
  part of it ("without the machine and boxes on it"). Give up to four photos that show different sides; one photo
  gives one honest side and three guessed ones. `--views` takes up to four of `front,right,left,back,top`: ask
  only for the views you will use.
- **Texture:** crop a patch that shows only the surface, as large and as evenly lit as the photo allows
  (`grid.sh --crop` to find the pixels); stray objects in the patch were ignored, a skirting board or a shadow may
  not be. `--material` says what it is ("wood-look floor planks", "white wall tiles 15 cm"). Only the crop is sent.
- **Geometry** works on a photo as it is, mess included. It is strongest on room edges, the ceiling's steps and
  the outlines of large furniture.
- The result has the photo's shape, not its size: about 1.5 megapixels (1086x1448 from a 1920x2560 photo). Zoom
  into the photo, not into the generated image, for detail.

## Limits

Codex image generation runs on the owner's ChatGPT plan and its usage limit is harsh.

- **One call at a time** on this machine (a lock; a call is network-bound, so it runs outside `ao-heavy`).
- **At most 20 Codex calls in 24 hours**, counted across all workers; plan for 4 or fewer in one task.
- **Blocked:** when Codex reports its usage limit, the script records when it resets and sends **no request**
  until then. `status` shows it. An estimated time (Codex gave none) is one hour.
- **Exit 75** (blocked or capped): carry on without the image and say so in your report. Never wait, loop, retry
  or work around it, and never delete the recorded block.
- **Exit 3:** refused, by the script (a request about people or the location) or by Codex. Do not rephrase to get
  past it. **Exit 4:** the result had another shape than asked for and was deleted; one more try is allowed.
  **Exit 1:** an error; read the message before anything else.

Until the store exists, the block and the count live on this machine (`~/.local/state/my-home-ai-images/`); the
design moves them into staging's database.

## Rules

- **Images never go into git, an issue, a pull request or a report**: no file, thumbnail, base64 or link, real or
  generated. Keep them in the temp directory the script made and delete it (`rm -rf`) when done. The script
  removes Codex's own copy itself.
- **Staging only.** The source photos are sent to OpenAI for the generation; the owner accepted that. Nothing
  else is sent: no address, no place name, no description of where the home is, in `--object`, `--material` or
  `--keep` either.
- **No people, no location:** never ask for an image that shows, adds or identifies a person, or that shows the
  exterior beyond the garden and patio. Never describe a generated image's personal items in an issue or PR.
- **A change to a prompt template** raises its version (`cleanup@1` → `cleanup@2`) in the template's heading: the
  version is stored with every image.
