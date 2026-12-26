# Uses, placements and colours

A **use** is one piece in a home: an opening, roof window or gate from git (`data/homes/`), or a furniture
**placement** stored in the database (`docs/userdata.md`). Uses keep the basic parameters they change (colours,
some sizes, within the type's limits), and every change is recorded in the use's history with its actor and can
be undone. Placements, overrides and notes come from the **seed in git** (§ The seed): an edit on an environment is
a **draft** until it is exported into a pull request, and the next deploy (a merge to `main`, a tag or a dispatch, on staging) overwrites
it. So agents edit them on **staging** and export; production follows on the merge's deploy (edit production only
when asked, and export that too).

The viewer's furniture **is** the home's placement set (one per home; `docs/furniture.md`), and
opening overrides render in the house: a change made here shows up in the viewer (when its tab becomes visible
again). `/?home=<id>&focus=<useId>` frames and selects a use, e.g. to screenshot an override:
`screenshot.sh staging --path '/?focus=<useId>&hints=off'`.

The **piece page** of a type (`/catalog/<kind>/<typeId>`, `docs/catalog.md`) lists every use in the environment
with its overrides, history (with one-click Undo), photos, notes and photo requests, and edits each use's basic
parameters. To point the owner at one use in an issue or PR, link its row:
`https://home-staging.nntin.xyz/catalog/openings/window.casement#use=souterrain-kitchen-window`
(`#use=<useId>` opens and scrolls to it; `?home=` picks the home when ids repeat).

- `uses.sh <env> whoami`: the actor the api records for this token (`agent`, source `identity` on deployed hosts).
- `uses.sh <env> types`: the catalogue types with their parameters (tier `basic` = changeable per use, limits).
- `uses.sh <env> list [--type TYPEID] [--status ok|needs-attention] [--include removed]`: where-used. Git uses
  with their overrides, placements, and orphans (an override whose opening left git, a placement whose type,
  level or room is gone) with `problems`.
- `uses.sh <env> place --type furniture.bed --level ID --at X,Z [--rotation-deg D] [--mount M] [--elevation-cm CM]
[--param k=v]... [--name TEXT]`: the server picks the id (`<apartment>-<type>-<n>`, never reused), the name
  ("Bedroom · Bed") and the room. `--mount floor|wall|ceiling` and `--elevation-cm` (the bottom's height above the
  floor) default to the type's; a wall piece's back must touch a wall face (else it needs attention: "hangs on no
  wall"), a ceiling piece hangs at the ceiling over it. `move <id> [--at X,Z] [--rotation-deg D] [--mount M]
[--elevation-cm CM]` changes any of them.
- `uses.sh <env> set <useId> --param k=v [--param k=v]... [--clear k]...`: a placement's params or an opening's
  override (colours `#rrggbb`, lengths in metres). `move <id> --at X,Z [--rotation-deg D]`, `rename <id> TEXT`.
- `uses.sh <env> remove|restore <placementId>`: to the trash (purged with its history after 30 days) and back.
- `uses.sh <env> history <useId>`, `uses.sh <env> undo <useId> <entryId>`: undo is field by field; it refuses
  (409) when a field changed again later or the entry was already undone. An undo can itself be undone.

Every write reads the current version first; a 409 means someone changed the use in between: list again.

Notes (free text, `docs/userdata.md` § Notes; ids with a `.` are types, others uses of `--home`):

- `uses.sh <env> notes <useId|typeId>`: oldest first. Type notes are environment-wide.
- `uses.sh <env> note-add <useId|typeId> TEXT`, `note-edit <noteId> TEXT`, `note-delete <noteId>` (soft). Notes have
  no history or undo. Notes are the owner's: write one only when asked. `note-delete` deletes notes only, **never photos**.

## The seed

`data/homes/<home>.seed.json` (`home.seed.json` for "Our home") holds the home's active placements with their
basic params, the opening overrides and the notes (on its uses and on types), in a canonical format: sorted by
id, fixed key order, so a diff shows only what changed. CI validates it against the catalogue and the home's
opening ids. Not in it: history, issued ids, photos, photo requests and the home settings (the declination).

Every deploy's release job makes the environment match the seed of the deployed commit, in one transaction:
missing placements are created with the seed's ids (never re-issued), changed ones are updated, a seed placement
in the trash is restored, and **active placements that are not in the seed go to the trash** (restorable for 30
days); overrides are set or emptied; notes are created, overwritten or soft-deleted. Every placement and override
change is in the use's history as actor `system` named `seed` and can be undone until the next deploy. An unchanged seed
changes nothing. Photos and their links survive, as ids are stable.

- `seed.sh <env> export`: the environment's state as a seed file, on stdout. The workflow: **place on staging →
  `seed.sh staging export > data/homes/home.seed.json` → PR → merge → production follows on its deploy.** Export
  right after placing: staging is shared, and the next deploy replaces unexported edits with its commit's seed.
  The export holds every worker's edits: commit your own entries from it
  ([workflow.md](../../my-home-photo-modelling/references/workflow.md#beside-other-workers)).
  It then checks the geometry of what it exported against `data/homes/<home>.json` (`docs/furniture.md` § The
  geometry check) and prints each finding on stderr: exit 6 when a placement cannot stand where it is (in a wall, in
  another piece, on no wall), exit 1 when the check cannot run. Move it on staging and export again; never edit the
  JSON around the check. `--unchecked` is for a reader that only compares the text (`staging-checks.sh`).
- `seed.sh <env> diff [--file PATH]`: a unified diff from git's seed (`-`) to the environment (`+`); exit 0 none,
  5 drift. After a deploy it is empty; anything else is an unexported edit.
- `seed.sh <env> --allow-write import [--file PATH]`: applies a seed now, as a deploy would (`PUT
/api/homes/<home>/seed`, history by `system` named `seed import by <who>`). Only when the owner asks;
  the next deploy applies git's seed again.

## Test data

There is no test home on a deployed environment: **never write test data there** (the mock home is gone). Every
browser smoke is read-only: it refuses writes, or answers them inside the browser. `uses.sh` refuses its write
commands without `--allow-write`, which is for a change the owner asked for in "Our home", never for a test. API
write tests run in CI (the unit tests on PGlite or the CI Postgres, and the docker job's place → set → history →
undo → remove round trip on a throwaway stack).
