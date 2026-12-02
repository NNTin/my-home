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
  why nothing is measured on a generated image.
- The file is a PNG with C2PA metadata that marks it as generated.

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
