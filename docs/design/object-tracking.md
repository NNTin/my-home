# People, cats and furniture in the 3D home: architecture

The home should know what is in it while the owner walks through with the phone: where the cats and the people
are, and whether the furniture of the model stands where the model says. This document proposes how, answers the
ten open questions of the epic, and cuts the work into phases. Phase 0 has been measured on the S23
(2026-12-15); where that changed the plan, the text gives the measured numbers and the decision.

Two kinds of object are kept apart throughout:

- **Dynamic:** people and cats. They move; what matters is where they are now.
- **Static:** furniture, doors and windows. They are already in the model, with stable ids; what matters is whether
  the model is right.

## In short

1. **Everything live runs in the Locate session on the phone.** That session already has, for each AR frame, the
   camera picture, the phone's pose, the depth and the alignment to the home. No frame leaves the phone; a tracked cat's crop does (Privacy, below).
2. **A detector, not a segmenter, runs on the frames.** MediaPipe's object detector (EfficientDet-Lite0) comes with
   the package the page already ships for the hands. It knows people, cats and a dozen kinds of furniture. It is
   the one model the phone holds: its 8-bit file, on the CPU, in a worker of the page.
3. **Tracking happens in the home's coordinates, on the floor plan**, not in the picture. The AR pose removes the
   phone's own movement, so a small tracker of our own is enough.
4. **A mask is made only when it is needed**: for a cat's appearance, and to check the evaluation. It is not made
   on the phone: a model service on the owner's cluster makes it from a crop of the cat, and it may arrive late.
   Offline, on the agents' machine, the reference is EdgeTAM.
5. **Cats get identities the owner enrols; people get none.** A person is an anonymous marker for as long as the
   phone sees them.
6. **The furniture is checked against the model by geometry first:** the model says what should be seen from
   here, and the depth says whether something of that size is there. The detector's class is a second opinion.
7. **The first milestone:** the cat appears as a live `pet` marker in the viewer while the phone sees it.

## What exists

| Piece                        | What it gives                                                                                                       | Where                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Locate                       | per AR frame: the phone's pose, the alignment to the home (`PlanTransform`), the floor height, the depth (160 × 90) | `apps/web/src/android-measure/locate/`, [android.md](../android.md)  |
| The camera picture in Locate | the frame's camera image as a texture, read back at 240 px on its short side in 7.5 ms (median, S23)                | `hands/readback.ts`, used for the hands and the recording            |
| Hands in Locate              | MediaPipe's hand landmarker in the page (`@mediapipe/tasks-vision`, GPU), every second frame, 18 to 20 ms           | `hands/landmarker.ts`, `locate/xr-cube.ts`                           |
| The home around the phone    | the start level's floors, walls, openings and every placed piece as a box, in home coordinates                      | `locate/home-scene.ts` (`homeSolids`)                                |
| The live feed                | entities with a category, a pose and a quality; leases, `hide`, expiry; markers in the viewer and on the minimap    | [live.md](../live.md), `live-feed/publish.ts`, `live/live-layer.tsx` |
| The recording and the replay | pose, depth, video at 10 frames a second and the session's events in one file; `pnpm locate:replay` runs it again   | [locate-recording.md](locate-recording.md)                           |
| Native detection             | ML Kit's detector, labeler and the 631-class classifier, in the app's own camera                                    | [android.md](../android.md) § Objects, § Names                       |
| The catalogue and the seed   | every piece of furniture as a placement with a stable id, a type, a pose and a size                                 | [furniture.md](../furniture.md), `data/homes/`                       |
| The labels' categories       | which label is furniture, an animal, a person or other, and which catalogue type a furniture label names            | `apps/web/src/vision/labels.ts`, `classifier.ts`                     |

The live feed's contract already reserves the category `pet` and the source `camera-track` for this work.

## The pipeline

```mermaid
flowchart TD
  frame["AR frame in Locate: camera picture, pose, depth, alignment"]
  frame --> detect["Detector, about 5 times a second: boxes of people, cats, furniture"]
  detect --> place["Position: box, depth and pose give a point in home coordinates"]
  place --> track["Tracker on the floor plan: tracks of people and cats"]
  track --> registry["Registry in the page's memory"]
  registry --> feed["Live feed: pet and person markers"]
  detect -. "a cat's crop, on demand" .-> mask["Model service: mask, then an appearance vector"]
  mask --> registry
  frame --> expect["What the model says is visible from here"]
  expect --> match["Association: depth and class against each placement"]
  detect --> match
  match --> report["Observations per placement, and candidates for the owner"]
```

The upper path is pipeline B (dynamic), the lower one pipeline A (static). They share the frame, the detector and
the position step.

## The ten questions

### 1. The segmentation model

**Decided after the measurement on the S23: no segmentation model on the phone, and none on every frame.** The
phone detects with EfficientDet-Lite0. A mask is made on demand, for a cat only, by a model service on the
owner's cluster, from a crop the phone sends; EdgeTAM is that service's first candidate and the offline
reference. The proposal's plan of a mask in the page (MediaPipe's interactive segmenter, MagicTouch) is dropped:
see "Measured on the S23" below.

Why no mask on every frame: the three things a mask is for can be had more cheaply.

- **The position.** The depth picture is 160 × 90. A cat at 3 m covers a few hundred depth pixels. The points of
  the box that belong to the animal are the nearest consistent group of depths in it; the rest is floor and wall
  behind. That is a segmentation in depth, and it is free.
- **The appearance** of a cat needs a clean crop only when a track opens or comes back: about once a second at
  most, not thirty times.
- **The overlap with a piece of furniture** is judged per placement against its projected box, where a box against
  a box is exact enough for depth this coarse.

The candidates:

| Model                          | Kind                                                                  | Licence                    | Size                                                | Runs                                                                       | Speed, as published                                                                                      | Verdict                                                                                |
| ------------------------------ | --------------------------------------------------------------------- | -------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| EfficientDet-Lite0 (MediaPipe) | detector, 80 COCO classes, boxes                                      | Apache-2.0                 | 13.8 MB (float32), 7.3 MB (float16), 4.6 MB (8-bit) | in the page with the package the hands use; native too                     | Pixel 6: 61 ms on CPU, 28 ms on GPU (float32); 29 ms on CPU (int8)                                       | **the detector**: the 8-bit file on the CPU (question 8)                               |
| MagicTouch (MediaPipe)         | a mask from a point or a scribble                                     | Apache-2.0 (the framework) | 6.2 MB                                              | the same package, in the page                                              | the guide gave 130 ms on CPU and 67 ms on GPU on a Pixel 6; it now gives 208 ms and 581 ms on a Pixel 10 | no: the phone does not hold it beside Locate (below)                                   |
| DeepLab-v3 (MediaPipe)         | classes per pixel (21, cat and person among them), no instances       | Apache-2.0                 | 2.8 MB                                              | the same package                                                           | Pixel 6: 124 ms on CPU, 103 ms on GPU                                                                    | no: 257 × 257, no instances, and as slow as a box-prompted mask                        |
| EdgeTAM                        | SAM 2 for phones: mask from a prompt, and propagation through a video | Apache-2.0                 | 19.5 MB encoder, 21 MB decoder (ONNX)               | ONNX Runtime on a server; in a browser only with a second runtime (WebGPU) | its authors: 16 frames a second on an iPhone 15 Pro Max, where the smallest SAM 2 does about 1           | **the model service's first candidate, and the offline reference**                     |
| SAM 2.1 tiny                   | the same, larger                                                      | Apache-2.0                 | 134 MB encoder, 21 MB decoder (ONNX)                | a server                                                                   | the smallest SAM 2: about 1 frame a second on that iPhone (EdgeTAM's authors)                            | baseline for EdgeTAM only                                                              |
| YOLO11n-seg (Ultralytics)      | detector with instance masks, one pass                                | **AGPL-3.0**               | 2.9 M parameters                                    | anywhere                                                                   | 66 ms on a server CPU at 640 px (its makers); mask mAP 32.0, box mAP 38.9 on COCO                        | no: the licence would bind the whole app, or cost an enterprise licence                |
| RF-DETR-Seg nano (Roboflow)    | detector with instance masks                                          | Apache-2.0                 | not looked up                                       | ONNX; a second runtime in the page                                         | not looked up                                                                                            | the permissive stand-in for YOLO-seg, if masks on every frame are ever needed          |
| SAM 3                          | open-vocabulary masks and tracks                                      | its own licence            | far larger                                          | a GPU server                                                               | not looked up                                                                                            | no: too large for the phone and for the agents' machine, and not under an open licence |
| ML Kit subject segmentation    | masks of the subjects of a still                                      | ML Kit's terms             | downloaded by Play services                         | native only, in the app's own camera                                       | not looked up                                                                                            | no for the live path (question 7); possible later for stills                           |

What EfficientDet-Lite0 knows of a home: person, cat, dog; chair, couch, bed, dining table, potted plant, tv,
laptop, microwave, oven, toaster, sink, refrigerator, toilet, book, clock, vase. It does **not** know a door, a
window, a cabinet, a shelf, a wardrobe or a lamp. Question 5 says what that means for the furniture.

**Measured on the agents' machine** (4 cores, no graphics card; median / 95th percentile; how, in § Measurements):

| Model               | Step                       | Time           | Peak memory of the process |
| ------------------- | -------------------------- | -------------- | -------------------------- |
| EdgeTAM             | image encoder, 1024 × 1024 | 956 / 1083 ms  | 708 MB                     |
|                     | mask from one box          | 116 / 220 ms   |                            |
| EdgeTAM, 8-bit      | image encoder              | 962 / 1130 ms  | 710 MB                     |
|                     | mask from one box          | 75 / 143 ms    |                            |
| SAM 2.1 tiny        | image encoder, 1024 × 1024 | 4451 / 5334 ms | 1893 MB                    |
|                     | mask from one box          | 83 / 182 ms    |                            |
| SAM 2.1 tiny, 8-bit | image encoder              | 3478 / 4312 ms | 1732 MB                    |
|                     | mask from one box          | 70 / 168 ms    |                            |
| MagicTouch          | the whole model, 512 × 512 | 294 / 383 ms   | 326 MB                     |
| EfficientDet-Lite0  | the whole model, 320 × 320 | 142 / 170 ms   | 309 MB                     |
| DeepLab-v3          | the whole model, 257 × 257 | 87 / 130 ms    | 140 MB                     |

The first four rows ran natively on two threads, the last three in WebAssembly on one: the two groups are not to
be compared with each other.

- **EdgeTAM is the SAM 2 family's choice:** its encoder is 4.7 times as fast as SAM 2.1 tiny's and the process
  needs 0.7 GB instead of 1.9 GB. EdgeTAM's 8-bit files gain nothing on its encoder.
- **MagicTouch takes 2.1 detector runs on this machine**, the same ratio as the guide's earlier figures for a
  Pixel 6's CPU (130 ms to 61 ms). The guide's current figures (a Pixel 10: 208 ms on CPU, 581 ms on GPU) do not
  fit that. It was never timed on the S23 (below).
- **A second of processor time per picture rules the SAM 2 family out for anything live** (question 8). It is
  also what the model service has to bring down, or accept: a mask about once a second, late.

**Measured on the S23** (the owner's two runs of 2026-12-15, inside a Locate session with the hands on):

- **Five models at once cost the session.** The first run loaded the detector twice (in a worker and on the main
  thread, both on the GPU), MagicTouch, the embedder and EdgeTAM (WebGPU) when the session started: 92 MB of
  files. The session ran at 51.1 ms a frame in the median before any detector ran, with 52 % of frames over
  50 ms. The same session runs at 32 to 34 ms without them.
- **No mask was timed.** MagicTouch and the embedder did not load in that run: in a module worker MediaPipe's
  loader serves one task only. EdgeTAM got 2 s before the session ended. The S23's time for a mask is still not
  known.
- **One detector alone costs nothing that shows** (question 8): 32.8 ms a frame against 32.4 ms without a model,
  and 1 % of frames over 50 ms in both.

The owner decided on these numbers: the phone holds one model, the detector. Masks and appearance come from the
cluster, for cats only, and may arrive late; a marker never waits for them.

### 2. Segmentation and tracking: together or separate

**Separate: a detector and a tracker.** The alternative is video segmentation, where a model such as SAM 2 or
EdgeTAM is prompted once and follows the object from frame to frame with a memory of its own.

- Together would give masks and identity in one step, and it holds an object through partial occlusion well. But it
  has to run on **every** frame to keep its memory, at the cost of a full image encoder each time: the measured
  encoder alone takes a second on two threads of the agents' machine, and on a phone it needs the
  neural processor that a web page cannot reach. It also has no notion of class: something else must still say
  "this is a cat" and start it.
- Separate lets each stage run at its own rate: the detector about 5 times a second, the tracker on every frame
  (it is arithmetic), a mask about once a second at most.
- The hard part of tracking from a hand-held phone is the phone's own movement. Locate has already solved it: the
  pose of every frame is known. No model has to learn it again from pixels.

Video propagation could still label whole clips **offline** from a few boxes. The first evaluation does not need
it: its reference masks are made frame by frame from labelled boxes (§ Evaluation). The ready-made EdgeTAM files
hold the single-picture path only, so propagation was not measured here.

### 3. The tracker

**Track in home coordinates, on the floor plan, with a tracker of our own.** Each detection becomes a point in the
home (question 6) before it meets the tracker.

- **A track** is a position and a velocity on the floor (a constant-velocity filter), a class, and a count of
  frames seen and missed.
- **Association** is by distance on the floor: a detection belongs to the nearest track of its class within a gate
  (0.6 m plus what the track can have moved since), one to one. Two cats a metre apart are two separate points
  whatever the phone does.
- **From ByteTrack** comes one idea: detections with a low score (0.25 to 0.5) may continue a track that exists,
  but never open one. That holds a half-hidden cat without inventing cats.
- **Not from BoT-SORT:** its camera-motion compensation estimates the camera's movement from the picture. Here
  that movement is known, and more exactly.
- **Why not in the picture:** between two detections, 200 ms apart, a phone turning at 60° a second moves every
  box by a fifth of the picture. Trackers that match boxes by overlap lose the track there; on the floor plan the cat has moved a
  few centimetres.

ByteTrack and BoT-SORT are MIT-licensed, but they are Python, and the implementation most people use is part of
Ultralytics (AGPL-3.0). The tracker described here is a few hundred lines of TypeScript with unit tests, and it
runs unchanged in the replay.

**States of a track:** `tentative` (seen in fewer than 3 detections: not published) → `visible` (when not
detected for 0.7 s, the last position is held with the quality `limited`) → `lost` after 2.5 s without a
detection (the phone hides it; the feed keeps a pet at its last known place, below) → closed after 10 minutes. The first build does not ask why a track is not
detected: whether something nearer hides it or it left the picture, it is held and then lost the same way.

### 4. Persistent identity

Three different ids, kept apart:

| Id            | What                                                      | Lives                                            | Who sees it |
| ------------- | --------------------------------------------------------- | ------------------------------------------------ | ----------- |
| the track id  | a number, one per track                                   | the page's memory, for the session               | nobody      |
| the entity id | the live feed's opaque id of a marker                     | issued by the api with the lease, for the lease  | viewers     |
| the identity  | "this is Chili": the id of one of the home model's actors | the live feed, with the pose of a recognised cat | viewers     |

- **A track keeps its entity id** through occlusion and loss: the marker is hidden and comes back under the same
  id (`hide`, built for the phone's own position).
- **A new track is first compared with the lost ones:** if a lost track of the same class ended close to where the
  new one starts, and the time between fits the distance (a cat does not cross the flat in a second), it is the
  same track. This needs no picture at all, and it settles most re-entries: through a doorway, from behind the
  sofa.
- **Cats, by appearance.** The owner enrols a cat once: a few seconds of the cat in view, and which of the home's
  cats it is. The home model already names them (its `actors`, Chili first), so the owner types no label and every
  source uses the same id. The page
  keeps, per cat, up to 20 appearance vectors of masked crops (question 1), **not pictures**. A track of a cat is
  compared with the enrolled cats when it opens and about once a second: the nearest cat wins only if it is clearly
  nearer than the second (a margin), over several crops. Otherwise the track stays "a cat": the rule is to
  **abstain rather than swap**.
- **The vector** comes from the model service, with the mask (question 8); the matching is done on the phone.
  Which embedder the service runs is not chosen: the evaluation compares MediaPipe's image embedder
  (MobileNet-V3), DINOv2-small (Apache-2.0) and MegaDescriptor (made for telling individual animals apart, but
  licensed CC BY-NC 4.0), offline. If none tells this home's cats apart, identity rests on continuity alone, and
  the proposal says so rather than guessing.
- **First numbers, DINOv2-small as the service runs it** (2026-12-16, on the agents' machine): 78 crops of the three
  recordings of 2026-12-15, assumed to show one cat, and 12 cuts of two cats in one public photo. Learned from one
  recording, the cat is 0.46 to 0.59 alike (medians over five looks) in another, the public cats 0.32 to 0.37. With a
  likeness of 0.5 the cat gets its name in 36 % and 71 % of the windows of the two long recordings, a public cat never.
  But the two public cats, side by side in one photo, are 0.63 alike: **the surroundings weigh as much as the cat**.
  So a likeness alone never decides between two cats of one room; the margin does, and for that the phone must
  know both. Hence "This is another cat": looks to compare with, for a cat the home model does not have. The numbers
  are provisional: the boxes are from before the detector got its picture in true proportion, and the home's second
  cat is in none of them.
- **One cat, one marker, across sources.** A recognised cat's pose carries its actor's id, and the feed keeps one
  marker per cat whichever source saw it last ([live.md](../live.md#a-known-cat)). A second camera source needs
  only its own way to recognise the cat. A cat that is not recognised stays "a cat", and never moves a known one's
  last known place.
- **People get no identity.** A person is a track and a marker while seen, and nothing after. No vector of a
  person is computed. The phone's holder is already on the feed as their own entity (`android-tracking`) and is
  never detected: the camera does not see them.
- **Across sessions** the phone keeps the enrolled cats' vectors, and the feed keeps a pet's last known
  place in the api's memory until that pet is seen again. A person's entity id never outlives its lease, so a viewer
  cannot follow a person from one day to the next.

### 5. Static association

The model already says what stands where. The question for a frame is therefore not "what is this?" but "is what
the model says here really here?".

1. **What should be visible.** From the pose, the level's walls and the placed pieces (`homeSolids`), work out for
   every placement which part of its box the camera sees, and how far away: project the box's corners with the
   frame's own projection, and cast rays to its faces against the walls and the other boxes. A placement counts
   as **expected** in a frame when at least 30 % of its box is in the picture and not hidden, and it is 0.5 to 5 m
   away.
2. **What the depth says.** Over the visible part of an expected placement, compare the measured depth with the
   box's own distance:
   - **there:** most of the depth lies on the box, within 0.3 m;
   - **gone:** most of the depth lies well behind it (more than 0.5 m), on the wall or the floor the model has
     there;
   - **unclear:** anything else, and whenever depth is missing.
3. **What the detector says.** A detection whose class the tables map to the placement's catalogue type, and whose
   point in the home (question 6) lies in the placement's box grown by 0.3 m, **confirms** it. A detection of a
   furniture class whose point lies in no placement's grown box is an **unmatched detection**.
4. **Over a session**, each placement collects frames from different directions: counts of there, gone, unclear and
   confirmed.

What goes to the owner as a candidate, never as a change:

| Candidate                     | When                                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| a piece is not where it is    | expected in 20 frames or more, from directions at least 60° apart, and gone in over 80 % of them           |
| something is not in the model | the same unmatched detection, or the same block of depth standing in free space, within 0.4 m in 20 frames |
| a piece has moved             | both of the above, with the same class or size, less than 1.5 m apart                                      |

Limits, stated before anyone relies on it:

- **Depth is coarse.** One frame puts a flat wall 6 to 17 cm thick, and two walks disagree by 13 to 30 cm on the
  same wall ([ar-layout-proposal.md](ar-layout-proposal.md)). So this finds a piece that is missing, new, or half
  a metre off. It does not measure a piece's place to the centimetre, and it proposes no numbers.
- **Doors and windows** are not classes of the detector. A door's state comes from depth alone: where the model
  has a door, depth that goes through the opening means open, depth on the wall's plane means closed. Locate's map
  already cuts every wall at its doors, so the place to look is known. Windows are not checked.
- **Classes the detector lacks** (cabinet, shelf, wardrobe, lamp) are checked by depth only. The native classifier
  knows 631 classes, but it cannot run during AR (question 7).
- **Small and flat things** (a rug, a picture, anything under 0.4 m) are not checked: they vanish in the depth.

This feeds the audit of photos against the model with a list of places to look at. The layout proposals from AR
walks stay parked: this is presence, not geometry.

### 6. From the camera to the home

For a detection in a frame, with that frame's pose, depth and alignment:

1. **The points of the object.** Take the depth pixels inside the box (through the frame's
   `normDepthBufferFromNormView`), drop the invalid ones, and keep the nearest consistent group: sort by depth,
   take the lower quartile as the object's front, and keep what lies within 0.5 m behind it.
2. **Into the room.** Each kept pixel is a ray from the camera (the frame's projection and pose, as `viewRay`
   does for the hands) with a length: a point in the session's space.
3. **Into the home.** The alignment (`PlanTransform`) and the floor height turn it into home coordinates, exactly
   as the phone's own position is turned (`toHome`).
4. **The floor-contact point** is the centre of those points on the floor plan, at the floor's height. The live
   feed's pose means exactly that.

**The check without depth.** The ray through the bottom centre of the box meets the floor plane at a point (the
cube of Locate is moved the same way). For anything standing on the floor that point and the depth's point agree
within the depth's noise. Used three ways:

- **Depth missing or too sparse** (fewer than 12 valid pixels, or the object nearer than 0.5 m or farther than
  5 m): the floor point is used alone, with the quality `limited`.
- **They disagree by more than 0.6 m:** the object is not on the floor (a cat on the sofa) or the box is cut by
  the picture's edge. The depth's point wins; the marker stands on the floor below it.
- **Neither is usable** (no depth, and the box's bottom is above the horizon or cut off): the track is not
  updated by this detection; it coasts on its filter.

**Timing.** The picture, the pose and the depth are read in the same AR frame and kept together. The detector's
answer comes one to three frames later; it is applied with the pose it was read with, not with the current one.

**How exact.** The phone's own position is the floor of this: Locate's corrections were up to 0.6 m in the
recorded sessions, and the depth adds its 10 to 20 cm. A marker within half a metre of the cat is the realistic
aim, enough to say which room and which corner. The evaluation measures it.

### 7. Reusing the AR depth and pose, and who owns the camera

**Yes: all of it, inside the Locate session.** While a WebXR session runs it owns the camera. The app's own
camera, and with it ML Kit, cannot run beside it. Two routes were open:

- **Native:** the app's camera with ML Kit, plus ARCore in the app for pose and depth. That is a second AR stack
  beside the page's, a second alignment to the home, and the 631-class classifier as the prize.
- **The page:** the WebXR session hands the page its camera picture (`camera-access`), as it already does for the
  hands. Pose, depth and alignment are in the same frame.

The page wins: nothing new has to be aligned, and the detector's package is already shipped. The price is the
smaller vocabulary (80 classes instead of 631) and no access to the phone's neural processor.

So pipeline B exists **only during AR**. Outside AR the app's native detection stays what it is: outlines in the
camera and suggestions from a photo, with no position.

### 8. Where inference runs

**Live detection: on the phone, in a worker of the page, on the CPU. Masks and appearance: a model service on
the owner's cluster, for cats only. Offline evaluation: the agents' machine.**

**Where the detector runs was measured on the S23** (the owner's run of 2026-12-15): one detector at a time,
loaded after the home was drawn, a picture every sixth AR frame at 320 px on its short side, the hands on. Each
detector ran for 25 s; times are median / 95th percentile.

| Where the detector ran                    | AR frame time  | Frames over 50 ms | Its own time     | From the picture to the answer | Answers | Pictures not sent (busy) |
| ----------------------------------------- | -------------- | ----------------- | ---------------- | ------------------------------ | ------- | ------------------------ |
| no object model (20 s)                    | 32.4 / 43.8 ms | 1 %               |                  |                                |         |                          |
| **a worker, CPU, the 8-bit file**         | 32.8 / 42.5 ms | 1 %               | 164.4 / 189.4 ms | 181.5 / 196.3 ms               | 119     | 5                        |
| a worker, CPU, the float16 file           | 34.1 / 59.6 ms | 11 %              | 232.3 / 289.7 ms | 242.1 / 315.4 ms               | 68      | 48                       |
| a worker, GPU, the float16 file           | 36.6 / 81.8 ms | 24 %              | 73.2 / 99.8 ms   | 86.9 / 113.1 ms                | 97      | 3                        |
| the app (ML Kit), on a JPEG from the page | 35.7 / 58.2 ms | 12 %              | 5.8 / 12.3 ms    | 67.9 / 89.9 ms                 | 112     | 3                        |
| no object model, again (15 s)             | 36.0 / 49.6 ms | 4 %               |                  |                                |         |                          |

- **The CPU with the 8-bit file leaves the session as it is:** the frame time and the 1 % of slow frames of the
  session without a model. It answers 0.18 s after the picture, 4.8 times a second; a picture every sixth frame
  is 5 a second at most.
- **The GPU has the fastest detector of the page and the worst session:** 24 % of frames over 50 ms. The home's
  drawing and the hands use the same graphics processor.
- **The float16 file on the CPU is too slow for the rate:** 48 of 116 pictures were not sent, because it was
  still busy with the one before.
- **The app's detector is the fastest (5.8 ms), but the way to it is not free:** a JPEG made in a worker (16.6 /
  30.0 ms), the channel, the app's decoding (3.3 / 5.6 ms), and 12 % of frames over 50 ms. Its objects also came
  back without a name the categories know: 2.9 objects a picture, every one "other".
- **Loading** took 0.6 to 1.9 s per model and did not show in the frame time (31.7 to 35.6 ms while loading).
- **Heat:** the thermal status was `moderate` from the first phase to the last. The closing phase without a model
  ran at 36.0 ms where the opening one ran at 32.4 ms: that is what two minutes of the run cost by themselves.
- **Not measured in that run:** how well any of them detects. Question 9 has what came after: the picture's
  proportion counts for more than the choice among these four.

**So: one model, the 8-bit detector on the CPU in a worker of the page, loaded only after the home is drawn.** A
picture every sixth AR frame, one in flight, never a frame the hands analyse. No detection on the GPU and none
in the app. No adaptive rate yet (question 9).

**Masks and appearance: the three places.**

|                      | On the phone (the page)                                      | Everything on the owner's server                                                                         | Hybrid: the detector on the phone, mask and appearance on the cluster                         |
| -------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Latency              | the model's own time; never measured for a mask (question 1) | upload, the queue and 1.1 s per picture on two threads (measured: EdgeTAM)                               | the live part as on the phone; the mask late by a second or more                              |
| The session          | five models: 51 ms a frame; one detector: as with none       | the radio instead                                                                                        | as with one detector, and a small request about once a second                                 |
| Bandwidth            | none: a pose is a few dozen bytes                            | pictures: about 30 kB each, 150 kB a second at 5 pictures                                                | crops, about 5 kB each, about once a second for a tracked cat                                 |
| Privacy              | no picture leaves the phone                                  | pictures of the home and its people cross the network and rest in a server's memory                      | a cat's crop crosses to the owner's own cluster and is not stored; a person's crop never does |
| The machine's budget | none                                                         | a model server is a standing heavy job on a machine that runs staging and the agents' work one at a time | a small standing job, off by default; what it costs is still to be measured                   |

**The hybrid is chosen** (the owner's decision of 2026-12-15). Everything on the server still fails on the
machine's budget, the bandwidth and the privacy of people. The proposal had kept the hybrid for later, "if the
phone's embedder cannot tell the cats apart"; the S23 showed sooner that the phone cannot hold the mask models
beside Locate at all.

- **The service is internal to the cluster:** reached only through the api, with no egress, off by default.
- **Only crops of cats** are sent, one in flight, about once a second. The page sends no crop of a person, and
  the api refuses one it can recognise as such.
- **Nothing is stored:** no crop, mask or vector, and no log of one. The enrolled cats' vectors stay on the
  phone, and the phone does the matching (question 4).
- **A marker never waits for it.** With the service off or slow, a cat stays "a cat".
- **The models, measured** on 2026-12-16 on the agents' machine (through the shared queue, two threads, 22 crops
  cut from the owner's two recordings; median / 95th percentile):

  | For the mask              | Time                                   | Peak memory | The mask                                               |
  | ------------------------- | -------------------------------------- | ----------- | ------------------------------------------------------ |
  | **EdgeTAM**               | 845 / 1123 ms, and 156 / 183 ms a mask | 0.7 GB      | outlines the cat with the detector's box as its prompt |
  | SlimSAM-77                | 3785 / 4357 ms, and 165 / 202 ms       | 3.8 GB      | not looked at: too slow and too large                  |
  | SlimSAM-77, 8-bit encoder | 3679 / 4470 ms, and 167 / 207 ms       | 3.8 GB      | the same                                               |
  | U²-Net-p (salient object) | 576 / 815 ms                           | 0.7 GB      | takes no box; 11 % of the crop in the median           |

  | For the vector          | Time         | Peak memory | Likeness of two cat crops / of a cat crop and another picture |
  | ----------------------- | ------------ | ----------- | ------------------------------------------------------------- |
  | DINOv2-small            | 227 / 397 ms | 0.3 GB      | 0.38 / 0.01                                                   |
  | **DINOv2-small, 8-bit** | 179 / 249 ms | 0.2 GB      | 0.39 / 0.01                                                   |
  | MobileNetV3-small       | 4 / 5 ms     | 0.2 GB      | 0.88 / 0.78                                                   |

  A small crop costs EdgeTAM as much as a whole picture: its input is always 1024 × 1024. The detector's box
  together with its middle is the prompt: with the middle alone the mask is often one patch of fur, with the box
  alone it takes a petting hand along more often. MegaDescriptor, made for telling animals apart, is out: its
  licence is not commercial, and the only ready file is from an unknown source. **This is no accuracy:** nothing
  was labelled, and some crops did not show the cat. Whether the vector tells two cats apart is still open and
  needs the owner's clips; the vector names its model, so another embedder can take its place.

- **The service** is built as [masks.md](../masks.md) describes. **Open until measured:** the round trip from the
  phone.

Offline is as before: evaluating recordings is a batch job through the shared queue, like the replay today.

### 9. Real-time budgets on the S23

Measured in the owner's runs, with the home drawn as Walk draws it, the hands and Locate: an AR frame takes 32
to 34 ms (30 frames a second); reading the camera picture back at 320 px 9.0 ms (16.1 ms at the 95th
percentile); the hand model 20.7 ms (33.3 ms) on the GPU, on every second frame.

**Where the detector runs in the page: in a worker, on the CPU** (question 8). The hand model runs on the page's
main thread, inside the AR frame, and its time comes out of that frame. So:

- The main thread only **reads the picture back** (it has to: the picture belongs to the AR frame) and posts the
  pixels to the worker without a copy.
- **The worker** runs the detector and answers. The position step applies the answer with the pose and the depth
  of the frame the picture came from (question 6).
- **Not on the main thread.** The detector was timed there once, in the overloaded first run: 66 ms on the GPU,
  inside the frame. On the CPU its 164 ms would cost five frames.

| Stage                            | Input                      | How often                                     | Time                                                  | Where             | Basis                                                                      |
| -------------------------------- | -------------------------- | --------------------------------------------- | ----------------------------------------------------- | ----------------- | -------------------------------------------------------------------------- |
| Read the picture back            | 320 px on the short side   | every sixth frame: 5 times a second           | 9.0 ms of that frame (16.1 ms at the 95th percentile) | main thread       | measured                                                                   |
| Hands                            | their own readback, 240 px | every second frame, as today                  | 20.7 ms of that frame (33.3 ms)                       | main thread       | measured                                                                   |
| Detector                         | the picture, 320 px        | 4.8 answers a second                          | 164 ms (189 ms); the answer 182 ms after the picture  | worker, CPU       | measured                                                                   |
| Position and tracker             | boxes, depth, pose         | with each answer; the filter every frame      | under 1 ms                                            | main thread       | arithmetic on a few hundred depth pixels; not measured yet                 |
| Mask and appearance vector       | a crop of a cat            | on demand, about once a second, one in flight | a second or more, and late                            | the model service | not measured; the service is accepted when it answers within 2 s           |
| Expected placements, depth check | the model, depth, pose     | twice a second                                | 5 ms of that frame                                    | main thread       | arithmetic; to be measured                                                 |
| Publish                          | poses                      | with each detector answer                     | no frame time                                         | main thread       | one request carries all entities of the lease; the feed allows 10 a second |

- **What the AR frame pays, measured:** 32.8 ms a frame with the detector against 32.4 ms without (median),
  42.5 against 43.8 ms at the 95th percentile, and 1 % of frames over 50 ms in both.
- **From the cat moving to the marker moving:** up to 200 ms until the next detector frame, 182 ms to the
  answer, the request, and the viewer's glide of 150 ms: about 0.6 s.
- **Heat: no adaptive rate yet.** The S23 reported `moderate` through the whole comparison, with and without a
  model, so a rule that slows the detector at `moderate` would always apply. The report shows the status as it
  changes; a rule waits for a run of 10 minutes.
- **The picture's proportion decides whether the detector knows a cat** (measured offline on 2026-12-15, on the
  video of the owner's two recordings, with the phone's own model file; the share of frames with a cat at a
  score of 0.3 or more / 0.5 or more):

  | What the model is given                             | Cat at 1.5 to 2 m, 181 frames | Cat close up, 242 frames |
  | --------------------------------------------------- | ----------------------------- | ------------------------ |
  | the picture squeezed into the square, as it was     | 4 % / 1 %                     | 18 % / 8 %               |
  | the whole picture between two black bands           | 65 % / 43 %                   | 32 % / 19 %              |
  | the middle square                                   | 75 % / 59 %                   | 53 % / 37 %              |
  | the upper or the lower square, either one           | 44 % / 22 %                   | 38 % / 23 %              |
  | any of three squares (three runs a picture)         | 77 % / 62 %                   | 57 % / 43 %              |
  | **the middle square twice, then the whole picture** | 72 % / 55 %                   | 46 % / 31 %              |

  The camera picture is 320 × 693, the model's input 320 × 320, and the library squeezes: everything reaches the
  model 2.2 times flatter. On the phone the cat of the first recording was called a cat in 3 % of the answers
  and something else in 64 %, so no track could open and no marker appeared. The worker now makes the square
  itself, in true proportion: the middle square twice, then the whole picture, in turns. One run a picture as
  before. The second recording's frames include some without the cat, so its shares are lower throughout; only
  the order of the rows counts. Nothing was labelled: these are the model's own scores, not an accuracy.

- **Still not measured:** the position step, the service's mask and vector, and 10 minutes of heat.

### 10. What is reused and what is new

| Reused, unchanged                                                                                | New                                                                                              |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Locate's session: pose, depth, floor, alignment, the camera picture and its readback             | the detector in the page (a second model file of the package already shipped)                    |
| `@mediapipe/tasks-vision`, its loader and its build plugin                                       | a worker that runs the models, fed by the readback                                               |
| `viewRay`, `toHome`, the floor point of the cube                                                 | the position step: box, depth and pose to a point in the home                                    |
| `homeSolids`: the level's walls and placements as boxes                                          | the tracker on the floor plan, and the registry                                                  |
| the live feed's contract (`pet`, `person`, `camera-track` are reserved), leases, `hide`, expiry  | a publisher for several entities under one lease (today's publishes one)                         |
| the viewer's live layer and the minimap's marks: a `pet` is drawn already, with the generic body | a small body for a pet, if the owner wants one                                                   |
| the recording and `pnpm locate:replay`                                                           | detections as lines of the recording (class, box, score: no pixels), and a replay of the tracker |
| the measurement page                                                                             | a step "Objects in AR", and the enrolment of a cat                                               |
| the labels' categories and their toggles (people start off)                                      | a table from the detector's 80 classes to those categories and to catalogue types                |
| nothing of the database or the app; of the api only the way to the model service, in phase 2     | the association of pipeline A and its report                                                     |

**The smallest viable extension** is the first four rows on the right and the publisher: one model file, and
about five small modules in the Locate folder. No change to the api, the contract, the database or the Android
app.

The detector's file (4.6 MB, the 8-bit one) is fetched by the build at a pinned checksum, like the hand model,
and loaded only when objects are switched on, after the home is drawn. It is a lazy asset with a budget of its
own. Without the camera permission there are no objects, as there are no hands.

## The registry

One registry in the page's memory, for the length of the Locate session. It is the only place that knows tracks.

| Field      | Dynamic (a person, a cat)                              | Static (a placement, an opening)                              |
| ---------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| track id   | a number for the session                               | none                                                          |
| entity id  | the live feed's, while shared                          | none: the placement's id, or the opening's, is the identity   |
| class      | `person` or `pet`, and the detector's class (cat, dog) | the catalogue type                                            |
| identity   | for a recognised cat: its actor's id; else none        | the placement id                                              |
| position   | the floor-contact point, the level, a velocity         | the model's; observations do not change it                    |
| confidence | the detector's score, smoothed; the identity's margin  | the shares of there, gone and unclear                         |
| state      | `tentative`, `visible`, `occluded`, `lost`             | `static`, with `expected`, `seen` or `not seen` for the frame |
| times      | first and last seen                                    | last expected, last seen                                      |

Where things live and for how long:

| What                                         | Where                                      | How long                                                                                            |
| -------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| tracks, positions, states                    | the page's memory                          | the session; a lost track 10 minutes                                                                |
| the latest pose of a shared entity           | the api's memory (the live feed, as today) | a person: 5 s after the last write; a pet: until it is seen again or forgotten, or the api restarts |
| an enrolled cat: up to 20 vectors            | the page's storage on the phone            | until the owner removes the cat                                                                     |
| observations of placements, and candidates   | the session's report, as Markdown          | until the owner discards it; nothing is stored by the api                                           |
| pictures, crops, masks                       | the page's memory                          | the frame they are used in                                                                          |
| a cat's crop sent for its mask and vector    | the model service's memory                 | the request; nothing is stored or logged                                                            |
| anything about a person beyond the live pose | nowhere                                    | never                                                                                               |

No table is added to the database. If the owner later wants a history ("where was the cat today"), that is a
decision of its own, with its own retention; the registry's interface does not prevent it.

## Privacy

- **A whole picture never leaves the phone** while the owner walks. Not to the api, not to a log, not to the report.
- **A crop of a tracked cat** is the one exception, and only while **Share position** is on. It goes to the model service on the owner's cluster, through the api, about once a
  second, for its mask and its appearance vector. The service stores and logs nothing of it. **No crop of a
  person is sent:** the page cuts none that touches a person the detector saw in the last second, and the api
  takes only what is said to be a pet. Neither the api nor the service looks for people in a crop, so a person the
  detector misses can be in one.
- **What leaves the phone** is what the live feed takes: an entity id, a category, a pose, a quality, and for a
  recognised cat which of the home's cats it is; only while **Share position** is on. So a viewer of the home,
  signed in, sees where Chili is and was last seen: the owner's requirement of 2026-12-15 (one marker for a cat,
  whichever camera sees it) needs the feed to know. A pet's marker stays at its last known place, with its age,
  until it is seen again; a person's marker goes with its lease, as before, and the contract refuses an identity
  on it.
- **People:** detected only when the "people" category is on (it starts off, as for suggestions). No appearance
  vector, no identity, no record.
- **Cats:** the enrolled cats are vectors, not pictures, on the phone only, and the phone does the matching. Only
  the result, the actor's id, is published.
- **Recordings** hold video. They stay what they are: the owner's files in a directory of their own on the agents'
  machine, never in git or on GitHub. Detections added to a recording are numbers.
- **The evaluation set** (below) is such recordings plus labels made from them. It lives beside them and is
  deleted with them. Frames may be looked at locally by a worker; nothing of them is described or published.
- **No outside service** sees anything: models are files fetched at a pinned checksum, as the hand model is, and
  run on the phone or on the owner's cluster.
- **Pull requests and issues** carry numbers and renders of the model, never a frame, a crop or a mask.

## The agents' machine

The machine has 4 cores and no graphics card, and runs one heavy job at a time for all projects, on two threads.

- **One small service.** The model service for a cat's mask and vector is the only standing job of this
  proposal: off by default in the chart, two threads at most, and what it costs is measured before its model is
  chosen (question 8). No live detection runs there.
- **Offline evaluation** is a batch job through the shared queue (`ao-heavy`), never while a pull request's
  staging checks run. By the measurements, a reference mask costs 1.2 s (EdgeTAM, with reading the picture), and
  the detector 0.15 s a frame in the replay. The whole evaluation set below is then about 5 minutes of masks and
  15 minutes of detector, each time it is run.
- **Models and tools for it** are fetched into a directory outside the repository. Nothing of them is committed.
- **CI** runs only the arithmetic: the position step, the tracker, the association, on synthetic recordings.

## Evaluation

**The private set**, from the owner, on the agents' machine only:

| Clip                                                  | Length        | For                                       |
| ----------------------------------------------------- | ------------- | ----------------------------------------- |
| a walk through all rooms, nobody else home            | 2 minutes     | false alarms; the furniture's association |
| one cat, the phone still, then moving                 | 1 minute each | detection, position                       |
| two cats in view, crossing, one leaving and returning | 2 minutes     | identity switches, re-identification      |
| each cat alone, from all sides                        | 30 s each     | enrolment, and the test of the embedders  |
| a person walking through                              | 1 minute      | detection and position of a person        |
| a room with one piece moved, one removed, one added   | 1 minute      | candidates of pipeline A                  |

About 10 minutes in all: 6,000 frames at the recording's 10 a second.

**Labels.** A worker labels one frame in twenty-five, locally (about 240 frames): a box per person, cat and piece
of furniture, and for a cat which one. Detection and identity are scored on those frames, tracks on the clips'
notes (how many animals, who leaves and returns). EdgeTAM turns each labelled box into a reference mask; the
service's mask from the same box is scored against it. Positions are labelled by places, not by tape: the notes say
where the cat sat (on which piece, at which door), and the model gives that place's coordinates.

**The detector in the replay.** The session writes the phone's detections into the recording, so the tracker can be
replayed without any model. To try another detector or another rate, the replay runs the same model file over the
recording's video on the agents' machine; it ran there under Node at 0.15 s a frame.

**Measures and the first targets** (the issue holds the current ones):

| Measure                                                                 | Target for the first milestone                                                                        |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| a cat in view, more than 30 % visible, 0.5 to 4 m: detected             | in 80 % of detector frames                                                                            |
| a marker without an animal (false track that gets published)            | none in the empty walk                                                                                |
| position error of a published cat                                       | median under 0.4 m, 90 % under 0.8 m                                                                  |
| identity switches between two cats in view                              | none                                                                                                  |
| re-identification after leaving and returning                           | wrong cat in under 2 % of returns; "a cat" (abstained) is counted separately                          |
| the service's mask against the reference mask (intersection over union) | reported; no target until it is used for more than a crop                                             |
| time from the cat moving to the marker moving                           | under 1 s                                                                                             |
| AR frame time with objects on                                           | median within 3 ms of the session without, frames over 50 ms within 2 points of it                    |
| heat                                                                    | not above `moderate` in 10 minutes                                                                    |
| placements: association of a room's pieces with their ids               | precision and recall reported; every candidate of the changed room found, none in the unchanged rooms |

Latency and heat are measured on the S23 by the measurement page. Everything else is measured in the replay, on
the agents' machine, from the recordings. CI checks the same code on synthetic recordings with known answers.

**Running it.** The clips are Locate recordings (the measurement page's "Record this session", with "Detect
objects" on), copied into `~/my-home-locate/eval/` on the agents' machine and named by what they show:
`empty-…`, `one-cat-…`, `two-cats-…`, `alone-<cat>-…` (the cat's actor id, `alone-chili-1`) and `person-…`. Nothing
of them leaves that directory; only the printed numbers go into a pull request.

1. `pnpm locate:eval plan` unpacks each clip into a folder of its own. It replays the phone's tracker and crop rule over
   the clip's detector answers (`locate/eval/simulate.ts`) and writes the crops the phone would have cut, a
   `labels.json` to fill in (one frame every 2.5 s, prefilled with the detector's boxes) and, once labelled, the mask jobs.
2. `ao-heavy pnpm --filter @my-home/masks eval models` fetches the service's models and MediaPipe's two image
   embedders at pinned checksums; MegaDescriptor-T-224 is exported once to ONNX from its pinned revision
   (`apps/masks/eval/megadescriptor.py`, in a Python environment beside the models).
3. `ao-heavy pnpm --filter @my-home/masks eval sheet` draws the numbered boxes on the frames to label. A worker
   fills in `labels.json` locally: which cat each box is, boxes the detector missed, `visible: false` for a cat
   less than 30 % in view or nearer than 0.5 m or farther than 4 m, and the places of a still cat from the owner's
   notes, in home coordinates.
4. `pnpm locate:eval plan` again writes the mask jobs, and `ao-heavy pnpm --filter @my-home/masks eval all` cuts
   every crop from the video as the phone cuts it (a JPEG at 0.85), masks it with the service's EdgeTAM, and embeds
   the masked crop with each embedder: the service's DINOv2-small, MegaDescriptor-T-224 and MediaPipe's MobileNet-V3
   (small and large, in headless Chromium, as MediaPipe needs WebGL). For each labelled cat it also compares the
   service's mask with EdgeTAM's from the labelled box on the whole frame.
5. `pnpm locate:eval score` prints the embedders' table, the masks' intersection over union and the acceptance
   numbers. Each cat is enrolled from the first half of its alone clip, at most 20 vectors as on the phone, and
   the replay names the tracks with the service's embedder and the phone's rule.

**The first run, on 2026-12-16.** Four clips of the owner, about 11 minutes in all: the empty walk (Chili was on the
work room's desk for a few seconds), Chili alone on the desk, and two clips of both cats playing in the corridor.
Not recorded yet: one cat still, one cat moving, Pepper alone, a person, a room with a piece moved. 242 frames
labelled, 227 boxes of a cat in view.

| Measure                                    | Result                                                                                                                                                  | Target          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| a cat in view detected                     | 84 % of 227 (Chili alone 85 %, two cats 87 % and 82 %)                                                                                                  | 80 %            |
| a marker without an animal, empty walk     | 1, for 4 s: a dark object about 5 m away, seen through the kitchen door                                                                                 | none            |
| position of a cat lying still              | within 0.2 m of each other (10 to 90 %), 0.1 m past the corner of the desk its mat is on                                                                | 0.4 m median    |
| identity switches between two cats in view | 0                                                                                                                                                       | none            |
| named wrong, both cats enrolled            | 6 of 150 named moments near a label, and 0 of 259; 67 % and 70 % of the moments named                                                                   | –               |
| returns, both cats enrolled                | 26: right 10, wrong 4 (15 %), abstained 12                                                                                                              | wrong under 2 % |
| the service's mask against the reference   | median 0.88 over 191 cats; 80 % at 0.75 or more, 10 % under 0.61                                                                                        | reported        |
| embedders, Chili enrolled                  | the phone's rule names 87 % of Chili's later looks with DINOv2-small, none wrong; 66 %, 52 % and 52 % with MobileNet-V3 small, large and MegaDescriptor | –               |

- **Read with care.** The places are not labelled from notes but from the video: the desk's centre, which the mat
  covers half of, so the score's 0.75 m median against it measures the place more than the tracker. Pepper has no
  alone clip: the score enrols only Chili, and Pepper is enrolled here by hand from 25 s of the second two-cats
  clip, so that clip's 0 of 259 is partly its own enrolment. The embedders' "other cat" and the comparison
  between them wait for Pepper's alone clip.
- **With one cat enrolled, the other is called by its name.** Pepper's looks are alike to Chili's at a median of
  0.53, and 66 of 101 reach the floor of 0.5; the score, which enrols only Chili, names 58 % and 100 % of the
  two-cats moments wrong.

## Phases

Each phase is one pull request or a few, in order. The two pipeline issues take their scope from here.

**Phase 0: measure on the S23. Done on 2026-12-15, in two runs.** The first form of the step "Objects in AR"
loaded the detector twice, MagicTouch, the embedder and EdgeTAM at the session's start: the session ran at 51 ms
a frame before any detector did, and no mask was made. (The home did not appear in that run either; that was a
defect of its view, fixed since.) The owner then decided that masks are made on the owner's cluster, for cats
only, and that a comparison decides where the detector runs: one detector at a time, loaded after the home is
drawn, in a worker of the page (the CPU with the 8-bit file, the CPU, the GPU) and in the app (ML Kit, on a JPEG
the page handed it). The comparison chose the 8-bit file on the CPU in a worker; its numbers are in questions 1,
8 and 9. The comparison's code, and the app's detection of a picture of the page, left the repository with that
choice. What stays is the chosen detector in the Locate session, behind an option of the measurement page
([android.md](../android.md#objects-in-ar)): its answers go into the report as numbers and into the
recording as lines. No tracking, nothing published.

**Phase 1: the cat on the map** (pipeline B, first milestone). Position, tracker, registry and the publisher for
several entities. A cat the phone sees appears as a `pet` marker in the viewer and on the minimap, moves with it,
stays at its last known place with its age when lost, and moves on when seen again. No identity beyond the
track. The replay prints the tracks of a recording. Built as [android.md](../android.md#objects-in-ar) describes;
its targets are checked on the owner's clips.

**Phase 2: which cat, and people.** Masks on demand and the appearance vector from the model service, the enrolment of a cat, the rule to
abstain; people as anonymous markers behind the "people" toggle. The offline evaluation with reference masks and
the comparison of embedders.

**Phase 3: the furniture** (pipeline A). What should be visible, the depth check, the detector's confirmation,
the door states, and the report with candidates for the owner. Nothing is changed automatically.

**Later, not planned:** a history of observations; a detector with a larger
vocabulary; a pet's own body in the viewer.

## Measurements

Taken on 2026-12-11 on the agents' machine: an Intel Core i5-1135G7 (4 cores, 8 threads), 31 GB, no graphics
card, through the shared queue, which pins a job to two logical processors at low priority.

- **EdgeTAM and SAM 2.1 tiny:** the ONNX files of `onnx-community/EdgeTAM-ONNX` and
  `onnx-community/sam2.1-hiera-tiny-ONNX` (full precision and 8-bit), ONNX Runtime 1.31 for Node, CPU, two
  threads. Five public pictures of the COCO validation set, each resized to 1024 × 1024; three rounds, the first
  dropped; 10 encoder runs and 40 decoder runs per model, one box as the prompt. Memory is the peak resident size
  of the process, which held the encoder and the decoder.
- **MagicTouch, EfficientDet-Lite0 and DeepLab-v3:** MediaPipe's model files (float32), LiteRT's JavaScript
  runtime 2.6 under Node, WebAssembly with XNNPACK, **one thread** (its threaded build does not load under Node).
  Random input of the model's size; 20 runs after 3 dropped. The model alone: no reading of a picture and no
  decoding of boxes.
- **Read with care.** The machine was shared, and a queue job runs at low priority: the 95th percentiles show it.
  No picture of the home was used: none exists on the machine. The pictures only set the input size; no accuracy
  was measured.

**On the S23**, by the owner, on 2026-12-15, in Locate sessions of the measurement page, with the hands on:

- **The first run** (five models loaded at the session's start; 92 s): question 1.
- **The second run** (150 s, the home drawn as Walk draws it; one detector at a time, each for 25 s, between
  20 s and 15 s without a model): the tables
  of questions 8 and 9. The camera picture was 886 × 1920 in every frame, read back at 320 × 693. The frame time
  is the time between two AR frames; a detector's own time is measured in its worker (in the app for ML Kit),
  and the time to the answer from the readback's end on the main thread.
- **Read with care.** One run of each, in one home, at thermal status `moderate` throughout. The phases followed
  each other in one session, so a later phase ran on a warmer phone: the two phases without a model differ by
  3.6 ms.

**Not measured, and why:**

- **A mask or a vector on the S23:** the models did not load or did not get the time (question 1), and the plan
  no longer needs them there.
- **The model service's round trip** from the phone. Its models are measured (question 8).
- **The position step, and 10 minutes of heat:** phase 1.
- **Accuracy** on this home: § Evaluation holds the first run on the owner's clips.
- **Video propagation** of EdgeTAM or SAM 2 (question 2).
- **RF-DETR-Seg, SAM 3, ML Kit's subject segmentation:** ruled out or deferred before measuring.

**Where the published figures come from:** MediaPipe's task guides (object detector, image segmenter,
interactive segmenter, image embedder, hand landmarker), read on 2026-12-11; the EdgeTAM paper (CVPR 2025);
Ultralytics' model card of YOLO11; the licences as GitHub states them for each project.

## Decisions taken here, for the owner to overturn

- Masks are made on demand, not for every frame, and not on the phone.
- People are never identified; they are detected only when the "people" category is on.
- Cats are told apart only after the owner has enrolled them, and a doubtful match stays "a cat".
- Nothing is stored by the api or the database.
- Live detection runs on the phone, one model, on the CPU. Masks and appearance of cats come from a model service
  on the owner's cluster (the owner's decision of 2026-12-15); the agents' machine evaluates offline.
- The furniture check proposes candidates for review and no numbers.
- YOLO models are out because of their licence.
