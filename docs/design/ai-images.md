# AI-generated images: design

All of this design is built: the worker skill, the store with its api
([photos.md](../photos.md#generated-images)), the script that uploads to it, the library in the app
([photos.md](../photos.md#in-the-app)), textures at runtime
([home-model.md](../home-model.md#a-texture-from-the-image-store)) and the copy tool
([photos.md](../photos.md#stores-per-environment-and-the-copy-tool)). This document says how it is built and
why; § 1 holds the owner's decisions.

## 1. Goal and decisions

The owner's photos are evidence for modelling the souterrain apartment, but they show clutter, miss angles and
mix structure with appearance. Codex image generation refines them. Claude workers keep doing the modelling; when
a worker needs an image, it asks Codex for one through a script, and the result is stored in our database next
to the photos.

Settled with the owner:

- **Storage:** generated images are stored in the environment's database (schema `media`), in a **separate table**
  linked to their sources. The photo library supports them and marks them as AI generated.
- **Composites:** a generated image may have **several sources** (photos, model renders, other generated images).
- **Rate limit:** when Codex reports a rate limit, its reset time is saved in the database. While it lies in the
  future, **no request is sent to Codex**.
- **Environment:** generation, the rate limit and the attempts live on **staging** only. Images reach production
  through the copy tool, when the owner asks.
- **Privacy:** sending the source photos to OpenAI for generation is accepted by the owner. Images (real or
  generated, thumbnails, base64, links) never go into git, issues or pull requests; they are cited by server id.
  The one exception: a picture's artwork the owner approved is committed with the app as an asset (§ 6).
- **Skills:** six Codex skills, each with a Claude worker workflow:

| Skill        | Input                              | Output                                                                                             | Used for                                                    |
| ------------ | ---------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Geometry     | a photo, optionally a model render | the same framing with floor, walls, ceiling and objects enhanced: planes, edges, corners, outlines | analysing a photo's geometry; checking the model against it |
| Perspectives | one or more photos of an object    | the object alone from front, side, top and back                                                    | building the object's 3D model as a catalogue type          |
| Cleanup      | a photo                            | the same framing without mess, people and anything legible                                         | seeing the room, its surfaces and furniture                 |
| Texture      | a photo, a region of it            | a flat, tileable, square texture                                                                   | a custom texture on objects and surfaces, loaded at runtime |
| Artwork      | a photo, the region of a picture   | the framed picture's image alone, flat and front-on, in the picture's own shape                    | the picture's image on its piece, drawn once, at runtime    |
| Restyle      | a model render from a photo's pose | the same render drawn again as an architectural render, nothing moved                              | the "after" of a before/after for a change of the renderer  |

```mermaid
flowchart LR
  P[Owner photo<br/>media.photos] --> W[Claude worker]
  R[Model render<br/>from the photo's pose] --> W
  W -->|ai-image.sh| X{Codex<br/>rate-limited?}
  X -->|yes| STOP[stop: no request,<br/>report reset time]
  X -->|no| C[codex exec<br/>image generation]
  C -->|image| U[upload to staging<br/>media.generated_images]
  C -->|rate limit| L[save reset time<br/>media.image_generation_limit]
  U --> A[owner approves<br/>in the photo library]
  A --> M[worker models from it:<br/>catalogue, seed, finishes]
  A --> T[texture used<br/>at runtime by the app]
```

## 2. Data model

Tables of their own in the schema `media`, following its migration rules (`docs/photos.md` § Migrations):
idempotent statements, soft references, no foreign key into `public`. `media.photos` holds nothing of them.

```mermaid
erDiagram
  photos ||--o{ generated_image_sources : "is source of"
  generated_images ||--o{ generated_image_sources : "has sources"
  generated_images ||--o{ generated_image_sources : "is source of"
  generated_images ||--|| generated_image_blobs : image
  generated_images ||--|| generated_image_thumbnails : thumbnail
  generated_images ||--o{ generated_image_subjects : shows
  generated_images |o--o{ generated_images : supersedes
  image_generation_attempts }o--o| generated_images : produced

  generated_images {
    text id PK
    text home_id
    text kind "geometry | perspective | cleanup | texture | artwork | restyle | model-render"
    text status "pending | approved | rejected"
    text generator "codex | my-home"
    text prompt
    text template "e.g. cleanup@3"
    text model
    text generator_version
    jsonb params "view, crop, tile size, pose of a render, commit"
    text actor
    text note
    jsonb tags
    text supersedes_id
    int width
    int height
    text sha256
    timestamptz created_at
    timestamptz deleted_at
  }
  generated_image_sources {
    text generated_image_id PK
    int ordinal PK
    text source_kind "photo | generated"
    text source_id
    text role "base | reference | geometry | mask"
  }
  image_generation_limit {
    text provider PK "codex"
    timestamptz blocked_until
    boolean estimated
    text message
    text recorded_by
    timestamptz recorded_at
  }
  image_generation_attempts {
    text id PK
    text provider
    text skill
    text outcome "ok | rate_limited | refused | error | rejected-by-check"
    text generated_image_id
    text actor
    timestamptz at
  }
```

- **`media.generated_images`**: one row per image, metadata only, like `media.photos`. Image bytes are in
  `generated_image_blobs` and `generated_image_thumbnails`, re-encoded to WebP with all metadata stripped by the
  same `processImage` as photos. A texture and an artwork are kept at a higher quality. A texture keeps its exact square size (no resize beyond the 2560 px cap) and a
  higher quality, so it tiles without seams.
- **Ids:** server-issued, `ai-<uuid>`, so an id alone says that the image is generated.
- **`model-render`:** a render of the model used as an input (geometry and restyle skills) is stored as a row of its own with
  `generator: my-home`, the pose and the deployed commit in `params`. Every input of a composite is then citable by
  id, and a check can be repeated.
- **Composites:** `generated_image_sources` lists every source in order with its role. A perspective sheet is one
  row, with its views in `params`.
- **Versioning:** a row is never edited apart from `status`, `note`, `tags`, subjects and `deleted_at`. A retry is
  a new row with `supersedes_id`; the old one stays until the owner deletes it.
- **Subjects:** like photos (`docs/photos.md` § Subjects), so "perspectives of this type" is one query.
- **Soft references:** a source that is deleted or purged later leaves the generated image intact, resolved as
  `missing` on read, the same as a photo's room.
- **`image_generation_limit`:** one row per provider. **`image_generation_attempts`:** one row per Codex call,
  for the daily cap and to see what failed.

### Status

```mermaid
stateDiagram-v2
  [*] --> pending: uploaded by the script
  pending --> approved: owner approves
  pending --> rejected: owner rejects
  approved --> rejected: owner rejects
  rejected --> approved: owner approves
```

The trash is independent of the status (`deleted_at` next to `status`), as for photos:

```mermaid
stateDiagram-v2
  [*] --> Listed: uploaded
  Listed --> Trash: owner deletes (deleted_at set, status kept)
  Trash --> Listed: restore (unchanged, same status)
  Trash --> [*]: purge / 30 days
```

- Workers may **look at** `pending` images. A value recorded in `home.json` or the seed, and a texture used by the
  app, may only cite an `approved` one.
- Approving, rejecting, deleting and purging are the owner's actions; the api answers an agent with 403, as for
  photos. Deleted generated images appear in the existing trash; restoring one brings it back unchanged, so an
  approved texture is approved again and the app uses it at once. An image in the trash counts as not approved
  for § 6 while it is there.

## 3. API

All under `/api`, shapes as zod schemas in `@my-home/shared` (`packages/shared/src/model/generated-images.ts`),
validated on both sides. The image endpoints follow the photo endpoints.

| Method and path                                   | Purpose                                                                                       | Who          |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------ |
| `POST /homes/:homeId/generated-images`            | upload: multipart `meta` (kind, sources, prompt, template, model, params, subjects) + `image` | agent, owner |
| `GET /homes/:homeId/generated-images`             | list; filters `kind`, `status`, `source=photo:<id>`, `subject=…`, `since`, `limit`, `offset`  | all          |
| `GET /generated-images/:id`                       | metadata with resolved sources                                                                | all          |
| `GET /generated-images/:id/image`, `…/thumbnail`  | the WebP bytes                                                                                | all          |
| `GET /generated-images/:id/texture`               | the WebP bytes of an approved texture that is not in the trash, else 404                      | all          |
| `PATCH /generated-images/:id`                     | note, tags, subjects; `status` only for the owner                                             | agent, owner |
| `DELETE …`, `POST …/restore`, `POST …/purge`      | the trash, as for photos                                                                      | owner        |
| `GET /image-generation/limit`                     | `{ provider, blocked, blockedUntil, estimated, message }`                                     | all          |
| `PUT /image-generation/limit`                     | record a limit; the stored `blockedUntil` only moves later                                    | agent, owner |
| `DELETE /image-generation/limit`                  | clear it early ("Codex works again")                                                          | owner        |
| `POST /image-generation/attempts`, `GET …?since=` | record a call's outcome; count calls for the cap                                              | agent, owner |

`GET /photos/:id` gains an optional `generated` count, so the library can show a badge without a second list.

## 4. Generating an image

One script, `.claude/skills/my-home-ai-images/scripts/ai-image.sh`, runs every skill. It talks to staging
only and refuses any other environment for generation.

```mermaid
sequenceDiagram
  autonumber
  participant W as Claude worker
  participant S as ai-image.sh
  participant A as staging api
  participant C as codex exec
  W->>S: ai-image.sh staging cleanup <photo-id>
  S->>A: GET /image-generation/limit
  alt blockedUntil in the future
    A-->>S: blocked until T
    S-->>W: exit 75, "Codex blocked until T"<br/>(no Codex process started)
  else not blocked
    S->>A: GET /image-generation/attempts?since=24h
    alt daily cap reached
      S-->>W: exit 75, "daily cap reached"
    else under the cap
      S->>S: take the NUC lock (one Codex call at a time)
      S->>A: download sources (photos, renders)
      Note over S,A: before every Codex call (each view of a perspective run):<br/>GET limit and the 24-hour attempt count again, inside the lock.<br/>Blocked or capped → exit 75 with the images made so far
      S->>C: codex exec --ephemeral --json -i … <template>
      alt rate limit reported
        C-->>S: error with reset time (or none)
        S->>A: PUT /image-generation/limit
        S->>A: POST attempt rate_limited
        S-->>W: exit 75, "Codex blocked until T"
      else image produced
        C-->>S: image file
        S->>S: checks (size, framing, structure)
        S->>A: POST /homes/home/generated-images (pending)
        S->>A: POST attempt ok
        S-->>W: ai-<id>
      end
    end
  end
```

- **No request while blocked or capped:** the limit and the daily cap are read before the lock, and again
  inside it **before every Codex call**, so a worker that waited for the lock does not call Codex after another
  worker recorded a limit or used up the cap. A run that makes several images (a perspective set) checks before
  each view and stops at the first block, keeping the images it uploaded already.
- **Reset time:** taken from Codex's usage-limit message ("try again at …"), else from the account's limits
  (`account/rateLimits/read` of `codex app-server`, which the script also reads before a call). When Codex gives
  none, the script stores **now + 1 hour** with `estimated: true`. No limit has been seen, so the wording
  of a limit in `codex exec --json` is unconfirmed (§ 12).
- **Exit codes:** `0` with the id on stdout; `75` blocked or capped (the worker waits until the block ends, the
  time `status` names, and never retries in a loop or works around it); `3` refused by Codex or by the template's rules; `1`
  any other error.
- **Caps:** 20 Codex calls per 24 hours, counted from the attempts table: a safeguard, not the plan's limit,
  which is not known.
- **Codex call:** `codex exec --ephemeral --skip-git-repo-check --ignore-user-config --sandbox read-only
-C <temp dir> -i <source>… --json -o <last message>` with the skill's template; Codex's default model and its
  image tool. The model name and the Codex version are stored on the row.
- **Files:** everything in a `mktemp -d` outside the repository, removed on exit; the image Codex writes under
  its own home (`generated_images/<thread id>/`) is moved out and that directory removed by the script.
- **Not in CI:** CI has no Codex credentials. It runs the script's tests offline with a fake `codex` (blocked,
  capped, rate limit with and without a reset time, success, refusal), plus the api tests of the new endpoints.
- **Load:** a Codex call is network-bound, so it runs outside `ao-heavy`; its own lock keeps it to one at a time.
  The structure check and the render for the geometry skill are small enough to run outside it too, except for
  the render's browser.
- **A failed upload:** the generation is kept on the NUC and sent later with `upload`.
- **A model render names no source:** its photo is in `params.photoId`.

## 5. The skills

Each skill has a versioned Codex prompt template in `.claude/skills/my-home-ai-images/references/prompts/`
(`geometry.md`, `perspectives.md`, `cleanup.md`, `texture.md`, `artwork.md`, `restyle.md`); the version is stored on the row. Every template
starts with the shared rules of § 7.

```mermaid
flowchart TD
  Q[What does the worker need?] --> G{Where are walls, floor,<br/>edges and objects?}
  Q --> O{An object's shape<br/>from other sides?}
  Q --> CL{The room hidden<br/>by mess?}
  Q --> TX{A surface's look<br/>as a material?}
  G --> GEO[geometry<br/>photo + model render]
  O --> PER[perspectives<br/>one row per view]
  CL --> CLE[cleanup]
  TX --> TEX[texture<br/>square, tileable]
  Q --> AW{A framed picture's<br/>image on its piece?}
  AW --> ART[artwork<br/>the picture's shape, drawn once]
  GEO & PER & CLE & TEX & ART --> CHK{A size or position<br/>is needed?}
  CHK -->|yes, no photo shows it| REQ[photo request<br/>photo-requests.sh:<br/>measure on a real photo]
  CHK -->|no, or a photo shows it| USE[use the approved image]
  Q --> RS{How a rendering change<br/>could look?}
  RS --> RST[restyle<br/>the model render alone]
  RST --> CMP[cite render and restyle<br/>side by side by id]
```

### 5.1 Geometry

- **Input:** a photo (`base`) and, by default, a render of the model from the photo's pose (`geometry`), made with
  the existing overlay tooling of `my-home-photo-modelling` and stored as a `model-render` row.
- **Output:** the same framing and size as the photo, with the floor, each wall and the ceiling as flat
  distinguishable planes, their edges and corners drawn, openings outlined, and furniture and fixtures outlined
  and enhanced against the background.
- **Use:** find lines, corners and vanishing points more easily, and compare with the model: where the enhanced
  edges and the render disagree, the model or the pose is off. A point found on the geometry image is located on
  the **original photo** before it goes into `measure.py`; the record cites both ids.

### 5.2 Perspectives

- **Input:** one or more photos of the object (`reference`), the object named in the prompt and as a subject
  (`type:<id>` or `use:<id>`).
- **Output:** one sheet with a panel per requested view (`front`, `right`, `left`, `back`, `top`;
  `params.views`), the object alone on a neutral background, orthographic-looking, without inventing parts the
  photos do not suggest. A sheet is one Codex call instead of one per view, and its views agree with each
  other.
- **Use:** identify the object's parts, proportions and construction for a catalogue type. Sizes may be read from
  the sheet, but its unseen sides are guesses (§ 7). A real photo with a scale reference is preferred and checks
  every size the photos show ([measuring.md](../../.claude/skills/my-home-photo-modelling/references/measuring.md)).

### 5.3 Cleanup

- **Input:** a photo (`base`), optionally a mask image (`mask`).
- **Output:** the same framing and size, loose items, clutter, people, documents, screens and anything legible
  removed; walls, floor, ceiling, openings and furniture kept where and as large as they are.
- **Check:** the script compares edge maps of source and result and rejects a result whose structure moved
  (`rejected-by-check` attempt, no upload): the share of the result's edges that lie next to an edge of the
  photo, above chance, must reach 0.6. Removed things lower nothing, so no mask of the removed areas is needed.
- **Use:** see the room's surfaces and furniture; choose finishes and identify pieces.

### 5.4 Texture

- **Input:** a photo (`base`) and a region (`params.crop`), plus the material named in the prompt (wood, tiles,
  fabric, plaster).
- **Output:** a square, seamless, evenly lit texture without perspective, shadows or objects; `params.tileSize`
  (default 1024 px) and `params.metres` (the real size one tile covers, measured from the photo).
- **Use:** a custom texture on catalogue objects and room surfaces, § 6.

### 5.5 Artwork

- **Input:** a photo (`reference`) and the region of the framed picture with a little wall (`params.crop`), the
  picture named in the prompt (`params.object`), and its visible width and height inside the frame in metres
  (`params.size`), measured on the real photo.
- **Output:** the artwork alone, rectified to a flat rectangle seen straight on, filling the image edge to edge,
  without the frame, the wall, the glass or its glare, the colours and lettering as printed, nothing invented.
  An illustrated or painted figure the artwork shows is kept as printed (the owner's decision); no person is ever
  added, and a framed photograph of people is never made into an artwork.
- **Check:** the result's width to height must match `params.size` within 3 % (`rejected-by-check`, no upload).
- **Use:** once the owner approved it, the picture's image is committed with the app as an asset and the
  picture's piece draws it once over its area, never tiled (§ 6).

### 5.6 Restyle

- **Input:** a photo's pose only: the model is shot from it with the sun fixed at a minute of the day
  (`params.sunMinute`, default 720) and stored as a `model-render` row, the `base` source; the photo is named as
  a `reference` and never sent. A stored `model-render` id is restyled again without a new shot.
- **Output:** the same framing and size as the render, drawn as an architectural render (indirect light, warm
  lamps, contact shadows, filmic tone, believable materials) with every wall, opening and piece of furniture
  where it is, in its colour, and nothing added. `params.look` names the one improvement it shows, if any.
- **Check:** the structure check of § 5.3, against the render.
- **Use:** the "after" of a before/after when a change of the renderer is planned (light, shadows, materials,
  post-processing): the render and the restyle are cited side by side by id. It is a target, never a source of
  a value, and never drawn by the viewer.

## 6. Textures at runtime

An approved `artwork` is not loaded at runtime: the owner decided that a picture's image is part of the 3D
environment, so it is committed with the app as an asset and the seed names that asset
([catalog.md](../catalog.md#a-pictures-artwork)). `/texture` never serves one.

A generated texture comes from a photo, and images never go into git. So it stays in the database and the app
loads it at runtime. The rule of `AGENTS.md`: never commit a texture made from a photo. An approved generated
texture lives in the image store, except a picture's artwork. Every committed finish texture is a CC0 file in
`apps/web/src/finishes/textures/`.

```mermaid
flowchart LR
  subgraph git
    H[home.json / seed:<br/>finish use or override<br/>textureImageId: ai-…]
    F[CC0 finish<br/>fallback]
  end
  subgraph staging / production db
    T[generated_images<br/>kind texture, approved]
  end
  H --> APP[viewer]
  APP -->|GET /generated-images/:id/texture| T
  T -->|200, approved| TEX[custom texture]
  T -->|missing, not approved,<br/>offline, goldens| F
```

- A finish use in `home.json` and a placement override in the seed may name an **approved** texture by id
  (`textureImageId`), with `textureMetres` per tile. A placement takes them only for a type that says which
  surface the texture covers. The reference is soft: the id may not exist in an environment.
- The viewer does not read the status itself: it asks `GET /generated-images/:id/texture`, which serves only an
  approved texture that is not in the trash, so the rule is the server's. The texture is drawn untinted over the
  finish, which stays the fallback.
- The viewer loads it lazily and falls back to the use's normal finish or colour while it loads, when it is
  missing or not approved, offline and in goldens and CI, so renders stay deterministic.
- Production shows a custom texture only after it was copied there (§ 8).

## 7. Privacy and fidelity

- **Shared template rules:** keep the camera, framing and size (except perspectives, textures and artworks); never add
  people (an artwork keeps the illustrated figures it prints), text, logos or objects; never describe, identify or guess the location; remove or blur people, faces,
  reflections, documents, screens, framed photos, name plates and anything legible; blur any view out of a window
  that shows other buildings or the street.
- **Refusals:** the script refuses a request whose prompt asks about the location, the exterior beyond the garden
  and patio, or people. Codex refusals are recorded as `refused`.
- **Generated images may be measured from:** they refine an image, help understand an object, and give sizes and
  positions. They may show things that are not there, so a point found on one is located on its photo (§ 5.1).
  Provenance in `home.json` and the seed names the real photo ids and, as an aid, the `ai-` ids.
- **Citation:** issues, pull requests and reports cite `ai-` and photo ids only; no image, thumbnail, base64 or link.

## 8. Environments and copying

- Generation, the limit and the attempts: **staging** only.
- `photos-copy.sh <from> <to>` also copies generated images (with their `model-render` sources) whose sources
  exist on the destination or are copied in the same run, keeping ids, sources and metadata. Only when the
  owner asks; `--dry-run` first. Limits and attempts are never copied.
- A copy does not keep its status: it arrives as pending, because approving is the owner's on every environment
  and the copy runs as an agent. A rejected image is not copied.

## 9. Library in the app

- Generated images have a list of their own under the photos ([photos.md](../photos.md#in-the-app)), and carry
  an **AI generated** badge with their kind and status everywhere.
- A photo's detail view lists the images generated from it; a generated image's detail shows its sources (links to
  the photos), template, model, prompt and status, with **Approve** and **Reject** for the owner, and a tiled
  preview for a texture.
- Generated images are never camera markers, never answers to photo requests and never offered in "lay the photo
  over the 3D view". A geometry image is not laid over its photo's view either: its lines sit near the photo's
  edges, not on them (§ 12), so the photo itself stays the overlay.
- The tools panel shows the Codex limit ("blocked until …", "estimated") with **Clear** for the owner.

## 10. Claude worker skill

`.claude/skills/my-home-ai-images/SKILL.md`: when to use each skill (§ 5) and when a photo request is better,
the commands, the exit codes, the caps, approval, and the rules of § 7. `my-home-photo-modelling` links to it
from Look, New kinds of objects and Finishes; `my-home-environments` documents the new copy behaviour.

```sh
A=.claude/skills/my-home-ai-images/scripts
$A/ai-image.sh staging status
$A/ai-image.sh staging cleanup <photo-id>
$A/ai-image.sh staging geometry <photo-id|ai-id> [--no-render]
$A/ai-image.sh staging perspectives <photo-id>... --object TEXT --subject type:<id> --views front,right,back,top
$A/ai-image.sh staging texture <photo-id> --crop 600x600+900+1200 --metres 0.6 --material oak
$A/ai-image.sh staging artwork <photo-id> --crop 700x950+800+600 --size 0.50x0.70 --object TEXT --subject use:<id>
$A/ai-image.sh staging restyle <photo-id|ai-id> [--minute 720] [--look TEXT]
$A/ai-image.sh staging list [--source photo:<id>] [--kind K] [--status S]
$A/ai-image.sh staging download [--dir DIR] <ai-id>...
$A/ai-image.sh staging upload <file.png>
```

## 11. The values

| Point                              | Value                                  |
| ---------------------------------- | -------------------------------------- |
| Reset time when Codex gives none   | now + 1 hour, `estimated`              |
| Cap                                | 20 per 24 hours, a safeguard           |
| Texture tile size                  | 1024 px, WebP at high quality          |
| Cleanup structure threshold        | 0.6, from one real pair                |
| Artwork shape tolerance            | 3 % of width to height, as `sameShape` |
| Field name for a texture reference | `textureImageId`, with `textureMetres` |

## 12. What Codex does

From five images, one per skill and a second cleanup, with Codex CLI 0.172.0; the full record is the skill's
[codex.md](../../.claude/skills/my-home-ai-images/references/codex.md).

- Every first attempt was usable. A call takes about a minute.
- A result keeps the source's aspect ratio at about 1.5 megapixels, so the checks compare the shape, not the
  size, and the structure check of § 5.3 must scale the source first.
- Every image is redrawn as a whole: edges land near the photo's, not on them. § 7's caveat stands.
- Codex writes the image under its own home, not into the working directory, and cannot run a shell here.
- The plan's limits can be read without a model call, but their percentages do not say how many images are left.
- Not seen: a usage limit, and so the exact error of `codex exec --json` for one.
