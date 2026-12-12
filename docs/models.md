# Models: GLB files and the home's actors

Most of the home is drawn from parameters. A GLB model is for what parameters cannot say: a pet today, decorative
objects and people later. The plan, its measurements and what is still to come are in
[design/glb-models.md](design/glb-models.md); this page says what is built.

## An actor

An actor is something that moves in the home: the owner's cat Chili. It is not a placement and not a catalogue
type. The home file lists them:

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
    },
    "stretch": { "x": { "value": 4.4, "source": "mock" }, "z": { "value": -3.55, "source": "mock" } }
  }
]
```

- `model` is a `ModelId` of `@my-home/shared` (`packages/shared/src/model/actors.ts`), `rest` the place, the
  yaw in degrees (zero facing `-z`) and the still state (`sit` or `lie`) it is drawn in, and `stretch` the point
  it walks to and back from when asked. Every number carries its source like all numbers of the home file;
  a chosen place is `mock`.
- The schema refuses an unknown level, an id another thing of the home has, and an unknown model. A test walks
  every stretch through the real home with its furniture, in a straight line (`apps/web/src/actors/home.test.ts`).
- A second cat is a second entry and a second model.

## What an actor does

- **At rest it is still, and nothing is drawn for it.** The viewer draws on demand; a clip that looped for ever
  would keep it drawing.
- **Asked, it takes a stroll:** it turns, walks to its stretch (0.7 m/s), stands idle for 3 s, walks back, stands
  idle for 2 s and rests again. A click on the cat asks, and so does the button "Chili: go for a walk" of the
  list of pets (`[data-testid=actor-roster]`), which a keyboard and a screen reader reach and which is shown
  while it has the focus. A stroll that is under way is not asked for again.
- **Where it is** comes from one pure function of the time since the stroll began (`actors/stroll.ts`), kept in
  `actors/store.ts`. The 3D layer, the map and the list all read that store.
- It is drawn in Orbit and in Walk, under the level rules of the live markers, and on the walk map as a paw.
- It does not block the walker, takes no part in the furniture editor, and is left out of exported pictures, the
  MCP App's viewer and Locate.

## The lazy layer

`apps/web/src/models/` is the chunk `model-layer`: three's `GLTFLoader`, the meshopt decoder,
`SkeletonUtils.clone` and the layer. A home without actors never asks for it.

- **One parse per model** (`models/load.ts`), shared by every instance. An instance (`models/instance.ts`) is a
  clone that shares the geometry and the material and has a skeleton and a mixer of its own.
- **Linked before shown:** once parsed, the atlas is uploaded (`renderer.initTexture`) and the frame's compile
  step runs. The layer says `ready` only after a frame was drawn with the model, so that a check which counts
  programs before and after something else never counts the cat's. Every pose is skinned, so all poses use one program.
- **A Lambert material:** the model's own PBR material is replaced by one Lambert material with its atlas. Fur
  has no highlight, and the Lambert program is a fraction of the standard one's to link, which counts where the
  shaders are compiled in software.
- **No shadow map:** the shadow maps are drawn once and kept. A soft disc under the actor stands in.
- **States:** `data-app-models` is `loading`, `ready` or `failed`, and the view does not settle while it is
  `loading`. The scene's own slot (`scene/ActorSlots.tsx`) says `loading` and holds the view from the start,
  before the chunk has arrived: held by the chunk itself, a view could settle first and move again when the
  cat appeared. A chunk that does not arrive counts as `failed`. `data-app-actors` is `moving` while an actor strolls and `still` otherwise
  ([published-states.md](published-states.md)).
- **When the model fails** the actor is not drawn in 3D, the map still shows it, and the viewer says nothing.

A state of an actor (`idle`, `walk`, `sit`, `lie`, later `run` and the jumps) is a pose and, for some, a clip: the
model's row says which (`models/clips.ts`). A looped clip with a stride is played at the speed of the ground, so
the paws do not slide. Two clips of one pose cross-fade in 0.2 s; two poses are swapped.

## The files

| File                                       | What                                                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| `apps/web/src/models/assets/<name>.glb`    | the optimised model: at most 400 kB, 5,000 triangles a pose, one 1024² WebP atlas |
| `apps/web/src/models/assets/manifest.json` | a row per model: bytes, checksums, poses, clips, states, collision, provenance    |
| `tools/models/recipes/<name>.json`         | how the model is made from its source                                             |

The source of a model is never committed: the manifest keeps its checksum.

## The pipeline

`pnpm models:build <name> <source.glb>` (through the heavy queue, about half a minute for Chili) reads the
recipe and writes the model and its manifest row. `pnpm models:preview <model.glb> <out.png> [clip]` draws the
poses, or eight frames of a clip, with a software rasteriser: the way to look at a model on a machine without a
browser.

1. Split the source into the parts that do not touch; the recipe names a part by a point inside it.
2. Per pose: turn it, scale it to its real size, put it on the floor over its pivot, facing `-z`.
3. Simplify to the recipe's triangles, unwrap all poses into one atlas, bake the colour from the source.
4. Rig: the recipe places the joints of a quadruped on the standing pose; the weights come from the distance to
   each joint's bone, a leg taking its own side with a blend across the middle. Still poses get one joint.
5. Clips: `walk` and `idle`, made from the recipe's numbers, written as ordinary glTF animations.
6. Quantize, meshopt, check the limits (`tools/models/lib/limits.mjs`).

A source that already has a skeleton and clips needs the rig step replaced by a renaming of its clips; that is
not built.

## Tests

- `tools/models/build.test.mjs`: each step by itself, and the whole pipeline on a made-up sheet of two boxes.
- `tools/models/assets.test.mjs`: every committed model against its row and the limits: bytes, checksum,
  extensions, the atlas, joints, triangles and size of each pose, feet on the floor, over its pivot.
- `apps/web/src/actors/`, `apps/web/src/models/`: the stroll as properties, the store, state to clip, instances
  that share, the layer's states, the list and the click, the paw on the map.
- The `perf` check sends the actor for a walk on a phone and a desktop: no program is linked and no request is
  made by it, exactly ([deployment.md](deployment.md#checks-on-staging)).

## On a phone

The Copy button of `?perf=1` adds a row per loaded model to its markdown: its size, and the time to fetch, to
parse and to link and upload it. The readout on screen does not show them: it has no room for a longer list on
a phone held sideways ([mobile.md](mobile.md)).
