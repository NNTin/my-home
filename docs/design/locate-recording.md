# Recording and replaying locating: design

Locating in the home ([android-integration.md](android-integration.md) § 8, Locating in the home) did not find
the owner on the S23 in two runs: the tolerant match reached 50 to 59 % but beat the next distinct pose by only
1 to 8 %, its best poses scattered by up to 2.3 m and 33°, and the one fix it made was followed by checks that
all fell outside their window. The numbers the measure page reports cannot tell why. This design lets the owner
record a locating session on the phone, hand the file over, and lets a worker replay the matcher on it offline,
as often as needed, with other parameters, until it works.

Owner decisions (2026-12-04): the recording is **only a download on the phone**. There is no upload and no
storage on our servers. The owner copies the file to `/tmp` on the agents' machine and gives its path; the
replay harness reads that local file. A recording is never committed and never put on GitHub, in an issue
or in a pull request; tests use small synthetic recordings, never the owner's.

## 1. Recording on the phone

Step 8 "Locate" of the measure page gains a switch **Record this session**, off by default. When it is on:

- **The camera picture.** The Locate session does not ask for the camera image today. With **Record this
  session** on, it also requests `camera-access`, as an optional feature (the browser may ask for the
  camera's permission once); the recording notes whether it was granted, and without it the file has no
  video and says so. On recorded frames only, 10 a second, the camera image is read back with the readback
  of the hands (`hands/readback.ts`, § 9b of the Android design), drawn scaled into a 2D canvas of 360 px on
  its short side, and the canvas's `captureStream(10)` is recorded by `MediaRecorder` as WebM (VP9, or VP8
  where VP9 is missing) at about 800 kbit/s. The picture is what the camera saw, without the model's lines.
- **A recorded session is not the plain one.** The readback, the video encoding and the depth between
  checks cost time in every frame. The report marks a recorded session, and its frame times and check
  times are read as those of a recorded session, not compared with an unrecorded one.
- **Depth between checks.** Locating reads depth only for its checks. While recording, depth is also read
  at 5 frames a second between them, so the replay can test other check timings. The recording says it
  did so.
- **Everything else**, per XR frame, into the frame log (§ 2).
- **Limits.** A recording stops at **5 minutes** or **120 MB** held in memory, whichever comes first, says
  so on screen, and keeps the session running without recording.
- **The end.** After End AR, the step shows the recording's length and size with **Download recording**.
  The page builds the file in memory and offers it through a download link, which a tap starts; Chrome
  saves it in the phone's Downloads. Nothing is sent anywhere: the recording uses no network request.
  It lives only in the page's memory until downloaded: a reload or a closed tab loses it, and the step
  says so before the session starts.

The report gains one line per session: whether it was recorded, its length, size and file name (never a
path on the phone or a picture).

## 2. The file

One file per session, named `my-home-locate-<yyyymmdd>-<hhmmss>.zip`: a ZIP archive whose entries are
stored without compression (their contents are compressed already), so standard tools open it.

| Entry              | Content                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------- |
| `recording.json`   | the header: format version, times, versions, the start, the map, the parameters (below) |
| `frames.ndjson.gz` | gzip of one JSON line per XR frame and per event                                        |
| `video.webm`       | the camera picture, 10 frames a second                                                  |

**`recording.json`**:

- `format: 1`; when it started and ended (UTC); the page commit, the app's version and the channel state;
  the browser; the depth asked for and granted (usage, format, type); whether pause and resume existed;
  plane detection;
- **the start:** the walk-mode figure (home id, position, level, yaw) and its age;
- **the map as used:** the home model's SHA-256, and the map itself (every segment with its weight, the
  scored ones and the known points), so a replay matches against the very map of the session even after
  the model changes. New maps add a feature ID where available and a level and face for walls. Older
  recordings can still be replayed and reported by scored segment number;
- **the parameters:** every threshold and window of the matcher, by name, as the session used them.

**`frames.ndjson.gz`**, one object per line, each with `t` (ms since the start) and `kind`:

| Kind          | Content                                                                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frame`       | index, the viewer pose (position and orientation), the view's projection, the phase                                                                                     |
| `depth`       | frame index, width, height, `rawValueToMeters`, `normDepthBufferFromNormView`, data (base64 of the raw buffer)                                                          |
| `floor`       | the floor height and how it was found                                                                                                                                   |
| `attempt`     | each first-fix attempt: points used, the 20 best candidates (offset, turn, share), the refined pose, both shares, the margin, the outcome                               |
| `check`       | each check: why it ran, points used, the best candidates, the refined pose, share, outcome or reason                                                                    |
| `reset`       | each reference-space reset, with its transform if any                                                                                                                   |
| `tap`         | each "I am here": the floor point in XR and the errors as reported                                                                                                      |
| `walk-pose`   | sampled live tracking state and published horizontal pose, with a sample on each change of state, room or room uncertainty                                              |
| `walk-motion` | first camera displacement beyond 25 cm from the start of walking depth collection                                                                                       |
| `walk-search` | completed walking search with capture and compute times, search scope, depth views, best fit and optional verification or alignment update                              |
| `walk-mark`   | numbered phone-position marker, with the raw XR position, estimate and time from the last XR frame                                                                      |
| `prompt`      | each change of the on-screen prompt                                                                                                                                     |
| `video-start` | the moment the video recording starts: the video's time is the log's time minus this                                                                                    |
| `cube`        | a grab, a carry (the cube's place and the hand's target, at most 10 a second), a release or a reset of the cube, in home coordinates                                    |
| `objects`     | with "Detect objects" on: what the detector found in one camera picture (class, score, box as shares of the picture), its age and, for an animal, its place in the home |
| `plane`       | a vertical plane the phone detected, when it appears or changes: its number, origin, normal and outline in the session's frame                                          |
| `plane-gone`  | the number of a plane the phone no longer reports                                                                                                                       |

**Sizes.** A depth image is 160 × 90 values of 2 bytes, about 29 kB; base64 and gzip leave about 20 kB. At 5
to 10 reads a second that is 6 to 12 MB a minute; the video adds about 6 MB a minute. A 5-minute recording is
therefore 60 to 90 MB, inside the 120 MB cap.

## 3. Getting it to the agents

The owner copies the file from the phone to a directory of its own on the agents' machine by their own means,
outside the repository and not under `/tmp`, which a restart clears, and gives its path, for example
`~/my-home-locate/my-home-locate-20261205-101500.zip`. A worker reads it from there and never moves or
copies it into the repository. Extracted frames or pictures go into a new temporary directory outside the
repository and are deleted when the work is done. The file is the owner's; a worker does not
delete it.

## 4. Privacy

- The video shows the inside of the souterrain and, outside, the house and the garden, and may show people
  who were there. It is a record of the home: it stays on the phone until the owner moves it, then in its
  directory on the agents' machine (§ 3).
- **Never in git, never on GitHub**, in no issue, pull request, comment or artefact. `pnpm lint` fails on a
  tracked file named like a recording (`my-home-locate-*.zip`) or holding a `recording.json` of this format,
  and `.gitignore` lists the pattern.
- **Never sent to an outside service.** Its frames are not given to an image or AI service (the AI images
  skill takes photos from the photo store, never frames of a recording) unless the owner asks for that.
- What a worker reports from a replay (in an issue, a pull request or the design) is numbers and
  parameters: shares, margins, offsets, timings. Never a frame, a crop, a depth image, a pose list or a
  description of what the video shows.
- The page itself sends nothing while recording: no request is added, and the recording is built and
  offered in memory.
- There is no position on the earth in the file: poses are in the session's local frame and the model's
  local frame.

## 5. The replay harness

The matcher's code is already pure modules (`apps/web/src/android-measure/locate/`: the map, the distance
field, the points, the match). The replay uses them unchanged:

- **`locate/recording.ts`** writes and reads the file: the ZIP container (store only), the header, the frame
  log (gzip through `CompressionStream` in the page, `node:zlib` or `DecompressionStream` in Node). Its tests
  write a recording and read it back.
- **`locate/replay.ts`**, `replayLocate(recording, overrides)`: rebuilds each depth read as a sampler (the
  raw buffer, `rawValueToMeters` and the view transform, as `getDepthInMeters` reads them), runs wall points,
  thinning, the first fix and the checks over the recorded frames with the recorded parameters changed by
  `overrides`, and returns the attempts and checks in the shape of the report. Two modes: **as recorded**
  (the same attempt and check windows, to compare the result with the session) and **free** (the harness
  decides the windows with the overridden timings). The map is the recorded one by default, or the current
  `data/homes/home.json` with `map: 'current'`, to see what a model fix changes.
- **A command for workers**: `pnpm locate:replay <path> [--set name=value]… [--map current] [--free]` prints
  the attempts and checks as the measure page's Markdown table, plus a summary (best share, margin, how far
  the best poses scatter). Optional diagnostics explain weak fixes and compare captured and candidate
  geometry. `--overlay` adds a local HTML plan. [Using the replay diagnostics](../android.md#diagnosing-model-mismatches-with-replay)
- **Tests** use synthetic recordings made in the test from a small room of known walls: frames with known
  poses, depth images rendered from those walls, clutter and noise. The replay must find the known pose, an
  override must change the outcome as expected, and a recording of another format version is refused. No
  test reads a file outside the repository, and no real recording is a fixture.

## 6. What it is for

With the owner's recording a worker can answer, offline:

- whether the depth points lie on the real walls at all (their spread around the best pose);
- whether the walk-mode start is close enough (how far the best poses are from it);
- which model walls disagree with the depth points, and by how much (input for fixing the model);
- which parameters (scoring, window, map filter, collection) separate the right pose from its neighbours,
  and whether checks would hold it.

The findings and the parameters chosen go into § 8 of the Android design, as numbers.

## 7. Order

1. This design (docs).
2. Recording on the measure page, the file format with its reader, and the lint guard.
3. The replay harness and its command, with synthetic tests.
4. The owner records one or two sessions and copies the files to `/tmp`; a worker replays and tunes, and
   records the result in § 8.

Steps 2 and 3 may be one pull request.
