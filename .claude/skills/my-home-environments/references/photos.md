# Photos and photo requests

The owner photographs the real home from a known pose in the model (`docs/photos.md`). Use the photos when
refining the model, and **ask for a photo instead of guessing** when unsure about a wall, room, opening or
furniture. `--home` defaults to the first home.
To measure from photos (calibrating the camera, scale references, overlay screenshots at each pose), see
[my-home-photo-modelling](../../my-home-photo-modelling/SKILL.md).

- `photos.sh <env> list [filters]`: metadata as JSON, newest first. Filters: `--room ID`, `--level ID`,
  `--near X,Z,RADIUS` (metres on the plan), `--tag TAG`, `--request ID`, `--since TIME`, `--until TIME`,
  `--subject use:<useId>|type:<typeId>` (photos linked to that use or type; each photo lists its `subjects` with
  their name and `current`/`missing` status).
- `photos.sh <env> get <photo-id>`: one photo's metadata (pose, captured room, note, tags, sensor snapshot).
- `photos.sh <env> sensors <photo-id>`: whether the photo's heading was measured by the phone's compass or
  set by hand, with the raw sensor values. Trust a measured heading more, but mind its accuracy.
- `photos.sh <env> download [--dir DIR] [--thumbnail] <photo-id>... | [filters]`: saves `<id>.webp` and
  `<id>.json`. Use a temp or artifact directory, **never the repository**.
- `photos.sh <env> annotate <photo-id> [--note TEXT] [--tag TAG]... [--subject S]... [--no-subject S]...`: record
  what the photo shows; `--subject use:<id>` or `type:<id>` links it to a use or type, `--no-subject` unlinks.
- `photo-requests.sh <env> create --reason TEXT [--room ID] [--at X,Z] [--level ID] [--heading-deg DEG | --yaw RAD]
[--pitch RAD] [--subject use:<id>|type:<id>]`: ask the owner for a photo: where to stand, which way to look
  (degrees clockwise from plan north, `-z`) and what you need to see. The owner sees it on the phone as a target
  marker. With `--subject use:<id>`, `--room`/`--at` are optional: the server puts the request in the use's first
  room. The photo that answers it is linked to the subject.
- `photo-requests.sh <env> list [--status open|fulfilled|cancelled|all]`, `get <id>`,
  `close <id> [--photo PHOTO_ID]` (fulfilled by that photo; without `--photo`, cancelled).
- `photos-copy.sh <from-env> <to-env> [--since TIME] [--no-generated] [--dry-run]`: copies photos, and the
  images generated from them, between the environments' separate stores, for example `staging production`. Only
  when the owner asks; run `--dry-run` first. It skips what the destination already has (also in its trash) and
  never changes the source. A generated image is copied after its sources, keeps its id, and arrives as pending:
  the owner approves it again there. One whose source is not on the destination is listed as skipped; a rejected
  one is not copied; the usage-limit block and the recorded calls never are.

**Never delete or purge photos or photo requests.** There is no script for it on purpose: deleting is the
owner's action in the app. The only exception is test data you uploaded yourself in the same task. Photos
survive staging redeploys, so anything you upload stays until it is deleted.
