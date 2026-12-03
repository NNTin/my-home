# How Codex is called, and what the experiments showed

Measured on 2026-12-01 with Codex CLI 0.172.0, logged in with the owner's ChatGPT plan, from five generations
(one per kind and a second cleanup) on three of the owner's photos. The images were deleted afterwards.

## The call

```sh
codex exec --ephemeral --skip-git-repo-check --ignore-user-config --sandbox read-only \
  -C <temp dir> -c 'model_reasoning_effort="low"' --json -o <last message> -i <source.jpg>... - < request
```

- **The image tool is Codex's own** (`image_gen`, the feature `image_generation`). It takes a prompt and
  `referenced_image_paths`: the script attaches every source (`-i`) and names its path in the request.
- **The request** is `references/prompts/operator.md` around the kind's template: one tool call, the template
  verbatim, no shell, no second try, and a one-line answer (`OK`, `REFUSED: …`, `FAILED: …`). Codex's own image
  skill tells it to inspect a result and iterate; "exactly once" keeps a call to one generation.
- **The template** follows the labelled lines of Codex's own image skill (`Use case:`, `Input images:`,
  `Primary request:`, `Constraints:` …). For an edit of a photo (cleanup, geometry) the lines that matter are
  `Remove:` or `Draw:` and a long `Keep unchanged:` that names the camera, the framing and every fixed part.
- **Where the image lands:** `$CODEX_HOME/generated_images/<thread id>/exec-<uuid>.png`, never the working
  directory. The thread id is the `thread.started` event of `--json`; that stream names no image. The script
  moves the file out and removes the directory. With `--ephemeral` Codex keeps no session file.
- **No shell for Codex:** its sandbox cannot start on this machine (no user namespaces for bubblewrap), so it
  could not copy the file anyway. `read-only` and "no shell" make that explicit.
- **`--ignore-user-config`** keeps the user's MCP servers and reasoning effort out of the call; a low effort is
  enough to pass a prompt on. `MY_HOME_CODEX_MODEL` names a model; otherwise Codex's default.
- **Time:** 46 to 60 seconds a call.

## After the call

- **Checks:** a cleanup and a geometry image must have the photo's shape (within 3 %), a texture must be square,
  and a cleanup must pass `scripts/structure-check.sh`. A result that fails is deleted and recorded as
  `rejected-by-check`.
- **Upload:** `POST /api/homes/<home>/generated-images` on staging with the kind, the template, the prompt, the
  sources and the parameters ([photos.md](../../../../docs/photos.md#generated-images)). The script chooses the
  id (`ai-<uuid>`) before the upload and prints it: when the answer is lost on the way, the image is found under
  that id and no second copy is made. A geometry image's model render is uploaded first, as a `model-render` without sources (its
  `params` hold the photo's id and pose, the viewport and the deployed commit), and then named as the geometry
  image's second source.
- **Every call is recorded** on staging (`POST /api/image-generation/attempts`) with its outcome, and counted
  for the daily cap from there.
- **A failed upload** keeps the image and its metadata in a temp directory; `ai-image.sh staging upload` sends
  them later without a Codex call.

## The structure check

`structure-check.sh <photo> <result>` scales both to 384 px, takes their edge maps (Canny) and measures which
share of the result's edges lies within 5 px of an edge of the photo, above the share chance alone would give
(the area the photo's widened edges cover). Removing things lowers nothing; edges where the photo has none do.

Measured on 2026-12-02 on one real cleanup (`ai-2ce4c31d-cb7b-401c-bb0f-26c136abfdff`) and its photo:

| Compared with                            | Score          |
| ---------------------------------------- | -------------- |
| its own photo                            | 0.89           |
| the result shifted by 1.4 % of its width | 0.89           |
| the result turned by 4°                  | 0.65           |
| the result shifted by 3.7 % of its width | 0.62           |
| the result zoomed in by 8 %              | 0.42           |
| the result mirrored                      | 0.29           |
| two other photos of the same shape       | 0.12 and -0.03 |

The minimum is **0.6** (`MY_HOME_AI_IMAGES_STRUCTURE_MIN`): below the one real pair with room to spare, above a
visible zoom. It is set from a single pair, because a wrongly rejected image costs a Codex call and a wrongly
accepted one still needs the owner's approval. Every cleanup stores its score (`params.structure`), so the
minimum can be set again from the stored images once there are more.

## The results

| Kind         | Source                              | Result                                                                                                                                                                                                        |
| ------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| cleanup      | a room with loose items about       | 1086x1448 from 1920x2560: the same shape, framing and perspective. The loose items are gone; walls, ceiling step, window, radiator, furniture, rug and wall decoration are kept. The bedding was removed too. |
| perspectives | a piece of furniture, things on it  | 1448x1086, a 2 x 2 sheet (front, right, back, top) of the piece alone: doors, knobs, open compartment and shelf as in the photo. The back, the top and the legs' shape are plain guesses.                     |
| texture      | a 580x460 crop of a floor           | 1254x1254, flat and evenly lit; tiled 2 x 2 it shows no seam. More saturated than the floor, and the pattern's scale is a guess. Small stray objects in the crop were left out.                               |
| geometry     | the same room photo, items included | 1086x1448: floor green, two walls blue and violet, ceiling yellow, white edge lines with corner dots, also along the ceiling's step, the window outlined red, furniture and loose items orange.               |
| geometry     | the same photo and a model render   | 1086x1448 (`geometry@2`, 2026-12-02): the same drawing, on the photo's edges. The render showed the room's corner elsewhere and no furniture; the result followed the photo in both.                          |

- Every first attempt was usable: nothing was generated twice.
- A fifth image, made with the finished script, checked `--keep`: a cleanup that named two things to keep kept
  both, removed the loose items around them and emptied the open shelves next to them.
- The result keeps the source's **aspect ratio** and has about 1.5 megapixels whatever the source's size. The
  script therefore checks the shape (within 3 %), not the size, of a cleanup and a geometry image, and that a
  texture is square.
- Every image is **redrawn**, also where nothing was to change: edges sit near the photo's, not on them. That is
  why a point taken from a generated image is located again on the photo it came from.
- The file is a PNG with C2PA metadata that marks it as generated.

## A room in three images

Measured on 2026-12-03 on the kitchen, from three of the owner's photos of that day: eleven generations, every
one usable at the first try. The first three were made to model from; the other eight compared prompts, one
generation each, so a difference between two of them is one sample, not a rate.

| Kind         | Template         | Image                                     | Result                                                                                                                                                                           |
| ------------ | ---------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| cleanup      | `cleanup@1`      | `ai-cf8bd2da-261f-446c-83ea-985dee527876` | Structure 0.96. Runs, shelf, rail, wall cabinet, window and floor in place. Gone with the mess: the shelf's contents, the small appliances. A rack came back as a wall grille.   |
| cleanup      | `cleanup@2`      | `ai-2f534f0e-9896-4a0b-9ba8-1eb8c17ca923` | "Never put another object or a fixture in the place of a removed item." 0.96. No better: the grille again, and hooks drawn on the rail.                                          |
| cleanup      | `cleanup@3`      | `ai-3f50d049-6820-4985-87af-b809f6087efe` | A list of fixtures never to draw, and "complete a hidden fixture only as far as it is visible". 0.96. No better: the grille again, the sink as one plain bowl.                   |
| cleanup      | `cleanup@4`      | `ai-b63b4070-1a98-4f24-ab4a-91c4e70f1d57` | Racks, kitchen tools and "things hanging on hooks and rails" added to Remove. 0.84. Worse: the grille again, and the rail itself removed.                                        |
| perspectives | `perspectives@1` | `ai-a91e0a66-6ad9-4be3-be1a-25a6034f3c99` | Two photos of the sink; top, front, left, right. Bowl, drainer, knob and tap as in the photos; the drainer's grooves and the bowl's depth are guesses.                           |
| perspectives | `perspectives@2` | `ai-d102dbf1-64c3-4368-a40b-5b13a893ff68` | "Every part … at the same place … in every other view." The spout runs along the back in the top view and forwards in a side view.                                               |
| perspectives | `perspectives@3` | `ai-02e85d7d-685f-4910-a291-2aed335ab226` | "The projections of one engineering drawing … decide the parts once, then draw each view." The spout swings over the bowl as in the photos, in all four views. **Kept.**         |
| geometry     | `geometry@2`     | `ai-4b6e2b1a-c6a0-4a46-9366-df9f74e99f68` | Over the first cleanup, with a model render. It followed the cleanup, not the render. One outline per piece; the grille got one too.                                             |
| geometry     | `geometry@2`     | `ai-abb3939d-cee2-442e-adf3-6cb45ca7e79b` | The same again, replacing it, with the photo named as a source. The same drawing; the wall's two parts divided by a line.                                                        |
| geometry     | `geometry@2`     | `ai-cf79e2aa-317c-4210-b824-3186d7e71239` | The photo itself. Edges and fixed pieces right and nothing invented, but every loose item outlined as well: the pieces are hard to find among them.                              |
| geometry     | `geometry@3`     | `ai-b28ecf83-d9ad-46f0-bdd7-5a34e7d99b0b` | The photo itself, "loose items get no outline and no colour". Only runs, shelf, rail, wall cabinet, sink, hob, microwave, bin and lamp outlined. The best of the four. **Kept.** |

- **Cleanup stays `cleanup@1`.** What a cleanup gets wrong is not for want of a rule: it reads a wire rack at a
  wall as a grille and keeps it, and it draws a covered tap from imagination, whatever the prompt forbids. A
  longer Remove list takes real fixtures with it. `cleanup@2` to `cleanup@4` exist only as these three images.
- **Geometry is `geometry@3`**, and its first use is the photo, not the cleanup: it adds no invention of its own.
- **Perspectives is `perspectives@3`**; `perspectives@2` exists only as its one image.
- What the images settled for the model: the rail is short and sits over the sink, the wall has a splashback
  strip, the shelf passes beside the wall cabinet, and the sink has a tray drainer with a knob and an angular
  tap. Every size and position came from the photos with `measure.py`.
- Staging was redeployed by another branch during two of the runs: the model render timed out twice (no call
  spent; `MY_HOME_SLOW=4` got through), and one upload met a 502 and went up afterwards with `upload`.
- Not tried: a `cleanup` with `--keep` naming the appliances, and a cleanup that is given a second, close photo
  of a covered fixture as a reference.

## The usage limit

- `account/rateLimits/read` of `codex app-server` (JSON-RPC on stdin) reports the plan's limits without a model
  call: `ordinaryUsageAllowed`, and per window (5 hours, a week) `usedPercent` and `resetsAt` (epoch seconds).
  The script reads it before a call and stops when usage is not allowed.
- **The percentages do not say how many images are left.** The 5-hour window went from 71 to 73 % over the four
  images, while other sessions used the plan too; whether the image tool has a limit of its own is not shown.
  Hence the daily cap.
- When the limit is hit, a session's log shows the error `usage_limit_exceeded` with "You've hit your usage limit
  … try again at 5:47 PM." The script takes the reset time from that sentence, else from the account's `resetsAt`,
  else blocks for one hour and marks the time as estimated.
- **Not verified:** no limit was hit in the experiments, so how `codex exec --json` words a limit on the image
  tool alone is unknown. The script treats any failed call that mentions a usage limit, a rate limit or "too many requests" as one. Correct
  this section and the script's test when the first real limit shows its shape.
