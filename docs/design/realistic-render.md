# Realistic render: design

The design of the realistic 3D render of the house and the souterrain apartment, in the web app, on
desktop and phone. All of it is built. The area documents say how each part is used
([Where it is described](#2-where-it-is-described)); this document holds the whole, with the reason for each
decision ([Decisions](#12-decisions)). Not in it: time of day, which is a design of its own (§6.5).

## Contents

1. [Goals and non-goals](#1-goals-and-non-goals)
2. [Where it is described](#2-where-it-is-described)
3. [Quality tiers](#3-quality-tiers)
4. [Architecture](#4-architecture)
5. [Materials and finishes](#5-materials-and-finishes)
6. [Lighting and post-processing](#6-lighting-and-post-processing)
7. [Presentation](#7-presentation)
8. [Shell detail, part shapes, outdoors](#8-shell-detail-part-shapes-outdoors)
9. [Render mode](#9-render-mode)
10. [Performance budgets](#10-performance-budgets)
11. [Testing and verification](#11-testing-and-verification)
12. [Decisions](#12-decisions)

## 1. Goals and non-goals

### Goals

- **The house reads as a real place.** Surfaces have materials at true scale, light is soft, lamps light the
  rooms, and objects stand on the floor.
- **Three views are first-class:** an isometric cutaway of the souterrain, a cross-section of the whole house
  with the garden, and eye level inside a room.
- **It stays the same web app** (three.js through React Three Fiber), usable on a phone. A phone never pays for
  what it cannot show.
- **Everything stays reviewable in git:** finishes are catalogue entries, a room's finish is a value in
  `home.json` with provenance, and every asset has a recorded licence.
- **Budgets are numbers that CI checks,** not intentions.

### Non-goals

| Not in this design                                          | Where it goes                                                         |
| ----------------------------------------------------------- | --------------------------------------------------------------------- |
| Furnishing the living room, bedroom, work room and bathroom | The rooms' own pull requests to the seed                              |
| An evening or night look, time of day                       | A later design; this one leaves a seam (§6.5)                         |
| An offline Blender pipeline                                 | No                                                                    |
| A geographic sun (latitude, date)                           | Never: it is location data. The sun here is a studio light (§6.2)     |
| Real photos on GitHub or in git                             | Never. Photos stay in the photo store, referenced by id               |
| Textures made from the owner's photos                       | Never in git: a texture cut from a photo is photo data (§5.6)         |
| Baked lightmaps                                             | Not now: every model or seed change would invalidate the bake         |
| WebGPU for the main viewer                                  | Not now. Only render mode uses WebGPU, in its own canvas (§9)         |
| Gaussian splats, AI restyling of renders                    | No                                                                    |
| Moving, resizing or re-angling anything                     | Never: the exterior, floor plan and room plan are fixed (`AGENTS.md`) |
| Editing finishes in the app                                 | No: finishes change by a PR to `home.json` (§5.5)                     |
| Interiors of the ground floor and attic                     | Out of scope: they appear as neutral shells (§7.5)                    |

## 2. Where it is described

| Part                                              | Document                                           |
| ------------------------------------------------- | -------------------------------------------------- |
| The tiers, the Quality setting and the light rig  | [../mobile.md](../mobile.md)                       |
| Finishes in the home model                        | [../home-model.md](../home-model.md)               |
| The named views, the cut, the backdrop, the image | [../views.md](../views.md)                         |
| Part shapes and finishes of a catalogue piece     | [../adding-piece-type.md](../adding-piece-type.md) |
| Render mode                                       | [../render-mode.md](../render-mode.md)             |

The viewer is **bound by draw calls, not triangles**, so merging comes before anything that adds a pass. CI and
the agents' machine have **no GPU**: frame rates are measured on real devices (§10.3).

The three fixed views that the budgets and the checks refer to are the isometric cutaway, the cross-section and
the kitchen at eye level (§7.1).

## 3. Quality tiers

### 3.1 Three tiers

A **tier** is what one frame contains.

|                   | **Fast**                                                                        | **Beautiful**                                                                                    | **Render**                |
| ----------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------- |
| Purpose           | Moving on any device                                                            | The look of the app at rest                                                                      | A still image             |
| Geometry          | Merged shell, merged pieces                                                     | Same                                                                                             | Same draw list, own scene |
| Finishes          | The device's size: 512 px on a phone, 1024 px with a roughness map on a desktop | Same                                                                                             | Same                      |
| Sun shadow        | One static map, fitted to the view                                              | Same map, wider filter; with contact hardening, wider with the distance to the caster            | Traced                    |
| Environment       | Neutral studio environment; outside, a sky from the rig (§6.3)                  | Same                                                                                             | The studio, traced        |
| Lamps             | Phone: up to 6, no shadows. Desktop: up to 12, of which 4 cast shadows          | Same                                                                                             | All, traced               |
| Ambient occlusion | No, except a desktop's moving frames after a step down (§3.4)                   | Yes, with a contact term (§6.6)                                                                  | Traced                    |
| Anti-aliasing     | No MSAA, a fixed FXAA step in the output pass, on every device                  | MSAA, 4 samples on every device; with `supersampled`, 16 frames averaged at rest (§3.3)          | By accumulation           |
| Tone mapping      | The output pass's grading (§6.6), Neutral by default                            | Same                                                                                             | Neutral, no grading       |
| Pixel ratio       | Up to 1.5 (phone), 2 (desktop); the scene drawn at the render scale (§6.6)      | Same caps                                                                                        | 1, at export size         |
| Code              | Main chunk                                                                      | Main chunk, plus the lazy chunk `render-beautiful` for the AO pass and the beautiful-only extras | Lazy chunk `render-path`  |

Fast has finishes, merged geometry, the environment and lit lamps.

**Fast and beautiful share one scene.** Materials, textures, lights, shadows and the environment depend on the
device and the view, never on the tier. A beautiful frame is a fast frame plus ambient occlusion, more
anti-aliasing samples, a wider shadow filter and a few extra objects (grass tufts, §8.3). This is deliberate:
switching tier must never compile a shader (§4.5), and a view must not change brightness when it settles.

### 3.2 The setting

The **quality setting** decides which tier is drawn when. It has three values.

| Setting     | While the view moves | At rest             | Default on |
| ----------- | -------------------- | ------------------- | ---------- |
| `fast`      | Fast                 | Fast                | Nowhere    |
| `auto`      | Fast                 | One beautiful frame | Phones     |
| `beautiful` | Beautiful            | Beautiful           | Desktops   |

- **Phone** means the same condition as the phone layout (`docs/mobile.md`).
- **Render** is not a setting. It is a button that starts a still of the current view (§9) and returns to the
  setting when closed.
- The setting is resolved in this order: the URL (`?quality=fast|auto|beautiful`), then the value remembered on
  this device (the graphics settings, `docs/graphics.md`), then the device default. The URL wins for one visit and
  is not remembered; the Views panel's control is.
- The Views panel gets a "Quality" control with the three values, labelled "Fast", "Auto" and "Beautiful" on a
  phone and a desktop.

### 3.3 Refine when still

`auto` is the phone's default, and the reason frames on demand is kept. While a finger moves the view, frames
are fast. When input ends and nothing has asked for a frame for **200 ms**, the viewer draws **one** beautiful
frame at the full pixel-ratio cap and then stops. The idle state still draws nothing.

The view counts as settled (§4.3) when that frame **has been drawn by the GPU**, not when it was handed to it:
the governor waits on a fence, without holding the page. The refined frame's time, which §3.4 judges, runs
until then (D30).

**A supersampled still** (`antialiasing: supersampled`, Cinematic) replaces the last frame at rest in the
`beautiful` setting. Before the view settles, the governor asks the frame loop whether a frame is owed (the
same question the sun's shadow asks); the output pass owes one when its last frame was beautiful and was not a
still. The still sums the beautiful frame 16 times, each with the projection moved by a fixed part of a pixel
(a Halton sequence of bases 2 and 3, centred on the pixel), two of them a frame (`STILL_SAMPLES_PER_FRAME`),
and shows their average from a float target once all 16 are summed; until then the canvas keeps the last
frame. Edges, thin legs and shadow edges get 64 samples where the MSAA target has 4. It is never a moving
frame and it is not counted in the medians of §3.4. A frame that is not one of its frames (the view moves, a
fast frame) drops what it has summed, and a change of the camera or the size starts it again: the GPU has at
most two frames of two samples before a moving frame, so a walk or a drag right after the view settles never
waits for 16 beautiful frames on a slow GPU. It is drawn
where the GPU has float targets, not in `auto` (a phone's refined frame stays one frame) and not for a frame
drawn at rest for something that moves by itself. An exported image is a still too, drawn whole in its frame. The perf readout's
`Supersampled still` gives its time until the GPU has drawn it (D125).

### 3.4 Stepping down

The viewer protects itself. The frame governor (§4.3) watches frame times:

- In `beautiful`, when the median of 30 consecutive moving frames is above **40 ms**, it behaves as `auto` for
  the rest of the visit.
- On a desktop, `beautiful` that behaves as `auto` keeps ambient occlusion in its moving frames, at half
  resolution and with the beautiful-only extras (§6.6). When the median of 30 of those frames is above
  **17 ms**, the governor steps down once more, a step of its own (`movingOcclusion`): they go without it until
  the setting changes, and the perf readout's `Stepped down` lists the step after the one to `auto`. Only frames
  the AO pass shaded count. A phone's moving frames never have it.
- In `auto`, when a refined frame takes longer than **1 s**, it behaves as `fast` for the rest of the visit.
- A step down shows one toast ("Showing a faster view on this device") and is not remembered. Choosing a value
  in the Views panel clears it.
- `?stepdown=off` turns stepping down off for a visit. It is for captures and smokes: a software renderer takes
  seconds per frame, and there the tier that was asked for must be the tier that is drawn (D31).

### 3.5 States

```mermaid
stateDiagram-v2
    [*] --> Resolve
    Resolve --> Fast: setting fast
    Resolve --> Auto: setting auto (phone default)
    Resolve --> Beautiful: setting beautiful (desktop default)

    state Auto {
        [*] --> AutoIdle
        AutoIdle --> AutoMoving: input or scene change
        AutoMoving --> AutoMoving: fast frame
        AutoMoving --> AutoSettling: no frame asked for
        AutoSettling --> AutoMoving: input
        AutoSettling --> AutoRefined: 200 ms, one beautiful frame
        AutoRefined --> AutoIdle: drawn
    }

    state Beautiful {
        [*] --> BeautifulIdle
        BeautifulIdle --> BeautifulDrawing: input or scene change
        BeautifulDrawing --> BeautifulIdle: nothing left to draw
    }

    Beautiful --> Auto: median moving frame over 40 ms
    Auto --> Fast: refined frame over 1 s
    Fast --> Resolve: user picks another value
    Auto --> Resolve: user picks another value
    Beautiful --> Resolve: user picks another value

    Fast --> Render: Render pressed
    Auto --> Render: Render pressed
    Beautiful --> Render: Render pressed
    state Render {
        [*] --> Checking
        Checking --> Unsupported: no WebGPU
        Checking --> Tracing: supported
        Tracing --> Tracing: one more sample
        Tracing --> Done: sample target reached or Stop
        Done --> Tracing: view changed
    }
    Render --> Resolve: closed
```

## 4. Architecture

### 4.1 Where the code lives

Paths are under `apps/web/src/` unless they start with `packages/`.

| Part                | Path                                       | Chunk              | Does                                                                     |
| ------------------- | ------------------------------------------ | ------------------ | ------------------------------------------------------------------------ |
| Finish definitions  | `packages/shared/src/finishes/`            | (shared)           | Ids, names, tile sizes, licences; used by api, web and CI                |
| Home model          | `packages/shared/src/model/home-model.ts`  | (shared)           | `finishes` on rooms and exterior surfaces                                |
| Builder             | `builder/buildHome.ts`                     | main               | Descriptors, with finish ids, wall faces and UV frames                   |
| Draw list           | `builder/drawList.ts`                      | main               | Turns descriptors and piece parts into `DrawItem`s (§4.2)                |
| Batching            | `scene/batches.ts`                         | main               | Merges draw items into few geometries, with UVs in metres                |
| Scene               | `scene/Scene.tsx`, `scene/ShellMeshes.tsx` | main               | Canvas, batches, pieces, furniture layer                                 |
| Quality             | `quality/`                                 | main               | The setting, its storage, the frame governor                             |
| Light rig           | `lighting/`                                | main               | The rig interface, view presets, the environment, the lamp pool (§6.4)   |
| Finishes at runtime | `finishes/`                                | main               | Material cache, texture loading by tier                                  |
| Texture files       | `finishes/textures/<set>/`                 | assets (hashed)    | WebP files, fetched when a finish is first drawn                         |
| Beautiful           | `beautiful/`                               | `render-beautiful` | The AO pass, bloom and the beautiful-only extras (grass tufts)           |
| Frame output        | `scene/output.ts`                          | main               | The offscreen target and the output pass every frame goes through (§4.5) |
| Views               | `views/`                                   | `render-views`     | Named views, section plane, caps, backdrop, image export (D51)           |
| Render mode         | `render-mode/`                             | `render-path`      | Its canvas, WebGPU renderer and path tracer                              |
| Catalogue           | `catalog/`                                 | `catalog-pieces`   | The piece modules: parts with shapes and a finish (§8.2)                 |

```mermaid
flowchart TB
    subgraph git["Git: reviewed by PR"]
        HOME["data/homes/home.json<br/>rooms, surfaces, finishes"]
        SEED["home.seed.json<br/>placements, params"]
        FIN["shared/finishes<br/>finish definitions"]
        TYPES["shared/catalog<br/>type definitions"]
        TEX["finishes/textures<br/>WebP + ASSETS.md"]
    end

    subgraph main["Main chunk"]
        BUILD["builder/buildHome<br/>descriptors"]
        DRAW["builder/drawList<br/>DrawItem[]"]
        BATCH["scene/batches<br/>merged geometry, UVs"]
        MAT["finishes<br/>material cache"]
        SCENE["scene/Scene<br/>Canvas, frames on demand"]
        GOV["quality<br/>setting + frame governor"]
        RIG["lighting<br/>rig, environment, lamp pool"]
        OUT["scene/output<br/>target + output pass"]
    end

    subgraph lazyC["Lazy chunk: catalog-pieces"]
        PIECES["catalog piece modules<br/>parts"]
    end

    subgraph lazyV["Lazy chunk: render-views"]
        VIEWS["views<br/>section, caps, export"]
    end

    subgraph lazyB["Lazy chunk: render-beautiful"]
        AO["ambient occlusion pass"]
        EXTRAS["beautiful-only extras:<br/>grass tufts, bloom"]
    end

    subgraph lazyP["Lazy chunk: render-path"]
        PT["WebGPU canvas<br/>path tracer"]
    end

    HOME --> BUILD
    SEED --> PIECES
    TYPES --> PIECES
    FIN --> MAT
    TEX -.->|fetched on first use| MAT
    BUILD --> DRAW
    PIECES --> DRAW
    DRAW --> BATCH
    MAT --> BATCH
    BATCH --> SCENE
    RIG --> SCENE
    VIEWS --> SCENE
    GOV --> SCENE
    SCENE --> OUT
    GOV -.->|loads when needed| lazyB
    lazyB -->|inserts AO before| OUT
    DRAW -.->|same draw list| PT
    MAT -.-> PT
    VIEWS -.->|camera, cut| PT
```

### 4.2 The draw list and batching

One layer lies between the builder and three.js.

- A **draw item** is one solid with everything needed to draw it: a shape (box, extruded outline, flat
  polygon, cylinder, and later the shapes of §8.2), a world transform, a finish id and tint, shadow flags, the
  **group** it belongs to and, for cut faces, a `cap` flag.
- The **draw list** is the ordered array of draw items of a home with its placements. It is plain data, built
  without three.js, and is what the golden tests record (§11.2).
- **Batching** merges draw items into geometries. One batch holds every item with the same **batch key**.

| What                                                         | Batch key                            | Result                                                     |
| ------------------------------------------------------------ | ------------------------------------ | ---------------------------------------------------------- |
| Shell: walls, slabs, floors, ceilings, stairs, roof          | level, apartment, finish             | One mesh per finish per apartment per level                |
| Outdoors: terrain, areas, fences without gates, outbuildings | outdoor area or structure id, finish | One mesh per finish per area                               |
| A piece: window, door, gate, furniture item                  | piece id, opaque or transparent      | One opaque mesh and at most one transparent mesh per piece |

- **Visibility keeps working without re-merging.** The cutaway hides levels, apartments and outdoor areas;
  each is part of the batch key, so hiding one is hiding its batches. Changing the visibility never rebuilds
  geometry.
- **Tints are vertex colours.** A batch has one material per finish; each item's tint is written into the
  vertex colours, so differently tinted items of the same finish still share a draw call. A piece's parts
  merge the same way: the part colours become vertex colours.
- **UVs are written at merge time,** in metres, by the conventions of §5.4.
- **A part with its own roughness, metalness or shadow flags stays a mesh of its own** until parts name
  finishes (§5.7): one material cannot hold them per vertex. Most pieces are one or two meshes; none is
  more than four (D24). A piece's transparent parts are drawn in the order of its parts, whatever the camera:
  one mesh has one order, where three.js sorted separate meshes by distance.
- **Picking stays per piece.** Nothing in the shell can be picked. A piece keeps its
  own group and meshes, for the click handler, the "is it frontmost" ray test and the highlight.
  The highlight clones the piece's material while it glows.
- **Walking is unaffected:** collision is computed from descriptors, not meshes.
- **Placed furniture is merged once more, across pieces (D119).** The opaque meshes of every resting piece
  that share a finish, material settings and shadow flags are one mesh for the whole layer, in world
  coordinates: a new placement costs a draw call only for a material the view does not have yet, or for a
  translucent part. Each piece keeps its own group and meshes, hidden: three.js casts a ray at a hidden mesh,
  so the pointer still finds the piece by its own shape, and the drag, the click and the measuring point work
  as before. A translucent mesh stays with its piece, drawn, so glass is still sorted by distance per piece.
  The merged mesh copies the pieces' vertices, turned and moved; nothing is built again from the parts.
  Its bounding box is the union of the pieces' turned boxes, which the sun's shadow is fitted to.
  What reads the scene mesh by mesh takes the piece's hidden mesh for the piece: the lawn's tufts stay out
  from under a mat because its hidden mesh says `userData.cover`, and the merged mesh says it is no cover.
- **In a first-person walk the merged furniture draws only the rooms the view can see** (§10.5): each merged
  mesh knows the index range and box of every piece in it, and the view's draw leaves out the pieces of rooms
  behind walls. The draw calls stay the same; the shell, the openings and everything outside the rooms are
  drawn whole.
- **Furniture being dragged** is out of the merged mesh: a selected or colliding piece draws its own meshes,
  which glow, and a drag starts by selecting. So a drag moves a group and rebuilds nothing. Selecting a piece
  and releasing it rebuild the merged meshes of that piece's materials only.

Expected draw calls for the default view: about 40 shell and outdoor batches plus about 80 pieces at one or two
meshes each, so **150 to 250 per frame** instead of about 1,400. §10 turns that into a budget.

### 4.3 The render loop

**Frames on demand everywhere.** With merged batches, a static shadow map
and a refine step, drawing only on change is simpler and cooler on every device, a phone and a desktop alike,
including walk mode's watcher (`WalkRig`).

The **frame governor** owns the decision of what a frame contains.

- It knows whether the view is **moving**: orbit controls between `start` and `end`, a furniture drag, the walk
  figure changing, a camera animation.
- It picks the tier per frame from the setting (§3.2) and its own step-down state (§3.4).
- It marks the canvas with `data-frame="moving|settled"` and `data-tier="fast|beautiful"` so smokes and
  screenshots wait for a settled frame instead of sleeping. The tier is that of the frame on screen: in `auto`
  it is `fast` while the view moves and `beautiful` once it has refined.
- It records frame times for the `?perf` readout (§10.3).

**Shadows are static.** The sun's shadow map is drawn only when what casts shadows changed: the model, the
visibility, a placement after a drag ends, the walking figure in the overview, the light rig, or the section
plane. While furniture is dragged the
map is redrawn each frame of the drag, and never otherwise. The shadow frustum is fitted to what the view can see
(`lighting/sunShadow.ts`): when the view settles or jumps, to the part of everything that casts or takes a shadow
that lies in the camera's frustum, and from a room at eye level to the house's inside and what each window, door
and roof window of its outer walls and roof shows, and never wider than what casts. A receiver outside the map
would take the full sun, so the fit holds every receiver the view can see that a caster could shade. While the view
moves and leaves the fitted part, the map is fitted to what the view sees grown by 2 m on each side
(`MOVING_GROWTH`), so its texels stay near those of the settled fit and a shadow does not coarsen at the start of a
walk; after 4 such fits in one move (`MOVING_REFITS`, `scene/sunShadowFrames.ts`) it covers everything until the
view settles. A move draws it at most six times, and a frame never draws it for the fit alone. A still view
that leaves the map is fitted to that view at once.
The fit is a function of the view and the scene, so the same view gets the same map (§6.7).

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Controls as Orbit controls / walk / editor
    participant Gov as Frame governor
    participant R3F as R3F loop (on demand)
    participant Scene as Scene (batches, rig)
    participant Shadow as Sun shadow map
    participant Post as AO pass (lazy)

    User->>Controls: drag
    Controls->>Gov: moving = true
    Controls->>R3F: invalidate()
    loop each frame while moving
        R3F->>Gov: which tier?
        Gov-->>R3F: fast (setting auto)
        R3F->>Scene: draw into the target, then the output pass
        Note over Shadow: not redrawn: casters unchanged
    end
    User->>Controls: release
    Controls->>Gov: moving = false
    Gov->>Gov: wait 200 ms without a frame request
    Gov->>R3F: invalidate(), tier beautiful
    R3F->>Post: same scene, with AO before the output pass
    Note over Scene,Post: no shader is compiled: same materials and lights (4.5)
    Gov->>R3F: mark canvas settled, stop
    Note over R3F: idle: no draw calls

    User->>Controls: move a piece of furniture, release
    Controls->>Scene: placement changed
    Scene->>Shadow: needsUpdate (casters changed)
    Scene->>R3F: invalidate()
```

### 4.4 Lazy chunks

The main chunk holds everything the fast tier needs. The beautiful tier and render mode are separate chunks
that the main chunk never imports statically.

- `render-beautiful` is requested when the setting is `beautiful` or `auto`, after the first fast frame is on
  screen. Until it arrives the viewer draws fast frames; nothing waits for it.
- `render-path` is requested when "Render" is pressed, after a WebGPU check. A browser whose only WebGPU
  adapter is drawn by the processor (a fallback adapter) counts as having none (D99).
- `render-denoise` (the denoiser's code) and its weights, a file of their own, are requested by `render-path`
  when a still starts (D114, D116): never before "Render", and never for a browser without WebGPU.
- **The main chunk is one file** (D95): everything the entry reaches statically, whichever lazy chunks also
  import it.
- `render-views` holds the named views (§7): their URLs and cameras, the Views control, the ground, the section's
  caps and the image export. It is requested when the viewer opens, beside the first frame, and nothing waits
  for it but a `?view=` link: until that view has opened, the canvas is not marked settled (D51).
- Textures are files, not code: each is requested when a finish that uses it is first drawn, in the one size
  the device's class calls for (§5.3). A finish draws with its tint alone until its texture arrives. While a
  file is on its way the view has not settled (§4.3), so a capture waits for it; a file that neither arrives
  nor fails within 30 s counts as failed (D44).
- **A texture that fails to load** leaves that finish on its tint, in whatever tier is drawn. A failure on the
  way (a network error or a server error, 5xx) is asked again twice, after 1 s and 3 s, before it counts; a
  missing file (4xx), a file that cannot be decoded and the 30 s limit count at once. The viewer shows one toast
  for the visit ("Some surfaces could not be loaded") and tries again on the next visit. It does not change the
  tier.
- **A chunk that fails to load** leaves the viewer in the fast tier with a toast, never blank.

### 4.5 Stable shader programs

three.js compiles a shader program per combination of material features, light counts, shadow counts, the
environment, the output colour space, tone mapping and clipping planes. A change in any of them recompiles
every affected material, which on a phone can take longer than a whole refined frame is allowed. So:

**Nothing that is part of a program differs between the fast and the beautiful tier.** Switching tier, and
moving between rooms, compiles nothing.

| What three.js keys programs on     | How the design keeps it fixed                                                                                                                                                                                                                                                             |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Number of lights of each type      | A **lamp pool** made once per canvas, for its lamps setting (§6.4). Lamps are moved and dimmed, never removed; fewer lamps leave the rest dark, and only more lamps than the pool has add lights, once, compiled ahead                                                                    |
| Number of lights that cast shadows | Made with the pool: the sun everywhere, plus 4 pool lamps on a desktop, in both tiers. A shadow switched off fades (its intensity, a uniform) and draws no map; only more shadows than were made add casters, once, compiled ahead                                                        |
| Shadow map type                    | One type per device and setting (§6.2); the tiers differ in the filter only with contact hardening                                                                                                                                                                                        |
| Environment                        | Present in both tiers and every setting; its intensity is a uniform, 0 with the environment light off                                                                                                                                                                                     |
| Texture maps of a material         | One size per device (§5.3). Every map slot of a finish holds a 1 × 1 placeholder until its file arrives, so arrival swaps a texture and not a program. Every textured finish of a device has the same slots (colour, normal, and roughness on a desktop), whatever maps its set has (D45) |
| Tone mapping, output colour space  | **Every** frame is drawn into an offscreen target and brought to the canvas by the output pass. Material shaders never tone-map                                                                                                                                                           |
| Anti-aliasing samples              | A property of the target, not of programs: two targets are kept                                                                                                                                                                                                                           |

- **Things that do change programs are view changes,** and happen rarely: switching a section on or off
  (a clipping plane), a finish appearing for the first time, the first highlight of a piece, a light setting
  beyond the lights the canvas was made with (D122). Each is **compiled ahead** with `renderer.compileAsync`
  while the previous frame stays on screen.
- **Warm-up:** after the scene is built, and again when the `render-beautiful` chunk arrives, everything is
  compiled ahead once, including the AO pass's own programs and the beautiful-only extras (which exist from
  then on and are only hidden in fast frames). The AO pass compiles its programs when it first runs, so its
  warm-up is one beautiful frame that is not shown; frames turn beautiful when the GPU has drawn it. The
  half-resolution AO of a desktop's moving frames after a step down (§3.4) warms up the same way, as one
  unshown frame after the first refined frame that follows the step down; until then they go without it.
- **The governor ignores a frame that compiled** when it judges frame times (§3.4), so a legitimate compile
  cannot trigger a step down.
- **Check:** the `?perf` data carries the renderer's program count and a counter of compiles. The smoke
  (§11.3) asserts that both are unchanged across fast → beautiful → fast, and across a walk from one room to
  the next.

```mermaid
sequenceDiagram
    autonumber
    participant App as Viewer (main chunk)
    participant Gov as Frame governor
    participant Net as Network / cache
    participant B as render-beautiful
    participant P as render-path

    App->>Gov: setting = beautiful
    App->>App: first frame, fast tier, tints only
    par textures
        App->>Net: fetch finish textures for this device class
        Net-->>App: textures (immutable, cached)
        App->>App: redraw as each arrives
    and beautiful chunk
        Gov->>Net: import("beautiful")
        Net-->>B: chunk
        B-->>Gov: ready (AO pass compiled)
        Gov->>App: frames now beautiful
    end

    Note over App,P: later: the user presses Render
    App->>App: WebGPU available?
    alt no WebGPU
        App-->>App: message, stay in the current tier
    else WebGPU
        App->>Net: import("render-mode")
        Net-->>P: chunk
        App->>P: draw list, finishes, light rig, camera, cut
        loop until the sample target or Stop
            P->>P: one more sample
            P-->>App: progress (samples, seconds)
        end
        P-->>App: image (Save image)
    end
```

## 5. Materials and finishes

### 5.1 The idea

A **finish** is a named surface material: oak-look tile, white wall paint, clay roof tiles. Finishes are
catalogue entries in git, like piece types. A room, an exterior surface or a catalogue part refers to a finish
by id and may tint it. The renderer never invents a material: anything without a finish gets the default for
its kind of surface.

### 5.2 The finish library

Definitions live in `packages/shared/src/finishes/definitions/` and are validated at import, like the type
catalogue. The api and CI read them to check that a home refers only to finishes that exist.

| Field                    | Meaning                                                                                                                                                                                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                     | `<material>.<name>`, lower case, e.g. `tile.oak-look`, `paint.plain`, `tile.light-60`                                                                                                                                                                                                                        |
| `name`, `description`    | For the catalogue page and for people choosing                                                                                                                                                                                                                                                               |
| `surfaces`               | Where it may be used: `floor`, `wall`, `ceiling`, `facade`, `roof`, `ground`, `part`. Empty for `cut.dark`: only the viewer draws it                                                                                                                                                                         |
| `texture`                | The id of its texture set, or none: a **plain** finish is a colour with roughness and has no files                                                                                                                                                                                                           |
| `tileSize`               | Metres covered by one repeat of the texture, measured from the source                                                                                                                                                                                                                                        |
| `tint`                   | Its default colour as `#rrggbb`; the texture is multiplied by it                                                                                                                                                                                                                                             |
| `tintable`               | Whether a use may change the tint (paint: yes; clay tiles: no)                                                                                                                                                                                                                                               |
| `roughness`, `metalness` | Numbers; the roughness map, where a set has one, multiplies `roughness`. A phone, which loads no roughness map, draws `roughness` times the map's measured mean and spreads it by the colour map's luminance along the map's measured fit (`definitions/roughness.ts`, checked by `pnpm finishes:roughness`) |
| `source`                 | For textured finishes: provider, asset id, URL, licence (`CC0-1.0`), date fetched, `crop` where one repeat is cut from a part of the source, and `tone` (brightness and saturation factors) where the colour map is lightened or muted on the way in                                                         |

The library starts with these finishes. Textured ones count against the budget; plain ones are free.

| Kind            | Textured                                                                                           | Plain                                                           |
| --------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Floors          | `tile.oak-look`, `tile.light-60`, `concrete.screed`                                                | `floor.neutral`                                                 |
| Walls, ceilings | `plaster.fine` (relief only)                                                                       | `paint.plain`, `shell.neutral`                                  |
| Exterior        | `render.facade` (relief only), `roof.clay-tile`                                                    | `cut.dark`                                                      |
| Ground          | `grass.lawn`, `paving.concrete-slab`, `gravel.fine`, `asphalt.plain`, `soil.plain`, `stone.rubble` |                                                                 |
| Parts           | `wood.veneer`, `fabric.weave` (relief only)                                                        | `metal.brushed`, `ceramic.white`, `plastic.matt`, `glass.clear` |

The library started with 13 textured sets, three of them relief only (D36); `stone.rubble` is the first one added from photos (D49). A new finish is its own PR, like a new piece type: the definition, the texture files,
the manifest entry, and a note of which photo ids called for it.

### 5.3 Texture files

- **Source:** CC0 libraries only (Poly Haven, ambientCG). Each file is downloaded once by a script that checks
  the provider's checksum, and is then converted. Poly Haven publishes an MD5 per file. ambientCG publishes
  only sizes: the script compares the archive's size and pins its SHA-256 in `tools/finishes/checksums.json`
  on the first download (D37).
- **Format:** WebP. No GPU-compressed format: it would add a transcoder to the bundle and a
  toolchain to CI, and the memory budget (§10) holds without it at these sizes.
- **Maps and sizes:** every set has `color` and `normal` at **512** and **1024** px. A set may have `roughness`
  at 1024 px. Relief-only sets (plaster, facade render) have no `color` map. Besides the sets, one 256 px noise
  texture of one byte per texel (87 kB with its mipmaps) is made in code for Surface variation (`docs/graphics.md`).
  The phone's spread of a mean roughness and the noise are one patch of three's standard shader for every
  standard material (`finishes/surface.ts`), switched by uniforms: a material that is not a finish draws as three
  draws it, and no setting of them links a program.
- **One size per device, in every tier:** a phone fetches the 512 px maps and nothing else. A desktop fetches
  the 1024 px maps, with the roughness map, and nothing else. No device ever holds two sizes of a set, so the
  memory budget of §10.1 is what is really resident, and no texture is swapped when the tier changes. Until a
  file arrives the finish draws with its tint (§4.4).
- **Where:** `apps/web/src/finishes/textures/<set>/<map>-<size>.webp`, imported by URL so Vite gives them
  hashed names under `/assets/`, which nginx already serves as immutable.
- **Manifest:** `apps/web/src/finishes/ASSETS.md`, generated from the definitions, lists every file with its
  source, licence, size and SHA-256. A unit test fails when a file is not listed, a listed file is missing, a
  checksum differs or a budget of §10 is exceeded.
- **In git:** the files are committed to the repository as plain files, not Git LFS. The manifest test caps the
  folder at 16 MB; the fourteen sets take about 5.7 MB.
- **Tooling:** `tools/finishes/fetch.mjs` (download, verify, convert, write the manifest). It runs on a
  developer machine or in an agent session, not in CI; CI only checks the result.

### 5.4 UV conventions

All UVs are in **metres** before the finish's `tileSize` divides them, so one definition tiles correctly on
every surface.

| Surface                | `u` runs                     | `v` runs                     | Origin                                 |
| ---------------------- | ---------------------------- | ---------------------------- | -------------------------------------- |
| Floor, ceiling, ground | along plan x                 | along plan z                 | the plan origin, so neighbours line up |
| Wall face              | along the wall               | up                           | the wall's start, at its floor         |
| Roof plane             | along the eave               | up the slope, true length    | the eave's start                       |
| Catalogue part         | box projection, local x or z | box projection, local y or z | the part's middle (D73)                |

- A use may turn a floor finish by a quarter turn (`rotation: 90`), for the direction planks run.
- UVs are computed by the batching step from descriptors. Nothing recomputes them at runtime.

### 5.5 Finishes in the home model

`home.json` has optional fields for finishes. A missing field means "the default for this kind of surface".

A **finish use** is:

```json
{
  "finish": "tile.oak-look",
  "tint": "#d9c2a0",
  "rotation": 90,
  "source": "estimated-from-photo",
  "photos": ["<photo id>"],
  "note": "Planks run along the long side of the room"
}
```

- `source` is the existing `DimensionSource`: `mock` for a placeholder, `estimated-from-photo` when chosen
  from photos, `measured` when the owner named the product or colour.
- `photos` are photo ids from the photo store. The existing `note` stays free text.
- `tint` is allowed only where the finish is `tintable`. `rotation` is 0 or 90 and only for the floor of a
  room.

| Where                               | Field                                                  | Default when missing                                                                                                                                                                       |
| ----------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A room                              | `finishes.floor`, `finishes.walls`, `finishes.ceiling` | `floor.neutral`, `paint.plain`, `paint.plain`                                                                                                                                              |
| The building                        | `building.finishes.facade`, `.roof`                    | `render.facade`, `roof.clay-tile`                                                                                                                                                          |
| An outdoor area                     | `finish`                                               | By kind: garden → `grass.lawn`, patio and path → `paving.concrete-slab`, driveway → `paving.concrete-slab`, road → `asphalt.plain`, gravel → `gravel.fine`, embankment → `concrete.screed` |
| An outbuilding                      | `finish` (its walls)                                   | By kind: garage, carport and porch `render.facade`, shed and compost `paint.plain`, each tinted with its colour                                                                            |
| A stair                             | `finish`, `risers`, `railing`                          | `tile.oak-look`, `paint.plain`, `wood.veneer`                                                                                                                                              |
| Terrain in section, cut faces       | (not in the model)                                     | `soil.plain`, `cut.dark`                                                                                                                                                                   |
| Rooms of the ground floor and attic | (not allowed)                                          | `shell.neutral` everywhere (§7.5)                                                                                                                                                          |

- **Which rooms take finishes** is a rule of the schema, not a list: the rooms of the **lowest level**, the one
  modelled inside. A room of any level above is rejected with `finishes` (D38).

- **Wall faces belong to rooms.** A wall has two long faces. Each face takes the `walls` finish of the room it
  borders; the builder finds that room with a point just in front of the face, and splits a face where that
  room changes along the wall. A face that borders no room is an exterior face and takes the facade finish
  when that point lies outside the footprint; inside it (a shaft, a gap between room outlines) it takes the
  level's default wall finish (D41). There is no finish per wall.
- **A room's ceiling is a surface of its own,** just under the slab above, shown and hidden like a lowered
  ceiling: the slab is one solid per level and cannot take a finish per room (D42).
- **Defaults are plain on purpose** indoors: a room nobody has refined looks neutral, not falsely specific.
- **Validation:** the zod schema and the generated JSON Schema gain these fields (`pnpm schema:generate`). The
  api and CI reject an unknown finish id, a finish used on a surface it does not list, and a tint on a finish
  that is not tintable.
- **Pastel room colours** are a view option, "Plan colours", for telling rooms apart. It is off
  by default and remembered per device: everyone sees finishes.
- **Finishes are edited in git,** by a PR to `home.json`. There is no editing of finishes in the app in this
  epic; it can follow later with the same data model, stored like opening overrides.

```mermaid
erDiagram
    FINISH {
        string id PK "material.name"
        string name
        string surfaces "floor, wall, ceiling, facade, roof, ground, part"
        string texture FK "optional"
        number tileSize "metres per repeat"
        string tint "#rrggbb"
        boolean tintable
        number roughness
        number metalness
        string licence "CC0-1.0"
        string sourceUrl
    }
    TEXTURE_SET {
        string id PK
        string maps "color, normal, roughness"
        string sizes "512, 1024"
        string sha256
    }
    FINISH_USE {
        string finish FK
        string tint "optional"
        number rotation "0 or 90, floors"
        string source "mock, estimated-from-photo, measured"
        string photos "photo ids"
        string note
    }
    ROOM {
        string id PK
        string levelId
        string apartmentId
    }
    BUILDING {
        string id PK
    }
    OUTDOOR_AREA {
        string id PK
        string kind
    }
    STAIR {
        string id PK
    }
    CATALOG_TYPE {
        string id PK "family.name"
    }
    PART {
        string shape
        string color
        string finish FK "optional"
    }
    PLACEMENT {
        string id PK
        string typeId FK
        string params "may hold a finish choice"
    }

    FINISH }o--o| TEXTURE_SET : "drawn with"
    FINISH_USE }o--|| FINISH : "refers to"
    ROOM ||--o{ FINISH_USE : "floor, walls, ceiling"
    BUILDING ||--o{ FINISH_USE : "facade, roof"
    OUTDOOR_AREA ||--o| FINISH_USE : "finish"
    STAIR ||--o| FINISH_USE : "finish"
    CATALOG_TYPE ||--|{ PART : "draws"
    PART }o--o| FINISH : "finish"
    PLACEMENT }o--|| CATALOG_TYPE : "is a"
```

### 5.6 How agents choose finishes from photos

The `my-home-photo-modelling` skill has these steps in full.

1. **Collect** the photos of the room or surface, as for any refinement. Outside, only photos taken from the
   owner's garden, patio or the street.
2. **Choose** the library finish that matches the material. Judge material and pattern, not lighting.
3. **Tint,** where the finish is tintable: take the colour from a lit, unshadowed part of the surface in two
   photos and use a value both agree on.
4. **Record** the finish use with `source: estimated-from-photo` and the photo ids.
5. **Missing finish:** when nothing in the library fits, add one in its own PR from a CC0 source.
6. **Unsure:** ask for a photo (`photo-requests.sh`) instead of guessing. Until it arrives the surface keeps its default,
   by leaving the field out or as the default finish with `source: mock` and a note that names the request (D50).

Two rules hold throughout. **Photos are referenced by id and never uploaded or committed.** And **no texture
made from a photo is ever committed:** a texture cut from the owner's photo would put the photo into git. A
generated texture may be loaded from the image store at runtime
([ai-images.md](ai-images.md) § 6).

### 5.7 Finishes on catalogue pieces

- A part may name a finish: `material.finish`. Its `color` stays and acts as the tint.
- A type offers a choice of finishes with the existing `choice` parameter, whose option values are finish ids.
  A `basic` choice is stored per use in the seed like a colour.
- A part without a finish draws its colour, roughness and metalness.
- The finish gives the roughness and metalness; a finish that is not tintable keeps its own colour (D72). The
  texture is projected in the part's own frame (D73). Outside the viewer (piece page, thumbnails) the phone's
  texture files are used (D74).
- A choice of finish is a `choice` marked `finish`: the catalogue refuses an option that is no finish of the
  library or not for parts, at import (D75).

## 6. Lighting and post-processing

### 6.1 The light rig

A **light rig** is plain data that says how a view is lit. Views choose a rig; tiers decide how much of it is
drawn.

| Field         | Meaning                                                             |
| ------------- | ------------------------------------------------------------------- |
| `sun`         | Direction, colour, intensity                                        |
| `environment` | Intensity of the ambient environment                                |
| `interior`    | The factor applied to the environment under a ceiling (default 0.3) |
| `lamps`       | Whether fixtures emit, and their intensity factor                   |
| `backdrop`    | `sky`, `studio-light` or `studio-dark`                              |
| `exposure`    | Tone-mapping exposure                                               |

### 6.2 Sun

- **A studio sun, per view.** Each named view sets the sun where it lights the faces turned to the camera. For
  the free orbit view the sun keeps a fixed direction.
- **No geographic sun.** Nothing derives a sun position from a place, a date or a time.
- **Shadow:** one map, fitted to what the view sees, 2048² on a desktop and 1024² on a phone, drawn only on
  change (§4.3). The renderer asks for `PCFShadowMap` explicitly, on a phone and on a desktop (D26): the shadow
  type is fixed per device and setting (§4.5). With
  `softShadows` the filter is wide in every frame, moving or at rest, with the light's radius, which is a uniform:
  the five samples cost the same at any radius, so a shadow keeps its softness when the view starts or stops. three r187 filters a PCF map with five
  samples on a disc whose size is the light's radius, turned per pixel by a fixed pattern of the pixel's position
  (no time in it, §6.7), so the radius alone gives the penumbra. `VSMShadowMap` is not used.
- **Bias per texel of the fit** (D123): the normal offset reaches as far as the widest filter of a beautiful
  frame (the outermost sample at 0.95 of the radius, one texel more for the comparison's blend, a tenth more), so
  no surface shadows itself at any angle; the bias toward the light is half a texel. A shadow then meets its
  caster within about half a texel.
- **Contact hardening** (`contactHardening`, off by default, D124): every shadow map holds raw depth
  (`BasicShadowMap`), and `lighting/contactShadow.ts` replaces three's basic branches. A beautiful frame's sun
  searches the map for blockers, 16 samples within the penumbra a blocker at the top of the map would cast, and
  filters with 16 bilinear taps on a disc as wide as the sun's disc of 0.53° makes the penumbra at the blockers'
  distance, 0.75 to 16 texels: sharp where a shadow meets its caster, softer farther away. Each tap compares a
  texel with the receiver's plane at that texel, so a wide disc does not shadow a sloped receiver. Fast frames
  take five such taps on the soft filter's disc of three texels, and the lamps twelve samples as wide as the comparing map's.

### 6.3 Environment and backdrop

- **Environment:** a neutral studio environment generated in the browser at start (a few lit panels,
  prefiltered once). It costs no download and has no colour cast: a sky photograph
  tints shaded walls blue. It lights both real-time tiers.
- **Outside** (D128): a finish made for the facade, the roof or the ground (its first surface) takes a sky
  environment instead, made in the browser from the rig (`lighting/sky.ts`). It is a gradient from the eye-level
  backdrop's bottom at the horizon to its top overhead (`rigBackdrop`, so it darkens at night), a glow toward the
  sun in the sun's colour, and below the horizon a ground lit by the sun and the horizon. It is scaled so a
  surface facing up gets as much light from it as from the studio; the facade and the ground are lit blue from
  above and warm from a low sun, following the time of day. It is prefiltered again only when the rig's sky
  changes (its colours by 1/64, the sun's direction by 0.04), not per frame, and drawn by the studio's program:
  the program count is the same. The lawn's tufts take the lawn's.
- **Reflections** (`reflections`, D129): in the eye view inside a room, the specular light of every standard
  material comes from that room's own light instead of its map, through uniforms of the one patched program
  that swap a second cube and weigh it (`finishes/surface.ts`, `lighting/reflections.ts`). The room is
  captured from the middle of its box, or under the eye where the middle of an L-shaped room is outside it,
  into a 256 px cube prefiltered by three's PMREM generator, and reflected at full strength: its walls,
  windows and lamps show in the floor, the glass and the metal. With `box` the lookup is box-projected by the
  room's bounds (the outline's box, floor to ceiling); with `room` it is a plain cube. A surface outside the
  room's box, and every surface outside a room or in the other views, keeps its own map: the studio, or the
  sky of an outdoor finish. A room is captured again when the light rig, the lamps or the casters change,
  never while the view moves: a moving view that enters another room reflects the maps until it settles. The
  generator that prefilters the studio lives as long as the view, so a capture links no program; it draws
  the scene six times, and the measuring page times it. A room's half-float cube is about 4 MB, and the
  generator keeps its source cube. `studio`, or the environment light off, keeps the maps.
- **Indirect light** (`indirectLight`, D133): in the eye view inside a room, the diffuse light of the
  environment on every standard material is that room's irradiance instead of the studio's, computed at
  runtime, so nothing is baked (`finishes/surface.ts`, `lighting/probe.ts`). The room is captured from the
  middle of its box, as for its reflections, into a 64 px half-float cube with the frame's own lights (the sun
  through the windows, the lamps, the backdrop's top colour as the sky), and projected on the GPU to spherical
  harmonics of order 2 as three's `LightProbeGenerator` does (nine coefficients a colour), one texel each of
  a 9 × 1 half-float target (`lighting/shProjection.ts`), from 32 × 32 linear samples a face, each the mean
  of four texels. Nothing is read back, so the main thread never waits and no frame waits for a fence; the
  surface shader fetches the nine texels and three's `shGetIrradianceAt` evaluates them per pixel. The room's
  irradiance replaces the studio's diffuse light, never adds to it, at 2.2 of its strength (`PROBE_INTENSITY`).
  The capture is one bounce, and a white room's further bounces bring about 1/(1 − albedo) of it, 2 to 3 times.
  With the downlights shining downward (D134) the lamps no longer light the walls and the ceiling themselves, so
  the room's light is most of what a lit room shows. The value holds the view of photo `31ca7d51` at noon and at
  dusk nearest its target pictures (2.45 and 2.0 fit each best), and keeps the work room, the bed room and a
  night with the lamps on between 89 and 128 grey with at most 1.2 % of the view clipped; the exposure stays 1.
  Raising the exposure instead brightens the lamps' warm direct light with the fill. The room's light keeps 0.7
  of its saturation (`PROBE_SATURATION`): it is mixed toward its own luminance before it is applied, as a real
  room's further bounces off white walls dilute the colour of a warm floor under warm lamps, which one capture
  would carry onto every white surface. Keeping part of the studio
  fill as well only adds the same grey everywhere. The floor's colour reaches the walls, a side away from
  the windows is darker than one facing them, and at night the lamps' bounce replaces the studio. Two slots of
  uniforms hold the room of the eye and the nearest other room on its level within 1 m, faded in over that
  metre, so a walk through a door blends one room into the next. Each lights only the surfaces inside its
  room's box (as the reflections'), so a room's light never shows through a wall; a surface outside both keeps
  the studio. A room is captured while the eye is in it or within the metre, again when the light rig, the
  lamps, the casters, a shadow map or the loaded textures change, and never while the view moves. A capture
  draws no shadow map of its own, so a frame whose sun or lamp shadows are still to be drawn waits with it and
  asks for the next frame, which captures with them; the frame's shadows are fitted before the room's light is
  captured. The last capture so always has the complete scene, whatever order its textures and shadows came
  in. A capture lights its room in its own frame, so the frame that settles the view has the light and nothing
  holds the settle.
  A capture, of the room's light or of its reflections, draws the home and never a marker (`MARKER` of
  `lighting/unseen.ts`): a photo's marker and a photo request's camera on its tripod are drawn in the view only,
  so the requests open on an environment never colour a room's light.
  A capture that fails keeps the room's last light. No light is added:
  three's `LightProbe` would link `USE_LIGHT_PROBES` into every program, while these are uniforms of the one
  patched program, so a room or the option links none. The measuring page times each capture. `studio`, or
  the environment light off, keeps the studio.
- **Indoors:** an environment lights a closed room as if it had no ceiling. Views under a ceiling (eye level,
  first-person walking) multiply it by the rig's `interior` factor and rely on lamps; with `indirectLight`
  `room` that factor is left only on the specular part, and the reflections replace that in a room. The
  outside keeps its full environment there: at eye level the garden through a window is brighter than the
  room, whose exposure the view keeps. Without the probe this is the known limit of the real-time tiers; render
  mode has no such limit.
- **Baked lamps:** `lampLight` `baked` (the Interior preset) lights a room without the pool lamps or the capture.
  Its first layer is the room's night ambient: up to 32 room boxes (the smallest first, so a box inside another
  wins) each scale the studio's diffuse light on the surfaces inside them, to the level the daylit studio has
  under a ceiling, by `nightAmbient` (`readable` 1, `subtle` 0.4, `off` 0) and by half in a room without a lit
  lamp. The level is the same at every minute and every eye position, so walking through a door changes the
  light only as much as the two rooms differ, and a night is as readable as a day. Its second layer is the
  lamps, baked one room box a drawn frame (`lighting/lampBake.ts`) from the switched-on emitters: each lamp's light as the pool
  light gives it (1/d² to its range, its beam, its room's and open neighbour's boxes, and through the rectangle of
  an interior door in its room's wall, which the bake takes as open, so no light passes a wall without an
  opening) at the nodes of an L1 irradiance volume spanning each room box at about 0.4 m, and at
  5 cm texels of the box's floor and ceiling. On the floor, the pieces standing in the box shade each lamp: a
  10 cm grid, read between its nodes, sees four points of a lamp's 8 cm disc past the pieces' boxes, so a table
  or a sofa leaves a soft shadow; a lamp's own piece, rugs and pieces on a wall or the ceiling shade nothing. A
  downlight's housing keeps the ceiling above it dark and leaves a
  halo around it. The fragments of a box take the floor or ceiling map within 5 cm of that plane and facing it,
  the volume elsewhere, scaled by the rig's lamp intensity, as diffuse light added to the studio's. A room's bake
  is keyed by the lamps that reach it, so a moved or switched lamp bakes only those rooms again; the old light
  stays until the new one is complete. The define `BAKED_LAMPS` links once on a switch. With `shadowLamps` above
  0, the nearest lamps are pool lights that cast shadows, and their unshadowed light is taken out of the bake
  where they reach, so a lamp's light stays the same and only its shadow is added. Without bloom, small additive
  halos mark the lit lenses. Its third layer is the daylight through the windows (`lighting/windowBake.ts`): the
  windows and the french door in a box's exterior walls, in 20 cm patches, give each node and texel the light of a
  unit sky seen through them, in a fourth volume channel and the maps' alpha. The view scales it by the sky's
  colour and the rig's environment, and by half again in full sun for its bounce, so the clock changes a uniform
  and never the bake. Its reflections are per room: the eye's room and the two rooms nearest it each keep a cube,
  captured at rest from a fixed point inside the room (its middle, or the inside point nearest it), one room a
  frame; a surface reflects the cube of the room box it is in, so a room seen through a door reflects its own
  light. Six cubes are kept, and a cube stays until its room is captured again after a change. The probe's
  samplers give way to the two extra cubes, so the program uses no more texture units.
- **Ground** finishes vary as floors and walls do (Surface variation, `docs/graphics.md`), and their colour by ±12 % from the
  same noise, so a lawn, gravel or soil shows no tile repeat at 1.4 to 2 m. A lawn is 0.9 rough, gravel 0.85 and
  soil 0.95; the paving's roughness is its map's.
- **Backdrop:** `sky` is a flat blue and the default of the free view. Named views default to
  `studio-light` (white). `studio-dark` (charcoal) is offered as a backdrop; it is daylight on a dark ground,
  not an evening. `?backdrop=` chooses one for a visit; the Views panel has the control
  (§7.3).
- **Through windows** at eye level the backdrop is a simple vertical gradient.

### 6.4 Fixtures that emit light

- A catalogue type may declare that it **emits light**: a position in its local frame, a colour, an intensity
  in candela and a range. `fixture.downlight` is the first. The declaration is `emits(values)` of the type's
  piece module, next to `parts`, because the colour follows a parameter (D27). The rig's lamp factor turns
  candela into the scene's intensity.
- **A downlight is a black body as an eye adapted to the room sees it:** warm 2700 K, neutral 3500 K,
  daylight 5000 K, its colour on the Planckian locus with its brightest channel full (`catalog/kelvin.ts`, the
  locus white balance uses too). The eye discounts 0.7 of a lamp's distance from daylight white, in mired
  (`seenLamp`, `LAMP_ADAPTATION`, D132): a warm lamp is drawn as a 4570 K black body, warm white on white walls
  as in a photo of a lit room, not orange; a neutral one as 5170 K and a daylight one as 5960 K. At 0.7 the view
  of photo `31ca7d51` at noon and at dusk comes nearest its target pictures' red against blue. Its 65 cd are
  luminous: the scene's intensity is the candela over the colour's luminance, so a warm lamp lights as much as
  a cool one. With the lamp factor 0.028, the lamps of "Our home" light the floors of its lamp-lit rooms
  (kitchen, corridor, living room, bed room) to 0.65 to 0.77 by day, the level the daylight inside gives, and
  1.7 times that at dusk.
- **A downlight shines downward (D134).** Its emitter has a `beam`: its full 65 cd from straight down to
  `inner` 30°, falling off by a smooth step to `outer` 70°, and a `residual` 5 % beyond it and upward, for the
  trim and the housing. A real recessed downlight leaves its ceiling nearly dark, where a light in every direction
  25 cm under it drew a bright disc around each lamp, which the room probe then spread over the room. The floor
  under and around a lamp keeps its light (a point 1.5 m to the side of a lamp 2.1 m above is at more than 95 %),
  so the lamp factor's floors hold; its total output falls to that of a small recessed light. Each pool light holds
  its emitter's beam as the cosines of `outer` and `inner` and the residual, in a uniform beside its room boxes
  (`graphics/roomBounds.ts`, `setLampBeam`). The lights chunk scales it by the step of the cosine between straight
  down and the way from the light to the fragment, taken in the world. An emitter without a beam (the strips)
  holds (−1, 1, 1), its whole light in every direction. It is a few operations per pool light per pixel and no
  change of program. Render mode traces a beamed emitter as a `SpotLight` straight down with the same step (its
  `angle` the outer, its penumbra ending at the inner), and leaves out the residual: its bounces light the ceiling.
- **A lit lamp has a visible source.** The downlight's lens glows in the lamp's colour (`glow`, emissive) and
  the LED strips glow in theirs, while their room's lamps are on; a room switched off takes the glow off its
  lamp parts (`lampsShown` of `lighting/lamps.ts`, in the viewer and in render mode). The lens is one more
  material: one more draw call in the default view.
- **A fixed lamp pool.** The scene holds a fixed number of point lights, made once with the canvas for its
  lamps setting: **6 on a phone, 12 on a desktop** by default (`docs/graphics.md`). They are never removed: a
  setting of fewer lamps leaves the others dark, and only one of more lamps than the pool has adds lights, once,
  compiled ahead. Each frame's pool is assigned to the emitters nearest the orbit target by **moving** the
  lights and setting their colour, intensity and range; a pool light with no emitter has intensity 0. The
  number of lights the shaders see therefore never changes as the view moves (§4.5). In a view
  from inside a room (eye level, walking in first person) the pool gathers around the eye instead. The pool
  is the only artificial light: every lit pool light is at a placed fixture's emitter, and none is at the
  viewer.
- **The same lamps in both tiers.** Fast and beautiful frames light the same emitters at the same intensity,
  so a view does not change brightness when it settles into a refined frame.
- **Lamp shadows depend on the device, not the tier.** On a desktop, 4 pool lights cast shadows, in fast and
  in beautiful frames alike; they are assigned to the 4 nearest lit emitters. They are the pool's first
  lights, so a pool light's index is three.js's index of it, in its uniforms and its shadow map, for the
  canvas's life. A lamp shadow that a setting switches off fades (its intensity 0), draws no map and changes no
  program (D122). Their maps are static: redrawn when a caster or the assignment changes, not per frame. While
  something moves a caster (a furniture drag, the walking figure in the overview) only the sun's map follows it;
  the lamps' maps are drawn once it rests (D28).
  The exception is a lamp that is itself moved: its map belongs to its place, so dragging a downlight that
  casts a shadow draws that one map with each frame of the drag. It is rare and one map of the four.
- **A phone never draws a lamp shadow,** in any tier and any setting. The sun's is its only shadow map
  (§10.1). Its refined `auto` frame and "Beautiful" add ambient occlusion, anti-aliasing and the wider
  sun-shadow filter, and nothing that casts a shadow.
- **A lamp fades by position, never by time (D118).** Each emitter has a priority that is continuous in the
  focus: its distance, plus `ROOM_BIAS` (2) times the distance from the focus to the emitter's room on the plan
  (0 inside it), so a room's own lamps come before a nearer lamp behind a wall, without a jump at the doorway.
  The pool lights the emitters that come first. With more emitters than lights, an emitter's share of its
  intensity is a smooth step of how far its priority is ahead of the first emitter left out, over `FADE` (3 m):
  1 when it is that far ahead, 0 when they are level. A light therefore changes its emitter only while both
  are dark, and a step of a metre changes no share by more than `STEEPEST` (3: at most 0.075 in a frame of
  walking at 60 frames a second). With a light for every emitter, every share is 1. Outside a first-person
  walk the share is a function of the focus alone: the same in both tiers, the same after a step out and back,
  and nothing to animate once the view rests. A light keeps its emitter while that emitter is lit, so the four that cast shadows stay with
  theirs. The bias and the fade are a trade: a stronger bias or a shorter fade keeps more of a room's own
  lamps at full light, and makes the lamps of the next room come up faster on the way to its door.
- **In a first-person walk, the lamps of the rooms the view can see come first** (`lighting/lamps.ts`
  `litEmitters`, `lampSeen`). The walk's room set of §10.5 (`scene/roomSight`) is handed to `SceneLights.update`.
  A lamp counts as seen when its light reaches a seen room: its own room or a room it is open to, so the light
  through a doorway in view stays on, and the staircase's rooms and their neighbours keep theirs. A lamp
  without a room, outdoors, always counts as seen. The seen lamps are ranked by priority before every unseen
  one, and each group fades against the first lamp of its own group left out. A lamp of an unseen room is lit
  only while a light is left for it, and never holds one of the lights that cast a shadow (`assignPool`), so no
  shadow map is drawn for a lamp behind a wall. A lamp that drops out of sight moves off its shadow light to a
  free light without one. The pool's size and its programs stay. A room that comes into view switches its lamps
  up in that frame: the set changes only at an opening's edge, where the lamps behind it first light anything
  the view can see. Outside the walk, and in a walk outside every room, every room counts as seen.
- **No light through a wall (D29, D130).** An emitter's range is the distance to its room's farthest corner, or
  the type's own range when that is shorter, and its light stays inside its room's box: the bounding box of the
  outline from floor to ceiling, grown by `ROOM_BOUNDS_MARGIN` (1 cm). Each pool light holds its emitter's box in
  a uniform (`graphics/roomBounds.ts`), and the lights chunk of every standard material scales a point light by
  a smooth step of how far the fragment lies outside it, to nothing at `ROOM_BOUNDS_FADE` (10 cm). Outlines run on
  the centre line of an inner wall, so the next room's wall face, 12 cm on, is dark; the fade only softens the
  edge inside the wall. A room open to another, with no wall on a shared edge of at least 30 cm
  (`lighting/roomOpenings.ts`: the kitchen and the corridor), gives its lamps a second box of the rooms it is
  open to, so their light crosses the opening without an edge. A doorway is not open: its lintel stands on the
  edge, and an open door lets no lamp light through. The same holds on a phone, where no lamp casts a shadow.
  It costs about 50 scalar operations per pool light per pixel (two box tests), the same in every
  material, so no program changes;
  `SceneLights.update` writes the boxes when it writes the lights. A unit test assembles the standard shader as three does for WebGL 2 and compiles it
  with glslang (`scene/standardShader.glsl.test.ts`), so a broken patch fails `check`, before a browser runs it.
- **No light at the viewer (D118).** Walk mode once had a head lamp, a light at the figure's eyes in a room
  without an emitter; it also came on outdoors, and it switched at every such boundary. It is gone, with
  nothing in its place: a room is lit by the daylight that reaches it and by its fixtures, so every room that
  is modelled inside has a placed fixture (`data/homes`). "View from here" is lit the same way, at the
  photo's pose. The sun, the environment and the exposure of a view do not depend on where the viewer is.

### 6.5 The seam for time of day

Time of day belongs to a design of its own. This design gives it one place to plug in: the light rig is data, chosen by a
function `rigFor(view)`. That design can supply rigs from a clock (sun direction and colour, lamps on at night, a dark
backdrop) without touching tiers, finishes or the frame loop. Every rig is daylight.

### 6.6 Post-processing

Every frame, in both tiers, takes the same path: the scene is drawn into an offscreen target, and three.js'
own output pass brings it to the canvas with tone mapping and the colour-space conversion (§4.5). That path is
in the main chunk. The beautiful tier inserts ambient occlusion and bloom between the two, from the
`render-beautiful` chunk.

The passes are three.js' own (`three/addons`), not the `postprocessing` package. That
package requires three below 0.188 and would block upgrades of three; the addons ship with three itself.

| Pass              | Fast                                                                        | Beautiful                                                                           |
| ----------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Scene into target | No MSAA                                                                     | 4 samples on every device                                                           |
| Still at rest     | No                                                                          | With `supersampled`: 16 jittered frames, averaged (§3.3)                            |
| Ambient occlusion | No, except after a desktop's step down (§3.4)                               | `N8AOPass` from `n8ao` (ISC). Half resolution on phones. No temporal accumulation   |
| Bloom             | No, except in a frame the AO shades                                         | `bloom` on (High, Cinematic): 5 mips from half resolution, added before the grading |
| Sun shadow filter | Radius of 3 texels with `softShadows`, else 1                               | Same; with contact hardening 0.75 to 16 texels (§6.2)                               |
| Output pass       | The grading below, at the rig's exposure and the eye's adaptation, and sRGB | Same                                                                                |
| FXAA              | Yes, after the output pass                                                  | No: the target has 4 samples                                                        |

- **The eye adapts, partly, to the room it stands in** (`scene/adaptation.ts`, D141). A 1 × 1 pass before the
  output pass reads the DC term of the room probe's two slots (§6.3), the mean radiance of each room, blends their
  stops by the probe's weights, takes three quarters of the way to the view's own mean (`ADAPT_VIEW`, D144: the
  frame before bloom over its backdrop, as the log of its mean luminance, the mean the light check measures, in
  32 × 32 cells, `scene/viewMeter.ts`; a mean of the logs let the darkest pixels decide) and takes half
  the difference to a key of 0.18 at the rig's exposure, at most one stop either way. Outside the rooms it holds the last room's lift while the weights add up to a quarter or more,
  about the first 0.65 m past an outer door, and fades out by a metre (`ADAPT_HOLD`), so stepping out does not
  darken the view twice. It moves toward that over a time constant of 0.4 s,
  in a half-float target of its own (8-bit where the device has no float targets), and the output pass multiplies
  the frame by it before the tone mapper. Nothing is read back. With `lampLight` `baked` (no probe) the pass reads
  the baked light at the eye instead (`scene/bakedEye.ts`, D143): the DC term of the room's volume node there, lamps
  and window sky, plus the box's night ambient on the studio's mean irradiance, over π for the mean radiance, in the
  same two rooms by the same weights. Where neither is shown (the orbit views, the `studio` light, a bake not yet
  done) the gain is 1. Once the probe's slots, weights and captures (or the baked eye's position, rooms and bake)
  and the rig's exposure have held for 1.5 s it takes its target exactly, and until then the view does not settle,
  so a settled frame depends on the position alone (§6.7). Only a change while the view moves, or on the frame it
  stops, restarts the 1.5 s: one at rest (a capture, a switched lamp, a new bake) eases toward its target by the
  stop's deadline, or is taken in that frame once the eye has settled, so the pass asks for frames at most 1.5 s
  after the view stops, and the inputs are compared to 0.001 of a weight, 1 mm of the eye and 4
  digits of the exposure and the light, so a jitter below that restarts nothing. `?adapt=off` keeps the gain at 1, for the light check's before and
  after.
- **Fast frames are anti-aliased by FXAA,** one fixed step after the output pass, on the tone-mapped image: their
  target has no MSAA, and moving frames must not show stair-stepped edges (D21). A desktop's fast frames once had
  4 samples; on a software renderer they cost 1.7 times as much as with FXAA, so the fast tier uses FXAA everywhere.
  SMAA, three.js' `SMAAPass`, is not used (D127).
- **The render scale** (`renderScale`, 0.5 to 1) sizes the targets: the scene, the AO and the still are drawn
  at that share of the canvas's pixels across and down, and the output pass scales the frame up with a linear
  filter. The canvas keeps its pixel ratio, so the HUD and text stay sharp (D126). A frame drawn
  while the view moves is drawn at 0.75 of that again (`MOVING_SCALE`, `scene/outputSwitches.ts`), on every device
  and tier; the settled frame is drawn whole, as the output owes the settle one more frame once it showed a smaller
  one. The measuring page's what-ifs `scale-0.5` draws every frame at 0.5 of the setting and `moving-scale-1` the
  moving frames whole.
- **The backdrop is laid in by the output pass.** The target is cleared transparent and holds coverage in its
  alpha; the output pass tone-maps the frame and lays it over the backdrop colour. The backdrop so keeps its exact
  colour whatever the tone mapping, and glass or an anti-aliased edge in front of it blends with it as displayed
  (D23).
- **The AO pass** is given the frame's own multisampled target (colour and a depth texture) and writes the
  shaded frame, in linear light with its coverage, into a target the output pass reads. Its settings are fixed
  in the chunk: a radius of 0.6 m, 32 samples (48 at `ultra`, 12 at `low`), and a strength that shades where
  surfaces meet and leaves open surfaces as bright as a fast frame draws them, so a view does not change
  brightness when it settles. A tighter and stronger setting of that one radius showed its samples as speckle in
  the overview of the whole plot, where the radius is a few pixels. Translucent surfaces write no depth and are
  shaded as what stands behind them. `n8ao` is pinned to an exact version: the viewer relies on its fixed sample
  pattern (§6.7). It names the `postprocessing` package as a peer for a pass the viewer does not use; that
  package is not installed, and the build resolves its one import to a stub (D32).
- **The contact term** is a second, short radius in the same pass: 8 more samples (12 at `ultra`, 4 at `low`)
  within 0.12 m of the surface, turned and spaced by the two channels of the blue noise the 0.6 m samples leave,
  and multiplied into the pass's AO at 3 times its strength. It draws the dark line under a sofa's leg, along
  a cabinet's plinth and at the foot of a wall, which the 0.6 m radius spreads too thin to see. The compositer
  takes the product at its own share (`OCCLUSION_INTENSITY` 1), so a half-occluded contact sample keeps 0.125
  of its light. Against the photos, a door frame in a niche's corner keeps 0.54 to 0.60 of its leaf's light
  (the photos show 0.59 to 0.83; the 0.6 m share alone keeps about 0.78), and the line at the foot of a wall
  and beside a sofa's arm stays a little darker than the photos show (0.8 against 0.9). It fades out
  where 0.12 m is under 3 to 8 of the pass's pixels, so the overview of the plot shows no speckle, and an open
  surface has nothing within 0.12 m and keeps its brightness.
- **The sun's share.** `n8ao` darkens the whole colour, the sun on the floor included. Its compositer lifts the
  AO towards none by the share of direct sun in the light a surface gets: the sun's light on it, from the sun's
  direction and intensity and its shadow map (the frame's own lookup, with its bias and filter), against the
  environment's light by the surface's normal (the studio's light by height, `STUDIO_AMBIENT`, times the
  environment's intensity). The AO so darkens the light of the environment and of the lamps: a sunlit patch
  stays as bright as without AO, and a shadow keeps its depth. Without the sun's shadow (`shadows` off) every
  surface facing the sun counts as lit, as the frame draws it.
- **The patches** of the contact term and the sun's share are anchored to lines of the pinned `n8ao` shaders;
  a unit test builds a real `N8AOPass` and fails when one of those lines has changed.
- The sample counts are fixed as written. Nothing about anti-aliasing is decided at runtime: if a phone's
  refined frame is too slow, the governor steps down (§3.4); it does not change what a frame contains.
- **Both tiers grade alike,** so a finish has the same colour in fast and beautiful. The output pass
  (`scene/grading.ts`) takes the frame in linear light through these steps, each a graphics option
  ([graphics.md](../graphics.md)):
  1. **White balance** (`whiteBalance`, 4000 to 12000 K): a 3 × 3 matrix in linear light that adapts light of
     that colour temperature to 6500 K, as a camera does (Bradford, on the Planckian locus). A higher value
     draws the frame warmer, a lower one cooler; white keeps its brightness. 6500 K changes nothing.
  2. **Tone mapping** (`toneMapping`): Neutral, three's `AgXToneMapping` or `ACESFilmicToneMapping`, at the
     rig's exposure times 2 to the power of `exposure` (−2 to +2 stops). Neutral is three's
     `NeutralToneMapping` (Khronos PBR Neutral) with a toe of 0.01 instead of 0.04 (`NEUTRAL_TOE`, D145): below
     twice the toe the darkest channel is drawn as x²/(4 · toe), above it everything is drawn the toe darker,
     and the shoulder is three's. AgX and ACES are scaled to draw 18 % grey as Neutral draws it, as 0.17 (by
     0.7566 and 0.8403): the choice changes the contrast and the highlights, not the brightness of a view.
     Render mode's path tracer keeps three's Neutral.
  3. The sRGB transfer.
  4. **Contrast** (`contrast`): a gentle S-curve of the displayed luma, the colour scaled with it; `low`,
     `medium` and `high` mix 10, 20 and 30 % of a smoothstep in.
  5. **Dither** (`dither`): a triangular noise of ±1 step of the 8-bit output, by pixel position (interleaved
     gradient noise), so dark gradients on the walls do not band. It is scaled by the coverage, so the backdrop
     keeps its exact colour (D23). The noise is computed in `highp`: GLSL ES 1.00 gives `gl_FragCoord` only
     `mediump`, and in the half floats of a phone's GPU the noise falls to about 200 values and leaves half the
     banding.
- **A step that is off is not in the program.** The tone mapper, and whether white balance, contrast and dither
  are on, are defines of the one output program: a choice that changes one links that program again, compiled
  ahead like the anti-aliasing's, and a value (the stops, the kelvin, the contrast's level) is a uniform. A tier
  switch changes none of them. With no grading (Neutral, 0 stops, 6500 K, no contrast, no dither) the program
  is Neutral and the sRGB transfer alone; the measuring page's what-if "Output grading off" draws with it.
- **Neutral is the tone mapper of every device** (D120). Each mapper drew the three finishes of the souterrain
  at a quarter, half and all of a unit light, and was compared with Neutral by CIEDE2000:

  | Finish                       | AgX      | ACES    | Neutral, `low` | Neutral, `medium` | Neutral, `high` |
  | ---------------------------- | -------- | ------- | -------------- | ----------------- | --------------- |
  | Oak-look floor, tint #edd5b0 | 4.5–6.4  | 3.2–8.8 | 0.5–1.1        | 1.1–2.1           | 1.6–3.2         |
  | White plaster, #f2efe8       | 1.7–13.6 | 0.4–5.5 | 0.2–0.5        | 0.4–1.1           | 0.7–1.6         |
  | Sofa, #463c38                | 2.2–5.5  | 3.5–5.1 | 0.6–1.1        | 1.1–2.1           | 1.6–3.1         |

  AgX greys white plaster in full light and takes the warmth out of the oak floor; ACES darkens the dark finishes
  and turns hues by a few degrees. A desktop adds `medium` contrast, within about 2 of Neutral; a phone has no
  contrast. Both dither. AgX and ACES stay a choice.

- **Bloom** (`bloom`, `beautiful/bloom.ts`, D131) is a faint glow around what is brighter than white in the
  exposed frame: a lit lamp's lens and the brightest highlights. A prefilter keeps the light above a threshold of
  1 at the view's exposure, with a soft knee of 0.5, and weighs each of its 5 taps by 1 / (1 + its brightness) so
  a single bright pixel does not flicker as the view moves. The dual filter then halves it through 5 mips from
  half the frame's size and adds each back on the way up: 9 full-screen draws, all at half resolution or less.
  The output pass adds the top mip at a strength of 0.06 in linear light, before white balance and tone mapping,
  so it is graded like the frame. It needs a half-float frame: on the 8-bit fallback nothing is brighter than
  white, and no frame blooms. It is drawn in every beautiful frame and in a moving frame the AO shades, so on a desktop it stays while the view moves and on a phone it is there at rest only. Its programs link while the beautiful tier is compiled ahead.
  The measuring page's what-if "Bloom off" draws the beautiful tier without it.
  glslang compiles its passes and the output pass under every grading as three hands raw shaders to WebGL
  (`scene/outputShaders.glsl.test.ts`).
- No depth of field or vignette.

### 6.7 Determinism

The pixel-exact tooling (`visual-diff.sh`) must keep working.

- Every tier draws the same pixels for the same commit, view and viewport: no temporal accumulation but a
  fixed one at rest (the supersampled still: 16 frames, a jitter with no time in it, D125), no
  time-based noise, no animation that does not settle. The dither of the output pass is a fixed pattern by pixel
  position. The eye's adaptation moves with time, but the view settles only once it has taken its target exactly,
  which the probe of the view's position sets (§6.6).
- A capture waits for `data-frame="settled"` on the canvas (§4.3) instead of a fixed time, and for
  `data-tier="beautiful"` when it asks for `auto` or `beautiful`: the beautiful tier arrives with its chunk,
  after the first frames. `screenshot.sh` does both.
- A unit of proof is "shot twice, byte-identical", per tier, added to the smoke for each step that touches a
  tier.

## 7. Presentation

### 7.1 Named views

A named view is a camera, a visibility, a light rig, a backdrop and, for a section, a cut. It is reachable by
URL and from the Views panel.

| View              | URL                                                  | Camera                                               | Shows                                             |
| ----------------- | ---------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------- |
| Isometric cutaway | `?view=cutaway&level=<levelId>`                      | Perspective, 20° field of view, from high south-east | One level, cut walls capped                       |
| Cross-section     | `?view=section&look=north\|east\|south\|west&at=<m>` | Perspective, 25°, level with the house's middle      | The whole house and plot, cut by a vertical plane |
| Eye level         | `?view=eye&room=<roomId>&look=<degrees>`             | Perspective, 70°, 1.6 m above the floor              | A room from inside, ceilings on                   |

- The camera stays perspective. A narrow field of view reads as isometric and keeps orbit controls, picking
  and depth-based effects unchanged.
- A narrow field of view puts the camera 40 to 120 m away. While a named view's look is on, the near plane moves
  out with the camera, as far as the scene allows, so the depth buffer keeps its precision (D54).
- The eye stands back from the middle of its room, towards the wall behind it (0.6 of the way, at least 0.5 m
  clear), and by default looks to the room's farthest corner (D55).
- `look` names the direction the camera looks. `at` is the distance of the cut plane along that direction from
  the building's near face, in metres; the default is the middle. A slider in the Views panel moves it.
- A named view hides the compass letters and room labels. Orbiting away from it leaves the view (the URL drops
  the parameter) but keeps the cut and backdrop until "Reset view". Changing what is shown by hand leaves it
  too. A desktop has no "Reset view" button: "Free" in the Views control is the same action (D56).
- `?view=` combines with `?quality=` and with the existing `?focus=` and `?walk=`: with `?focus=` the view gives
  its look and field of view and the camera frames the use; with `?walk=` the walk comes first and the view
  opens when the walk is left (D56).

### 7.2 Cut caps

- **Cutaway:** the tops of walls of the highest visible level are drawn with `cut.dark` when the level above is
  hidden. The builder marks those faces; no extra geometry. The tops of a level are a draw group of their own,
  shown while the level above (or the roof) is hidden: nothing is rebuilt when the cutaway changes (D52, D62).
- **Section:** one clipping plane cuts every material. Cut solids are closed with a **stencil cap**: the back
  and front faces of closed solids write the stencil, and a quad on the cut plane is drawn where a solid is
  open.
- **One count and one quad per cap material.** There are two cap materials, `cut.dark` for building
  parts and furniture and `soil.plain` for terrain. The solids of a cap are counted in the stencil buffer: a
  back face adds one, a front face takes one away, so the buffer holds, per pixel, how many solids the cut
  plane is inside of. The cap's quad is drawn where that is not zero, and the count starts again for the next
  cap. The building's quad is drawn after the terrain's, so where a wall stands in soil the wall's cap wins
  (D57).
- A cap's quad is a copy of its finish's material that takes the finish's surface values (`shareSurface` of
  `finishes/surface.ts`), so it draws the finish's roughness. Before each draw it takes the finish's maps and its
  outdoor light (`syncCap` of `views/caps.ts`): the soil's sky and its intensity arrive and change after the cap is
  made, and a cap that kept its first ones drew a darker soil depending on load timing.
- A wall is drawn as faces, which have no inside (§8.1): what is counted of it is its solid stretches, the
  boxes between and around its openings, which are not drawn (D61).
- The counting meshes are the closed solids again, positions only, merged by what is shown and hidden together
  (a level and apartment, a slab, the roof, the terrain; fences, outbuildings and furniture as one each): about
  fifteen meshes at two draw calls each, built when a section is first cut. What is hidden is not capped.
- Glass and wire mesh are cut and stay open (D58). The cut lies 3 mm behind the position asked for, so it is
  never exactly in a wall face (D59). The frame's targets get their stencil buffer with the first section.
- Stencil caps do not depend on how solids overlap, which is what breaks the back-face trick at
  wall openings.
- Every draw item says whether it is a closed solid. Flat polygons (floors, lawns) are cut and need no cap.

### 7.3 Backdrop

`sky`, `studio-light`, `studio-dark` (§6.3), chosen in the Views panel and by `?backdrop=`. Beyond the plot the
ground is a neutral plane fading into the backdrop; nothing outside the plot is modelled. The plane lies at the
foot of the ground block and belongs to the named views; the free view is as it was (D53).

### 7.4 Image export

- "Save image" in the Views panel draws the current view once, at twice the canvas size up to 3840 px wide, in
  the beautiful tier, without labels, letters or handles, and downloads a PNG named
  `my-home-<view>-<yyyymmdd-hhmm>.png`. `<view>` is `cutaway`, `section`, `eye` or `free`. The beautiful
  tier's chunk is asked for if the setting is `fast`. The canvas takes the export's size for that one frame and
  its own again in the same task, so the page never shows it (D60).
- In render mode it saves the traced image (§9).
- An exported image is a render of the model. It may be posted on GitHub; it contains no photo and no location.

### 7.5 Upper floors as neutral shells

The ground floor and attic interiors are out of scope. In a section they are drawn as they are modelled
(floors, outer walls, windows) with `shell.neutral`, a muted plain finish, on every inner surface. They get no
finishes in `home.json`, no furniture, no lamps and no photos. The schema rejects `finishes` on their rooms.

## 8. Shell detail, part shapes, outdoors

Each is geometry derived by
the builder or a piece module; none moves a wall, room or roof.

### 8.1 Shell detail

| Detail      | Rule                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------- |
| Wall seams  | Wall faces are emitted per face, not per box segment, so a wall with openings has no seams   |
| Skirting    | 7 cm high, 1.2 cm deep, along every interior wall face of a souterrain room, broken at doors |
| Door frames | Reveals and a threshold from the wall's depth; the frame stays part of the door piece        |
| Stairs      | Treads with a nosing on solid flights, and a railing on the inside of the turn (D77)         |
| Roof        | Eaves board, ridge cap, gutters along the eaves                                              |

Dimensions here are defaults of the builder, not measurements; each can become a value in `home.json` later if
a photo shows otherwise.

- **A wall is its faces** (D61): every long face is one flat polygon per room it borders, the windows holes in
  it and the doors notches, and all faces of a wall are in one frame, so a corner of one face is a corner of
  its neighbours. A seam was never a gap in the model: it was an edge of one triangle that ended in the middle
  of another's (a box beside, under and over each opening), and a face lying edge-on in the visible one (the
  end of a wall where the next goes on in the same line, a dark top under the wall above).
- **Reveals** of every opening are wall faces in two halves, each with the finish of the long face it meets
  (D63): a window's reveal is the room's wall indoors and the facade outdoors.
- **Doors** (D64): a threshold lies in every doorway; a door through an inner wall is lined in its frame's
  colour.
- **Skirting** goes one board's depth past its stretch, so two lengths meet in a corner, and around the end of
  a wall that stands free in a room (D65).
- **Roof trim** is three profiles in the frame of the roof's planes (D66).

### 8.2 Catalogue part shapes

`Part.shape` has these values beside the box and the cylinder.

| Shape        | Parameters                                  | For                                |
| ------------ | ------------------------------------------- | ---------------------------------- |
| `roundedBox` | Size, corner radius                         | Cushions, fronts, appliances       |
| `extrude`    | A closed profile in the part's x/y, a depth | Handles, legs, mouldings, worktops |
| `lathe`      | A profile turned about the part's y axis    | Lamp shades, pots, turned legs     |

- Sections (`sectionOf`) cut the new shapes by their bounding box (a lathed part by the cylinder around it, D69)
  unless the module gives its own section.
- A part's `size` is the box around it for every shape (D68). A rounded box is 300 triangles, a lathe 24 sides, fewer
  when small (D70); a lathe whose profile is not closed is an open skin, drawn from both sides (D71).
- Dimensions, collisions, footprints and snapping keep using the type's size, not the shape.
- **Budget:** at most 5,000 triangles per piece (§10).
- **CC0 meshes** are allowed for plants, sanitary ware and decor only, at most 300 kB each
  and 10 MB in total, with a licence manifest. No type needs one, so the mesh part itself is
  specified and built with the furnishing follow-up, not here.

### 8.3 Outdoors

| Item            | Design                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------- |
| Slopes          | A sloped area is one smooth surface; the stepped contour bands go (D85)                                     |
| Lawn            | `grass.lawn`, plus instanced tufts along lawn edges and within 6 m of the camera, in AO-shaded frames (D89) |
| Hedges, trees   | New parametric `garden` types, built from the shapes of §8.2 (D92, D94); none placed yet (D93)              |
| Fences          | Posts and slats or mesh as merged geometry per fence kind (D86, D87)                                        |
| Beyond the plot | A neutral ground plane into the backdrop (D53, D88). No neighbours, no real surroundings                    |

## 9. Render mode

Render mode makes one still of the current view by progressive path tracing. It is the only tier with bounce
light, and the only part of the app that uses WebGPU.

- **Tracer:** `three-gpu-pathtracer`'s WebGPU tracer. Its WebGL tracer is deprecated by the
  library.
- **Denoiser:** the library's Open Image Denoise (`OIDNDenoiser`, with `oidn-webgpu`) and its small weights.
  The still on screen and the saved one are denoised (D114).
- **Own canvas, own renderer.** Render mode opens over the viewer with its own canvas and a WebGPU renderer.
  The WebGL viewer underneath rests (D102).
- **Same inputs.** It builds its scene from the same draw list, finishes, light rig, camera and cut as the
  frame it replaces, through the same construction functions. It does not share GPU objects with the viewer.
- **Flow:** check for WebGPU; load the chunk; show the rasterised frame; add samples; show a counter and
  elapsed time; stop at the sample target (default 256) or when "Stop" is pressed; "Save image". Changing the
  view restarts it.
- **Unsupported devices** see one sentence ("This browser cannot make path-traced renders") and keep their
  tier. Phones are not offered the button.
- **The cut** in render mode is a real geometric cut of the draw list, not a clipping plane, so light enters
  the cut rooms.

**The gate.** On a desktop with a discrete GPU, every one of the three fixed views is to be a clean still
within 60 s. Clean is D96, applied to the denoised still (D114).

Raw, a still fails it on a GTX 1080: the section is clean at 512
samples in 135 s, at the rate honest noise falls; the eye view, a stair hall without a lamp of its own, is not
clean after 300 s. The WebGL tracer runs the same estimator, so it fails the same way: it is not used, and
the denoiser is (D114). If the denoised eye view is not clean within 60 s, the
gate's eye view moves to a room with a lamp of its own, and the stair hall is documented as slower (D115).

**The measuring page.** `/?render=measure` on a desktop traces the three fixed views one after the
other at 1920 x 1080 px, to 256 samples a pixel with 8 bounces, and ends with a table to paste into the issue:
the graphics card, the browser, the denoiser, the chunks' sizes (gzipped as CI measures them, and as the server
sent them) and, per view, the seconds to a clean still, denoised and raw, to the sample target and for a pass of
the denoiser. "Clean" is a number (D96): the image is kept at 16, 32, 64, 128 and 256 samples, and it is clean at
the first of these after which twice the samples change fewer than 1 % of its pixels by more than 4 of 255
levels; the gate judges the denoised image (D114), the raw one is judged beside it and saved with it.
`&size=1280x720`, `&samples=`, `&bounces=`, `&limit=<seconds a view>`, `&views=eye,section`, `&kernel=mega` (the
library's other backend) and `&weights=default|none` (the larger weights, or no denoiser) change what is
measured. How to read it: `docs/render-mode.md`.

**What the tracer is given.** The draw items of what the view shows, merged by the viewer's own batching;
copies of the viewer's materials with the same textures; the rig's sun; a point light for every fixture that
is drawn, with the range and falloff it has in the viewer; the studio as an equirectangular image worked out on
the CPU from the same lit boxes (D97); and the ground of a named view. The image has no background: it stands
over the backdrop, as the viewer's frame does (D23). A section's plane clips every triangle, and each closed
solid it goes through is closed again with a flat cap in the cap's finish (D98).

**The still on screen.** "Render" is a button of the Views control, on a desktop. Pressed, the browser
is asked for WebGPU; then the chunk is fetched; then a canvas of its own lies over the 3D view, with a WebGPU
renderer of its own. Until its first sample the canvas is empty and the viewer's frame shows through it. A line
says how far the still is ("Rendering: 96 of 256 samples, 23 s"), with "Stop", "Save image" and "Close"; the
still stops by itself at 256 samples. It has one pixel for each CSS pixel of the view, at most 1920 wide (D103).
Another view, another cut, another backdrop or a resized window starts it over. The viewer underneath is not
switched off: it rests as it does whenever nothing changes, and draws the new view once when the view is
changed (D102). "Close", Escape or "Render" again ends the mode: the view, the setting and the tier are as they
were. While render mode is on, "Save image" in the panel saves the still, as `my-home-<view>-render-<date>.png`,
over its backdrop.

`render-mode/tracer.ts` is the one file that knows the tracer and its denoiser.

**The denoiser.** The tracer stops at each checkpoint (16, 32, 64, 128 and 256 samples): the library
runs the network over the image, guided by the albedo and the normals the tracer gathers beside it, and the
denoised image goes on screen; then the samples go on (D117). Until the first checkpoint the raw samples show;
"Stop" denoises the samples there are. The network and its weights are fetched when a still starts, while its
textures load (D116). If they do not load, or the network fails, the still is the raw image and the line says
"not denoised".

## 10. Performance budgets

### 10.1 The budgets

"Default view" is the first view of "Our home": the souterrain cutaway.

| Budget                                                           | Phone                       | Desktop                                        |
| ---------------------------------------------------------------- | --------------------------- | ---------------------------------------------- |
| Draw calls, default view, moving frame                           | ≤ 150                       | ≤ 250                                          |
| Draw calls, whole house                                          | ≤ 252                       | ≤ 400                                          |
| Draw calls while idle                                            | 0                           | 0                                              |
| Triangles, whole house                                           | ≤ 150,000                   | ≤ 150,000                                      |
| Triangles per catalogue piece                                    | ≤ 5,000                     | ≤ 5,000                                        |
| Texture files in the repository                                  | ≤ 16 MB                     | same                                           |
| Texture download, all finishes                                   | ≤ 1.5 MB                    | ≤ 6 MB                                         |
| Texture memory on the GPU                                        | ≤ 40 MB                     | ≤ 220 MB                                       |
| Point lights in the lamp pool, every tier                        | 6                           | 12                                             |
| Lights with shadows, every tier                                  | 1 (sun): no lamp shadows    | 5 (sun and 4 pool lamps)                       |
| Shader programs compiled by a tier switch or a lamp reassignment | 0                           | 0                                              |
| Shader programs compiled by a light setting within the pool      | 0                           | 0                                              |
| Main chunk growth over `d4df5df`                                 | ≤ 85 kB gzipped, see hud.md | same                                           |
| `render-beautiful` chunk                                         | ≤ 150 kB gzipped            | same                                           |
| `render-path` chunk                                              | not offered                 | ≤ 340 kB gzipped; never loaded before "Render" |
| `render-denoise` chunk and its small weights                     | not offered                 | ≤ 781 kB (D116); never loaded before "Render"  |
| Moving frame, median                                             | ≤ 33 ms                     | ≤ 17 ms                                        |
| Refined frame (`auto`)                                           | ≤ 300 ms                    | n/a                                            |

Texture memory is computed, not measured: width × height × 4 bytes × 1.33 for each texture a device holds,
summed. A device holds **one** size of each set in every tier (§5.3), so this is the real footprint: a phone
holds fourteen sets at 512 px with two maps (one for a relief-only set), about 35 MB; a desktop holds them at
1024 px, seven of them with a roughness map, about 179 MB. The shadow maps and the frame's targets are outside this budget.

Resting placed furniture is merged across pieces (D119). Counted by the unit test of §10.2 on "Our home" with
106 placements in the default view, the same on a phone and on a desktop, where only the budget differs:

| Moving frame                   | Draw calls | Of that, placed furniture |
| ------------------------------ | ---------- | ------------------------- |
| Default view                   | 118        | 25 meshes                 |
| Default view, a piece selected | ≤ 122      |                           |
| Whole house                    | 163        | 26 meshes                 |
| Whole house with a section     | 188        |                           |

The 25 are 11 merged meshes, one per material, and 14 translucent ones. The triangles are the same, 72,849
in the default view. The rest of a frame is 62 shell batches, 23 meshes of 17 doors and windows, and 8 others.

### 10.2 How each is enforced

| Budget                           | Check                                                                                                                                                                                                                                              | Runs in                |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Draw calls                       | A unit test counts batches and piece meshes of `home.json` with its seed, per visibility                                                                                                                                                           | `pnpm test` (CI)       |
| Draw calls, real                 | `mobile-smoke.sh` counts WebGL draw calls, with the thresholds and the idle check per tier                                                                                                                                                         | Smokes on staging      |
| Triangles                        | A unit test sums triangles of the merged geometry and of every piece type at its default size, and the whole house from the first view with its far meshes, cats and tufts (§10.4)                                                                 | `pnpm test` (CI)       |
| Texture download, memory         | The manifest test of §5.3 sums, per device, exactly the files that device fetches (one size per set) and computes their memory. A second test of the texture loader asserts that a device never requests the other size                            | `pnpm test` (CI)       |
| Chunk sizes                      | `tools/check-bundle.mjs` reads the build output and compares with `apps/web/bundle-budget.json`                                                                                                                                                    | CI, after `pnpm build` |
| No static import of a lazy chunk | The same script fails if `render-beautiful` or `render-path` code is in the main chunk                                                                                                                                                             | CI, after `pnpm build` |
| Lamp pool, lights with shadows   | Unit tests of the lamp pool: unassigned lights have intensity 0, a phone's pool has no shadow caster, a desktop's has 4, both tiers get the same assignment, and a setting the pool holds keeps three.js's light state                             | `pnpm test` (CI)       |
| No compile on a tier switch      | `mobile-smoke.sh` reads the program count and the compile counter from the `?perf` data: unchanged across fast → beautiful → fast and across a walk into the next room; and the count of shadow-casting lights after a refined frame: 1 on a phone | Smokes on staging      |
| No compile on a light setting    | The measure page's light what-ifs (shadows off, two lamps, no lamps, environment light off): `perf-smoke.sh` counts the programs they link, budgeted at 0 on a phone, and times each one's first frame                                             | Smokes on staging      |
| Frame times                      | The `?perf` readout on real devices (§10.3)                                                                                                                                                                                                        | Owner-only check       |

### 10.3 Measuring on real devices

CI and the agents' machine render in software, so frame times mean nothing there. `?perf=1` shows a small
readout over the viewer: tier, draw calls, triangles, textures loaded, lit lamps, lights with shadows, shader programs and compiles, median and 95th-percentile frame time
while moving, and the refined frame's time. A change of what a frame costs ends with the owner opening one link
on a phone and one on a desktop and reporting the numbers.

**Reporting the numbers.** The readout has a "Copy" button: one tap puts every row on the clipboard as
one markdown table, ready to paste into an issue comment. The table starts with the context that tells two runs
apart (the app's commit, the time, the device class, browser and system, the viewport and device pixel ratio,
the canvas' size in pixels, and the mode: orbit with its cutaway, or walk with its view and level) and has a
third column with the budgets of §10.1 for this device class next to the measured values. Without a clipboard
(no secure context, or permission refused) the table is shown selected, to be copied by hand. Copying draws no
frame. The readout folds to its two buttons; it starts folded where the view is low (a phone held sideways),
and while walking it stands clear of the walk controls: held sideways, its rows scroll below the walk bar.

### 10.4 Far meshes

A frame draws a lighter mesh of the few things that carry most of its triangles while the difference is under
half a pixel. The benchmark's triangles by group ([ci.md](../ci.md#the-rendering-benchmark)) chose them: the furniture (about half of a frame)
and the loaded models (a third, of that 37,344 for the two cats), in the first view and the whole house.

- **What has one:** a cat's pose (`far_<pose>` in its GLB, [models.md](../models.md#a-far-mesh)) and every round
  catalogue part, a cylinder or a lathe whose far version has fewer sides ([adding-piece-type.md](../adding-piece-type.md)).
  A box stays a box, a rounded box, an outline and the lawn's tufts keep theirs: their triangles do not shrink
  with distance, or each tuft would pop.
- **One vertex buffer:** the far mesh is a second index over the same vertices: the GLB's far primitive reuses
  its pose's accessors, and a batch writes the far sides of its round parts after all its near vertices, so the
  near part is byte for byte what it was. Merged furniture concatenates both indices.
- **Chosen by its error on screen** (`graphics/farDetail.ts`): each far mesh knows how far it strays from the full
  one in metres (5 mm at most for a round part, 2.9 mm for a cat, measured by the simplifier). Before each draw of
  the view, that error times the camera's pixels per metre at the nearest point of the mesh's box decides: below
  0.4 px the far index, above 0.5 px the full one, and between them the one drawn last, so a camera that rocks at
  the edge does not flicker. A merged mesh switches as a whole; inside the house its box contains the camera,
  so a walk draws every mesh in full.
- **Only during its own draw:** the far index is set before the mesh is drawn and taken back after. A shadow map,
  a section's caps, the path tracer and a raycast all see the full mesh. Switching links no program and uploads
  only the small index once.

The unit test of §10.2 counts the whole house as the first view's camera sees it (1280 × 800, 45°), with the
cats, the PIXYs and the lawn's edge tufts: within 150,000 triangles in both tiers.

### 10.5 Rooms the view cannot see

In a first-person walk, a frame draws the furniture of the rooms the eye can see and leaves out the rest, which
walls hide. The claim is the walk: at eye level most of the house's furniture stands behind walls.

- **The rooms seen** (`scene/roomVisibility.ts`), a pure function of the eye, the camera's frustum and the house:
  the room of the eye and every room within 0.6 m of it, then every room behind an opening whose rectangle is
  in the frustum, again from each room added (cells and portals). An opening is a door, a doorway, a window in
  an inner wall or a stretch of shared outline without a wall, and it counts at full size whatever angle its door
  stands at. Through a window or an outer door in the frustum the eye sees outside, and then every room with
  a window or an outer door in the frustum too. **From the staircase** (the rooms a stair's steps stand in, on
  every level of the chain of stairs) the stair's rooms and all their neighbours are seen, whichever way the eye
  looks. An eye outside every room, in the garden or on a flight between two floors, sees every room.
- **When in doubt, a room is drawn:** a frustum test keeps an opening unless all its corners are outside one
  plane, a piece counts for every room its box reaches into, and a piece outside every room is always drawn.
  Nothing else is culled: the shell, the windows and doors, the outdoors and the pieces drawn on their own
  (selected, colliding, translucent) are drawn as before, so no doorway turns black and no wall goes missing.
- **Only the view's draw** (`scene/RoomCulling.tsx` hands the draw hooks of `graphics/farDetail` to the lazy chunk `scene/roomSight`, loaded when a
  walk starts; until it is there every room is drawn): before a merged mesh is drawn for the walk's camera, its
  index is swapped for one that holds the pieces of the rooms seen from that camera, and taken back after. A
  shadow map, a room reflection, a light probe, a raycast and any other camera see the full mesh; no program is
  linked and no draw call added. The index is rebuilt when the set of rooms changes, in the draw that first sees the new
  set, so a door that comes into view shows its room in the same frame.
- **Not in the orbit view,** the third-person walk, the cutaway, the named views, the section or an image export:
  they draw what they drew.

The unit tests of the set run on `home.json`: from both sides of every opening that the view looks at, the room
behind it is drawn; from every room, the eye's room is drawn in every direction; from each room of the staircase
its rooms on all three levels and their neighbours are drawn in every direction; a room is left out only when
every opening into it from a drawn room is outside the frustum; a point outside the house draws every room.
`budgets.test.ts` walks each room of the souterrain in eight directions: the merged furniture never draws more
triangles or meshes than without culling, and each room has a direction with under 60 % of them.

## 11. Testing and verification

### 11.1 Unit tests (jsdom, no WebGL)

- Schema: finish uses are accepted and rejected as §5.5 says; `data/homes/home.json` validates.
- Finishes: every definition is valid; the manifest matches the files; defaults resolve for every surface.
- Builder: wall faces find their room; UV frames follow §5.4; cut faces are marked.
- Batching: items with the same key merge; vertex counts and bounds are conserved; visibility hides whole
  batches; a piece keeps its own meshes.
- Quality: the setting resolves in the order of §3.2; the governor's states follow §3.5 with a fake clock.
- Lamps: the pool of §6.4 for each device: a fixed size, unassigned lights at intensity 0, the nearest
  emitters assigned by moving lights, the same assignment in fast and beautiful, shadow casters fixed (none on
  a phone, 4 on a desktop), and a range that ends at the emitter's room. No light but the sun and the pool,
  none at the eye in a lit room, a room without a lamp or outdoors; a step changes no lamp by more than its
  slope, and a light changes hands only while dark, with more emitters than lights on either pool. A light
  setting the pool holds changes nothing three.js keys programs on (`lighting/sceneLights.programs.test.ts`);
  one beyond it adds lights once, after the ones there, and three.js's light `i` stays the pool's light `i`.
- Textures: the loader requests one size per device and never the other; a failed file leaves the tint.
- The governor ignores a frame that compiled when it judges frame times.
- Web tests never load a texture and never need WebGL.

### 11.2 Goldens

The goldens are **the draw list**, one layer above the rendered meshes, so merging changes none of them: the
ordered draw items of the home, of each catalogue type
at its default size, and of the mock home. A PR that changes a design on purpose updates them and says so.

### 11.3 Smokes and visual diff

- `mobile-smoke.sh`: draw-call thresholds; nothing drawn while idle in every setting; one refined frame after
  input ends in `auto`; the Quality control is reachable and named. Finish textures, held back until the first
  frames are drawn: one size per device, the view unsettled until they arrive, and no shader compiled by
  their arrival. After the refined frame on a phone: at
  most 6 lit lamps and one light with a shadow. The program count and the compile counter are the same
  before and after fast → beautiful → fast, and after walking into the next room (§4.5).
- `walk-smoke.sh`: walking draws fast frames and refines on stop.
- `perf-smoke.sh`: on a phone, the light what-ifs of the measure page link no program (§10.2).
- `visual-diff.sh`: the orbit views pin `quality=fast`. The tiers: `default-beautiful` and `phone-auto` after
  settling. The three named views in `fast` and in `beautiful`: `cutaway-*`, `section-*` and `eye-*`; `walk-fast`
  is the first room of walk mode. It waits for the settled frame (§6.7), with `?stepdown=off`.
- `catalog-smoke.sh`: thumbnails and piece pages draw the shapes and finishes.

### 11.4 Showing renders in PRs

Renders of the house model may be shown on GitHub; real photos never.

- A PR that changes how the house is drawn shows **before and after** at the three fixed views, and the phone
  view when it affects phones. "Before" is `main` on staging, "after" is the PR on staging, shot with
  `screenshot.sh --canvas`.
- The images go to the `assets/render-shots` branch (the pattern of `assets/render-references`), under
  `pr-<number>/`, as JPEG of at most 300 kB each, and the PR body links them by commit.
- Photos are named by id only. A screenshot that includes a photo (the gallery, "view from here" with an
  overlay) is never posted.

## 12. Decisions

### The owner's

| Question                                                     | Answer                                                                                        |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| Realism in the app, or excellent stills?                     | Both, by tiers                                                                                |
| May agents choose finishes from photos?                      | Yes, recorded in `home.json` as estimated from photo; appearance only, geometry fixed         |
| Upper floors in the cross-section?                           | Neutral, unfurnished shells                                                                   |
| Studio sun instead of a geographic sun?                      | Yes. No geographic sun                                                                        |
| Third-party CC0 models?                                      | Parametric first; CC0 meshes only for plants, sanitary ware and decor, ≤ 300 kB each, ≤ 10 MB |
| Beautiful by default on a phone?                             | No: fast while moving, refined at rest, with a switch                                         |
| Texture budget?                                              | About 6 MB, 1.5 MB on a phone, lazy and cached                                                |
| Renders of the model on GitHub?                              | **Yes**, in issues and PRs. Real photos never                                                 |
| An evening look?                                             | In the time-of-day design, not here (§6.5)                                                    |
| An offline Blender pipeline?                                 | No                                                                                            |
| May finishes be edited in the app?                           | No: only in `home.json` by PR (§5.5)                                                          |
| Do finishes replace the pastel room colours for everyone?    | Yes, in every tier. "Plan colours" is an option, off by default, remembered per device (§5.5) |
| Is beautiful the desktop default, with Neutral tone mapping? | Yes. `fast` stays one click away and the viewer steps down by itself (§3.2, §6.6)             |
| Texture files in plain git or Git LFS?                       | Plain git, capped at 16 MB by the manifest test (§5.3)                                        |
| May render mode require WebGPU?                              | Yes: desktop browsers with WebGPU; others get one sentence and keep their tier (§9)           |

### The design's

| #    | Decision                                                                                                                                                                                                     | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1   | Three tiers, and a setting with three values (`fast`, `auto`, `beautiful`)                                                                                                                                   | Separates what a frame contains from when it is drawn; `auto` is the phone's default                                                                                                                                                                                                                                                                                                                                                                                    |
| D2   | Frames on demand on every device                                                                                                                                                                             | Needed for refine-when-still; one loop to test instead of two                                                                                                                                                                                                                                                                                                                                                                                                           |
| D3   | A draw list between the builder and three.js; merge by level, apartment and finish                                                                                                                           | Cuts draw calls about sixfold and keeps visibility and picking as they are                                                                                                                                                                                                                                                                                                                                                                                              |
| D4   | Goldens record the draw list, not meshes                                                                                                                                                                     | Merging changes every mesh and no pixel                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D5   | A static sun shadow, fitted to what is visible                                                                                                                                                               | Halves draw calls per frame and sharpens the map                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D6   | Finishes are shared catalogue entries; defaults are plain                                                                                                                                                    | Reviewable in git; an unrefined room does not look falsely specific                                                                                                                                                                                                                                                                                                                                                                                                     |
| D7   | WebP textures at 512 and 1024 px, one size per device in every tier; no GPU-compressed format                                                                                                                | Meets the budgets without a transcoder or a new toolchain; the computed memory is the real footprint                                                                                                                                                                                                                                                                                                                                                                    |
| D8   | A wall face takes the finish of the room it borders; no finish per wall                                                                                                                                      | Covers what photos show at this stage with one rule                                                                                                                                                                                                                                                                                                                                                                                                                     |
| D9   | A generated neutral environment instead of a sky photograph                                                                                                                                                  | No download, no blue cast, nothing that suggests a place                                                                                                                                                                                                                                                                                                                                                                                                                |
| D10  | three's own passes and `n8ao`, not the `postprocessing` package                                                                                                                                              | That package pins three below 0.188                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| D11  | One grading of the output pass in every tier (§6.6)                                                                                                                                                          | One colour per finish across tiers                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| D12  | The camera stays perspective; a narrow field of view for the isometric look                                                                                                                                  | Orbit controls, picking and depth effects stay unchanged                                                                                                                                                                                                                                                                                                                                                                                                                |
| D13  | Stencil caps for sections                                                                                                                                                                                    | Independent of overlapping solids, which break the cheaper back-face trick                                                                                                                                                                                                                                                                                                                                                                                              |
| D14  | Render mode is WebGPU in its own canvas, behind a measured gate                                                                                                                                              | The library's WebGL tracer is deprecated; CI has no GPU to measure with                                                                                                                                                                                                                                                                                                                                                                                                 |
| D15  | The mesh part for CC0 models is built with the furnishing follow-up                                                                                                                                          | No type needs it                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D16  | No texture from an owner's photo goes to git                                                                                                                                                                 | It would put photo data into git                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D17  | Renders for PRs go to an `assets/render-shots` branch and are linked by commit                                                                                                                               | The CLI cannot attach images; the repo already uses this pattern for the references                                                                                                                                                                                                                                                                                                                                                                                     |
| D18  | Fast and beautiful share one scene: nothing that is part of a shader program differs between tiers                                                                                                           | A tier switch or a refined frame must never compile shaders                                                                                                                                                                                                                                                                                                                                                                                                             |
| D19  | A fixed lamp pool per device (6 on a phone, 12 on a desktop); lamp shadows on desktops only, in both tiers                                                                                                   | Stable light counts; a phone's budget of one shadow map                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D20  | Every frame goes through an offscreen target and the output pass                                                                                                                                             | Keeps tone mapping and colour space out of material programs                                                                                                                                                                                                                                                                                                                                                                                                            |
| D21  | Fast frames use FXAA in the output pass                                                                                                                                                                      | Their target has no MSAA; one cheap step keeps moving edges smooth                                                                                                                                                                                                                                                                                                                                                                                                      |
| D22  | Main chunk growth is capped in `apps/web/bundle-budget.json` (`main`)                                                                                                                                        | The environment and the output pass live in the main chunk. The cap is room, not a target                                                                                                                                                                                                                                                                                                                                                                               |
| D23  | The backdrop is laid in by the output pass, over a target cleared transparent                                                                                                                                | The backdrop keeps its colour under any tone mapping; glass and edges in front of it blend as shown                                                                                                                                                                                                                                                                                                                                                                     |
| D24  | A part with its own roughness, metalness or shadow flags stays its own mesh until parts name finishes                                                                                                        | A merged mesh has one material; merging them would change how the piece looks. Merging also fixes the draw order of a piece's transparent parts to the parts' order, where three.js sorted them by distance before                                                                                                                                                                                                                                                      |
| D25  | Surfaces that overlap in one pixel (glass over a wall, an anti-aliased edge) blend before tone mapping                                                                                                       | A consequence of D20: blending tone-mapped colours would read lighter. Translucent parts read denser                                                                                                                                                                                                                                                                                                                                                                    |
| D26  | `PCFShadowMap` on every device, `BasicShadowMap` with contact hardening; the tiers differ in the light's radius only                                                                                         | three r187 filters PCF on a disc of the light's radius with a fixed per-pixel pattern: a penumbra without a second shadow type, and deterministic                                                                                                                                                                                                                                                                                                                       |
| D27  | A type declares the light it emits in its piece module (`emits(values)`), not in the shared definition                                                                                                       | The colour follows a parameter of the use, as the parts do; nothing but the viewer and render mode needs it                                                                                                                                                                                                                                                                                                                                                             |
| D28  | While a caster moves, only the sun's shadow follows it; the lamps' shadow maps are drawn when it rests                                                                                                       | A desktop's four lamp maps are 24 more views of the scene: per frame they would be most of a moving frame's draw calls                                                                                                                                                                                                                                                                                                                                                  |
| D29  | A lamp's light ends at its room's box, from a uniform per pool light, and its range at the farthest corner                                                                                                   | A range is a sphere and a room is not: without the box, an unshadowed lamp lights a strip of the next room behind a wall nearer than its farthest corner, and on a phone no shadow stops it. A box per light is a few operations in every material and keeps the programs as they are, where a lamp shadow for each would break the budgets of §10.1                                                                                                                    |
| D30  | The view is settled, and a refined frame timed, when the GPU has drawn the frame (a fence, polled)                                                                                                           | A frame is handed to the GPU long before it is on screen: a capture would shoot the frame before, and a refined frame would always seem to take no time                                                                                                                                                                                                                                                                                                                 |
| D31  | `?stepdown=off` turns stepping down off for a visit                                                                                                                                                          | Under software rendering (CI, the agents' machine) every frame is slow: without it no smoke could see the beautiful tier or a second refined frame                                                                                                                                                                                                                                                                                                                      |
| D32  | `n8ao` pinned to an exact version; `postprocessing`, its peer, is not installed and resolves to a stub                                                                                                       | D10: that package pins three below 0.188. n8ao needs it only for a second pass class the viewer does not use                                                                                                                                                                                                                                                                                                                                                            |
| D33  | The sun's shadow filter is 1 texel in a fast frame and 3 in a beautiful one, or contact-hardening                                                                                                            | The same map and programs (D26); wider would show the five samples as noise                                                                                                                                                                                                                                                                                                                                                                                             |
| D34  | The `?perf` readout is copied as one markdown table; the app's commit comes from `GET /api/health/live`                                                                                                      | Screenshots of the readout were slow to make and could not be quoted. The api already reports the release's commit there: asking it once, when the readout appears, needs no build argument in the web image                                                                                                                                                                                                                                                            |
| D35  | The budgets a frame is held against are one constant (`quality/budgets.ts`), read by the report, the unit test and the benchmark summary                                                                     | The report shows them next to the measured values; two copies of the numbers would drift                                                                                                                                                                                                                                                                                                                                                                                |
| D36  | The library starts with 13 textured sets, not 12; `fabric.weave` is relief only, like plaster and render                                                                                                     | §5.2's table always listed thirteen; the count was wrong. A tintable cloth needs a colour of its own, which a coloured photo of linen cannot give. The budgets hold: 0.95 MB and 4.1 MB to download, 32 MB and 167 MB of memory                                                                                                                                                                                                                                         |
| D37  | A source without a published checksum (ambientCG) is checked by its size and a SHA-256 the fetch tool pins                                                                                                   | §5.3 asks for the provider's checksum; ambientCG's API gives none. Two sets come from there: Poly Haven has no clean lawn and no plain light tile                                                                                                                                                                                                                                                                                                                       |
| D38  | Rooms take finishes on the lowest level only; the schema rejects `finishes` on a room of any other level                                                                                                     | The schema has no notion of "ground floor" or "attic". The lowest level is the one modelled inside, and already the viewer's first view                                                                                                                                                                                                                                                                                                                                 |
| D39  | `tile.light-60` cuts one repeat of 4 x 4 tiles from its source and declares it 2.4 m wide                                                                                                                    | The finish is a 60 cm tile by name; the source's own scale (tiles of 12.5 cm) is not used. At 1024 px a tile is 256 px wide                                                                                                                                                                                                                                                                                                                                             |
| D40  | A wall is three kinds of draw item: its core and its two long faces, each face stretch with its own finish                                                                                                   | A batch has one finish. The faces are parts of the wall's box or profile (`only: front, back, core`), so together they are the closed solid a section caps, and the triangles are those of the box                                                                                                                                                                                                                                                                      |
| D41  | A face that borders no room is facade only outside the footprint; inside it takes the level's default wall finish                                                                                            | "Borders no room" also happens inside, where room outlines leave a gap. Facade render must never show in a room                                                                                                                                                                                                                                                                                                                                                         |
| D42  | Each room gets a ceiling surface; a lowered ceiling takes the ceiling finish of the room it hangs in                                                                                                         | §5.5 gives rooms a ceiling finish, and the only ceiling the builder had was the grey underside of the level's slab. It is derived like the room floors; no geometry of the model changes                                                                                                                                                                                                                                                                                |
| D43  | Floor slabs draw `shell.neutral`; fences and outbuilding roofs draw `paint.plain` in the colours they always had                                                                                             | §5.5 names no default for them. A slab only shows in a stairwell and where it is cut; fences have finishes of their own (§8.3)                                                                                                                                                                                                                                                                                                                                          |
| D44  | The view has not settled while a texture file is on its way; a file counts as failed after 30 s                                                                                                              | A capture waits for `data-frame="settled"`: without this it would shoot the tints. In `auto` it also means one refined frame after the textures, not one per file                                                                                                                                                                                                                                                                                                       |
| D45  | Every textured finish of a device has the same map slots; a relief-only finish keeps a white 1 × 1 colour map                                                                                                | One program for all textured finishes instead of one per combination of maps: 9 programs in the first view, 2 more than before finishes                                                                                                                                                                                                                                                                                                                                 |
| D46  | Texture files are decoded with `createImageBitmap`, off the main thread, and read bottom up (a negative `repeat.y`)                                                                                          | A 1024 px image decoded on the main thread is a visible hitch on a phone. The renderer does not turn a bitmap upright, and not every browser does when asked to: reading the wrapped texture backwards is the same picture everywhere                                                                                                                                                                                                                                   |
| D47  | "Plan colours" draws room floors as `floor.neutral` tinted with the pastel room colours; walls and the rest keep finishes                                                                                    | The option exists to tell rooms apart; the renderer never invents a material (§5.1)                                                                                                                                                                                                                                                                                                                                                                                     |
| D48  | A face at right angles to its UV frame is projected along the frame's third axis                                                                                                                             | A wall's frame is right for its two long faces, a roof plane's for its top. On the wall's top, ends and reveals, and on the roof's verges and eave edge, one coordinate would be constant and the texture a streak.                                                                                                                                                                                                                                                     |
| D49  | `stone.rubble` (Poly Haven `broken_wall`, colour and relief) joins the library, for rubble walls                                                                                                             | The photos show the patio entrance's side walls as dry-stacked grey boulders; the library had only `concrete.screed` for an embankment. Budgets: 1.11 and 4.55 MB to download, 35 and 179 MB of memory                                                                                                                                                                                                                                                                  |
| D50  | A surface no photo shows may be written as its default finish with `source: mock` and a note naming the photo request                                                                                        | §5.5 says a missing field means the default. The explicit entry also says that the surface was looked for and which request will settle it; the builder draws the same either way                                                                                                                                                                                                                                                                                       |
| D51  | The named views are a lazy chunk, `render-views`, asked for when the viewer opens                                                                                                                            | The main chunk had 9.6 kB of its budget left for six more steps. The chunk is 3 to 4 kB and the viewer is whole without it; only a `?view=` link waits for it                                                                                                                                                                                                                                                                                                           |
| D52  | The top of a wall is always drawn `cut.dark`, as an item of its own; a window sill is not a cut                                                                                                              | "When the level above is hidden" would need a second finish per wall and a re-merge. A wall's top is covered whenever the level above or the roof is shown, so always dark draws the same                                                                                                                                                                                                                                                                               |
| D53  | The neutral ground lies at the foot of the ground block, in named views only                                                                                                                                 | The plot's edges are at different heights (the street, the lower garden): a plane at one ground level would hover over the one or bury the other. The free view must stay as it was                                                                                                                                                                                                                                                                                     |
| D54  | While a named view's look is on, the camera's near plane moves out with the camera                                                                                                                           | At 20 and 25 degrees the camera stands 40 to 120 m away; with a near plane of 10 cm the depth buffer's steps there are millimetres to a centimetre, and floors a centimetre over their slab would flicker                                                                                                                                                                                                                                                               |
| D55  | The eye stands back from its room's middle and looks to the farthest corner by default                                                                                                                       | From the middle of a small room 70 degrees shows the nearest cabinet. §7.1 fixes the height and the field of view, not the spot                                                                                                                                                                                                                                                                                                                                         |
| D56  | "Free" in the Views control is "Reset view"; with `?walk=` the view waits for the walk to end                                                                                                                | A desktop has no "Reset view" button. Walk mode sets the camera, its field of view and the light itself: the two cannot be on at once                                                                                                                                                                                                                                                                                                                                   |
| D57  | A cap's solids are counted in the whole stencil buffer, one cap after the other, not in one bit each                                                                                                         | One bit can only hold a parity, and two solids that overlap (walls at every corner) would cancel out: a hole in the cap. A count has no such case. §7.2 asked for a bit per cap; the buffer is cleared between the two caps instead                                                                                                                                                                                                                                     |
| D58  | A section does not cap translucent solids: glass panes, the wire mesh of a fence                                                                                                                             | A dark slab in a window pane would be no pane                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D59  | The cut lies 3 mm behind the position asked for                                                                                                                                                              | Wall faces stand at whole centimetres. A cut exactly in a face leaves it to rounding which of its pixels are drawn                                                                                                                                                                                                                                                                                                                                                      |
| D60  | The image export draws on the canvas itself, at the export's pixel ratio, and puts the canvas back in the same task                                                                                          | One path for every frame: the output pass ends on the canvas. A second set of targets and a read-back would be more code for the same pixels                                                                                                                                                                                                                                                                                                                            |
| D61  | A wall is drawn as flat polygons, one per face, all in the wall's frame; its solid stretches are kept for the section's count and not drawn                                                                  | D40 drew the faces of each box between and around the openings: neighbouring edges had different corners, and every such edge showed as a hairline. One polygon per face has no such edge. A polygon has no inside, so the stencil count still needs the boxes. Replaces D40                                                                                                                                                                                            |
| D62  | The tops of a level's walls are a draw group of their own (`cut`), shown while the level above or the roof is hidden; the underside of a wall and an end inside another wall are not drawn                   | D52 drew the top always, "covered when the level above is shown". Covered is not hidden: the dark top lay edge-on in the facade and showed as a dotted line at every floor, as did a wall's end where the next wall goes on in one line. A group is hidden without a re-merge, which was D52's reason. A wall stands on its level's slab, so its underside never shows                                                                                                  |
| D63  | The reveal of every opening is wall faces in two halves, each with the finish of the long face it meets                                                                                                      | The reveal was part of the wall's core and took its finish: facade render showed in every window reveal indoors. The halves meet in the middle of the wall, where the frame stands                                                                                                                                                                                                                                                                                      |
| D64  | A threshold lies in every doorway, 1 cm over the floor; only a door through an inner wall of the level modelled inside is lined, in its frame's colour                                                       | §8.1 names "reveals and a threshold from the wall's depth". An outer door stands in a rendered reveal, which D63 gives it; a lining through 48 cm of outer wall would be a wooden tunnel. The threshold also covers the half of an outer doorway no room floor reaches                                                                                                                                                                                                  |
| D65  | Skirting is plain white paint, on the inner face of outer walls too, and goes around a wall's free end                                                                                                       | §8.1 gives the size and "every interior wall face"; no photo was read for its colour, which is a builder default like the sizes                                                                                                                                                                                                                                                                                                                                         |
| D66  | Eaves board 2.5 cm, white; gutter a half ring of 7 cm radius in `metal.brushed`; ridge cap 4 cm thick, 16 cm to each side, in the roof's finish                                                              | Builder defaults. No downpipes, verge boards or brackets: §8.1 names three parts. The gutter uses a finish of the `part` surface, which the builder may draw and a home cannot name                                                                                                                                                                                                                                                                                     |
| D67  | The stair of §8.1 (nosing, railing) is part of the stair itself, not of the shell detail (D106 to D110)                                                                                                      | The stair's direction, flights and railing come from the owner's photos together                                                                                                                                                                                                                                                                                                                                                                                        |
| D68  | A part's `center` and `size` are the box around it for every shape; an extruded outline and a lathed profile are given about an origin and stored about that box's middle                                    | The piece page's framing, the section and the thumbnail's camera read `size` and need no case per shape. An author thinks from an origin (a hook hangs from a point), so the helpers convert, and `extrude` takes its turn as an argument: the outline turns about the origin                                                                                                                                                                                           |
| D69  | A section cuts a lathed part by the cylinder around it, not by its box                                                                                                                                       | A lathe is round: the chord of its circle is what a cylinder already gets, and the box would draw a part beside the cut                                                                                                                                                                                                                                                                                                                                                 |
| D70  | A rounded box is a cube's grid of 5 × 5 steps a face moved onto its corner spheres: 300 triangles; up to a 2 cm radius 3 × 3 steps, 108. A lathe and a cylinder have 24 sides, 12 up to 5 cm across          | Sixteen rounded boxes fit a piece's 5,000 triangles. The count stays a function of the shape alone; a small radius and a thin rod look the same with fewer steps, which keeps the whole house well inside its triangle budget                                                                                                                                                                                                                                           |
| D71  | A lathe whose profile neither starts and ends on the axis nor ends where it starts is an open skin: drawn from both sides, a mesh of its own, not capped by a section                                        | A lamp shade or a bowl is a skin. Asking for a wall thickness would double its triangles, and refusing the profile would make a module throw                                                                                                                                                                                                                                                                                                                            |
| D72  | A part with a finish takes its roughness and metalness from the finish, and its colour is the tint; a finish that is not tintable keeps its own colour                                                       | One material per finish (§4.2): the parts of a finish merge into one mesh, which per-part roughness would prevent. `tintable: false` means the same for a part as for a room                                                                                                                                                                                                                                                                                            |
| D73  | A part's texture is a box projection in the part's own frame, about its middle, not about the piece's origin as §5.4 said                                                                                    | It was what the batching did for every box without a frame. It turns and tilts with the part, so the grain of a leaning backrest leans with it. The price: parts of the same size show the same piece of the texture, and the direction of a grain is the part's axes, not a choice. The families' step may add one                                                                                                                                                     |
| D74  | Outside the viewer (the piece page, thumbnails) a finish draws with the phone's files, whatever the device                                                                                                   | Those views have no frame loop and no device class of their own; a piece fills a few hundred pixels. A thumbnail waits up to 10 s for the files and then draws the tint                                                                                                                                                                                                                                                                                                 |
| D75  | A choice of finish is a `choice` parameter marked `finish`; the catalogue checks its options against the library at import                                                                                   | §5.7 wanted the existing `choice` with finish ids as values. The mark is what lets the check tell a finish id from any other value; the seed and the api see an ordinary choice                                                                                                                                                                                                                                                                                         |
| D76  | `kitchen.wall-shelf` offers `plastic.matt` (the default) and `wood.veneer` for its board                                                                                                                     | Lacquer first: oak veneer tinted with the shelf's dark brown is nearly black                                                                                                                                                                                                                                                                                                                                                                                            |
| D77  | A wooden board of a piece is `wood.veneer` tinted with its colour divided by the oak's mean colour (a stain); a colour lighter than oak in any channel is drawn as lacquer                                   | A tint multiplies the texture: the worktop's dark brown as a tint was nearly black (D76). Divided, the board shows the colour its parameter names, with the grain. No stain is lighter than its wood, and a tint is cut off at white, so a white worktop stays `plastic.matt` in its colour. No parameter is added: a finish leaves a type's parameters alone                                                                                                           |
| D78  | A board whose grain must run along it is a box turned a quarter (`plank`); no grain direction on `PartMaterial`                                                                                              | D73: the veneer's grain runs along the part's own z on a face that looks up. Turning the part turns its frame, which costs no code in the batching; an earlier step had left a `grain` setting open                                                                                                                                                                                                                                                                     |
| D79  | A built-in oven is a unit of its own in a base cabinet run: the other units share what is left on its two sides                                                                                              | The units shared the whole run and the oven was laid over their fronts wherever `ovenAt` put it: handles showed beside it and fronts were cut by it. Same parameters, same placements; the unit width that is measured is the first stretch's                                                                                                                                                                                                                           |
| D80  | A rebuilt piece names a finish on every part (`plastic.matt` for lacquer and laminate, `metal.brushed`, `glass.clear`, `wood.veneer`), at most four of them                                                  | The parts of one finish are one mesh, a part without a finish with its own roughness a mesh of its own (D24): a finish on every part is what keeps a piece at two to four draw calls. The default view goes from 131 to 136 draw calls with the kitchen                                                                                                                                                                                                                 |
| D81  | `metal.brushed` is for dark hardware (handles, rails, hooks, taps); a part in a bright steel or chrome colour is `plastic.matt` in that colour                                                               | A metal has no colour of its own: it mirrors the environment, which is lowered under a ceiling (§6.3) and absent on a piece page and in a thumbnail. The oven's steel panel `#b7b9bb` came out charcoal at eye level, where the plain part before it read as steel. A brighter metal needs light to mirror, which is the renderer's matter, not a piece's                                                                                                               |
| D82  | An interior or exterior door is still drawn open, as its frame with the stop the leaf closes against; no leaf                                                                                                | The home model does not say on which side a door hangs or which way it swings. A leaf drawn on a guessed side would be wrong in half the doorways. A French door and a garage door are closed by what fills them, as before, now as leaves and sections                                                                                                                                                                                                                 |
| D83  | A piece holds its triangle budget at its parameters' limits, not only at its default size: a large rock pile is made of larger stones                                                                        | At its default size alone a type can pass and still be too heavy: a rock pile of 6 x 3 x 1.5 m as boxes is about 1,000 of them. Each family's test draws the extremes a use may choose                                                                                                                                                                                                                                                                                  |
| D84  | A thumbnail turns a ceiling piece over part by part (each part's tilt grows by half a turn), not by mirroring the parts' centres                                                                             | Mirroring is the same for a box or a cylinder, which was all a ceiling piece had. The downlight's trim is a lathed ring with a bevel on its room side: mirrored, it showed its ceiling side                                                                                                                                                                                                                                                                             |
| D85  | A slope was already one plane; what goes is the contour strips that lay on it (`slopeContours`)                                                                                                              | §8.3's "contour bands" were strips of a darker tint every 0.2 m of fall, from before finishes, when a slope and a level area had the same flat colour. With a finish and the sun a slope reads without them. Walking never read them                                                                                                                                                                                                                                    |
| D86  | A fence's bays are filled per kind: `privacy` upright boards, `trellis` a diagonal lattice of laths cut to the bay, `chain-link` its translucent sheet between two rails                                     | The photos show boards on the lane side (7a35c0c4, 1877b25d) and a lattice between brick pillars (8808ee82). Wire as geometry would be thousands of wires: the sheet stays (D58). A slat is an extruded outline in the fence's one finish, so a fence is still one mesh. The bays' boxes stay for walking, the minimap and the gate                                                                                                                                     |
| D87  | The privacy fence's boards are grey (`#8a8780`), not the near black of the screen it was drawn as                                                                                                            | The boards are bare weathered wood in the photos. A builder default like the other fence colours (D43): fences have no finish in the home model                                                                                                                                                                                                                                                                                                                         |
| D88  | "Beyond the plot" is the ground of the named views (D53), unchanged; the free view keeps the plot as a block                                                                                                 | The named views built the plane, fading into the backdrop, for the views this step is judged in. The free view is seen from every side and from below the ground: a plane there would hide the block's sides                                                                                                                                                                                                                                                            |
| D89  | The tufts are one instanced mesh the `render-beautiful` chunk puts into the scene; a frame without AO draws it with none. The tier is read from the frame's target in the scene's hook                       | In the scene from the chunk's arrival, so the warm-up compiles its program (§4.5); an instanced mesh without instances is no draw call. `Scene.onBeforeRender` gets the target, and only a target the AO pass shades has a depth texture: no line of the main chunk, whose budget is used up                                                                                                                                                                            |
| D90  | A tuft is four blades whose normals point up; it stands every 8 cm along a lawn's edges and in every 20 cm cell within 6 m of the eye, growing in from the rim; at most 8,192 tufts                          | With normals that point up a tuft takes light and the sun's shadow as the lawn under it does, so it is no darker or lighter than its ground. Places, turns and sizes are a hash of the place: the same view is the same pixels (§6.7). A lawn drawn in its tint, without its texture yet, gets none                                                                                                                                                                     |
| D91  | A finish's description and texture source are modules of their own (`definitions/*.about.ts`) behind the entry `@my-home/shared/finish-listing`; the library the viewer loads has neither                    | Only the catalogue page, the asset manifest and the fetch tool read them. A bundler keeps a module where its first importer is, and the package's index is in the main chunk: an entry of its own is what moves them to the `CatalogPage` chunk, 1.19 kB of the main chunk's budget, which was used up (D22). Names stay: a finish choice shows them (D75)                                                                                                              |
| D92  | `garden.hedge` is a row of rounded blocks of leaves, about a metre each and at most twelve, each reaching 8 cm into the next; plain parts, no finish                                                         | A clipped hedge is a box with soft edges, and a run of several is not one smooth bar. Twelve rounded boxes are 3,600 of a piece's 5,000 triangles (D70), so a hedge of 12 m has blocks of a metre. No finish of the library is a leaf (the rule for plants); the blocks are one mesh                                                                                                                                                                                    |
| D93  | No hedge and no tree is placed: the owner's photos show none on the plot. Three photo requests are open for the parts of the garden no photo shows (f88373b9, eddd12f1, 5f4d3647)                            | Those in view stand beyond the fences, and nothing outside the plot is modelled (§8.3). The north fence line, the west end of the north garden and the garden on the street side are in no photo taken from where the owner may stand. Nothing is guessed                                                                                                                                                                                                               |
| D94  | `garden.tree` is a trunk that tapers into its crown and a crown made like the shrub's: a rounded middle and six clumps of leaves, lathed. Its footprint is `none`: one walks under it                        | A broadleaved tree of 2 to 12 m from the shapes of §8.2, 2,544 triangles at any size. The crown starts where the clear trunk ends, at most six tenths of the way up, so every tree has a crown. Open like the pergola: a footprint as wide as the crown would block the lawn under it, and the catalogue has no footprint for a trunk alone                                                                                                                             |
| D95  | Everything the entry reaches statically is one chunk (`codeSplitting` group `$initial` in `vite.config.ts`)                                                                                                  | Left alone, the bundler cuts shared modules by which lazy chunks import them, and each piece compresses worse: 1.4 kB once, and render mode, which shares three.js' core without its WebGL build, cut the main chunk in four. As one file it is 451.3 kB, +30.7 kB over `d4df5df` where it was +34.4 kB, and no lazy import changes it again                                                                                                                            |
| D96  | A still is clean when twice the samples change fewer than 1 % of its pixels by more than 4 of 255 levels                                                                                                     | The gate needs a number, not a look. Twice the samples halve the noise that is left, so the change between two such images is the noise of the first: under this limit it is grain of about a level and a half. Judged at 16, 32, 64 and 128 samples; 256 has no image after it to be judged by                                                                                                                                                                         |
| D97  | The tracer's studio is worked out on the CPU from `studioScene()`; its intensity is the rig's, not lowered under a ceiling; every drawn fixture is lit; no head lamp                                         | The viewer's environment is a texture of its WebGL context. Per pixel, the radiance of the box a ray from the room's middle meets: the same room, no blur. A path tracer shades a room by what is in the light's way, so the factor that stands in for that in the real-time tiers (§6.3), the lamp pool (a budget, §6.4) and the head lamp are not its own                                                                                                             |
| D98  | A section in render mode clips triangles and fills each cut solid's outline; a wall's cap lies 1 mm in front of the soil's                                                                                   | §9 asks for a real cut. Each solid is filled for itself, so solids that overlap give caps that overlap, as the stencil count allows (D57); a hollow (a pot) stays open. The soil's cap and a wall's lie in one plane where a wall stands in soil: the millimetre decides which shows, as the order of the two caps does in the viewer                                                                                                                                   |
| D99  | A fallback (software) WebGPU adapter counts as no WebGPU; `&adapter=any` lets it through                                                                                                                     | Headless Chromium, on CI and on the agents' machine, has `navigator.gpu` with SwiftShader behind it. The tracer's kernels do not compile there in minutes, or take the browser's GPU process with them. Such a browser gets the sentence and downloads nothing                                                                                                                                                                                                          |
| D100 | A traced still has no grass tufts                                                                                                                                                                            | The tufts are an instanced mesh of the `render-beautiful` chunk, not draw items (D89). Tracing them means sharing that module between two lazy chunks; left until the stills are judged                                                                                                                                                                                                                                                                                 |
| D101 | `three-gpu-pathtracer` 0.0.28 and `three-mesh-bvh` 0.9.18, both pinned; `xatlas-web`, a peer of the first, is not installed                                                                                  | The tracer is at 0.0.x and its WebGPU entry is new: an update is a decision. Its peer is for a UV unwrapper the WebGPU tracer does not use. `three-mesh-bvh` 0.10.0 was a day old                                                                                                                                                                                                                                                                                       |
| D102 | The viewer under a still is not stopped: it rests, and draws the new view once when the view is changed                                                                                                      | Frames are on demand (D2): with nothing changing the viewer draws nothing, which is paused. Stopped outright, it would show the old view through the empty canvas after a change of view; resting, its one frame is the rasterised frame §9's flow shows first                                                                                                                                                                                                          |
| D103 | A still has one pixel a CSS pixel of the view, at most 1920 wide; 8 bounces                                                                                                                                  | The time to a clean still grows with the pixels, and 1920 x 1080 is what the gate measures. "Save image" of the viewer draws twice the canvas (§7.4) in one frame; a still of that size would take four times as long. Light in a room is its second to fourth bounce                                                                                                                                                                                                   |
| D104 | `render-path` may be 340 kB gzipped (the owner's decision)                                                                                                                                                   | The WebGPU build of three.js is most of it and shares only the core with the viewer. The cap is room for the tracer's next versions, not a target                                                                                                                                                                                                                                                                                                                       |
| D105 | The smoke on staging checks render mode as far as a runner can: the button, no chunk before the press, the sentence                                                                                          | A runner's browser has no graphics card for WebGPU (D99). What a still looks like, and how long it takes, is the owner's check                                                                                                                                                                                                                                                                                                                                          |
| D106 | A stair's flights are solids seen from their side (a profile): the first stands on the floor, the others and the landings are slabs 0.2 m thick, open below                                                  | The owner's photos show a storage space under the upper flight and a closed lower one. A profile is one closed solid per flight, which a section caps; boxes two risers high would leave a sawtooth underside                                                                                                                                                                                                                                                           |
| D107 | Two turning points of a stair's path with no room for a tread between them (under 0.15 m) share one landing; no new field in the model                                                                       | The real stair turns back beside itself over one landing. The path already says so: its two flights' lines are a width and a railing's gap apart                                                                                                                                                                                                                                                                                                                        |
| D108 | The railing is a rule of the builder, on the inside of a turning stair: posts, a handrail, a board under round bars. The model names its finish and the risers'                                              | §8.1 asks for a handrail on the open side, and the inside of the turn is the open side of a stair in a stairwell. A straight stair gets none: the model does not say which side is open. The sizes are `STAIR_DETAIL`                                                                                                                                                                                                                                                   |
| D109 | The floor above is open only over the steps less than 2.2 m below it, not over the whole stair                                                                                                               | The ground floor goes on over the first two steps of the real stair. The well's edge is then where the upper flight arrives                                                                                                                                                                                                                                                                                                                                             |
| D110 | The stair's parts draw in the level's batches with part finishes (`wood.veneer`, `metal.brushed`): two more meshes in the first view                                                                         | A catalogue piece for the railing would need a placement that follows the stair. As shell items they are hidden with the level and capped by a section without more work                                                                                                                                                                                                                                                                                                |
| D111 | A chimney is part of the home model's gable roof (`roof.chimneys`): a box from inside the roof and a cylinder a pipe, shown with the roof; its sides take a facade finish                                    | The street-side images show one; the roof planes are fixed, so it is added on them, not cut into them. A box sunk into the roof where the roof is lowest under it leaves no gap on either slope                                                                                                                                                                                                                                                                         |
| D112 | A trellis fence stands on wooden posts in its lattice's stain; a brick pillar is the piece `garden.pillar`, placed where one stands                                                                          | Photo 8808ee82: one clinker pillar at the street end, wooden posts along the lattice                                                                                                                                                                                                                                                                                                                                                                                    |
| D113 | A satellite dish is a wall piece of kind `furniture` on the ground floor's facade, outside the rooms; it shows and hides with that level                                                                     | An outdoor piece stands on the ground at the terrain. A dish is fixed to the facade, like the radiator to a wall; outdoor pieces show in every cutaway, so it would hang in the air over the souterrain                                                                                                                                                                                                                                                                 |
| D114 | The still is denoised: Open Image Denoise with the small weights at every checkpoint and at "Stop"; D96 and the 60 s gate are applied to the denoised still; no WebGL fallback                               | The owner's runs failed the raw gate (section clean at 512 samples in 135 s, the lampless stair hall not after 300 s). The WebGL tracer is the same estimator and would fail the same way. A denoiser turns the noise left at a few dozen samples into a clean image: the owner's decision of 2026-11-27                                                                                                                                                                |
| D115 | If the denoised eye view is not clean within 60 s on the owner's desktop, the gate's eye view moves to a room with a lamp of its own (corridor or kitchen)                                                   | Decided with D114, before the next run: the stair hall has no lamp, and its light comes through a doorway after two bounces, a path tracer's worst case. The stair hall is then documented as slower; nothing is prepared for it                                                                                                                                                                                                                                        |
| D116 | `oidn-webgpu` 0.6.1, pinned; the weights are files in git (`render-mode/weights/`, Apache-2.0); `render-denoise` may be 781 kB, its code gzipped and the small weights as sent                               | Measured 678.8 kB: 37.3 kB of code and 641.5 kB of weights, plus 15 % room (the owner's approval). The server does not gzip the weights (they gain 7 %): they are counted as downloaded. The default weights (1.84 MB) are the measuring page's `&weights=default` only. Upstream `RenderKit/oidn-weights` at `28883d1`                                                                                                                                                 |
| D117 | Denoising at a checkpoint moves the library's sample target from one checkpoint to the next; the tracer waits while a pass runs                                                                              | The library denoises only once every pixel has its target, and keeps the samples when the target is raised. Each checkpoint then has exactly its samples, and the gate's times include the passes, as the still's do. The raw image for the measuring page is the tracer's with its denoiser set aside for one presentation                                                                                                                                             |
| D118 | No light at the viewer; a pool lamp's intensity is a smooth function of the focus's position, 0 where it loses its light                                                                                     | The head lamp lit every room without an emitter and the outdoors, and switched at each boundary. Swapping the nearest lamps at full intensity pops likewise with more emitters than lights. A fade over time keeps drawing after the view rests and differs by frame rate; a function of position has no state and is tested exactly                                                                                                                                    |
| D119 | Resting placed furniture merges its opaque meshes across pieces, one per material; a piece keeps its meshes hidden for the pointer and draws them when selected, colliding or translucent                    | Every placement cost one to four draw calls, so each new piece met the phone's budget: the default view goes from 250 to 118. A ray still hits a hidden mesh, so picking and dragging need no second path. Merged glass would have one order whatever the camera, where pieces are sorted by distance                                                                                                                                                                   |
| D120 | Neutral is the tone mapper of every device by default; AgX and ACES are choices, scaled to draw 18 % grey as Neutral. A desktop adds `medium` contrast, a phone none; both dither                            | AgX and ACES moved the finishes of the souterrain by up to 13.6 and 8.8 (CIEDE2000) from Neutral, Neutral with `medium` contrast by at most 2.1 (§6.6). A phone keeps its picture and its cost; the dither costs a few operations a pixel and keeps dark walls from banding                                                                                                                                                                                             |
| D121 | The tone mapper and whether white balance, contrast and dither are on are defines of the output program; their values are uniforms                                                                           | A step that is off costs nothing, a value can be dragged without linking, and no tier switch links the output program                                                                                                                                                                                                                                                                                                                                                   |
| D122 | Light settings are uniforms of the lights the canvas was made with; one beyond them adds lights after them or makes the next ones cast shadows, once. Casters come first                                     | A change in the graphics panel or on the measure page compiles no program; a pool light keeps three.js's index, which a lamp's own uniforms and shadow map can rely on                                                                                                                                                                                                                                                                                                  |
| D123 | The sun's map is fitted to what the view can see when it settles or jumps, and covers everything while a moving view leaves that part; its offsets are per texel of the fit                                  | A map over the whole plot has 4 cm texels on a phone; one over the seen part is two to four times sharper there. A receiver outside the map takes the full sun, so from inside the house the fit takes what its outer openings show. Offsets per texel keep a shadow on its caster as the texels shrink, where fixed centimetres lift it off                                                                                                                            |
| D124 | Contact hardening draws every shadow map as raw depth and replaces three's basic branches, not the comparing ones                                                                                            | A blocker search needs depths, which a comparing map cannot give; three's PCF programs stay as they were, and the lamps keep a filter as wide as before                                                                                                                                                                                                                                                                                                                 |
| D125 | Cinematic's still at rest is the average of 16 frames with a fixed sub-pixel jitter, drawn as the frame owed before the view settles; not in `auto`, not in a moving frame                                   | A fixed count and a jitter without time keep two shots byte-identical (§6.7), which temporal accumulation would not. Owed like the sun's settle frame, it waits for no new state and never counts in the step-down medians. 16 frames of the beautiful tier are 0.2 to 1 s on a desktop, once per rest; a phone's refined frame stays one frame                                                                                                                         |
| D126 | The render scale is the size of the targets, scaled up by the output pass; the canvas keeps its pixel ratio                                                                                                  | Lowering the pixel ratio would blur the overlays drawn on the canvas with the scene. The output pass already samples the frame with a linear filter, so the scale costs no pass and no program; FXAA runs on the frame at its own size                                                                                                                                                                                                                                  |
| D127 | No SMAA: fast frames keep FXAA                                                                                                                                                                               | three.js' `SMAAPass` is 41 kB gzipped, its area and search textures embedded, against FXAA's 2 kB, and three passes with two more targets against one. Fast frames are moving frames, where its sharper edges show least; at rest High has 4 samples and Cinematic the still                                                                                                                                                                                            |
| D128 | The outside takes a sky environment made from the rig, the inside keeps the studio, chosen by the finish's first surface                                                                                     | A sky's colour on indoor walls is the cast §6.3 avoids; outside, it is the light a facade and a lawn get. The first surface, not any, because `paint.plain` lists `facade` and `concrete.screed` `ground`, and both line rooms. The sky is drawn by the studio's program and prefiltered only when the rig changes: no frame cost and no graphics option                                                                                                                |
| D129 | In a room, the specular light is that room's own capture, a second cube in the patched program swapped by uniforms; outside, each finish keeps its map                                                       | The studio's panels are not in the room; a room's own capture shows its walls, windows and lamps in the floor and the glass. Uniforms keep one program per material, so a room or a preset links none. PMREM makes no cube under 256 px, so Balanced's is not smaller, only not box-projected                                                                                                                                                                           |
| D130 | A room open to another gives its lamps a second box, of the rooms it is open to                                                                                                                              | One bounding box of the kitchen and the corridor would hold the work room and the Bath room beside the corridor; a box of the kitchen alone would draw a hard edge across its opening to the corridor. Two boxes per light cost two box tests, and no room of the house needs more                                                                                                                                                                                      |
| D131 | Bloom thresholds the half-float frame at the view's exposure and adds a dual-filter blur of 5 half-resolution mips in the output pass                                                                        | A threshold in exposed light keeps the halo to lit lenses and the brightest highlights by day and at dusk alike. The dual filter is two small shaders of our own, 9 draws at half resolution or less, where three's `UnrealBloomPass` blurs each mip with two separable passes and composites in a pass of its own                                                                                                                                                      |
| D132 | A lamp's colour keeps 0.3 of its distance from daylight in mired, what an eye adapted to the room still sees                                                                                                 | The full black body of 2700 K turned walls, ceiling and the white screen orange, where a photo of the lit room shows them warm white. A white balance of the frame would also turn the daylight through a window and the sky blue, and would have to know which light fills the view; the lamp's colour needs neither                                                                                                                                                   |
| D133 | Under a ceiling, the environment's diffuse light is the room's irradiance: nine SH coefficients of a 64 px capture, two uniform slots each kept to its room's box; no `LightProbe`                           | A `LightProbe` adds a define to every program, and one probe would light the other rooms and the garden with the eye's room. The box keeps a room's light in it; the second slot blends a door over a metre. A capture draws the scene six times at 64 px, projected on the GPU, nothing read back; it replaces the studio fill at 2.2, the bounces of a white room                                                                                                     |
| D134 | A downlight's light falls off from 30° to 70° off straight down to a residual 5 %, a uniform per pool light                                                                                                  | A point light 25 cm under the ceiling lit it 16 times as much per area as the floor 2.1 m below, where a real downlight leaves it nearly dark. A step of one cosine per pool light keeps the programs, and the candela on the axis stay, so the floors the lamp factor was chosen for hold                                                                                                                                                                              |
| D135 | `lampLight` `baked` lights a room first by a night ambient per room box, a constant share of the daylit studio's light under a ceiling                                                                       | A dynamic room capture changes with the eye, the clock and the lamps it pools, so a walk through a door at night jumps by more than the light check allows; a per-box level that holds over the clock and the eye is steady by construction and costs one uniform loop                                                                                                                                                                                                  |
| D136 | `lampLight` `baked` bakes every lamp per room box into an L1 volume and floor and ceiling maps, in slices of 8 ms on a timer off the frame loop and then one frame, keyed per box by the lamps that reach it | The pool lights a share of the house's 30 emitters chosen by the eye; a bake of all of them by position is the same light from everywhere, costs a few fetches a pixel instead of a light loop, and only the rooms a changed lamp reaches bake again; a box takes milliseconds, and the MCP App's viewer must stay one file, so no worker; a frame a box tied the bake to the frame time, seconds under software rendering (209 s to settle `interior-beautiful` in CI) |
| D137 | `lampLight` `baked` bakes the daylight through each box's windows for a unit sky, scaled by the rig's sky at runtime, and a lamp's light through the rectangles of its room's doors                          | The sky moves with the clock but the windows don't; a unit-sky form factor per node is baked once and the time of day is one uniform, so night and day light the same rooms the same way, and a door's fan of light is fixed in space instead of the open-neighbour box's whole wall                                                                                                                                                                                    |
| D138 | `lampLight` `baked` shades the floor bake by the boxes of the pieces standing in a room, on a 10 cm grid, from four points of each lamp                                                                      | The pool's 4 shadow lamps shade only the nearest lamps and cost cube maps; a bake shades every lamp once, and a floor is where furniture's lamp shadows show; the grid and each piece's shadow bounds keep a furnished room's bake within a frame or two                                                                                                                                                                                                                |
| D139 | `lampLight` `baked` reflects each surface in its own room's cube, three rooms at a time: the eye's and the two nearest, each captured from a fixed point inside it                                           | One cube of the eye's room, captured under the eye, switches at a door and is wrong for a room seen through one; a cube per room from a fixed point is the same from everywhere, and three slots fit the texture units the probe's samplers free                                                                                                                                                                                                                        |
| D140 | `lampLight` `baked` scales its layers by gains fitted to S_GI (minute 720) and S_LAMPS (minute 1170), night ambient ×0.34, lamp bake ×3.24, sky ×28, and brings the sky in a warm bounce colour              | Fitted twice on mean grey, the ceiling's darkest 5 %, the back wall's R−B and saturation and the floor through the output pass, the second time on shots with the first gains; daylight reaches the walls off the floor and walls, not as the sky's blue, so the sky keeps its luminance in rgb 1 : 0.86 : 0.72, which no gain could match                                                                                                                              |
| D141 | The eye adapts by half the stops between the eye room's mean radiance (the probe's DC term) and a key of 0.18, at most 1 stop, over 0.4 s, exactly after 1.5 s                                               | The rooms differ by about a stop, which a fixed exposure shows in full. The probe is already on the GPU, so nothing is read back; half the difference keeps a dark room darker than a lit one, as an eye sees it. A target set by the probe alone, taken exactly before the view settles, keeps the visual diff deterministic                                                                                                                                           |
| D142 | With `softShadows` the sun's filter is as wide moving as at rest; a moving view that leaves its fit takes the view grown by 2 m, up to 4 times a move, before it covers everything                           | The filter's five samples cost the same at any radius, and a fit to the whole home has texels five times as wide or more: both changed the shadows at every start and stop of a walk. Each fit draws the map once; the cap keeps a long move from drawing it every few frames                                                                                                                                                                                           |
| D143 | `lampLight` `baked` adapts the eye to the bake's DC at the eye (lamps, window sky, night ambient) over π                                                                                                     | The bake is on the GPU as the probe is and depends on the position alone; irradiance over π is the mean radiance the probe's DC stands for, so both modes take the same key and the Interior preset no longer keeps one exposure in every room                                                                                                                                                                                                                          |
| D144 | The eye adapts to three quarters the view's own mean (the log of the frame's mean luminance) and one quarter the rooms'                                                                                      | The rooms' probes measure the light around the eye, not what it looks at: at the corridor's side of the patio door the darker kitchen left the blend while the view toward the dark door darkened, and the lift fell with it. The frame is on the GPU and set by the place and heading alone; the rooms' quarter keeps a pan across a window or a lamp from swinging the exposure by the view alone                                                                     |
| D145 | The Neutral tone mapper's toe is 0.01, not three's 0.04                                                                                                                                                      | At 0.04 a pixel under 0.08 is drawn as 6.25 x², twice its stops, so a dark room the eye lifts is stretched: at the patio door at dusk the eye held +1 stop and the pair went 4.91 stops a metre, 2.74 unlifted. The pose renders of `31ca7d51` redrawn at 0.01: MAE 0.104 → 0.089 (S_GI), 0.104 → 0.097 (S_LAMPS), mean grey 113.5 and 115.4 (targets 121.1, 115.4); at 0 the darkest 5 % pass theirs                                                                   |
