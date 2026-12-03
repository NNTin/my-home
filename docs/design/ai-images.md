# AI-generated images: design

This is a design for work that was implemented in phases (§ 11), all of which exist: Phase 0, the worker skill,
the store with its api (Phase 1), the script that uploads to it (Phase 2), the library in the app (Phase 3),
textures at runtime (Phase 4, after the owner approved the rule change of § 6 on 2026-12-02) and the copy tool
(Phase 5). The owner's decisions in § 1 are settled; everything marked **default** was a proposal, and § 11 says
where the implementation differs. Date: 2026-12-01.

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
- **Skills:** four Codex skills, each with a Claude worker workflow:

| Skill        | Input                              | Output                                                                                             | Used for                                                    |
| ------------ | ---------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Geometry     | a photo, optionally a model render | the same framing with floor, walls, ceiling and objects enhanced: planes, edges, corners, outlines | analysing a photo's geometry; checking the model against it |
| Perspectives | one or more photos of an object    | the object alone from front, side, top and back                                                    | building the object's 3D model as a catalogue type          |
| Cleanup      | a photo                            | the same framing without mess, people and anything legible                                         | seeing the room, its surfaces and furniture                 |
| Texture      | a photo, a region of it            | a flat, tileable, square texture                                                                   | a custom texture on objects and surfaces, loaded at runtime |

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

New tables in the schema `media`, following its migration rules (`docs/photos.md` § Migrations): new tables and
nullable columns only, idempotent statements, soft references, no foreign key into `public`. Nothing in
`media.photos` changes, so older branches on the shared staging database keep working.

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
    text kind "geometry | perspective | cleanup | texture | model-render"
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
  same `processImage` as photos. A texture keeps its exact square size (no resize beyond the 2560 px cap) and a
  higher quality, so it tiles without seams.
- **Ids:** server-issued, `ai-<uuid>`, so an id alone says that the image is generated.
- **`model-render`:** a render of the model used as an input (geometry skill) is stored as a row of its own with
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
| `GET /generated-images/:id/texture`               | the WebP bytes of an approved texture that is not in the trash, else 404 (Phase 4)            | all          |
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
  none, the script stores **now + 1 hour** with `estimated: true` (default). Phase 0 hit no limit, so the wording
  of a limit in `codex exec --json` is still unconfirmed (§ 13).
- **Exit codes:** `0` with the id on stdout; `75` blocked or capped (the worker carries on without the image and
  says so in its report, never waits or retries in a loop); `3` refused by Codex or by the template's rules; `1`
  any other error.
- **Caps (default):** 4 images per invocation, 20 Codex calls per 24 hours, counted from the attempts table.
- **Codex call:** `codex exec --ephemeral --skip-git-repo-check --ignore-user-config --sandbox read-only
-C <temp dir> -i <source>… --json -o <last message>` with the skill's template; Codex's default model and its
  image tool. The model name and the Codex version are stored on the row.
- **Files:** everything in a `mktemp -d` outside the repository, removed on exit; the image Codex writes under
  its own home (`generated_images/<thread id>/`) is moved out and that directory removed by the script.
- **Not in CI:** CI has no Codex credentials. It runs the script's tests offline with a fake `codex` (blocked,
  capped, rate limit with and without a reset time, success, refusal), plus the api tests of the new endpoints.
- **Load:** a Codex call is network-bound, so it runs outside `ao-heavy`; its own lock keeps it to one at a time.
  The structure check and the render for the geometry skill go through `ao-heavy` like other image work.

## 5. The skills

Each skill has a versioned Codex prompt template in `.claude/skills/my-home-ai-images/references/prompts/`
(`geometry.md`, `perspectives.md`, `cleanup.md`, `texture.md`); the version is stored on the row. Every template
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
  GEO & PER & CLE & TEX --> CHK{A size or position<br/>is needed?}
  CHK -->|yes, no photo shows it| REQ[photo request<br/>photo-requests.sh:<br/>measure on a real photo]
  CHK -->|no, or a photo shows it| USE[use the approved image]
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
  photos do not suggest. Phase 0 changed this from one image per view: a sheet is one Codex call instead of
  four, and its views agree with each other.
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

## 6. Textures at runtime

A generated texture comes from a photo, and images never go into git. So it stays in the database and the app
loads it at runtime. That changed the rule that no texture is made from a photo and that every texture is
a CC0 file in `apps/web/src/finishes/textures/`: the owner approved it on 2026-12-02.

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
  (`textureImageId`, default name), with `metres` per tile. The reference is soft: the id may not exist in an
  environment.
- The viewer loads it lazily and falls back to the use's normal finish or colour while it loads, when it is
  missing or not approved, offline and in goldens and CI, so renders stay deterministic.
- Production shows a custom texture only after it was copied there (§ 8).
- **Rule changes**, approved by the owner and made with Phase 4: in `AGENTS.md`, "Never make a texture from a
  photo" became "Never commit a texture made from a photo: an approved generated texture lives in the image
  store and is loaded at runtime"; the same correction in `docs/home-model.md` § Finishes and in
  `my-home-photo-modelling`.

## 7. Privacy and fidelity

- **Shared template rules:** keep the camera, framing and size (except perspectives and textures); never add
  people, text, logos or objects; never describe, identify or guess the location; remove or blur people, faces,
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
  exist on the destination or are copied in the same run, keeping ids, status, sources and metadata. Only when the
  owner asks; `--dry-run` first. Limits and attempts are never copied.

## 9. Library in the app

- The photo library gets a filter **AI generated** (all, only, none) and a kind filter; generated images carry an
  **AI generated** badge with their kind and status everywhere.
- A photo's detail view lists the images generated from it; a generated image's detail shows its sources (links to
  the photos), template, model, prompt and status, with **Approve** and **Reject** for the owner, and a tiled
  preview for a texture.
- Generated images are never camera markers, never answers to photo requests and never offered in "lay the photo
  over the 3D view". A geometry image can be laid over its photo's view, marked as generated.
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
$A/ai-image.sh staging list [--source photo:<id>] [--kind K] [--status S]
$A/ai-image.sh staging download [--dir DIR] <ai-id>...
$A/ai-image.sh staging upload <file.png>
```

## 11. Phases

```mermaid
flowchart LR
  P0[Phase 0<br/>spike on the NUC:<br/>Codex output location,<br/>rate-limit event,<br/>template drafts] --> P1[Phase 1<br/>media tables,<br/>api, shared schemas,<br/>api tests]
  P1 --> P2[Phase 2<br/>ai-image.sh, templates,<br/>checks, skill,<br/>offline tests]
  P2 --> P3[Phase 3<br/>library UI:<br/>filter, badge,<br/>approve, limit]
  P3 --> P4[Phase 4<br/>textures at runtime,<br/>rule changes]
  P2 --> P5[Phase 5<br/>copy tool]
```

- **Phase 0** generates a handful of test images on the NUC, records the findings (§ 13) and deletes the images.
  Done, together with the worker skill, the prompt templates and a first `ai-image.sh` that generates into a temp
  directory and keeps the block and the call count on the NUC until Phase 1 and 2 move them to staging.
- Each later phase is one pull request. Phase 1 must be merged before any image is uploaded. Done: the tables,
  the shared schemas and the api are described in [photos.md](../photos.md#generated-images).
- **Phase 2** is done: `ai-image.sh` keeps the block and the calls on staging, uploads and prints the id, lists
  and downloads, checks a cleanup's structure and sends a geometry request with a stored model render. It
  differs from § 4 in three points: the render and the structure check are small enough to run outside
  `ao-heavy` except for the render's browser; a generation whose upload fails is kept on the NUC and sent
  later with `upload`; a model render names no source, its photo is in `params.photoId`.
- **Phase 3** is done: the library is described in [photos.md](../photos.md#in-the-app). Against § 9, generated
  images have a list of their own under the photos instead of being mixed into them, and laying a geometry image
  over its photo's view is left out: its lines sit near the photo's edges, not on them (§ 13), so the photo itself
  stays the overlay.
- **Phase 4** is done: a texture in the viewer is described in
  [home-model.md](../home-model.md#a-texture-from-the-image-store). It settles § 6 in these points: the names are
  `textureImageId` and `textureMetres`, on a finish use and in a placement's parameters; a placement takes them
  only for a type that says which surface the texture covers (the sofa and the rug so far); the viewer does not
  read the status itself but asks `GET /generated-images/:id/texture`, which serves only an approved texture
  that is not in the trash, so the rule is the server's; the texture is drawn untinted over the finish, which
  stays the fallback.
- **Phase 5** is done: the copy is described in [photos.md](../photos.md#stores-per-environment-and-the-copy-tool).
  Against § 8, a copy does not keep its status: it arrives as pending, because approving is the owner's on every
  environment and the copy runs as an agent. A rejected image is not copied.
- **Phase 1 ships every enum value** of § 2 at once: `kind` (including `texture` and `model-render`), `status`,
  `generator`, `role`, `source_kind` and the attempt `outcome`, even those only later phases write. A stored value
  that code checks against a fixed list cannot get new values later without breaking older branches' reads on the
  shared staging database (`docs/photos.md` § Migrations).

## 12. Open points with defaults

| Point                              | Default                                |
| ---------------------------------- | -------------------------------------- |
| Reset time when Codex gives none   | now + 1 hour, `estimated`              |
| Caps                               | 4 per invocation, 20 per 24 hours      |
| Texture tile size                  | 1024 px, WebP at high quality          |
| Cleanup structure threshold        | 0.6, from one real pair (Phase 2)      |
| Field name for a texture reference | `textureImageId`, with `textureMetres` |

## 13. Phase 0 findings

Five images, one per skill and a second cleanup, on 2026-12-01 with Codex CLI 0.172.0; the full record is the skill's
[codex.md](../../.claude/skills/my-home-ai-images/references/codex.md).

- Every first attempt was usable. A call takes about a minute.
- A result keeps the source's aspect ratio at about 1.5 megapixels, so the checks compare the shape, not the
  size, and the structure check of § 5.3 must scale the source first.
- Every image is redrawn as a whole: edges land near the photo's, not on them. § 7's caveat stands.
- Codex writes the image under its own home, not into the working directory, and cannot run a shell here.
- The plan's limits can be read without a model call, but their percentages do not say how many images are left.
- Not seen: a usage limit, and so the exact error of `codex exec --json` for one.
