# Models: GLB files and the home's actors

Most of the home is drawn from parameters. A GLB model is for what parameters cannot say: the pets, a device whose parts
turn, and Agent HQ's people. The plan, its measurements and what is still to come are in
[design/glb-models.md](design/glb-models.md); this page says what is built.

## An actor

Chili and Pepper move through the home as actors. Select either cat in the inspector or search under Pets
in the catalogue. Each playground (`/catalog/pets/cat.chili` and `/catalog/pets/cat.pepper`) copies the skeleton
and plays movement in place. Choose a clip to play it, pause, slow down or scrub to a frame. The URL keeps
the choice, for example `?animation=groom`, and `&frame=1.2` opens it paused 1.2 s in. Petting layers the viewer’s reaction onto the seated pose.

The cats have separate notes and photo links under `type:cat.chili` and `type:cat.pepper`. They are read-only
until **Edit** in the page's header is on, as on a piece page.
The home file gives each actor a starting position and pose.

```json
"actors": [
  {
    "id": "chili",
    "name": "Chili",
    "model": "cat.chili",
    "rest": {
      "levelId": "souterrain",
      "at": { "x": { "value": 2.4, "source": "mock" }, "z": { "value": -2.6, "source": "mock" } },
      "yaw": { "value": 137, "source": "mock" },
      "state": "sit"
    }
  }
]
```

- `model` is a `ModelId` of `@my-home/shared` (`packages/shared/src/model/actors.ts`) and `rest` the place, the
  yaw in degrees (zero facing `-z`) and the still state (`sit` or `lie`) it starts in. Every number carries its
  source like all numbers of the home file; a chosen place is `mock`.
- The schema refuses an unknown level, an id another thing of the home has, and an unknown model.
- A second cat is a second entry and a second model: nothing else names a cat.

## What an actor does

- **At rest it is still, and nothing is drawn for it.** The viewer draws on demand; a clip that looped for ever
  would keep it drawing.
- **It wanders.** After a pause of 20 to 80 s it picks a place it can reach, walks there, stands idle for 2 s and
  sits or lies down. While it walks the view is moving: fast frames are drawn, and the beautiful frame waits.
  **Pets wander by themselves** in the list of pets switches this off and on; the device remembers
  (`my-home.pets` in the storage, a versioned value like every other the app keeps there: `StoredPets`), and `?pets=rest` or `?pets=wander` decides for one visit.
- **It can be sent.** A click on the cat picks it (a ring shows it, and the list says that it listens); the next
  click says where: a spot on the floor, or a piece of furniture, whose top it jumps onto. Escape lets it go.
  From the keyboard: **Chili: send somewhere** in the list picks it, and **Chili: go for a walk** sends it on
  one trip at once. The list is the last stop of the Tab order, after the viewer's controls (it is drawn into
  the outlet at the end of the viewer, `scene/actorOutlet.ts`), and shows as a paper card at the top left while
  the keyboard is in it.
- **Pet Chili.** Hold on the resting cat for 350 ms with a mouse, pen or finger. Move across her to guide
  the lean. Lift, move off her or press Escape to end the stroke. A tap still selects Chili, and dragging
  more than six pixels before the hold gives the gesture to the camera. The **Pet Chili** button in the
  keyboard list gives her a 1.5 s scratch. Both work with wandering turned off.
- It is drawn in Orbit and in Walk, under the level rules of the live markers, and on the walk map as a paw.
- It does not block the walker, takes no part in the furniture editor, and is left out of exported pictures and the
  MCP App's viewer. Locate draws only a cat the home sees
  ([§ A cat the home sees](#a-cat-the-home-sees)).

## A cat the home sees

When the live feed ([live.md](live.md#a-known-cat)) has a pet with the cat's `actorId`, the cat is no longer
left to itself (`walking/engine.ts`, `follow`):

- **First seen,** it stands where it was seen, without walking there.
- **Seen somewhere else,** it goes there on the navigation's path, and straight where no node lies within 0.5 m
  of that place. It walks when the way takes less than 3 s at walking speed (0.7 m/s), and runs (`run`, 2 m/s)
  when it takes longer. A move of less than 0.1 m is not followed.
- **Seen off the floor** (the phone publishes the height it measured, [android.md](android.md)), it goes onto the furniture top it is
  on: the place snaps to the nearest node within 0.5 m whose height is within 0.2 m of the seen one, so a cat on a
  chair sits on its seat. Where no such node lies, it goes to the measured height. It jumps up or down
  (`jump-up`, `jump-down`) wherever its way rises or falls more than a step (0.25 m), also on that last stretch.
- **It does not wander,** takes no trip or order, and does not wait for the other cat. It can still be petted.
- **It keeps its age:** "Chili" over a live cat, "Chili, seen 5 min ago" at its last known place, beside its paw
  on the map and in the list of pets.
- **When the feed no longer has it** (a restart of the api), it is left to itself again from where it stands.

The live layer (`live/live-layer.tsx`) puts the seen cats into `actors/store.ts` (`see`); the model layer, the
map and the list read them from there.

**In Locate** (`android-measure/locate/ar-cats.tsx`) the phone's AR view follows the live feed too and draws a
seen cat's model, and no other: not a resting cat, not an unknown one. A cat the phone tracks itself comes back
over the feed while it shares, like any other source's. There is no label in AR, and no navigation is built on
the phone: a cat moves straight to where it is seen next, walking or running by the same rule, and jumps
where the height it is seen at differs by more than a step. The model and its
chunk load when the first cat is seen.

## Where a cat can go

`apps/web/src/models/walking/` builds the navigation from the walk world the viewer already has
(`walk/world.ts`: the floors and stair steps, the walls with their doorways, the furniture as boxes up to its seat
height where it has one, else its height), for a cat of
0.12 m radius and 0.33 m height:

| What              | How                                                                                                                                                                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Floors and stairs | a grid of 0.1 m cells; a cell is a node where a cat fits: on a floor or a step, clear of every wall and box that reaches into its height. Two nodes are joined when they are neighbours and at most 0.25 m apart in height, so a stair is climbed step by step, and no corner is cut |
| Doors             | a doorway is a gap in a wall, so it is open. The home model has no state for a door; a closed one is a polygon the builder is given (`closed`), which the tests use                                                                                                                  |
| Furniture tops    | the top of a box that is 0.25 to 1.2 m above the floor, with room for a cat and nothing over it within its height, is a patch of nodes                                                                                                                                               |
| Jump links        | a top is linked to the nearest lower node within 0.45 m, both ways (down from at most 1.5 m); a jump costs more than the same distance walked, so a cat does not cross a table to save a step                                                                                        |
| Outdoors          | no node: Chili stays inside                                                                                                                                                                                                                                                          |

- **Paths:** A\* on that graph (`path.ts`), with the straight line as its estimate. A path over open floor is
  straightened into a few legs.
- **The real home** has about 31,600 nodes on its three levels. Building it takes 130 to 250 ms of work on the
  CI machine, so it is done in slices of 6 ms in idle time and never as one long task; a path takes 5 to 65 ms.
  It is built again 0.3 s after the furniture or the home last changed, and a cat on its way plans again from
  where it is, or stops if its way is gone.
- **Two cats** keep 0.3 m apart: a path is planned round the other, a cat waits when the other is in its way,
  and gives up after three tries.
- **A resting cat is exactly where the home file puts it,** not on the nearest node: the navigation arrives at no
  fixed moment, and a cat that moved then would make two pictures of one view differ. Its arrival draws no frame
  either, unless a cat is wanted somewhere.
- **The engine covers the time that passed,** in steps of at most 20 ms, so a cat is as fast where a frame takes 0.2 s
  as where it takes 16 ms. It accepts new orders after that interval, so a pause before a click adds no travel. A trip by itself or by **go for a walk** ends at most 8 m away.
- **Where a cat is** is kept in the engine (`engine.ts`), which the layer steps with every frame; what the map
  and the list show is in `actors/store.ts`. Nothing is saved: a visit starts with every cat at its resting
  place, and each viewer has its own cats.

## The lazy layer

`apps/web/src/models/` is the chunk `model-layer`: three's `GLTFLoader`, the meshopt decoder,
`SkeletonUtils.clone` and the layers for actors and for placed models. A home without actors and without a
placed type that names a model never asks for it.

- **A placed model** (`models/piece-models.tsx`, from the scene's slot `scene/PieceModelSlots.tsx`): one parse
  per model, and a clone per placement that shares its geometry and its materials. The file's flat colours become
  one Lambert material for each of its materials (`piece-load.ts`). The clones join the scene in one commit and
  go through the frame's compile step; after the first frame drawn with them the slot publishes the placements
  whose model is drawn (`scene/modelledPieces.ts`), and the furniture layer hides their boxes. The slot says
  `loading` from its first render. `data-app-models` combines it with the actors' slot (`scene/modelsState.ts`):
  `loading` while either loads, then `failed` if either failed, else `ready`.

- **One parse per model** (`models/load.ts`), shared by every instance. An instance (`models/instance.ts`) is a
  clone that shares the geometry and the material and has a skeleton and a mixer of its own.
- **Linked before shown:** once parsed, each atlas is uploaded (`renderer.initTexture`) in a task of its own, one
  after the other (`models/useDrawn.ts`), and the models join the scene in one commit once every atlas is up. No
  frame uploads an atlas and no task holds two
  ([loading.md](loading.md#it-shows-real-progress-only)); then the frame's compile step runs. The layer says `ready` only after a frame was drawn with the model, so that a check which counts
  programs before and after something else never counts the cat's. Every pose is skinned, so all poses use one program.
- **A Lambert material:** the model's own PBR material is replaced by one Lambert material with its atlas. Fur
  has no highlight, and the Lambert program is a fraction of the standard one's to link, which counts where the
  shaders are compiled in software.
- **Lit as the room around it:** the actor's material is marked (`graphics/interiorLit.ts`), and
  `finishes/surface.ts` gives it the surfaces' own diffuse light: inside a room box the studio's light by the room's
  factor and its probe, with `baked` the room's night ambient, its lamp bake and the sky through its windows, and
  lamps lighting only their own room. It reads the surfaces' uniforms, so no bake or capture is made for it; its
  program key is three's with `|interior` (and `|baked`), one program for every actor of the same attributes, linked
  again with the surfaces when `lampLight` switches. A placed model's Lambert material stays three's.
- **No shadow map:** the shadow maps are drawn once and kept. An oval under the actor fades to transparent at its edge.
- **States:** `data-app-models` is `loading`, `ready` or `failed`, and the view does not settle while it is
  `loading`. The scene's own slot (`scene/ActorSlots.tsx`) says `loading` and holds the view from the start,
  before the chunk has arrived: held by the chunk itself, a view could settle first and move again when the
  cat appeared. Under a loading screen the model and the coat are asked for only once the screen has gone, in
  an idle moment, so that the first view's own files come first ([loading.md](loading.md)); where no screen is
  up (the MCP App's viewer) they are asked for at once. Both coats are decoded off the main thread
  (`createImageBitmap`): Pepper's file, and Chili's WebP inside her GLB through a `GLTFLoader` plugin
  (`embeddedCoat`) that takes the place of the loader's own `EXT_texture_webp` one.
- **A phone's coat is 1024²:** the phone device class, chosen as for the finishes
  ([home-model.md](home-model.md#finishes)), decodes each 2048² coat resized to 1024² (`PHONE_COAT`): a quarter
  of the pixels to upload and of the GPU memory (about 11 MB with mipmaps for both cats instead of 45 MB). The
  pet page follows its layout the same way. A chunk that does not arrive counts as `failed`. `data-app-actors` is `moving` through a trip or gesture
  and `still` once the pose settles
  ([published-states.md](published-states.md)).
- **When the model fails** the actor is not drawn in 3D, the map still shows it, and the viewer says nothing.

## Chili in motion

The [animation and interaction design](design/chili-animation.md) covers the full plan. The first implementation
adds resting poses and petting to the walk and jump system.

Chili uses one mesh with 18,672 triangles, 21 joints, eleven clips and a blink morph target. The body uses
18,000 triangles and the twelve tapered whiskers use 672. The face, markings and size stay consistent
as Chili stands up, walks and settles. The manifest maps each state to a pose and clip. The mixer blends clips of the
same pose over 0.14 s.

- On a straight walk each paw stays planted for seven twelfths of a stride. It moves backwards relative to
  the chest by the distance the cat travels, then lifts and swings forward. The engine counts horizontal
  metres actually walked, including partial steps on arrival. The mixer uses that distance modulo the
  0.36 m stride to sample the walk. While turning in place the cat steps with the `turn` clip instead.
- The `run` clip is a rotary gallop of 0.6 m in 0.3 s: the hind paws land 0.12 of a cycle apart, the fore
  paws half a cycle later, each planted for 0.3 of the cycle, so the reach of a paw stays that of the walk.
- The engine accelerates to 0.7 m/s and slows on approach to a stop or jump. For both `jump-up` and
  `jump-down` the first and last fifths of 0.8 s stay on the support surface for the crouch and landing.
  The middle three fifths follow the arc. The two clips pitch the body in opposite directions.
- After arrival Chili looks around for two seconds. The `sit` and `lie` clips lower the body into a sit or
  a crouch over 0.6 s. The last sample is the resting frame, also shown on first load. The engine plays
  the transition backwards when leaving, even if an order arrives halfway through it. The continuous
  frame requests end once the cat is at rest.
- With wandering enabled, `walking/posture.ts` wakes partway through the pause (45%) to choose a gesture
  or keep resting. A sitting Chili can wash a paw (`groom`) or settle directly into a loaf (`fold`). On
  open floor she can extend one forepaw from the loaf (`lounge`). She draws it back before standing.
- At the start of a wash a touch or destination can reverse the weight shift. Once the paw lifts, Chili
  finishes the wash and plants the paw before leaning or rising. Her ears can respond during the wash.
  A sustained stroke closes her eyes and tips her head toward the hand. A steady hand lets the viewer
  stop drawing. Releasing early cancels the lean, and a hidden tab pauses the animation clock.
- During a jump Chili keeps her landing point. The latest destination replaces any earlier request and
  the engine plans a path from the landing once the jump ends.

## The files

| File                                       | What                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------ |
| `apps/web/src/models/assets/<name>.glb`    | the optimised model with one WebP atlas, or flat colours for a rigid model     |
| `apps/web/src/models/assets/manifest.json` | a row per model: bytes, checksums, poses, clips, states, collision, provenance |
| `tools/models/recipes/<name>.json`         | how the model is made from its source                                          |
| `tools/models/far.mjs`                     | adds a pose's far mesh to the committed GLB and its row                        |

The default limits are 400 kB, 5,000 triangles per pose and a 1024² atlas. The shared cat GLB may use up to 1 MB,
20,000 triangles and a 2048² atlas. The denser mesh rounds the ears and muzzle, and the extra texture
resolution keeps the tabby markings legible at close range. On a phone the coat is drawn at 1024², about 1,600
texels a metre on the cat instead of 3,200: a tabby stripe still spans 16 to 20 texels, and at the pet page's
closest zoom on a phone (about 5,600 pixels a metre) both sizes are magnified, so only the grain of the fur
softens. The source stays outside git. The manifest
keeps its checksum.

Chili’s approved coat is embedded in her GLB. The front, profile and overhead illustrations were
projected onto the standing mesh. The white blaze and small ginger mark beside her nose come from
the front view. Both flanks use the same profile.

Pepper uses the same geometry, skeleton and clips. Her separate 2048² WebP (350 kB limit) comes from
generated illustrations projected onto the same UV layout. Each cat gets her own material on the cloned
skeleton. [Compare the two rendered coats](design/chili-animation/chili-and-pepper.webp).

Run `pnpm models:build pepper <pepper-coat.webp>` through the heavy queue to check the layout against
Chili’s recipe, validate the artwork and write just the coat and its manifest entry.

## The pipeline

`pnpm models:build <name> <source.glb>` (through the heavy queue, about half a minute for Chili) reads the
recipe and writes the model and its manifest row. `pnpm models:preview <model.glb> <out.png> [clip]` draws the
poses, or eight frames of a clip, with a software rasteriser: the way to look at a model on a machine without a
browser. A rigid model is drawn at rest, panned, tilted and both.

1. Split the source into the parts that do not touch; the recipe names a part by a point inside it.
2. Per pose: turn it, scale it to its real size, put it on the floor over its pivot, facing `-z`.
3. Simplify to the recipe's triangles and unwrap all poses into one atlas. By default the builder
   bakes colour from the source. For Chili, put the approved `chili-coat.webp` beside the source GLB.
   This is the same WebP embedded in the optimised file. The recipe pins its checksum and a hash of
   the source UVs, destination UVs and indices. A new unwrap needs a new projection.
4. The recipe places joints on the standing pose. Coordinates along the body and up from the floor are
   fractions of length and height. The centre between each pair of legs is a lateral offset in lengths.
   `tools/models/lib/rig.mjs` levels the four soles independently and smooths skin weights along mesh
   edges, keeping the soles attached to their own paw joints. The wrists blend from paw to forearm
   before the elbows so the extended leg keeps its thickness. For Chili, the recipe gives the muzzle
   centre in metres. After unwrapping, `tools/models/lib/whiskers.mjs` smooths the old projections and
   adds strands that follow the nearest whisker pad. They share the coat material and skin.
5. `tools/models/lib/motion.mjs` sets the chest and paw positions for each sample. A two-segment inverse
   kinematics solve places the elbow or knee. The GLB stores the resulting translations and rotations
   as standard glTF tracks, so the viewer only needs the mixer.
6. Quantize, meshopt, check the limits (`tools/models/lib/limits.mjs`).
7. A pose with `far` in its recipe gets a far mesh after the vertices are reordered ([A far mesh](#a-far-mesh)).

A source that already has a skeleton and clips takes another way: [A person](#a-person).

## A rigid model with nodes

A device whose parts turn, the EMEET PIXY webcam today (`emeet-pixy.glb`, row `electric.emeet-pixy`), is
a **rigid model**: named nodes with pivots instead of a skin. The viewer turns a node; nothing bends. The
catalogue type of the same id draws it at each placement
([catalog.md](catalog.md#a-type-drawn-from-a-model)).

- **The source is a script** (`tools/models/sources/<name>.mjs`) that builds the parts from primitives
  (`tools/models/lib/primitives.mjs`: a lathe, an extruded outline, a rounded box) in metres, facing `-z` with
  the floor at y = 0. Each part is a node of the source named by the part, with a flat material. Run the script
  to write the source outside git, then `pnpm models:build <name> <source.glb>`. Product images are a reference
  for looking only: never committed, uploaded or made into a texture.
- **The recipe lists `nodes`**, root first: each a `name`, a `parent` (all but the root), a `pivot` in the
  source's coordinates and the `parts` it takes. Every part of the source is taken by one node; a node without
  parts is a point the viewer reads, such as the PIXY's `lens`. The root's pivot is put on the floor at the
  origin.
- **The builder keeps the hierarchy:** each node becomes a glTF node at its pivot, unturned at rest, and its parts
  hang from a child `<node>-mesh`, one primitive per material, so that quantizing never moves a pivot. The
  source's materials are kept as flat colours (an emissive one for the PIXY's status LED); there is no atlas.
- **The row** has a `rest` pose with the triangles and size, `nodes` with each pivot in model coordinates, the
  `materials`, no `texture`, no clips and no states, and the provenance of every size: the PIXY's recipe names
  its spec sources, the photo ids and the photo request that asks for a folding rule beside it.

The PIXY's nodes are `base` (the round base and the folded clip, still), `pan` (the cap, post, yoke and side
disc, about the vertical through the base's centre), `tilt` (the head about its long axis through the side disc)
and `lens`, midway between the two lenses because which one captures is not known. At rest the lens looks
along `-z`. Within the default limits it has 3,944 triangles and 35 kB.

## A person

Agent HQ's people are skinned models made from a rigged source, Ada first (`person.ada.glb`, row `person.ada`,
recipe `tools/models/recipes/person.ada.json`). The design, the sources and their licences are in
[design/people.md](design/people.md). Agent HQ's agents are drawn as Ada, a clip per state
([agent-hq.md](agent-hq.md#live-agents)).

**The person page** `/catalog/people/ada` is found under People in the catalogue. It plays Ada's clips in place like
a pet's playground, without a chair, desk or daybed, and the note under it gives the seat and keyboard heights a clip
was made for. `?animation=<clip>&frame=<seconds>` opens a clip paused at that time, as the pet pages do too;
visual-diff's view `person-ada` shoots it at `idle`'s first frame. The page names the licence, CC0 1.0, and links
both Quaternius kits the model is made from, with their versions (the row's `provenance`). On a phone the loader
shrinks only a texture larger than 1,024 pixels (the row's `texture`), so Ada's 32² palette is not enlarged.

`pnpm models:build person.ada <Female.glb> <UAL1_Standard.glb>` (through the heavy queue) takes
Quaternius' base body and animation library, the two files of their Standard zips named in the recipe; it refuses
files whose checksum is not the recipe's. `tools/models/lib/person.mjs` imports the rigged source:

1. **The house rig.** The body's 65 joints are cut to 27 (`HOUSE_RIG`, `tools/models/lib/humanoid.mjs`): the trunk,
   head, arms and legs, and per hand one finger bone and the thumb. A dropped joint's weights go to the kept joint it
   merges into (a finger chain into `index_01`, the thumb into `thumb_01`, a leaf into its parent).
2. **The mesh.** The body (to 4,150 triangles) and its hair (to 450) are welded and simplified; the eye, lash and
   brow meshes are dropped. The model is turned to face `-z` with its soles on the floor.
3. **The goggles** (`tools/models/lib/goggles.mjs`) are built from primitives and fitted to the head at eye height:
   a shell, a dark lens with two round eye lights, two brows and a line in the accent colour, a strap round the head
   and one over it, about 210 triangles, weighted wholly to `Head`.
4. **The palette.** Each triangle takes one cell of a 32² lossless WebP by what it is: skin, top, trousers and shoes
   by the joint that moves it most (top and trousers cut at 0.1 m above the pelvis), the hair, and the goggles' four
   colours. A triangle's three corners share one cell, so no colour bleeds; the recipe gives the colours.
5. **Quaternius' clips** are retargeted, not copied: each joint turns from its own rest as the library's joint turned
   from the library's rest, and the pelvis moves by the ratio of the two pelvis heights. `idle`, `walk`, `sit-down`,
   `sit-idle`, `stand-up` and `meet` (seated talking) come from the library.
6. **Our clips** (`tools/models/lib/desk-motion.mjs`) are posed from those frames with a two-bone reach for the
   hands: `type` (the hands on the keys of a 0.75 m desk, tapping in turn), `read`, `nod`, `wave` and `lie-down`
   (turn, sit on the daybed's edge, lie back).
7. Redundant keys are dropped, then quantize, meshopt and the limits of a person: those of every model, with 32
   joints.

The row gives each clip where it came from (`from`), the walk's `strideMetres` (the library's 1.3 m scaled to the
body), the `seatMetres` a seated clip sits on (measured: the lowest point of the hips in `sit-idle`) or the daybed's
0.5 m for `lie-down`, and `type`'s `keyboardMetres`, the height of the hands at that seat. A viewer lifts the hips by
a seat's height minus `seatMetres`.

## A far mesh

Seen from the first view, a cat is about 12 pixels long, and her 18,672 triangles were a quarter of the frame.
A pose with `"far": { "share": 0.15, "error": 0.02 }` in its recipe also has a lighter mesh, the node
`far_<pose>`:

- **The same vertices:** its one primitive uses the pose's own `POSITION` accessor with a simplified index
  (meshoptimizer, at most `share` of the triangles), so pivots, joints, skin, clips and the blink are the pose's.
  Chili's has 2,800 triangles and costs 8 kB of the GLB. Pepper draws Chili's.
- **Its error in metres** is the node's `farError` and the row's `poses.<pose>.far`: how far the simplified
  surface strays from the full one, measured on the bind pose (2.9 mm for Chili). The limits allow at most a
  fifth of the pose's triangles (`FAR_SHARE`).
- **Made last:** the build adds it after `reorder` and `meshopt`, which would otherwise give it vertices of its
  own. `pnpm models:far <name>` (through the heavy queue) adds or replaces it in the committed GLB, without the
  source, and writes the row.
- **In the viewer** `models/load.ts` takes its index onto the pose's geometry and drops the node; the pose draws
  it while its error is under half a pixel on screen
  ([realistic-render.md](design/realistic-render.md#104-far-meshes)). The pet page and a cat close in a walk draw the
  full mesh.

## Tests

- `tools/models/person.test.mjs`: the rig cut and its merges, the palette, the reach, the retargeting and the
  goggles by themselves; then Ada's file: CC0 sources with their URL, version and checksums, one material and one
  palette image of the recipe's colours, the 27 joints, the soles on the floor and the feet over the pivot, a walk
  whose planted feet match its stride within 6% and stray less than 5 cm from the ground they stand on (the
  library's walk does not plant a foot exactly), the seated hips at `seatMetres`, the typing hands at
  `keyboardMetres`, lying flat on the daybed, loops that join and one-off clips that start and end where the next
  begins.
- `tools/models/build.test.mjs`: each step by itself, the whole pipeline on a made-up sheet of two boxes, a
  rigid recipe on two named boxes, and the primitives' windings.
- `tools/models/build.test.mjs` and `assets.test.mjs`: a far mesh uses its pose's vertices with at most its share of
  the triangles, keeps the pose's size, replaces an older one, and `far.mjs` makes the committed row again.
- `tools/models/assets.test.mjs`: every committed model against its row and the limits: bytes, checksum,
  extensions, the atlas, joints, triangles and size of each pose, feet on the floor, over its pivot. A rigid
  model's nodes are where its row says, and the PIXY pans and tilts about its axes, its lens faces `-z` and
  follows both, it has its measured size, and its script still makes the source the GLB was built from.
  The tests also sample Chili’s exported walk 96 times per cycle, check planted paw drift under 5 mm,
  check ground contact within 2 mm and measure stretching at the paws. They sample the idle, turning,
  rest and jump clips too. The new clips match the seated and lying frames at their joins. A wash keeps
  all three supporting paws in place. The tests also check that the whiskers follow the muzzle
  and measure edge growth across the mesh during a wash, fold and reach.
- `apps/web/src/models/walking/`: the navigation, the paths (also as properties: only along edges, never
  longer than through a third place, never through a closed door), the engine (orders, stairs, jumps, wandering
  with a seeded generator, two cats), the pick of a target, and the real home: Chili reaches every room of the
  souterrain without a jump, the tops of its furniture with one, and the ground floor by the stairs.
- `apps/web/src/actors/`, `apps/web/src/models/`: the store, the setting, state to clip, instances that share,
  the layer's states, the list, the click, the paw on the map.
- The `perf` check pets the cat and sends her for a walk on a phone and a desktop. Each action must link
  zero new programs and make zero requests ([deployment.md](deployment.md#checks-on-staging)).
- **The check's walk is short and always the same.** In perf mode (`?perf=1`) the list of pets offers a probe,
  `window.__myHomeWalk.short()` (`models/walking/useWalkProbe.ts`): the first pet at rest walks to the nearest
  place on its floor that is at least 1 m away, with no dice (`stroll` in `walking/engine.ts`), and is at rest
  within 12 s of the engine's time. **go for a walk** stays a trip of up to 8 m to a place the dice pick, which
  took a phone in CI between 25 and 120 s. `perf-walk.mjs` waits 90 s for the rest, asks the page every 250 ms
  and never on its frames, which stall on a slow renderer, and prints one line `walk` with the walk's time by
  the page's clock and by the check's.
- **Every check holds the pets at rest:** the checks' browser (`browser.mjs`) sets `my-home.pets` to the stored form of `rest` in
  each context before a page loads. A cat that set off by itself would move the view under a check that waits
  for it to settle.

## On a phone

The Copy button of `?perf=1` adds a row per loaded model to its markdown: its size, and the time to fetch, to
parse and to link and upload it. The readout on screen does not show them: it has no room for a longer list on
a phone held sideways ([mobile.md](mobile.md)).
