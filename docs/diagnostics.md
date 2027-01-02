# AR diagnostics

When **Send AR diagnostics** is on, the phone sends each **Automatic** walk ([walking.md](walking.md#sharing-and-moving))
and each **Locate** run of the measuring page ([android.md](android.md#locate-the-measurement)) to the api at the end
of the run, by itself. Nothing is recorded or uploaded by hand. Agents list the runs, download them and replay them
offline.

## The options

Both are device options, kept with the graphics settings in `my-home.graphics` ([graphics.md](graphics.md)), off by
default, in the Views panel's **Advanced** tab under **Diagnostics**. The Android app opens the viewer in Chrome and has
no settings of its own.

| Option              | Label                 | Off                                                                         |
| ------------------- | --------------------- | --------------------------------------------------------------------------- |
| `diagnostics`       | Send AR diagnostics   | nothing is recorded and nothing is sent                                     |
| `diagnosticsFrames` | Include camera frames | no photo and no camera frame leaves the phone: the camera image is not read |

**Include camera frames** is shown only while **Send AR diagnostics** is on, and counts only then.

## What a run holds

A run is a Locate recording ([android.md](android.md#recording-a-session-and-replaying-it),
[design/locate-recording.md](design/locate-recording.md)): a stored ZIP of `recording.json` (the header: the map, the
settings, the walk-mode start, the depth granted), `frames.ndjson.gz` (the log) and `diagnostics.json` (the run's
summary, `DiagnosticsMeta` of `@my-home/shared/diagnostics`). With the frames chosen it also holds `video.webm`, the
camera at 10 frames a second.

| What                            | Where                                                                                                                                        |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| each AR frame                   | `frame`: its time, the AR pose (the view matrix) and the alignment then in use, so the corrected pose is the pose taken through it           |
| each correction                 | `correction`: its source (`first fix`, `check`, `walk search`, `reset`), thread, snapped or blended, confidence, margin, before and after    |
| the localization                | `walk-search` (worker time, views, the best fit, margin, status), `attempt` and `check` of the older matcher, `walk-pose`, the depth it used |
| each second                     | `perf`: AR frames, dropped frames, frame times, how late each AR frame's callback started and how long it ran, the time it took in all       |
|                                 | long tasks, the page's frames; the home viewer's frames under AR, its drawing time, its beautiful frames, its tier and pixel ratio           |
|                                 | the AR home view's frames, drawing time and frames on the GPU (`arOnGpu`), the DOM overlay's changes, the pixel ratio, the layer, heat, heap |
|                                 | the GPU time of each kind of frame of either view (`viewerGpu`, `arGpu`)                                                                     |
| each change of the view shown   | `shown`: the home, the simple shapes or the camera alone, why, and how many AR frames the view before it lasted                              |
| the app, the commit, the device | `diagnostics.json`: the app's version (inside the app), the deployed commit, the user agent, cores, memory and screen                        |

- **Depth** is kept only where the matcher used it: the depth views of the walking localization and the reads of the
  older matcher's first fix and checks. There are no reads between them (`betweenChecksHz: 0`), and depth is paused
  between checks as without diagnostics.
- **A dropped frame** is an AR frame later than one usual frame time: the median of the session's first 30.
- **Late** is the time from the AR frame's own time to the start of its callback; **its work** the callback's time,
  with the AR home view drawn in it. A main thread busy elsewhere shows as late callbacks, our own work as long ones.
- **The home viewer** is the page's 3D view behind the AR session, **the AR home view** the home drawn over the camera.
  Both draw through `FrameLoop`; each counts its frames and its drawing time (`quality/renderCount.ts`), the CPU's part
  of a frame, not the GPU's. The AR home view draws every AR frame the compositor paces, without waiting for the GPU to
  finish the last one; **frames on the GPU** (`arOnGpu`, a second's mean and most) counts the frames not yet finished
  after each, itself included, so a growing queue shows as a mean above 2. A run recorded before it has none.
- **GPU time** (`viewerGpu`, `arGpu`) gives a second's frames of each kind, moving, refined, at rest and one that
  captured a room's light probe or reflections, with the GPU's time for them: from when the GPU could start a frame
  to when its fence was seen done, halfway between the look before and that one. A run recorded before it has none,
  and its report says "not recorded".
- **Why the view** is not the home: `no tracking` (the frame has no viewer pose and nothing is drawn), `no pose` (the
  localization gives no trusted position), `loading` (the home view is not mounted yet), `nothing drawn` (the home view
  drew nothing, as while its shaders compile) or `off` (no home view: the start is outdoors, or it failed).
- **Thermal state** comes from the app (`device.thermal`) every 5 s; outside the app it is unknown.
- **No location** beyond the home model's coordinates: no GPS, no geodata, no address. **No people**: no photo and no
  camera picture without **Include camera frames**; the api refuses a run that holds a video without it.

## When it is sent

At the end of the run: Walk goes back to Manual without waiting for the upload. The status line of Walk and the
Locate step say "Diagnostics sent" with the size and the day it is kept until, or why it was not sent. A run stops
logging at 15 minutes or 28 MB and is sent with what it holds.

## The api

All three routes need a signed-in identity (`signedIn`): the owner's session on the phone, an agent's site token.
The schemas are `@my-home/shared/diagnostics`, read by the page that sends and by the api.

| Route                                    | Does                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------- |
| `POST /api/homes/:homeId/diagnostics`    | takes one run as `application/zip`; `201` with the run's `DiagnosticsRun` |
| `GET /api/homes/:homeId/diagnostics`     | the home's runs, newest first, with their summaries and the limits        |
| `GET /api/homes/:homeId/diagnostics/:id` | the run's ZIP as it was sent                                              |

- **The check** (`readDiagnosticsRun`, the same on the phone and in the api): only the four entries above, all
  three of a run, `diagnostics.json` and `recording.json` in their schemas, the run of this home, a video only with
  the frames chosen. Anything else is `400`; another content type `415`; an unknown home `404`.
- **Size limit**: `DIAGNOSTICS_MAX_UPLOAD_BYTES`, 30 MiB (`413` above it); the web container's proxy takes 32 MB.
- **Retention**: `DIAGNOSTICS_RETENTION_DAYS`, 30 days, and at most `DIAGNOSTICS_MOST_RUNS`, 30 runs per home: the
  oldest goes when a newer one comes. Expired runs are deleted at each write and read; there is no job.
- **Storage**: the schema `diagnostics` (tables `runs` and `run_blobs`, migrations in `apps/api/diagnostics-migrations`)
  of the api's database. It is not backed up: a run is evidence for a few weeks, not user data.
- **A summary field added later** is filled in for the runs already stored by a migration of that schema, as null
  where the run did not measure it (`0001_summary_timings`: `workMs`, `viewerMs`, `arFrames`). The log of such a run
  keeps the lines of its build, which `pnpm locate:replay` does not read.

## For an agent

With `S=.claude/skills/my-home-environments/scripts` and the home `home`:

```sh
$S/site-curl.sh staging /api/homes/home/diagnostics | jq '.runs[] | {id, kind, startedAt, summary}'
$S/site-curl.sh staging /api/homes/home/diagnostics/<id> > /tmp/my-home-diagnostics/<id>.zip
pnpm locate:replay --diagnostics /tmp/my-home-diagnostics/<id>.zip
pnpm locate:replay /tmp/my-home-diagnostics/<id>.zip --map current --trajectory --live
```

- `--diagnostics` prints the device, the timings of every second summed up, the worst seconds, the changes of the view
  shown and why (a fallback back to the home within 3 frames is a flicker), and every correction
  (`locate/diagnostics-report.ts`).
- `--map current --trajectory` replays the walk's localization from the run's depth views in time order, as for a
  recording of the measuring page ([android.md](android.md#diagnosing-model-mismatches-with-replay)).
- Keep a run in a private temporary directory: never commit it, never attach it, a video or a frame of it to GitHub.
  Post measurements and causes, not the run.
