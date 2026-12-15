# People, cats and furniture in the 3D home: architecture

The home should know what is in it while the owner walks through with the phone: where the cats and the people
are, and whether the furniture of the model stands where the model says. This document proposes how, answers the
ten open questions of the epic, and cuts the work into phases. Nothing here is built yet.

Two kinds of object are kept apart throughout:

- **Dynamic:** people and cats. They move; what matters is where they are now.
- **Static:** furniture, doors and windows. They are already in the model, with stable ids; what matters is whether
  the model is right.

## In short

1. **Everything live runs in the Locate session on the phone.** That session already has, for each AR frame, the
   camera picture, the phone's pose, the depth and the alignment to the home. No frame leaves the phone.
2. **A detector, not a segmenter, runs on the frames.** MediaPipe's object detector (EfficientDet-Lite0) comes with
   the package the page already ships for the hands. It knows people, cats and a dozen kinds of furniture.
3. **Tracking happens in the home's coordinates, on the floor plan**, not in the picture. The AR pose removes the
   phone's own movement, so a small tracker of our own is enough.
4. **A mask is made only when it is needed**: for a cat's appearance, and to check the evaluation. On the phone
   that is MediaPipe's interactive segmenter with the detector's box as the prompt; on the agents' machine,
   offline, it is EdgeTAM.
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
  detect -. "on demand" .-> mask["Mask from the box, then an appearance vector"]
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

**Recommendation: do not segment every frame.** Detect with EfficientDet-Lite0 in the page; make a mask on demand
with MediaPipe's interactive segmenter (MagicTouch) from the centre of the detector's box; use EdgeTAM offline on the agents'
machine as the reference. The two top segmentation candidates are therefore **MagicTouch** (on the phone) and
**EdgeTAM** (the SAM 2 family); SAM 2.1 tiny is measured beside EdgeTAM as the family's baseline.

Why no mask on every frame: the three things a mask is for can be had more cheaply.

- **The position.** The depth picture is 160 × 90. A cat at 3 m covers a few hundred depth pixels. The points of
  the box that belong to the animal are the nearest consistent group of depths in it; the rest is floor and wall
  behind. That is a segmentation in depth, and it is free.
- **The appearance** of a cat needs a clean crop only when a track opens or comes back: about once a second at
  most, not thirty times.
- **The overlap with a piece of furniture** is judged per placement against its projected box, where a box against
  a box is exact enough for depth this coarse.

The candidates:

| Model                          | Kind                                                                  | Licence                    | Size                                  | Runs                                                                       | Speed, as published                                                                                      | Verdict                                                                                |
| ------------------------------ | --------------------------------------------------------------------- | -------------------------- | ------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| EfficientDet-Lite0 (MediaPipe) | detector, 80 COCO classes, boxes                                      | Apache-2.0                 | 13.8 MB (float32), 7.3 MB (float16)   | in the page with the package the hands use; native too                     | Pixel 6: 61 ms on CPU, 28 ms on GPU (float32); 29 ms on CPU (int8)                                       | **the detector**                                                                       |
| MagicTouch (MediaPipe)         | a mask from a point or a scribble                                     | Apache-2.0 (the framework) | 6.2 MB                                | the same package, in the page                                              | the guide gave 130 ms on CPU and 67 ms on GPU on a Pixel 6; it now gives 208 ms and 581 ms on a Pixel 10 | **masks on the phone, on demand**; its speed on the S23 has to be measured             |
| DeepLab-v3 (MediaPipe)         | classes per pixel (21, cat and person among them), no instances       | Apache-2.0                 | 2.8 MB                                | the same package                                                           | Pixel 6: 124 ms on CPU, 103 ms on GPU                                                                    | no: 257 × 257, no instances, and as slow as a box-prompted mask                        |
| EdgeTAM                        | SAM 2 for phones: mask from a prompt, and propagation through a video | Apache-2.0                 | 19.5 MB encoder, 21 MB decoder (ONNX) | ONNX Runtime on a server; in a browser only with a second runtime (WebGPU) | its authors: 16 frames a second on an iPhone 15 Pro Max, where the smallest SAM 2 does about 1           | **the offline reference**; a later option on the phone                                 |
| SAM 2.1 tiny                   | the same, larger                                                      | Apache-2.0                 | 134 MB encoder, 21 MB decoder (ONNX)  | a server                                                                   | the smallest SAM 2: about 1 frame a second on that iPhone (EdgeTAM's authors)                            | baseline for EdgeTAM only                                                              |
| YOLO11n-seg (Ultralytics)      | detector with instance masks, one pass                                | **AGPL-3.0**               | 2.9 M parameters                      | anywhere                                                                   | 66 ms on a server CPU at 640 px (its makers); mask mAP 32.0, box mAP 38.9 on COCO                        | no: the licence would bind the whole app, or cost an enterprise licence                |
| RF-DETR-Seg nano (Roboflow)    | detector with instance masks                                          | Apache-2.0                 | not looked up                         | ONNX; a second runtime in the page                                         | not looked up                                                                                            | the permissive stand-in for YOLO-seg, if masks on every frame are ever needed          |
| SAM 3                          | open-vocabulary masks and tracks                                      | its own licence            | far larger                            | a GPU server                                                               | not looked up                                                                                            | no: too large for the phone and for the agents' machine, and not under an open licence |
| ML Kit subject segmentation    | masks of the subjects of a still                                      | ML Kit's terms             | downloaded by Play services           | native only, in the app's own camera                                       | not looked up                                                                                            | no for the live path (question 7); possible later for stills                           |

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
- **A mask on the phone costs about two detector runs.** MagicTouch takes 2.1 times as long as the detector on
  this machine, the same ratio as the guide's earlier figures for a Pixel 6's CPU (130 ms to 61 ms). The guide's
  current figures (a Pixel 10: 208 ms on CPU, 581 ms on GPU) do not fit that, and have the GPU slower than the
  CPU. Only the S23 can settle it.
- **A second of processor time per picture rules the SAM 2 family out for anything live here** (question 8).

Not measured: anything on the S23. An agent has no phone, and a page that measures on the owner's phone is code,
which this proposal does not add. It is the first step of phase 0.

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

**States of a track:** `tentative` (seen in fewer than 3 detections: not published) → `visible` → `occluded` (not
detected, but its place is in view and something nearer hides it, or it left the picture less than 2 s ago: the
last position is held, quality `limited`) → `lost` (hidden on the feed) → closed after 10 minutes.

### 4. Persistent identity

Three different ids, kept apart:

| Id            | What                                  | Lives                                           | Who sees it |
| ------------- | ------------------------------------- | ----------------------------------------------- | ----------- |
| the track id  | a number, one per track               | the page's memory, for the session              | nobody      |
| the entity id | the live feed's opaque id of a marker | issued by the api with the lease, for the lease | viewers     |
| the identity  | "this is the cat the owner calls so"  | the phone's storage, only for enrolled cats     | the owner   |

- **A track keeps its entity id** through occlusion and loss: the marker is hidden and comes back under the same
  id (`hide`, built for the phone's own position).
- **A new track is first compared with the lost ones:** if a lost track of the same class ended close to where the
  new one starts, and the time between fits the distance (a cat does not cross the flat in a second), it is the
  same track. This needs no picture at all, and it settles most re-entries: through a doorway, from behind the
  sofa.
- **Cats, by appearance.** The owner enrols a cat once: a few seconds of the cat in view, and a label. The page
  keeps, per cat, up to 20 appearance vectors of masked crops (question 1), **not pictures**. A track of a cat is
  compared with the enrolled cats when it opens and about once a second: the nearest cat wins only if it is clearly
  nearer than the second (a margin), over several crops. Otherwise the track stays "a cat": the rule is to
  **abstain rather than swap**.
- **The vector** comes from MediaPipe's image embedder (MobileNet-V3, 4 to 10 ms on a Pixel 6), which is again in
  the package the page ships. Whether it tells this home's cats apart is not known; the evaluation measures it
  against DINOv2-small (Apache-2.0) and MegaDescriptor (made for telling individual animals apart, but licensed
  CC BY-NC 4.0), both offline. If the small embedder fails and two cats look alike, identity rests on continuity
  alone, and the proposal says so rather than guessing.
- **People get no identity.** A person is a track and a marker while seen, and nothing after. No vector of a
  person is computed. The phone's holder is already on the feed as their own entity (`android-tracking`) and is
  never detected: the camera does not see them.
- **Across sessions** nothing persists but the enrolled cats' vectors and labels. An entity id never outlives its
  lease, so a viewer cannot follow anyone from one day to the next.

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

**Live: on the phone, in the page. Offline: on the agents' machine. Nothing in between for now.**

|                      | On the phone (the page)                         | On the owner's server                                                                                    | Hybrid: detector on the phone, mask or identity on the server    |
| -------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Latency              | the model's own time                            | upload, the queue and 1.1 s per picture on two threads (measured: EdgeTAM)                               | the live part as on the phone; the rest late by a second or more |
| Battery and heat     | the cost; bounded by the schedule of question 9 | the radio instead                                                                                        | both, less of each                                               |
| Bandwidth            | none: a pose is a few dozen bytes               | pictures: about 30 kB each, 150 kB a second at 5 pictures                                                | crops, about 5 kB each, a few a minute                           |
| Privacy              | no picture leaves the phone                     | pictures of the home and its people cross the network and rest in a server's memory                      | crops of cats would; crops of people must not                    |
| The machine's budget | none                                            | a model server is a standing heavy job on a machine that runs staging and the agents' work one at a time | a small standing job                                             |

The server side fails on the budget before anything else: the agents' machine runs one heavy job at a time, and a
live model would be that job for as long as someone walks. The hybrid stays possible later, for cats only, if the
phone's embedder cannot tell them apart: the proposal keeps the appearance step behind one function so that only
its inside would change.

Offline is different: evaluating recordings is a batch job through the shared queue, like the replay today.

### 9. Real-time budgets on the S23

Known from the owner's runs: an AR frame takes 32 to 34 ms (30 frames a second); reading the camera picture back
7.5 ms; the hand model 18 to 20 ms on the GPU, on every second frame; AR with the hands, Locate and the recording
together 34 ms a frame in the median.

**Where the models run in the page: in a worker.** The hand model runs on the page's main thread, inside the AR
frame, and its time comes out of that frame. Three more models there would drop frames of a view that now shows
only the virtual home. So:

- The main thread only **reads the picture back** (it has to: the picture belongs to the AR frame) and posts the
  pixels to a worker, 0.4 MB at 320 × 320, without a copy.
- **The worker** runs the detector, and on demand the mask and the appearance vector, and answers with the frame's
  number. The position step applies the answer with that frame's pose and depth (question 6).
- **The fallback**, if a worker's models are too slow or do not start on the S23: the main thread, one model per AR
  frame, the detector taking a hands' slot every sixth frame. A detector frame then runs over and drops the next.

| Stage                            | Input                      | How often                                         | Time                | Where       | Basis                                                                                                                                  |
| -------------------------------- | -------------------------- | ------------------------------------------------- | ------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Read the picture back            | 320 px on the short side   | every sixth frame: 5 times a second               | 10 ms of that frame | main thread | measured: 7.5 ms at 240 px                                                                                                             |
| Hands                            | their own readback, 240 px | every second frame, as today                      | 20 ms of that frame | main thread | measured                                                                                                                               |
| Detector                         | 320 × 320                  | 5 times a second                                  | 45 ms               | worker      | **estimate**: 28 ms on a Pixel 6's GPU, times the 1.5 by which the hand model in the page on the S23 is slower than its Pixel 6 figure |
| Position and tracker             | boxes, depth, pose         | with each detector answer; the filter every frame | under 1 ms          | main thread | arithmetic on a few hundred depth pixels                                                                                               |
| Mask from a box                  | a crop, 512 × 512          | on demand, at most once a second                  | 100 to 300 ms       | worker      | **unknown**: the published figures disagree (question 1); twice the detector on the agents' machine                                    |
| Appearance vector                | the masked crop, 224 × 224 | after each mask                                   | 15 ms               | worker      | **estimate**, from 4 to 10 ms on a Pixel 6                                                                                             |
| Expected placements, depth check | the model, depth, pose     | twice a second                                    | 5 ms of that frame  | main thread | arithmetic; to be measured                                                                                                             |
| Publish                          | poses                      | with each detector answer                         | no frame time       | main thread | one request carries all entities of the lease; the feed allows 10 a second                                                             |

- **What the AR frame pays:** the readback on every sixth frame, under 2 ms a frame on average, and the graphics
  processor's time that the worker takes from the view. The second is not known.
- **From the cat moving to the marker moving:** up to 200 ms until the next detector frame, the detector's time,
  the request, and the viewer's glide of 150 ms: about half a second.
- **Heat:** the rule of the app's camera holds here too: thermal status `moderate` halves the detector's rate,
  `severe` stops it and says so.
- **Every number marked estimate or unknown is replaced by a measurement in phase 0** before anything else is
  built.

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
| nothing of the api, the database or the app                                                      | the association of pipeline A and its report                                                     |

**The smallest viable extension** is the first four rows on the right and the publisher: one model file, and
about five small modules in the Locate folder. No change to the api, the contract, the database or the Android
app.

The detector's file (13.8 MB as float32) is fetched by the build at a pinned checksum, like the hand model, and
loaded only when objects are switched on. It is a lazy asset with a budget of its own, set with phase 0's
numbers. Without the camera permission there are no objects, as there are no hands.

## The registry

One registry in the page's memory, for the length of the Locate session. It is the only place that knows tracks.

| Field      | Dynamic (a person, a cat)                              | Static (a placement, an opening)                              |
| ---------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| track id   | a number for the session                               | none                                                          |
| entity id  | the live feed's, while shared                          | none: the placement's id, or the opening's, is the identity   |
| class      | `person` or `pet`, and the detector's class (cat, dog) | the catalogue type                                            |
| identity   | for an enrolled cat: its label; else none              | the placement id                                              |
| position   | the floor-contact point, the level, a velocity         | the model's; observations do not change it                    |
| confidence | the detector's score, smoothed; the identity's margin  | the shares of there, gone and unclear                         |
| state      | `tentative`, `visible`, `occluded`, `lost`             | `static`, with `expected`, `seen` or `not seen` for the frame |
| times      | first and last seen                                    | last expected, last seen                                      |

Where things live and for how long:

| What                                         | Where                                      | How long                                                  |
| -------------------------------------------- | ------------------------------------------ | --------------------------------------------------------- |
| tracks, positions, states                    | the page's memory                          | the session; a lost track 10 minutes                      |
| the latest pose of a shared entity           | the api's memory (the live feed, as today) | 5 s after the last write                                  |
| an enrolled cat: label and up to 20 vectors  | the page's storage on the phone            | until the owner removes the cat                           |
| observations of placements, and candidates   | the session's report, as Markdown          | until the owner discards it; nothing is stored by the api |
| pictures, crops, masks                       | the page's memory                          | the frame they are used in                                |
| anything about a person beyond the live pose | nowhere                                    | never                                                     |

No table is added to the database. If the owner later wants a history ("where was the cat today"), that is a
decision of its own, with its own retention; the registry's interface does not prevent it.

## Privacy

- **Pictures, crops and masks never leave the phone** while the owner walks. Not to the api, not to a log, not
  to the report.
- **What leaves the phone** is what the live feed takes today: an entity id, a category, a pose, a quality, and
  only while **Share position** is on. A viewer cannot tell which cat a marker is, nor that two markers on two days
  are the same animal.
- **People:** detected only when the "people" category is on (it starts off, as for suggestions). No appearance
  vector, no identity, no record.
- **Cats:** vectors, not pictures, on the phone only. The label is the owner's and stays on the phone.
- **Recordings** hold video. They stay what they are: the owner's files in a directory of their own on the agents'
  machine, never in git or on GitHub. Detections added to a recording are numbers.
- **The evaluation set** (below) is such recordings plus labels made from them. It lives beside them and is
  deleted with them. Frames may be looked at locally by a worker; nothing of them is described or published.
- **No outside service** sees anything: models are files fetched by the build at a pinned checksum, as the hand
  model is, and run locally.
- **Pull requests and issues** carry numbers and renders of the model, never a frame, a crop or a mask.

## The agents' machine

The machine has 4 cores and no graphics card, and runs one heavy job at a time for all projects, on two threads.

- **No model server.** Nothing of this proposal runs there as a service.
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
phone's mask from the same box is scored against it. Positions are labelled by places, not by tape: the notes say
where the cat sat (on which piece, at which door), and the model gives that place's coordinates.

**The detector in the replay.** Phase 0 writes the phone's detections into the recording, so the tracker can be
replayed without any model. To try another detector or another rate, the replay runs the same model file over the
recording's video on the agents' machine; it ran there under Node at 0.15 s a frame.

**Measures and the first targets** (to be revised after phase 0, in the issue, with the numbers):

| Measure                                                                | Target for the first milestone                                                                        |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| a cat in view, more than 30 % visible, 0.5 to 4 m: detected            | in 80 % of detector frames                                                                            |
| a marker without an animal (false track that gets published)           | none in the empty walk                                                                                |
| position error of a published cat                                      | median under 0.4 m, 90 % under 0.8 m                                                                  |
| identity switches between two cats in view                             | none                                                                                                  |
| re-identification after leaving and returning                          | wrong cat in under 2 % of returns; "a cat" (abstained) is counted separately                          |
| mask on the phone against the reference mask (intersection over union) | reported; no target until it is used for more than a crop                                             |
| time from the cat moving to the marker moving                          | under 1 s                                                                                             |
| AR frame time with objects on                                          | median within 3 ms of the session without                                                             |
| heat                                                                   | not above `moderate` in 10 minutes                                                                    |
| placements: association of a room's pieces with their ids              | precision and recall reported; every candidate of the changed room found, none in the unchanged rooms |

Latency and heat are measured on the S23 by the measurement page. Everything else is measured in the replay, on
the agents' machine, from the recordings. CI checks the same code on synthetic recordings with known answers.

## Phases

Each phase is one pull request or a few, in order. The two pipeline issues take their scope from here.

**Phase 0: measure on the S23.** A step "Objects in AR" on the measurement page, in the Locate session
([android.md](../android.md#objects-in-ar-the-comparison)). Its first form loaded the detector twice, MagicTouch,
the embedder and EdgeTAM at the session's start: the session ran at 51 ms a frame before any detector did,
the home did not appear and no mask was made (owner's run, 2026-12-15). The owner then decided that masks are
made on the owner's server, for cats only, and that where the detector runs is decided by a comparison: one
detector at a time, loaded after the home is drawn, in a worker of the page (CPU with the 8-bit file, CPU, GPU)
and in the app (ML Kit, on a JPEG the page hands it). Its report gives the frame time without a model, while
each loads and while each runs, each detector's time and the time to its answer, the heat, and the objects
per picture by category. Detections go into the recording as lines. No tracking, nothing published. **This
replaces every estimate of question 9, and decides between the page and the app.** Questions 1 and 8 and the
decisions at the end still state the plan from before that run; they are rewritten with the comparison's result.

**Phase 1: the cat on the map** (pipeline B, first milestone). Position, tracker, registry and the publisher for
several entities. A cat the phone sees appears as a `pet` marker in the viewer and on the minimap, moves with it,
is hidden when lost and comes back under the same marker when seen again soon and near. No identity beyond the
track. The replay prints the tracks of a recording.

**Phase 2: which cat, and people.** Masks on demand and the appearance vector, the enrolment of a cat, the rule to
abstain; people as anonymous markers behind the "people" toggle. The offline evaluation with reference masks and
the comparison of embedders.

**Phase 3: the furniture** (pipeline A). What should be visible, the depth check, the detector's confirmation,
the door states, and the report with candidates for the owner. Nothing is changed automatically.

**Later, not planned:** a history of observations; a server-side appearance step; a detector with a larger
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

**Not measured, and why:**

- **The S23.** Every budget of question 9 marked estimate or unknown. Phase 0 measures them on the phone.
- **Accuracy** of any model on this home: there is no recording with the cats yet. § Evaluation says how.
- **Video propagation** of EdgeTAM or SAM 2 (question 2).
- **RF-DETR-Seg, SAM 3, ML Kit's subject segmentation:** ruled out or deferred before measuring.

**Where the published figures come from:** MediaPipe's task guides (object detector, image segmenter,
interactive segmenter, image embedder, hand landmarker), read on 2026-12-11; the EdgeTAM paper (CVPR 2025);
Ultralytics' model card of YOLO11; the licences as GitHub states them for each project.

## Decisions taken here, for the owner to overturn

- Masks are made on demand, not for every frame.
- People are never identified; they are detected only when the "people" category is on.
- Cats are told apart only after the owner has enrolled them, and a doubtful match stays "a cat".
- Nothing is stored by the api or the database.
- No server-side inference; the agents' machine evaluates offline only.
- The furniture check proposes candidates for review and no numbers.
- YOLO models are out because of their licence.
