# People: bodies, clips and goggles for Agent HQ

The design of Agent HQ's people (Ada first) as skinned GLB actors, as the owner chose it: Quaternius'
CC0 **Universal Base Characters** (UBC) for the bodies and **Universal Animation Library** (UAL) for the motion,
on one shared rig, with our own desk clips on that rig and VR goggles on every person. The numbers below are measured
from the free Standard tier zips (§1). Built: the pipeline step, Ada's recipe and her GLB
([models.md](../models.md#a-person)) with its page, and the agents drawn with it (§9). The capsule figure that stands in while she loads
is in [agent-hq.md](../agent-hq.md#agents), the GLB pipeline the cats use in [models.md](../models.md), and its
design in [glb-models.md](glb-models.md).

## In short

1. **The Standard tiers are enough for Ada.** UBC Standard has a male and a female base body on a 65-joint rig. UAL
   Standard has 43 clips on the **same rig, with the same 65 joint names**. The two rests differ by a few degrees a
   joint, so the clips are retargeted joint by joint from rest to rest, not copied (§1, §3).
2. **All three bundled licence texts say CC0 1.0**, with no condition. The credit is optional; the manifest gives it
   (§2).
3. **The house rig keeps 27 of the 65 joints**: the root, 20 body joints, and per hand one finger bone and the thumb
   (§3).
4. **UAL covers idle, walk, sitting down, sitting, standing up and talking while seated.** It has **no wave, typing,
   reading or lying down**. Those four, and a nod, are our own clips on the house rig (§4).
5. **A person is ≤ 5,000 triangles and one draw**: the body is simplified from about 9,900, the eye, lash and brow
   meshes are dropped, and the goggles and hair are merged into the one skinned mesh with one palette (§6).
6. **Every person wears VR goggles.** They cover the eyes and brows, as a real headset does, so the minimal face's
   eyes and brows are drawn on the lens, in the person's accent colour: two round lights and two short bars. That
   makes a person read as a robot at HQ distances (§7).
7. **The base bodies wear only underwear and have one hairstyle each.** The clothes are painted into the palette by
   body region, with no extra geometry. Variety for eight people beyond two bodies and two hairstyles needs our own
   work or UBC's paid Source tier: that is phase 3's question, not Ada's (§8, §10).

## 1. What the Standard tiers hold

Downloaded on 2027-01-01 from the itch.io pages (§2) and read from the glTF JSON and its accessors: no Blender, no
engine, nothing from the zips run.

| Zip                                         | Bytes      | sha256                                                             | Files                                                                                                                              |
| ------------------------------------------- | ---------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `Universal Base Characters[Standard].zip`   | 61,853,941 | `8b1e799844051f6606b4239600895f0cee493cb5dc724abb37a1297c90bd1287` | `Male.glb`, `Female.glb` (Godot/UE), the same as FBX (Unity), 2048² PNG textures (base colour, normal, roughness), a preview image |
| `Universal Animation Library[Standard].zip` | 15,904,933 | `cc73fc4e495b82958207316596317a3f40b9fa38065bde1027937452da537724` | `UAL1_Standard.glb` (in place), `UAL1_Standard_RM.glb` (root motion), the same as FBX, setup images                                |

**The bodies** (`Exports/Godot - UE/`, written by the Blender glTF exporter 4.3):

|                       | Male                                             | Female                          |
| --------------------- | ------------------------------------------------ | ------------------------------- |
| GLB                   | 11.6 MB (embedded 2048² PNGs)                    | 12.2 MB                         |
| Body                  | 9,860 triangles, 5,739 vertices                  | 9,968 triangles, 5,795 vertices |
| Eyes, lashes, brows   | 768 + 136 + 848                                  | 768 + 136 + 640                 |
| Hair                  | `Hair_SimpleParted`, 1,301                       | `Hair_Long` (a bob), 2,906      |
| Total                 | 12,913 triangles                                 | 14,418 triangles                |
| Height (body, T-pose) | 1.79 m                                           | 1.73 m                          |
| Materials             | 3 (body, hair, eyes), PBR                        | 3                               |
| Skin                  | 65 joints; 54 carry weight, at most 4 per vertex | the same                        |
| Shape keys            | none                                             | none                            |

The 11 joints without weight are `root` and the ten leaf joints (`*_04_leaf_*`, `ball_leaf_*`). The Standard tier
has no muscular or facial shape keys and none of the 20 hairstyles: those are in the Source tier, as
`License_Standard.txt` says. The bodies are athletic, in underwear, with a sculpted skin texture that we do not use.

**The clips** (`Unreal-Godot/UAL1_Standard.glb`, Blender exporter 4.5): 43 clips at 30 fps on a 13,744-triangle
preview mannequin (not used). Every clip animates all 65 joints with rotation, translation and scale tracks. The
`_RM` file has the same 43 names; it differs only in the `root` track of the moving clips.

| Group             | Clips (seconds)                                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standing          | `Idle_Loop` 2.5, `Idle_Talking_Loop` 2.93, `Interact` 2.0, `PickUp_Table` 0.83, `A_TPose` 2.5                                                                                                                             |
| Locomotion        | `Walk_Loop` 1.33, `Walk_Formal_Loop` 1.33, `Jog_Fwd_Loop` 0.93, `Sprint_Loop` 0.67, `Crouch_Idle_Loop`, `Crouch_Fwd_Loop`, `Push_Loop`, `Roll`, `Jump_Start`, `Jump_Loop`, `Jump_Land`, `Swim_Idle_Loop`, `Swim_Fwd_Loop` |
| Sitting           | `Sitting_Enter` 1.3, `Sitting_Idle_Loop` 1.67, `Sitting_Talking_Loop` 2.93, `Sitting_Exit` 1.03                                                                                                                           |
| Other everyday    | `Driving_Loop`, `Fixing_Kneeling` 5.2, `Dance_Loop`                                                                                                                                                                       |
| Combat and damage | `Punch_Jab`, `Punch_Cross`, `Sword_Idle`, `Sword_Attack`, six `Pistol_*`, four `Spell_Simple_*`, `Hit_Chest`, `Hit_Head`, `Death01`                                                                                       |

Measured on the clips we use (the pelvis in the root's space, which is Blender's Z-up turned to glTF's Y-up by the
root's −90° about X):

- **`Walk_Loop`:** the `_RM` root moves **1.30 m forward per 1.333 s cycle**, so the clip walks at 0.975 m/s with a
  1.3 m cycle (two steps). The in-place file's root stays at the origin.
- **`Sitting_Enter`:** the pelvis joint goes from 0.877 m to **0.542 m** high and **0.24 m back**. `Sitting_Idle_Loop`
  holds that pose (only the spine, head, arms and hands move), and `Sitting_Exit` returns to 0.877 m.

## 2. Licence

| Kit | Version                                                                | Bundled text                | What it says                                                                                                                                                                                                                                                                 |
| --- | ---------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UAL | **v3.0** (16 June 2026, root motion added; files dated 2026-06-17)     | `License.txt`, `README.txt` | "CC0 1.0 Universal (CC0 1.0) Public Domain Dedication", the CC0 deed's URL, "Models by @Quaternius", a Patreon link. No condition.                                                                                                                                           |
| UBC | no version number; files dated 2026-12-30, the page "updated" that day | `License_Standard.txt`      | The same CC0 1.0 dedication. It says the free Standard version holds only the base male and female models, "without any muscular or facial shapekeys, and without the hairstyles" (it does hold one hairstyle each), and that the Source version has the rest. No condition. |

- **Both are CC0 1.0** ([deed](https://creativecommons.org/publicdomain/zero/1.0/)): copying, changing and
  redistributing the files, in a public repo and in the app, need no permission and no attribution. The itch.io
  pages say "Asset license: Creative Commons Zero v1.0 Universal" and "No generative AI was used".
- **The credit is optional.** The manifest's provenance gives it anyway: "Quaternius, Universal Base Characters
  (Standard), CC0 1.0" and "Quaternius, Universal Animation Library v3.0 (Standard), CC0 1.0", each with its source
  URL and the zip's sha256 from §1.
- **The tiers** (itch.io, 2027-01-01): UAL Standard free (15 MB), Pro from $9.99 (41 MB, "all 120+ animations"),
  Source from $14.99 (46 MB, with the `.blend`). UBC has two: Standard free (58 MB) and Source from $19.99 (910 MB:
  the shape keys, 20 hairstyles, the rigged `.blend` files, engine projects). All CC0. The UBC page offers no
  "Superhero, Regular, Teen" bodies: its trailer shows that legacy version, which the page says is
  in the Source files.
- **Sources:** [UAL on itch.io](https://quaternius.itch.io/universal-animation-library),
  [UBC on itch.io](https://quaternius.itch.io/universal-base-characters),
  [UAL](https://quaternius.com/packs/universalanimationlibrary.html) and
  [UBC](https://quaternius.com/packs/universalbasecharacters.html) on quaternius.com,
  [FAQ](https://quaternius.com/faq.html).

Nothing from the zips is committed: not the GLBs, the FBX, the textures or the zips. A person's optimised GLB is
committed in phase 2 with this provenance, as the cats' are ([models.md](../models.md)).

## 3. The house rig

One skeleton for every person: UBC's and UAL's joint names, cut from 65 joints to 27.

| Kept (27)          | Joints                                                          |
| ------------------ | --------------------------------------------------------------- |
| Root               | `root` (no weight; it carries root motion if ever used)         |
| Trunk and head (6) | `pelvis`, `spine_01`, `spine_02`, `spine_03`, `neck_01`, `Head` |
| Arms (8)           | `clavicle_l/r`, `upperarm_l/r`, `lowerarm_l/r`, `hand_l/r`      |
| Hands (4)          | `index_01_l/r` as the one finger bone, `thumb_01_l/r`           |
| Legs (8)           | `thigh_l/r`, `calf_l/r`, `foot_l/r`, `ball_l/r`                 |

- **Dropped (38):** the ten leaf joints, and of each hand `index_02`–`03` and the `middle`, `ring` and `pinky`
  chains (merged into `index_01`), and `thumb_02`–`03` (merged into `thumb_01`). A dropped joint's weights go to the
  kept joint it merges into, and its tracks leave every clip. The fingers bend as one mitten, which is enough to
  rest on a keyboard or hold a book at HQ distances.
- **The joint limit:** `tools/models/lib/limits.mjs` allows 24 joints. Phase 2 adds a `person` limit of 32, as the
  cats have their own, rather than cutting the thumbs or a spine joint. Three.js skins from a bone texture, so a
  joint costs CPU and upload, not uniforms (8 vertex uniform vectors whatever the count).
- **The clips keep only what moves.** Scale tracks are dropped (UAL's are exactly 1), translation stays on `pelvis`
  only, and rotations are resampled and quantised as Chili's are.
- **Retargeted from rest to rest.** The kits' rests differ by a few degrees a joint (7° at the foot, more at the
  neck and clavicles), so a UAL rotation copied as it is would tilt UBC's feet. Each joint turns in the world from
  its own rest as UAL's joint turned from UAL's rest, and the pelvis moves by the ratio of the pelvis heights (0.949
  over 0.917 m).
- **Later sources** (MPFB's `game_engine` and `mixamo` rigs, CMU's `cmu_mb`) retarget onto this rig, so the viewer
  only ever sees one rig and one clip vocabulary.

## 4. Clips

The states stay those of `figureState` ([agent-hq.md](../agent-hq.md#live-agents)); only what draws them changes. A
clip per state; the viewer cuts from one to the next, and plays no `stand-up` (§9).

| State or loop                 | Clip in the GLB | Source                               | Played                                                                                              |
| ----------------------------- | --------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `walk`, `leave`               | `walk`          | UAL `Walk_Loop` (in place)           | by metres walked modulo its cycle (`strideMetres`: UAL's 1.3 m scaled to the body, 1.346 m for Ada) |
| arriving at a `sit` spot      | `sit-down`      | UAL `Sitting_Enter` 1.3 s            | once, after the turn to the spot's yaw                                                              |
| `sit`                         | `sit-idle`      | UAL `Sitting_Idle_Loop`              | its first frame held: nothing drawn at rest                                                         |
| leaving a `sit` spot          | `stand-up`      | UAL `Sitting_Exit` 1.03 s            | once, before the walk (UAL has it, so `sit-down` need not be played backwards)                      |
| `stand` (`wait`, `arrive`)    | `idle`          | UAL `Idle_Loop`                      | its first frame held                                                                                |
| `meet` (a Meeting room chair) | `meet`          | UAL `Sitting_Talking_Loop` 2.93 s    | a loop at 10 fps (`LOOP_FPS`); `nod` (ours) is the quieter choice                                   |
| `type` (`code` at a desk)     | `type`          | **ours**                             | a loop at 10 fps                                                                                    |
| `read` (Library)              | `read`          | **ours**                             | a loop at 10 fps                                                                                    |
| `lie` (the Lounge's daybed)   | `lie-down`      | **ours**                             | once, then its last frame held                                                                      |
| arriving at Reception         | `wave`          | **ours** (missing from UAL Standard) | once, optional                                                                                      |

**UAL Standard has no clip for four of them: `wave`, `type`, `read` and `lie-down`.** Its only lying pose is the end
of `Death01`. `type`, `read` and `lie-down` were always going to be ours; `wave` was expected from UAL. Whether
UAL's Pro or Source tier has a wave, typing or reading clip cannot be checked without buying it: the itch.io page
lists no clip names, the tier preview is an unlabelled grid, and the animation viewer is a Godot build. A wave is a
one-arm gesture of the kind our clips already need, so it is ours too. Buying a tier is not needed for phase 2.

**Our clips** (`tools/models/lib/desk-motion.mjs`) are posed from the retargeted UAL frames, with an analytic
two-bone reach for the hands, and stored as ordinary glTF tracks beside UAL's:

- `type`: from `Sitting_Idle_Loop`'s pose, the hands on the keys of a 0.75 m desk, tapping in turn, the head bent
  10°, 0.8 s. The row gives the hands' height at the clip's seat (`keyboardMetres`).
- `read`: seated, both hands holding a book at chest height, the head bent 18° and swaying 4°, 4 s.
- `nod`: seated, the head and neck nodding 12° twice, then still, 2.4 s.
- `lie-down`: standing at the daybed's foot, turning round, sitting on its edge and lying back, the legs straight
  and the arms along the body, the back on the 0.5 m daybed, 2 s.
- `wave`: from `Idle_Loop`'s first frame, the right arm raised and the hand waving twice, 1.6 s.

Later candidates already in UAL Standard: `Walk_Formal_Loop` (a second walk for variety), `Fixing_Kneeling` (the
attic's equipment), `PickUp_Table` and `Interact`.

## 5. Sitting and walking at the house's sizes

- **Seats.** All twenty HQ chairs (`furniture.chair`) have a 0.46 m seat, the armchairs 0.44 m, and the daybed
  (`furniture.bed`) is 0.5 m high. The seat a clip implies is measured (the lowest point of the hips in `sit-idle`,
  0.523 m for Ada) and declared as `seatMetres`; the viewer lifts the hips by the piece's seat minus `seatMetres`.
- **Desks.** All eight HQ desks (`furniture.desk`) are 0.75 m high. `type` puts the hands 3 cm over a 0.75 m desk
  when the person sits on a 0.46 m chair; another height moves the hands by the difference, with an analytic
  two-bone reach on the arms as the fallback.
- **Where the hips land.** `Sitting_Enter` moves the pelvis 0.24 m back from where the person stood. A `sit` spot
  faces the seat front (`packages/shared/src/catalog/spots.ts`), so the person stands 0.24 m in front of the point
  where the hips should end. Phase 2 places the actor there, and tests it.
- **Walking.** The nav walks at 1.2 m/s; Ada's clip at 1.01 m/s. Sampling by metres walked plays it about 1.19
  times as fast. UAL's walk does not plant a foot exactly: against a steady ground speed a planted foot strays up to
  about 4 cm, which the asset test bounds at 5 cm. Today's `STRIDE = 0.7` makes way for the clip's stride.

## 6. Budgets

| Budget    | Limit                                  | Plan                                                                                                                             |
| --------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Triangles | **≤ 5,000 a body** (`trianglesInPose`) | Ada: 4,809 (body 4,150 from 9,968, hair 450 from 2,906, goggles about 210); the eye, lash and brow meshes dropped                |
| Draws     | **1 per person**                       | one skinned mesh, one Lambert material, one palette: 8 people take 8 draws, inside the 10 `scene/budgets.test.ts` allows figures |
| Programs  | 0 new                                  | the cats' skinned Lambert program (`map`, skinned, no morph, no shadow), lit as the room around it                               |
| Joints    | ≤ 32 (a new `person` limit)            | 27 (§3)                                                                                                                          |
| Texture   | ≤ 1024² (`texturePixels`)              | one 32² lossless WebP palette; UBC's 2048² PNGs are never used                                                                   |
| Bytes     | ≤ 400 kB per GLB                       | Ada: 141 kB with eleven clips                                                                                                    |
| Frames    | a person at rest draws none            | walking at 30 fps; `type`, `read` and `meet` at 10 fps, only while the level is shown and the page visible                       |

## 7. Face and VR goggles

The owner's words: "Face should have an added VR goggle. This will make it apparent it is a robot."

- **The face.** Invented and minimal: the head's own shape (nose, chin, ears) in the skin colour, and the **eyes and
  brows** drawn on the goggles' lens. No mouth detail, no face texture, nothing from a photo. UBC's eye, lash and
  brow meshes and its eye texture are dropped; the eye mesh only says where the goggles go.
- **The goggles.** A simple headset over the eyes, built by the recipe from primitives, not taken from a kit:
  - a shell with rounded edges as wide as the head and hair at eye height plus 2 cm, 0.062 m high and 0.07 m
    deep, its back 1.8 cm into the face, and a dark lens on its front;
  - a strap band round the head at the goggles' height, about 0.02 m high, and a thin strap over the top of the head;
  - fitted to each body's `Head` joint and head width, **weighted wholly to `Head`**, and merged into the body's
    mesh, so it costs no draw and no joint.
- **The palette** (cells of the one atlas, lit by the same Lambert material as the body):

  | Part                                                                    | Colour                                                                                                               |
  | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | the shell (front box sides and top)                                     | light grey `#d9dde3`, today's figure's head colour                                                                   |
  | the lens (the front face)                                               | near-black `#1b232c`, darker than today's visor `#24303d`                                                            |
  | two round "eye" lights, two short brows and a line along its lower edge | the person's **accent colour**, fixed per roster slot (Ada's is `#7fb2e6`, today's figure blue `#5b7fa6` brightened) |
  | the straps                                                              | dark grey `#3a4048`                                                                                                  |

- **Why it reads as a robot.** A human face with a dark, featureless band where the eyes would be, and two small
  lights in the band instead, is the familiar sign of a machine or a person in a headset. The brows over the lights
  keep the face friendly and not blank. It follows today's figure, whose dark box visor is already the HQ's mark. At HQ
  distances the goggles are the largest dark shape on the head, so they read at a glance from Orbit as well as in
  Walk.
- **Checked by** the visual-diff view of phase 2 (the person page at a fixed clip and frame), where the goggles'
  size and the lights' contrast are judged.

## 8. Clothes and variety

- **Clothes are painted.** The bodies wear underwear only. Each triangle takes the colour of the joint that moves
  its corners most: `spine_*`, `clavicle_*` and the arms a long-sleeved top, `pelvis`, `thigh_*` and `calf_*`
  trousers, `foot_*` and `ball_*` shoes, and the neck, head and hands skin; top and trousers are cut by height,
  0.1 m above the pelvis (`waistAbovePelvis`). No geometry is added, so the triangle budget holds; the silhouette
  is a fitted outfit, in keeping with the house's flat, low-poly furniture.
- **The athletic shape softens.** The normal map that sculpts the muscles is dropped, and simplification to about
  4,200 triangles smooths what the mesh keeps.
- **What Standard gives for eight people:** two bodies, two hairstyles, and whatever the recipe varies: palette
  (skin tone, hair colour, clothes, the accent colour), height (a uniform scale of about 0.94 to 1.04), and which
  hairstyle a body wears (fitted to its head). That is eight distinct, invented, fixed people, as the owner chose, but
  with only two silhouettes of hair and body.
- **More variety** comes from UBC's Source tier (the muscular and facial shape keys and 20 hairstyles, $19.99) or
  from hair shapes made by the recipe. It is phase 3's choice, and buying is the owner's.

## 9. Phase 2: Ada

Built ([models.md](../models.md#a-person)):

- **The pipeline step "import a rigged source"**, `tools/models/lib/person.mjs`, for a source that has a skeleton
  and clips: the house rig (§3), the mesh, the goggles (§7), the palette (§7, §8), UAL's clips retargeted and ours
  (§4). It reads two files of the Standard zips from outside git, checked by their sha256, and never commits them.
- **The recipe** `tools/models/recipes/person.ada.json`: the female base body, UBC's bob, Ada's palette and accent.
- **`person.ada.glb`** with a manifest row `kind: "person"`, its clips and states, `strideMetres`, `seatMetres`,
  `keyboardMetres`, and provenance for both kits (§2).
- **The limits and tests:** a `person` entry in `limits.mjs` with 32 joints, and `tools/models/person.test.mjs`.
- **The person page** `/catalog/people/ada`, with the pet page's playground, `?animation=<clip>&frame=<t>`, the
  licence and sources, and the visual-diff view `person-ada` (Ada at `idle`'s first frame).

- **The viewer:** `apps/web/src/agents/` draws a model instance per track through the `models/` loader with the
  clip map of §4, the capsule figure while the GLB loads or when it fails
  ([agent-hq.md](../agent-hq.md#live-agents)). A clip follows the last without the cross-fade of §4, and
  `stand-up` is not played: the walk starts at once.

- **The light:** the actor material, the cats' too, takes the surfaces' diffuse light of the room it stands in:
  with `baked` (the Interior preset) the room's night ambient, its lamp bake and the sky through its windows
  ([models.md](../models.md#the-lazy-layer)).

## 10. What is open

- **Nothing blocks phase 2.** The Standard tiers have the bodies, the rig and the base motion; the missing clips are
  ours.
- **For the owner, before phase 3:** whether to buy UBC Source ($19.99) for more hairstyles and body shapes, or to
  keep the two Standard bodies and vary them by the recipe (§8). UAL Pro ($9.99) is not needed for the states above.
- **Later:** more motion from UAL 2 (CC0) or CMU mocap (its terms re-checked first), retargeted onto the house rig;
  attic agents on the stair.
