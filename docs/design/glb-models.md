# GLB models: decorative objects, pets and people

The viewer draws everything from parameters today: no file of a model is loaded anywhere. This document plans
how GLB models come in beside the parametric catalogue, and measures the plan on the first one, the owner's cat
Chili. The numbers come from a prototype of the pipeline that ran on the real file. Phase 2 of §11 is built:
[models.md](../models.md) says what exists, and where the build went another way than this plan it is marked
**As built**.

What is modelled how stays the owner's rule: simple objects (tables, cabinets, shelves, beds) stay parametric
catalogue types. A GLB is for what parameters cannot say: decorative objects with organic shapes, pets, and
later human figures.

## In short

1. **Chili's file is not one cat.** It is a sheet of twelve cat figures and four swatches in one mesh of
   4.86 million triangles with three 4096 px textures, and it has no skeleton and no animation (§1).
2. **The pipeline cuts three poses out of it** (standing, sitting, lying), simplifies each to 3,000 triangles
   and bakes one shared 1024 px colour atlas: **202 kB instead of 34.7 MB** (§3, §10).
3. **The optimised file goes in git; the source never does** (§4).
4. **Two ways into the scene:** a catalogue type that names a model (decorative objects), and an _actor_ (a pet
   or a person: it moves, so it is not a placement) (§2).
5. **A lazy chunk loads models after the first view**, shares geometry and material between instances, and
   links its programs before the model is shown (§5).
6. **Animation: a skeleton made by the pipeline**, since the file has none. It is written as an ordinary glTF
   skin with named clips, so a rigged file from any tool can replace it later without a change in the viewer
   (§6).
7. **A cat at rest draws no frame.** The viewer draws on demand, and a clip that never ends would keep it drawing
   for ever (§7).

## 1. What Chili's file is

Measured with `gltf-transform inspect` and by splitting the mesh into its separate parts:

|                 |                                                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| File            | 34.7 MB, written by gltfpack 1.2 (`EXT_meshopt_compression`, `KHR_mesh_quantization`)                                               |
| Geometry        | one mesh, one primitive: 4,861,534 triangles, 2,485,982 vertices; 128 MB once decoded                                               |
| Material        | one, PBR, opaque                                                                                                                    |
| Textures        | base colour 4096² JPEG (3.05 MB), occlusion-roughness-metal 4096² JPEG (1.77 MB), normal 4096² PNG (5.27 MB); 89 MB each on the GPU |
| Rig, animations | none: no skin, no joints, no clip                                                                                                   |
| Size, placement | 0.27 × 0.63 × 0.98 units, centred on the origin: neither metres nor feet on the ground                                              |
| Parts           | 14 that do not touch: 2 standing, 2 sitting, 3 lying (one is two figures that touch), 4 swatch boxes, 3 with heads                  |

The source was made from a reference sheet of the cat (several views side by side), and the generator turned the
whole sheet into one object:

![The source file from the side: a sheet of figures](glb-models/source-sheet.jpg)

Each figure is a full 3D figure, not a relief, and each is a pose a cat in the home needs. So the sheet is
useful as it is: the pipeline takes poses out of it. A standing figure has four separate legs and a free tail,
which is what a skeleton needs.

| Part                    | Triangles in the source | Size in the source (units) | Used as                             |
| ----------------------- | ----------------------- | -------------------------- | ----------------------------------- |
| standing, tail down     | 553,214                 | 0.085 × 0.229 × 0.325      | `stand`: idle, walk, run, the jumps |
| sitting, from the front | 426,132                 | 0.215 × 0.231 × 0.113      | `sit`                               |
| lying on its side       | 288,216                 | 0.157 × 0.095 × 0.256      | `lie`                               |
| the other eleven        | 3,593,972               |                            | dropped                             |

The three poses of the built model, at 3,000 triangles each, in four views (drawn by `pnpm models:preview`):

![The three poses after the pipeline](glb-models/poses.jpg)

Two things follow for the owner's second cat and for any later file: a sheet like this one is a good input, and
a single figure in a standing pose is enough for a cat that only walks.

## 2. Two ways into the scene

A model is one thing in two roles. Both name a **model asset**, a row of a table in `@my-home/shared`:

```ts
interface ModelAsset {
  id: ModelId;
  kind: 'pet' | 'person' | 'object';
  name: string;
  size: [number, number, number];
  collision: { radius: number; height: number };
  poses: readonly string[];
  clips: Readonly<Record<string, { pose: string; loop: boolean; strideMetres?: number }>>;
  provenance: { tool: string; licence: string; sourceSha256: string };
}
```

The asset is in real metres, Y up, facing `-z`, with its pivot on the floor under its middle: the pose of the
live feed and of a placement ([home-model.md](../home-model.md#conventions)).

### A catalogue type that names a model (decorative objects)

A decorative object stands where it is put, like furniture. It is a catalogue type with one more field, `model`,
beside `texture`:

- It is placed, moved, turned and stored like every piece: a placement in the seed, the furniture editor, the
  placement check, a blocker in walk mode, a box in Locate's map.
- Its piece module stays pure and draws its **bounds as a box** in the type's colour. That box is what is drawn
  while the model loads and when it failed, what the thumbnail of the catalogue shows before the model arrived,
  and what the MCP App's viewer and the path-traced render show (they do not load models, §5).
- Its footprint, its plan piece and its height come from the asset's `size`, scaled by one parameter, `scale`.
- No decorative model exists yet, so this is not built until the first one arrives (§11, phase 4).

### An actor (pets and people)

A cat is not a placement: it has no place of its own, it moves, and nobody arranges a room around it. It is an
**actor**: a model asset, a name and a pose that changes.

- The home's actors are listed in the seed, each with a resting place:
  `actors: [{ id: 'chili', name: 'Chili', model: 'cat.chili', rest: { levelId, x, z, yaw, state: 'lie' } }]`.
  A second cat is a second entry; nothing else names a cat.
- **As built:** the list is in the home file (`home.json`), not in the seed. The home file is stored and served
  whole; a list in the seed needs a table, a sync, a history and an export, which is the walking work's to
  decide together with where a cat was last.
- An actor is drawn by the lazy model layer in Orbit and in Walk, under the level rules of the live markers
  (a hidden level hides it), and on the minimap with a pet icon, distinct from a person's cone.
- **While its model loads, and when it failed, an actor is not drawn in 3D.** A box in place of a cat is worse
  than no cat. The minimap icon needs no model and is there from the start.
- It is not a piece of the catalogue page and not a subject of the furniture editor.
- Where a cat is, and why it goes there (paths, wandering, orders, whether every viewer sees the same cat through
  the live feed's reserved `pet` category), is the design of the walking work, on top of this one.
- A human figure is the same kind of actor with another asset. Nothing more is designed for it here.

## 3. The asset pipeline

`tools/models/`, run by hand on the machine that has the source (`pnpm models:build <id>`, through the heavy
queue; about two minutes for Chili). It reads a recipe per asset, `tools/models/recipes/<id>.json`, and writes
the optimised GLB and its row of the manifest. glTF-Transform does the reading, the writing and the standard
steps; three steps are our own because no tool has them.

| Step | What                                                                                                                            | With                                                                           |
| ---- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1    | read, decode meshopt, weld                                                                                                      | glTF-Transform `weld`                                                          |
| 2    | **split** into parts that do not touch (a 4 mm grid, union of neighbouring cells) and pick the recipe's parts by where they are | ours                                                                           |
| 3    | per pose: turn it upright and to face `-z`, scale it to metres, put the feet on the floor and the middle on the origin          | ours, from the recipe                                                          |
| 4    | simplify to the recipe's triangles                                                                                              | glTF-Transform `simplify` (meshoptimizer), error unbounded, borders not locked |
| 5    | new texture coordinates for all poses in one atlas                                                                              | glTF-Transform `unwrap` (xatlas)                                               |
| 6    | **bake** the colour from the 4096² source into the atlas (bilinear, 6 px of padding round each chart)                           | ours                                                                           |
| 7    | drop the normal and the occlusion-roughness-metal maps: roughness 1, metal 0                                                    |                                                                                |
| 8    | **rig**: joints and weights for the standing pose, clips (§6); one root joint for the still poses                               | ours, from the recipe                                                          |
| 9    | quantize, reorder, `EXT_meshopt_compression`; the atlas as WebP (`EXT_texture_webp`), embedded                                  | glTF-Transform `reorder`, `meshopt`                                            |
| 10   | validate, check the limits of §7, write the GLB and the manifest row (bytes, triangles, sha256 of source and result)            | glTF Validator                                                                 |

- **Scale.** The sheet's figures are not to one scale: the sitting figure is as tall as the standing one. The
  recipe gives one real measure, the height at the shoulder of the standing cat (0.24 m until the owner measures
  Chili), and the other poses are scaled until their heads are as wide as the standing one's.
  **As built:** the recipe gives each pose its own real measure (the standing cat 0.33 m to the ears, the
  sitting one 0.42 m, the lying one 0.42 m long); matching the heads is not built.
- **Why the maps go.** At a cat's size on screen the normal map changes nothing that can be seen, and the fur
  has one roughness. The two maps are 7.0 of the 10.1 MB of textures.
- **Why the atlas is baked anew.** The three poses use 3 of the source atlas's 16 figures. Scaling the whole
  atlas down would leave each pose a sixteenth of it. Baked, the three poses fill 62 % of a 1024² atlas.
- **Meshopt, not Draco.** Meshopt's decoder is 7.7 kB gzipped and decodes straight into the GPU's layout; the
  source already uses it. It makes the geometry 30 % smaller on the wire than quantization and gzip alone
  (87 against 123 kB for the three poses), and it needs no change to the web server, which does not gzip `.glb`.
- **WebP now, KTX2 when it pays.** A KTX2 texture stays compressed on the GPU, but its transcoder is 285 kB
  gzipped (245 kB WebAssembly, 15 kB of glue, 25 kB of loader) for an atlas of 99 kB. As WebP the atlas takes
  5.6 MB on the GPU with its mip levels. KTX2 is adopted when the models of a scene need more than four 1024²
  textures (22 MB) or one of 2048²; the pipeline's step 9 is the only place that changes. The KTX2 encoder could
  not be run for this document, so no KTX2 file size is given.
- **Limits per asset,** checked by the pipeline and again by a test on the committed file (§9): 400 kB, 5,000
  triangles in a pose, one texture of at most 1024², at most 24 joints, and no extension the loader does not
  have.
  **As built:** Chili alone may use up to 1 MB, 20,000 triangles a pose and a 2048² atlas, approved by the owner
  for her coat ([models.md](../models.md) § The files). As WebP that atlas takes about 21 MB on the GPU with its
  mip levels, so the rule below that a 2048² texture brings KTX2 is not followed for her; it stands for every
  other model.
- **Dependencies,** for the pipeline only and in no bundle: `@gltf-transform/core`, `@gltf-transform/extensions`,
  `@gltf-transform/functions`, `meshoptimizer`, `watlas`, `sharp`.

## 4. Storage

| Where                                                                    | For Chili                                              | Verdict                                                              |
| ------------------------------------------------------------------------ | ------------------------------------------------------ | -------------------------------------------------------------------- |
| **git, the optimised file**                                              | 202 kB, beside 5.6 MB of finish textures already there | **chosen**                                                           |
| Git LFS                                                                  | the same file behind a pointer                         | no: every checkout, CI job and image build would need LFS for 0.2 MB |
| the environment's store (the database, like photos and generated images) | a table, an upload route, a copy step per environment  | no, for now                                                          |

- **In git:** `apps/web/src/models/assets/<id>.glb` and `manifest.json` beside it. The build emits each as a
  hashed asset, cached for good, of which the main chunk carries only the address.
- **Never in git:** the source (34.7 MB). It stays where the owner put it; the manifest keeps its sha256, so a
  rebuild is known to start from the same file.
- **Why not the environment's store.** It is the place for what a user uploads and for what must not be public.
  A model in git is there for CI, the previews, the perf check and the nightly pictures without a copy step, so
  the budgets are measured on the real cat and no stand-in model is needed for the tests. The store is taken up
  when a model is uploaded by the owner in the app, or when all models in git pass 3 MB.
- **What this publishes.** The repository is public: the optimised model of the owner's cat, and renders of it
  in this document, are public with it. The issue calls the pets' assets private to the project but not secret.
  The rule that no texture made from a photo is committed protects the photos of the house; the atlas is the
  fur of a generated model and shows nothing else. Merging this document is the owner's yes to that; with a no,
  the store is built first and the rest of the plan stays.
- **Provenance** is in the manifest row: the tool that made the source, the licence or the owner's permission,
  and both checksums. A model from a library is added only with a licence that allows it (CC0 or CC BY with the
  credit in the manifest and on the catalogue page).

## 5. Loading

```mermaid
sequenceDiagram
  participant V as The viewer
  participant M as models (lazy chunk)
  participant N as Network
  participant G as GPU
  Note over V: the first view is drawn, the home has actors or model types
  V->>N: import the chunk (21 kB)
  V->>N: fetch the GLB (202 kB), once per asset
  N-->>M: parse: meshopt decode, the atlas decoded off the main thread
  M->>G: upload the atlas, link the programs (the frame's compile step)
  Note over M: only now is the model in the picture
  M-->>V: models ready, the view may settle
```

- **A lazy chunk, `models`:** three's `GLTFLoader`, the meshopt decoder, `SkeletonUtils.clone` and the layer that
  draws actors: 21.4 kB gzipped for the three library parts, measured; a budget of 26 kB with the layer. The
  main chunk gets the manifest's addresses and the actor list only.
- **When:** after the first frame, if the home has an actor or a placed model type. A home without them never
  asks for the chunk. **As built:** with the scene, in parallel with the first view, which waits for it.
- **One parse per asset, shared by every instance.** An instance is a clone of the node tree that shares the
  geometry and the material of the first (`SkeletonUtils.clone`); it has its own skeleton and mixer. The asset's
  material is made once and kept for the page's life. This is the lesson of the per-instance materials: a
  material per instance linked a program per instance.
- **One program for all poses.** The still poses are skinned to one root joint, so that the standing, sitting
  and lying meshes use the same program; without that the still poses would link a second one.
- **Linked before shown.** The parsed model is added to the scene and goes through the frame's existing compile
  step (`renderer.compileAsync`, frames held meanwhile) together with `renderer.initTexture` for the atlas. A cat
  that starts to walk, changes its pose or comes into view links nothing and uploads nothing.
- **As built:** the hold on the view is the scene's own, from its first render: held by the lazy chunk, a view
  settled before the chunk arrived and moved again when the cat appeared. And the cat is drawn with a Lambert
  material in place of the file's PBR one: on software rendering there is no parallel shader compile, the
  programs are linked at the first draw, and a second full PBR program made that longer.
- **No shadow map.** The sun's and the lamps' shadow maps are drawn once and kept. A moving cat in them would
  redraw them every frame. A cat gets a soft dark disc under it instead: one more draw call and one more
  program, shared by all actors.
- **A published state:** `data-app-models` (`loading`, `ready`, `failed`), and `data-app-view` is not `settled`
  while it is `loading`, as with a texture that was asked for. A smoke and a picture so never race the model.
- **Failure:** the chunk or the file does not arrive, or does not parse. The state is `failed`, an actor is not
  drawn, a model type keeps its box, and the viewer says nothing: a home without its cat works.
- **Where models are not loaded:** the MCP App's viewer (one file, no lazy loading) and the path-traced render.
  Locate's AR view draws no actor: something that moves is no reference for finding the phone.

## 6. Animation

This section records the prototype. The [current rig and motion](../models.md#chili-in-motion) use one
mesh, a joint per paw and separate clips for getting onto furniture and coming down.
See [Chili’s animation and interaction](chili-animation.md) for the proposed state machine.

Chili has no rig and no clip. Three ways to move it were weighed:

| Way                                    | What it gives                                        | Verdict                                                    |
| -------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------- |
| slide the standing figure, bob it      | a toy                                                | the fallback if a rig fails for a model                    |
| **a skeleton made by the pipeline**    | legs that step, a tail that swings, a head that nods | **chosen**, tried on Chili below                           |
| a rigged file from a tool or a library | the best motion                                      | welcome when the owner has one; the viewer does not change |

**The skeleton.** The recipe places 14 joints on the standing pose by eye, in the pose's own measures (along the
body, up from the floor, left or right): spine, neck, head, three for the tail, and an upper and a lower joint
for each leg. The pipeline gives every vertex its three nearest joints, weighted by distance, where a leg's
joints take only vertices of their own side and below the belly. A walk cycle from that, eight phases, from the
side and from the front quarter (the built model, drawn by `pnpm models:preview`):

![A walk cycle from the pipeline's skeleton](glb-models/walk-cycle.jpg)

The legs step apart and the body keeps its shape. In the prototype the skin between the front paws stretched
where both legs claimed it. **As built:** a leg's hold fades across the middle of the body over a twentieth of
its length, so that skin follows both legs, and the cats walk in the order of a real walk: hind left, front
left, hind right, front right.

**The clips** are made by the pipeline from a few numbers in the recipe (swing, lift, phase of each leg) and
written into the GLB as ordinary glTF animations. The viewer plays them with three's `AnimationMixer` and knows
nothing of how they were made.

| State                  | Pose    | Clip           | Notes                                                                               |
| ---------------------- | ------- | -------------- | ----------------------------------------------------------------------------------- |
| `idle`                 | `stand` | `idle`, looped | breathing, the tail, a look to the side                                             |
| `walk`                 | `stand` | `walk`, looped | diagonal pairs of legs; played at the speed of the ground, so the paws do not slide |
| `run`                  | `stand` | `run`, looped  | with the walking work                                                               |
| `jump-up`, `jump-down` | `stand` | once           | with the walking work: crouch, stretch, land                                        |
| `sit`                  | `sit`   | none           | a still pose                                                                        |
| `lie`                  | `lie`   | none           | a still pose                                                                        |

- **Names are the contract.** The states above are a union in `@my-home/shared`; an asset's `clips` says which
  pose and which clip each state has. An asset without a state's clip falls back to `idle`, and a test fails for
  a pet that has no `idle` and no `walk`.
- **Speed.** A looped clip has `strideMetres`, the ground it covers in one loop; the mixer's time scale is the
  actor's speed over that.
- **Between clips of one pose:** a cross-fade of 0.2 s.
- **Between poses:** a swap. The poses are different meshes and cannot be blended; the standing cat ends its
  clip and the other pose is shown. A rigged model with real sit and lie clips makes this a cross-fade without
  a change outside the asset.
- **A rigged file later.** If the source has a skin, step 8 of the pipeline only renames its clips to the states
  through the recipe. For a person, a library rig comes with its clips in the same way.

- **As built:** the lying pose is the sheet's figure on its back. The figure lying on its side was made from a
  view from above: its underside is invented, with legs that hang below the body.
- **As built:** in phase 2 a cat walked only when asked, because the checks run on real time and a cat that
  set off by itself moves the view under every check that waits for it to settle. Phase 3 lets it wander and
  has every check's browser hold the pets at rest.

## 7. Budgets

| What               | Budget                                                                                  | Chili                           |
| ------------------ | --------------------------------------------------------------------------------------- | ------------------------------- |
| The file           | 400 kB an asset, 3 MB for all in git                                                    | 202 kB                          |
| The `models` chunk | 26 kB gzipped, in `bundle-budget.json` with the asset as a lazy entry of its own        | 21.4 kB without the layer       |
| Triangles          | 5,000 in a drawn pose, the limit of every piece; the whole house keeps its 150,000      | 3,000                           |
| Texture            | one an asset, colour only, 1024² at most; four in a scene before KTX2                   | one of 1024², 5.6 MB on the GPU |
| Draw calls         | 2 an actor: the body and the disc under it                                              | 2                               |
| Programs           | 2 for all actors together, linked before the first one is shown; none by a second actor | 2                               |
| Joints             | 24 an asset, 4 weights a vertex                                                         | 14                              |
| Requests           | 2 after the first view (the chunk, the file); none by a moving actor                    | 2                               |
| Frames             | none while every actor is still                                                         |                                 |

- **As built:** the file, triangle and texture rows hold for every model but Chili, whose limits are in § 3.
- **A cat at rest draws no frame.** The viewer draws on demand, and on "Automatic" the beautiful frame comes
  once nothing moves. An idle clip that loops for ever would keep the fast frames coming, drain a phone and keep
  the beautiful frame away. So `idle` plays for a few seconds after a walk, then the cat holds a still pose and
  the view settles. A walking cat is a moving source for the frame governor, like a gliding live marker.
- **In the perf check,** counted and exact, on a phone and a desktop, added with the build: draw calls an actor
  adds (2), programs linked by an actor that starts to walk (0), requests made by an actor that walks (0). Timed
  and reported: a fast frame with a cat walking, and the first view, which now waits for the model.
  **As built:** the programs linked and the requests made by an actor that is sent for a walk, both 0, and the
  frame with it walking as a timed value. The two draw calls are held by a unit test of the layer instead: the
  check has no view without the cat to compare with.
- **On the S23** nothing is measured yet: the numbers of §10 are from software rendering. The build adds the
  model's lines to the `?perf=1` readout (load, link and upload, triangles, the frame's time with a cat walking)
  so that its Copy button gives them from the phone. The aims there: 150 ms from the request to the parsed
  model, 100 ms to link and upload, and at most 0.5 ms a frame for a cat.
- **Level of detail:** none. One level within the budget is cheaper than two files and a switch; a home is
  small, and a cat is never far away. A model that cannot meet the triangle budget at a quality that holds up
  close gets a second level from the pipeline, shown beyond 6 m; nothing needs it now.
- **Raising a budget** follows the rule of [hud.md](hud.md) § 9.4: the reason and the numbers in the pull
  request and in the history there.

## 8. Collisions and placement

|                                   | An actor (a cat)                                                 | A model type (an object)                                                    |
| --------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Shape                             | an upright cylinder from the asset: radius 0.12 m, height 0.30 m | a box from the asset's `size` and the placement's `scale`                   |
| Furniture editor, placement check | not part of them                                                 | like every piece                                                            |
| Walk mode                         | does not block the walker, and is not blocked by the walker      | a blocker by its height, like every piece                                   |
| Picking                           | by its cylinder, never by the skinned mesh                       | by its box                                                                  |
| Locate's map and the AR cube      | not in them                                                      | a box, when it is tall enough to be seen                                    |
| Paths of the cats                 | its own radius against walls and furniture; two cats keep apart  | an obstacle; its top is a place to jump to when it is flat and within reach |

- A cat that blocked the walker would shut a corridor: the walker's radius is 0.22 m.
- The walking work builds its navigation from what walk mode already has, the surfaces and blockers of
  `walk/world.ts`, with the cat's radius in place of the walker's.

## 9. Tests

No test here compares pixels.

| What                                              | Where                  | How                                                                                                                                                                                                                    |
| ------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A committed asset keeps its limits                | vitest, offline        | reads each GLB of the manifest: bytes, triangles of each pose, the texture's size and kind, joints, the extensions, the poses and clips its row names, feet on the floor, facing `-z`, the size of its row, its sha256 |
| The manifest, the shared table and the seed agree | vitest                 | every actor's model exists; every state of a pet has a pose                                                                                                                                                            |
| The pipeline's own steps                          | `node --test`, offline | a made-up source of two boxes on a sheet: the split finds both, the bake fills the atlas, the rig's weights sum to one, the result passes the asset test                                                               |
| Instances share                                   | vitest                 | two instances of an asset have the same geometry and material and their own skeletons                                                                                                                                  |
| State to clip, speed to time scale                | vitest, as properties  | every state has a clip or falls back; the time scale grows with the speed                                                                                                                                              |
| The published state                               | vitest                 | `loading`, then `ready` or `failed`; the view does not settle while `loading`                                                                                                                                          |
| Counted budgets                                   | the `perf` check       | §7                                                                                                                                                                                                                     |
| Size                                              | `check:bundle`         | the chunk and the asset                                                                                                                                                                                                |
| Pixels                                            | the nightly pictures   | a named view with the cat at its resting place                                                                                                                                                                         |

## 10. Measured numbers

**Size,** for the three poses in one file. The row in bold is the recipe.

| Triangles a pose | Atlas     | Vertices  | Geometry, meshopt | Atlas, WebP q80 | The GLB    | gzipped    |
| ---------------- | --------- | --------- | ----------------- | --------------- | ---------- | ---------- |
| 6,000            | 2048²     | 14,463    | 185 kB            | 282 kB          | 468 kB     | 438 kB     |
| 6,000            | 1024²     | 14,463    | 185 kB            | 104 kB          | 289 kB     | 260 kB     |
| **3,000**        | **1024²** | **7,589** | **102 kB**        | **99 kB**       | **202 kB** | **187 kB** |
| 3,000            | 512²      | 7,589     | 102 kB            | 40 kB           | 143 kB     | 128 kB     |
| 1,500            | 1024²     | 4,256     | 61 kB             | 93 kB           | 154 kB     | 145 kB     |

- The standing pose alone, at 6,000 triangles and a 512² atlas, is 101 kB.
- The skin adds 8 bytes a vertex before compression and the clips a few kB: the built file stays under 230 kB.
  **As built:** 255 kB. The three poses have 8,976 vertices after the atlas's seams, not 7,589, and each carries
  a skin.
- 1,500 triangles still read as the same cat; the whiskers go first. 3,000 keeps them and costs 48 kB more.

**Load and frame time,** in headless Chromium on software rendering (SwiftShader, the renderer of the checks),
on the machine that runs CI, at the perf check's sizes (a phone of 390 × 844 at twice the pixels, a desktop of
1280 × 800): a test page outside the app with a floor, a sun with a kept shadow map and five lamps, and the
standing pose at its real size (0.46 m long), skinned to 14 joints that move every frame, with the disc under it.

Loading, the middle of 18 measurements on both sizes, and their range:

| Step                                                            | Time         | Range         |
| --------------------------------------------------------------- | ------------ | ------------- |
| parse the 202 kB file: meshopt decode, the atlas decoded        | 57 ms        | 42 to 111 ms  |
| make the instance: the skeleton, the clone                      | 13 ms        | 6 to 32 ms    |
| link the programs and upload the atlas, before the cat is shown | 149 ms       | 107 to 276 ms |
| all of it, from the bytes to a cat that can be drawn            | about 220 ms |               |

- The file with 6,000 triangles a pose parses in 59 to 73 ms: the triangles hardly matter, the atlas does.
- Fetching is left out: the test page was on the same machine.

A frame. The machine is shared and a software frame swings by a third from one second to the next, so frames
with and without the cats were drawn in turn, 20 pairs, and the difference of each pair was taken:

| Where                      | A frame without a cat | What the cats add: the middle pair | The middle half of the pairs |
| -------------------------- | --------------------- | ---------------------------------- | ---------------------------- |
| phone, one cat 4 m away    | 348 ms                | 37 ms                              | −9 to 80 ms                  |
| phone, two cats 4 m away   | 345 ms                | 34 ms                              | −10 to 70 ms                 |
| phone, one cat 1.8 m away  | 401 ms                | 45 ms                              | 20 to 59 ms                  |
| desktop, one cat 4 m away  | 239 ms                | 6 ms                               | −24 to 38 ms                 |
| desktop, two cats 4 m away | 258 ms                | 25 ms                              | −12 to 38 ms                 |

- **What this says:** in software a cat adds about a tenth to a frame on the phone's size, and at the distance of
  a room that is inside the noise. Two cats cost no more than one within that noise. A static mesh and a skinned
  one took the same time, so the 14 joints are free at this size.
- **What it does not say:** what a frame costs in the app, or on a phone's GPU. The software renderer spends its
  time filling 1.3 million pixels with six lights; that is the 350 ms. The app's number comes from the perf
  check with the build, the phone's from the readout (§7).
- A cat adds 2 draw calls and 3,024 triangles (the body and the disc); all cats together add 2 programs. A second
  cat adds one texture: its own atlas, here the same file again.
- An earlier run of this page drew the cats several times too large, because it left out the transform that
  undoes the quantization, and measured a screen full of cat. Those numbers are not here; the asset test of §9
  checks the size of the loaded model for that reason.

**Not measured:** anything on the S23 (§7 says how it will be), and KTX2 file sizes (§3).

## 11. Phases

| Phase | What                                                                                                                                                                                                                                                                                                                                                                                          | Notes                                                 |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 1     | this document                                                                                                                                                                                                                                                                                                                                                                                 |                                                       |
| 2     | **Chili in the viewer:** the pipeline with its tests and Chili's recipe, the optimised file and the manifest, the shared table, the `models` chunk, the actor in the seed at a resting place, drawn in Orbit and Walk, the pet icon on the minimap, `idle` and `walk` on a short stretch given in the seed, the published state, the budgets and the perf check's counts, the `?perf=1` lines | one pull request                                      |
| 3     | **Cats that walk:** navigation, paths, wandering, orders, `run` and the jumps                                                                                                                                                                                                                                                                                                                 | its own design, on this one                           |
| 4     | the first decorative model as a catalogue type                                                                                                                                                                                                                                                                                                                                                | when there is one                                     |
| 5     | Pepper                                                                                                                                                                                                                                                                                                                                                                                        | a recipe and a seed entry once the owner has the file |

Phase 2 also adds one line to `AGENTS.md`: a model's optimised GLB is in git, its source never.

### Phase 3, as built

[models.md](../models.md) § Where a cat can go has what exists. Where it settles a question this plan left open:

- **Navigation from the walk world.** The viewer already builds floors, stair steps, walls with doorways and
  furniture boxes for walk mode; the cats' grid, tops and jump links come from the same world, so a wall or a
  piece that stops the walker stops a cat.
- **A walkable top is any box top a cat can reach** (0.25 to 1.2 m up, room for a cat, nothing over it): no flag
  in the catalogue. A sofa's box is as high as its back, so Chili lands on the height of the back, not on the
  seat; the catalogue would have to say where a seat is.
- **Doors are open.** The home model has no state for a door. The builder takes closed doors as polygons, which
  the tests use; the state itself is not modelled.
- **Wandering is on by default**, switched off in the list of pets, by `?pets=rest`, and by every check's browser.
- **Each viewer has its own cats.** The live feed's `pet` category stays for the cat a camera sees; a wandering
  cat that every viewer sees at the same place needs one viewer or the api to own it.
- **Nothing is saved:** a visit starts with every cat at its resting place.
- **The jumps** use separate `jump-up` and `jump-down` clips. Chili walks between jumps.
- **The build is sliced** into idle time: the real home has about 31,600 nodes and takes 130 to 250 ms to build.

## 12. For the owner to check

None of these blocks the work.

- **Publishing the model** (§4): merging this document agrees to the optimised model in the public repository.
- **Chili's size:** the height at the shoulder, for the scale (§3). 0.24 m is assumed.
- **The source is a sheet** (§1). It is enough for this plan. A file with one rigged cat would give better
  motion and real sit and lie clips, and would go through the same pipeline.
- **On the S23:** the `?perf=1` readout with the cat, once phase 2 is on staging (§7).
