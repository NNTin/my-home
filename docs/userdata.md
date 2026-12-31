# User data: placements, overrides and history

The piece catalogue (`packages/shared/src/catalog/`) defines **types**: a casement window, a bed. A **use** is one
piece in a home. This page is about the uses people change on a deployed environment, and how those changes are
stored, recorded and undone. The api is in `apps/api/src/routes/{catalog,uses,placements,opening-overrides}.ts`,
the shapes in `packages/shared/src/model/userdata.ts`, and the agents' script is `uses.sh` (skill
`my-home-environments`).

## What lives where

| What                                                         | Where                                  | Changed by                      |
| ------------------------------------------------------------ | -------------------------------------- | ------------------------------- |
| Piece designs (types, parameters, limits, geometry)          | git: `packages/shared`, `apps/web`     | pull requests                   |
| House structure, incl. every opening with its id, type, name | git: `data/homes/*.json`               | pull requests                   |
| Furniture placements (one set per home)                      | database: `userdata.placements`        | the seed in git; edits per env. |
| Basic-parameter overrides of the openings (colour, sashes …) | database: `userdata.opening_overrides` | the seed in git; edits per env. |
| The history of every change, with its actor                  | database: `userdata.history`           | written with every change       |
| Every furniture id ever issued                               | database: `userdata.issued_ids`        | written with every placement    |
| Notes on types and uses (§ Notes)                            | database: `userdata.notes`             | the seed in git; edits per env. |
| Home settings: the magnetic declination (§ Home settings)    | database: `userdata.home_settings`     | the owner and agents, per env.  |

Placements, overrides and notes are **versioned in git** as the home's seed (`data/homes/home.seed.json`,
[deployment.md](deployment.md#the-seed-comes-from-git)): every deploy makes the database match it, with history
rows by actor `system` named `seed`. What the owner and agents change on an environment is saved there at once, and lost at the
next deploy unless it is exported (`seed.sh <env> export`) into a pull request. The exception is a home whose layout is
[app-managed](#layout-revisions): a deploy leaves its placements, overrides and notes as they are in the database.
[What survives a deployment](deployment.md#what-survives-a-deployment) has both cases.

A use stores only the **basic** parameters it changes; the type's defaults fill in the rest
(`effectiveParams`). Design parameters cannot be overridden per use. Staging and production have separate
databases, so their placements and overrides are separate too. Opening overrides are keyed by the opening's
stable id from git (an opening, roof window, outbuilding opening or gate); the id never changes
(`docs/home-model.md` § Naming).

## Tables

All in the schema `userdata`, created by `apps/api/userdata-migrations/0000_create_userdata.sql`,
`0001_create_notes.sql`, `0002_home_settings.sql`, `0003_imports.sql` and `0004_placement_mounting.sql`:

| Table               | Key                 | Holds                                                                                                                  |
| ------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `placements`        | `(home_id, id)`     | type, name, level, room, position (`x`, `z`), `rotation_y`, `mounting`, `elevation`, `params`, `version`, `removed_at` |
| `opening_overrides` | `(home_id, use_id)` | the type the override was written for, `params`, `version`                                                             |
| `history`           | `id` (uuid), `seq`  | use, kind (`placement`/`opening`/`home`), action, actor, actor source and name, `before`, `after`, `undoes_id`         |
| `issued_ids`        | `(home_id, id)`     | every placement id handed out                                                                                          |
| `notes`             | `id` (uuid)         | `home_id` (null for type notes), subject kind and id, `body`, created/updated by and at, `deleted_at`                  |
| `home_settings`     | `home_id`           | `magnetic_declination` (a Bearing; null = git's value), `version`, `updated_at`                                        |
| `imports`           | `(home_id, source)` | one row per home and source of a one-time import, with `at` and `detail`; no import writes one now                     |
| `schema_migrations` | `tag`               | the schema's migration journal                                                                                         |

There are no foreign keys into `public` (a `drop schema public cascade` would silently drop them) and no CHECK
constraints: enum values (actions, actors) are validated by the api, so adding one needs no migration.

## Persistence

**History, issued ids and home settings survive every deploy of every branch**, like photos; placements,
overrides and notes of a Git-managed home are made to match the deployed commit's seed (§ What lives where). Every deploy runs the release job
([`apps/api/src/db/release.ts`](../apps/api/src/db/release.ts), `dist/release.js`): on staging the reset
([`apps/api/src/db/reset.ts`](../apps/api/src/db/reset.ts)) drops only `public` and `drizzle`; then
`database.migrate()` runs the `public`, `media` and `userdata` migrations, in that order, and the homes are synced
from git (`docs/deployment.md` § Homes come from git). `apps/api/test/userdata-persistence.test.ts` and
`release.test.ts` cover the reset and the sync, and the CI docker job runs the real `dist/release.js` with a
placement and a declination in place (the seed sync trashes the placement, a history entry by `system` named `seed`, and keeps the
declination); `seed.test.ts` covers the seed sync, its idempotency and the export → import → export round trip.
A seed whose placement cannot stand where it is (in a wall, in another piece, on no wall) is applied all the same and
reported: `geometry` in the import's answer, a warning per finding in the release log
([furniture.md](furniture.md#the-geometry-check)). CI is what refuses it.
Nothing deletes user data except the trash purge below (the seed sync only trashes and soft-deletes).

### Migrations: expand-only

The same rules as for `media` ([photos.md](photos.md#migrations-expand-only)), because pull requests deploy to the
one staging database in any order:

- **Add only**: new tables, new columns, new indexes. Never drop or rename anything, never make a column
  stricter, never rewrite or delete rows.
- **Idempotent statements**: `create table if not exists userdata.…`,
  `alter table userdata.… add column if not exists …`, `create index if not exists … on userdata.…`, separated by
  `--> statement-breakpoint`.
- A **new column is nullable or has a default**, because older code does not write it.
- New code must also run **without** a column it added being filled by older code (treat `null` as "unknown").
- **Migration files are immutable once applied**, even before merge: never edit or delete them. Add a new
  expand-only migration for corrections (`NNNN_what_it_adds.sql`).
- No foreign keys into `public`, no CHECK constraints.

Both schemas use one migrator, `migrateSchema(db, { schema, folder, lockKey })`
([`schema-migrate.ts`](../apps/api/src/db/schema-migrate.ts)): it applies every file whose name is not in
`<schema>.schema_migrations`, in name order, and ignores journal entries it does not know. `userdata` uses the
advisory lock `7216002` (`media`: `7216001`). Under that lock, all known tags must match their stored checksums
before any pending SQL runs. A mismatch fails with the schema and tag: restore the original migration file and
put corrections in a new expand-only migration. Unknown tags remain untouched; the migrator never repairs the
journal, replays changed SQL or resets the schema. A test lints the migration files for the rules above.

### Backups

Production's daily dump includes every schema. Staging's dump covers `media` only
([deployment.md](deployment.md#databases-and-backups)).

## Actor

Every change records **who** made it: `owner`, `agent` or `system` (the release job and imports; the seed's changes
are `system` with the name `seed`, or `seed import by <who>` for an import), with the source of that knowledge (`apps/api/src/core/actor.ts`):

1. `identity`: on the deployed hosts Traefik's forwardAuth sets `X-Authentik-Username` (and replaces any copy a
   client sent); nginx passes it on to the api. A username listed in `AGENT_USERNAMES` (comma-separated, default
   `nntin-bot`; chart value `api.agentUsernames`) is an `agent`, any other the `owner`.
2. `declared`: without an identity header, `X-My-Home-Actor: owner|agent` (local dev, tests, the CI smoke). The
   skill scripts always send `agent`; on the deployed hosts the identity wins.
3. `default`: neither header: the `owner`.

`GET /api/whoami` returns `{ username, actor, actorSource }`, so the mapping can be checked with the agent token
(`uses.sh staging whoami`) and in the owner's browser.

## Writes, versions and history

Every write runs in **one transaction** with its history row, and bumps the use's `version`. A write carries the
version it read; a stale one is a `409` (`Conflict`: `currentVersion`, `conflicts`). A write that changes
nothing (the same params, name or position again) writes nothing: no new version, no history.

### The write path

One module holds every transaction, row lock and conflict clause of the api: `apps/api/src/write/index.ts`. A
store states what changes and the module does the rest, in this order:

1. opens the transaction;
2. runs the store's scope check, `within` (the home is there: `requireHome`), so a row of another home is never
   read or written;
3. locks the row (`select … for update`);
4. refuses a row that is not there, unless the store says a missing row is the first write;
5. compares the version the caller read with the row's (`0` when there is none): a stale one is a `Conflict`;
6. asks the store for the change: nothing, an insert or the columns to set;
7. writes it. An update bumps `version` and `updatedAt`. An insert is `on conflict do nothing`: of two first
   writes at once one wins, and the other finds nothing inserted and gets the same `Conflict`
   (`currentVersion: 1`);
8. writes the history row the store describes (`record`), in the same transaction.

`versionedWrite` takes all of this as one object, and each part is a required field: a store cannot leave a step
out. One part is optional, `check`: what a store refuses before the version is compared (a placement in the
trash).

The parts are also there alone, for a write that is not one versioned row:

| Function         | What it is for                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `atomically`     | a transaction                                                                             |
| `snapshot`       | a read-only transaction at one point in time (an export)                                  |
| `lockRows`       | `select … for update` (the rows of a home before the seed is applied)                     |
| `insertIfAbsent` | `insert … on conflict do nothing` (an issued id, a link)                                  |
| `writeLocked`    | steps 6 to 8 on a row that is locked already (each row of a seed, the row an undo resets) |

### The save path of the page

The page saves through one module, `apps/web/src/save`, and nothing else decides what a failed write means or
when to try again.

| What                 | For                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `attempt(write)`     | one write from a button: it answers `{ saved }` or `{ failure }`, by kind, and never throws |
| `saveLoop({ next })` | a queue of changes: `PlacementSync` gives it one piece of work at a time                    |

What the loop guarantees, tested in `save/loop.test.ts`, and for its one caller, `PlacementSync`, in
`placements/sync.test.ts` and `placements/sync.property.test.ts`:

- one request is in flight at a time, and an edit made meanwhile is saved after it;
- only `offline` is tried again (`retryMs`, a timer of the loop's scope);
- a `signed-out` change is kept and nothing is tried meanwhile; it is saved once the sign-in is back;
- a `refused` change is handed to its owner, which shows the reason; the changes after it are still saved;
- a `conflict` or a `gone` row is handed to its owner, which reloads it;
- `close()` ends its scope: no timer fires and nothing starts after it.

### The lint rules

The plugin `writes` (`tools/eslint/writes/`, one file and one test per rule) holds both sides. Every rule is an
error in `pnpm lint` (the commit hook and CI's `check` job), has no options and no list of exceptions, and its
message names what to use instead. Each test fails the rule on the code of a past mistake and passes it on the
code as it is now.

| Rule                          | Where                                             | What it fails                                                                        |
| ----------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `writes/only-in-write-module` | `apps/api/src`, but `write/`                      | `.transaction(`, `.for('update')`, `.onConflictDoNothing(` / `DoUpdate(`             |
| `writes/no-tables-in-routes`  | `apps/api/src/routes`                             | an import of `drizzle-orm` or of a `db/*schema` file: a route calls a store          |
| `writes/no-status-literals`   | `apps/api/src`, but `core/errors.ts`              | the literals `404`, `409` and `412`                                                  |
| `writes/no-failure-status`    | `apps/web/src`, but `api/` and the tests          | `instanceof ApiRequestError`; `.status`, `.body` of a caught error                   |
| `writes/only-in-save-path`    | `apps/web/src`, but `api/`, `save/` and the tests | a write of the api module that is not handed to the save path; a `fetch` that writes |
| `writes/no-disable`           | `apps/api/src`, `apps/web/src`                    | an `eslint-disable` of one of these                                                  |

`only-in-save-path` reads a call as a write when it is on something imported from `api` (or on an `api`, a
`client` or a `…Api` that was handed in) and its name is not one of the reads (`list`, `get`, `history`,
`usage`, `whoami`, `poseHistory`, `requests`, `trash`, `imageUrl`, `thumbnailUrl`, `fetchHome`, `fetchHomes`,
`fetchBootstrap`, `failureOf`, `deployedCommit`): a new method is a write until it is listed as a read. Such a
call is allowed inside an argument of a function imported from `save`: `attempt(() => …)`, `work({ run })`. The photo
upload is no exception: it goes through `attempt` like every other write.

### Failures

A request the api refuses says what the refusal means in its body, in `kind`. The schemas are in
`packages/shared/src/model/failures.ts`, and the api builds every such body in `apps/api/src/core/errors.ts`
(`conflict`, `gone`, `notFound`, `refused`): a route or a store throws one, and names it in its response schema
with `...fails.conflict`, `...fails.gone` and the others.

| `kind`     | Status                  | Body, besides `statusCode`, `error`, `message` | What the page does                     |
| ---------- | ----------------------- | ---------------------------------------------- | -------------------------------------- |
| `conflict` | 409                     | `conflicts`, and `currentVersion` of a row     | reloads the row and says so            |
| `gone`     | 404                     |                                                | drops what it had of the row           |
| `refused`  | 400, 403, 413, 415, 422 | `reason`, and `issues` when it has them        | stops, keeps the draft, shows `issues` |

`reason` is `invalid` (400), `forbidden` (403), `too-large` (413), `unsupported` (415) or `unfit` (422: the
request is well formed and the house refuses it). No answer and a 5xx have no kind: the page calls them
`offline` and tries again.

**Signed out.** The sign-on in front of the site answers a request without a valid session with a redirect to
its login page, on another host. A browser that follows it from a `fetch` blocks it (CORS) and logs an error, so
the page never follows one: every request of `api` is sent with `redirect: 'manual'`, and the opaque redirect it
gets back is the failure `signed-out`. From then on `api/session.ts` knows the page is signed out: a request fails
at once without going out (no polling, no refetch reaches the network), the save path keeps its drafts and waits,
the page shows the signed-out notice (below) with **Sign in again** (which opens the site in a new tab, so nothing
of this page is lost), and drops its manifest link. An answer to a request that was sent before the page learned
this (a texture still on its way, a cached file) does not sign it in again. When the page is shown or focused
again, it asks `/api/whoami` once. A successful answer lets the page refresh the furniture and opening overrides and resume saving drafts.
A photo upload (an `XMLHttpRequest`, which
cannot refuse a redirect) asks `/api/whoami` first. The finish textures load the same way.

**The signed-out notice** (`overlay/SignedOut.tsx`) is the same on every page, `App` draws it before the page:
one paper bar at the top, "Your sign-in has expired. Sign in again to continue." and **Sign in again**, nothing
technical. It never lies over a page: it writes its height to `--signed-out-height`, and the page starts below it
(`#root`'s padding, the viewer's height, a page header's sticky top). A viewer whose sign-in had expired before the
first load has nothing else to show: the page is empty paper and the notice is a card in its middle. Once the
sign-in is back it loads the home by itself. What the
panels say about kept changes is theirs ("Signed out: changes kept in this browser until you sign in again").

The page decides what a failed request means in one place, `failureOf` in `apps/web/src/api/index.ts`. It reads
`kind` from the body, and falls back to the status for a body without one: an api of the version before, a
proxy's error page.

The fields a page of the version before reads are still in the body, beside `kind`: `statusCode`, `error`,
`message`, `issues`, and `currentVersion` and `conflicts` of a `409` on a use (the `UseConflict` schema). They
stay until no deployed page reads them.

| Route                                              | Notes                                                                                                       |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `GET /api/catalog/types`, `GET /api/catalog/usage` | the catalogue; per type, the git uses of every stored home plus the active placements                       |
| `GET /api/homes/:homeId/uses[?typeId=&status=]`    | where-used: git uses with their overrides, active placements, orphans                                       |
| `GET/POST /api/homes/:homeId/placements`           | `?include=removed` lists the trash too                                                                      |
| `PATCH/DELETE /api/homes/:homeId/placements/:id`   | `DELETE ?version=` moves it to the trash; `POST …/:id/restore` brings it back                               |
| `GET /api/homes/:homeId/agent-spots`               | `{ spots, agents }` of the Agent HQ, from the active placements ([agent-hq.md](agent-hq.md#activity-spots)) |
| `GET /api/homes/:homeId/opening-overrides`         |                                                                                                             |
| `PUT /api/homes/:homeId/opening-overrides/:useId`  | `{ version, params }`; `version: 0` creates; an empty `params` keeps the row                                |
| `GET /api/homes/:homeId/uses/:useId/history`       | newest first, with `changes` texts, `undoneById` and `canUndo`                                              |
| `POST …/uses/:useId/history/:entryId/undo`         | `{ entry, use }`                                                                                            |

- **Placements**: the type must be a furniture or fixture type (kinds `furniture` and `fixtures`: lights,
  the radiator) and the level must exist; params are validated with the
  type's limits (400 with path-based issues). `mounting` and `elevation` default to the type's; a mounting the
  type does not allow, or an elevation under the ceiling, is a 400, and a piece reaching above the ceiling over it
  a 422 ([furniture.md](furniture.md#mounting-walls-and-ceilings)). A row that holds neither has `floor`
  and 0 (the columns' defaults). The server derives the room from the position (`roomAt`) and
  assigns the id and the name. A size change that pushes a footprint that fitted its room out of it is a 422;
  pieces already reaching outside are not rejected.
- **Opening overrides**: the use must be in the current model (404). Params are validated against the use's
  **current** type, and counted parts (sashes, leaves) must fit its hole (422).

### Ids and names of new furniture and fixtures

- **Id** `<apartment>-<type>-<n>`, e.g. `souterrain-bed-1`: the apartment of the room at the position without its
  `apt-` prefix (outside any apartment: the level id), the type id's variant, and 1 + the highest `n` of that
  prefix in `issued_ids`. Ids that clash with a home-model id are skipped; ids stay within 64 characters. The id
  never changes and is **never reused**, not after a purge nor after the piece moves to another apartment.
- That makes the id the **stable handle of a fixture**: each placed downlight is its own placement
  (`souterrain-downlight-3`), kept through moves, edits, renames and the trash, so a smart-home link can
  refer to it by id. Replacing a light by removing it and placing a new one gives the new one a new id; to keep
  the link, move or edit the existing placement instead. Type ids never change once used, either.
- **Name** `<Room> · <Type>` ("Bedroom · Bed"), outside any room `<Level> · <Type>`; when the name is taken in the
  home, the next free number is appended ("Bedroom · Bed 2"). Names can be changed at any time.

### Undo

An undo is a **field-level revert**: the fields an entry changed (each parameter is its own field) go back to the
entry's `before`, but only if they still have the entry's `after` value. Otherwise it is a `409` listing the
fields that changed again later; undo the later change first. The undo is itself a history row (`action: undo`,
`undoes_id`), so it can be undone (a redo). Undoing a creation moves the placement to the trash; undoing a
removal restores it. An entry can be undone once: a unique index on `undoes_id` turns a double click into a 409.

### Where-used and orphans

`GET …/uses` marks a use `needs-attention`, with `problems`, when:

- an override's use is no longer in the model (an orphan; never deleted);
- the opening's type changed in git since the override was written (`type changed from window.casement`), and
  overrides that do not fit the new type are listed as `ignored: …` (writing the override again adopts the new
  type);
- a placement's type, level or room is gone, a wall piece's wall is gone or moved ("hangs on no wall"), or a
  ceiling piece is outside every room;
- the effective values do not fit (sashes for the hole, a footprint for its room, a piece under its ceiling).

## How a change is saved

There are three ways, and every editor names its own with one line under its heading (`SavingTag`):

| Way                                  | Where                                                                                                    | The line                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| a draft, saved by the review         | layout geometry (walls, openings, rooms): **Edit layout** and the layout review                          | "A change here stays a draft until reviewed" |
| saved at once, with history and undo | furniture: the viewer's Edit mode (its Furniture panel), a use's editor and **Place…** on the piece page | "Saved at once, and History can undo it"     |
| saved at once, with no undo          | notes and photo links on the piece page, a photo's note and tags                                         | "Saved at once, with no undo"                |

Furniture is never a draft: each change of a piece is written at once, through the save path above, and the
viewer's `Ctrl+Z` undoes it through the server's history ([furniture.md](furniture.md#history-and-undo)). The
viewer's status (the furniture panel, the badge in the stage tools and the line in Tools) reads "Saving…" while a
furniture change is on its way, "Draft: review to save" only while it holds a layout draft, and "All changes saved"
when it holds neither.

## Layout revisions

In the viewer, Edit mode keeps geometry changes (walls, openings, rooms) in a draft; furniture is saved at once
and is never part of a proposal. **Edit layout** sits in
the edit toolbar at the bottom right, beside **+ Add**. The layout draft is a list of
[layout operations](#layout-operations): each drag or typed value adds one (repeated edits of the same
thing merge), the 3D draft shows them as they would be saved, and **Undo last layout change** removes
the last one. Select a room on the floor plan and drag a square handle to move that side; the wall
behind it, the rooms on its other face and the walls that meet it follow. A side on an exterior wall
does not move. Drag a door or window along its wall, or either end of a selected one to change its
width. A drag stops where the change would be refused (see the limits below) and the line above the
plan says why. Open **Dimensions and AR import** for exact values: a room's sides move in 5 cm steps,
an interior wall takes a thickness, a door or window its offset, width, height, sill and host wall; a
value that would be refused is not applied and its reason shows under the field. The same section loads
a proposal from repeated AR walks.

In **Review changes**, both 3D views use the same floor and camera, and a list says what else the
change moves and which ceilings, stairs and furniture to check. Drag, pan or zoom (mouse
wheel) in either view. The level picker sits at the top right of the 3D views, **Reset view** and
an ✕ at their bottom right (**Close the layout editor**; in the review **Close the review, back to editing**);
until the views are loaded the ✕ is at the editor's upper right. Accept publishes the reviewed batch, Reject
discards it, and the review's ✕ keeps the draft and goes back to editing. **Refresh saved layout** shows only when
the saved layout changed since the draft began.

```mermaid
flowchart LR
  Manual["Layout draft"] --> Validate["Validate against the saved revision"]
  AR["AR proposal"] --> Validate
  Validate --> Pending["Pending proposal version"]
  Pending --> Review["Before and After in 3D"]
  Review -->|Accept| Saved["Publish the reviewed batch"]
  Review -->|Reject| Discard["Discard the draft"]
  Review -->|✕ back to editing| Manual
```

**Return to the git layout** (in **Edit layout**, shown only while the home's layout is app-managed, and only
after a confirmation) takes a home back to `data/homes/<home>.json`. `DELETE /api/homes/:homeId/layout` (owner)
drops the accepted layout revision and the app-managed flag, puts the layout in git back as the home's model,
and rejects every proposal still waiting. The viewer, Locate and later deploys then follow git again, and so does
the seed sync of the home's placements, overrides and notes. Accepted proposals stay in the history as accepted.
It answers with the new baseline (`managed: false`), or refuses when the home has no layout in git.

The routes and their shapes are in `apps/api/openapi.json` (OpenAPI 3.1, generated; see the README). In an owner
session, `GET /api/homes/:homeId/layout` returns the baseline and revision.
`PUT /api/homes/:homeId/layout/proposals/:proposalId` takes a `LayoutEditInput`
(`@my-home/shared/layout`): `{ baseRevision, version, operations, source, levelId? }`; a body with furniture
(`placements`) is refused (400).
The server resolves the [layout operations](#layout-operations) against the saved revision, checks the
result and creates a pending version: the `LayoutProposal` with `before`, `after`, `affected`, the
`operations` and their `consequences` (what followed, and the ceilings, stairs and furniture to check).
An invalid batch returns 400 with one issue per feature, its message starting with the operation
(`Operation 2: …`), and nothing is stored. Send the current proposal version, or zero for a new ID. Use
`GET` at that path with `?version=` to read exact snapshots of an earlier version. `POST` to the same path
with `/decision` and the reviewed version to accept or reject. A stale base or version returns a conflict.
The same decision again answers with the proposal as it is; the other decision on a reviewed proposal is a
conflict. A `LayoutProposal` is `pending`, `accepted` (with `acceptedRevision`) or
`rejected` (with `reason`: `owner`, or `returned-to-git` when the home went back to its layout in git). The
stored snapshot is written once; the status and its outcome are columns of their own. A row's `input` and
`outcome` may still hold placement edits and created ids; they are read past and never applied.
After refreshing the baseline, the user reviews the retained draft again. A proposal stays pinned to the
revision it was created against: once the saved layout has moved on, a new version for the same ID returns
a `proposalBase` conflict, and the client starts a new proposal ID. AR proposals require verified alignment
before acceptance. A proposal stored before operations existed (whole features instead of operations) reads
as rejected, unless it was accepted.

`GET /api/homes/:homeId/layout/proposals` lists the latest version of each proposal made against the current
saved revision (`LayoutProposalList`: id, version, status, source and the number of operations).
`?source=ar&status=pending` gives the AR proposals waiting for review, which the layout editor offers.
Opening the viewer at `/?layout-proposal=<id>` opens the layout workbench in review on that stored proposal.
A proposal already reviewed, or made for an earlier revision, is refused with the reason.

### Layout operations

`@my-home/shared/layout` (`packages/shared/src/model/layout-operations.ts`, `layout-resolve.ts`, `layout-invariants.ts`) describes a
layout change as a list of operations on stable feature IDs, in metres. `resolveLayout(model, operations)`
applies them in order and returns the edited model, the IDs it changed and the consequences, or the issues that
refuse it, each naming the operation (its index in the list) and the feature.

| Operation                                                                            | Effect                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `moveWall { wallId, by }`                                                            | Moves an interior wall along its normal `(−dz, dx)`, where `(dx, dz)` is its start→end direction.                                                                                                                        |
| `setWallThickness { wallId, thickness }`                                             | Sets the thickness of an interior wall, 0.05–0.6 m, around its centre line.                                                                                                                                              |
| `moveRoomEdge { roomId, wallId, by }`                                                | Moves the wall on that side of the room; a positive `by` makes the room larger.                                                                                                                                          |
| `setOpening { openingId, offset?, width?, height?, sill?, anchor? }`                 | Slides or resizes a door or window. A new width keeps its `start` (the default), `centre` or `end`.                                                                                                                      |
| `moveOpening { openingId, toWallId, offset }`                                        | Moves a door or window to another wall on the same floor.                                                                                                                                                                |
| `addOpening { id, name, wallId, type, typeId, offset, width, height, sill }`         | Adds a door or window with a new ID.                                                                                                                                                                                     |
| `removeOpening { openingId }`                                                        | Removes a door or window.                                                                                                                                                                                                |
| `splitRoom { roomId, from, to, newRoomId, newRoomName, wallId, thickness, height? }` | Divides a room with a new interior wall from `from` to `to`, two points on its sides; the larger part keeps the room's ID, the other gets `newRoomId`. The wall height defaults to that of the wall the split starts on. |
| `mergeRooms { roomIds: [a, b] }`                                                     | Joins two rooms that share a whole side into `a`; the interior walls along that side go, with their doors and windows (exterior walls cannot).                                                                           |

Each operation may carry `source` (default `measured`) and `note`, the provenance of the values it writes.

A wall move carries the line it belongs to (the collinear walls of its kind joined end to end), the ends of the
walls that meet it, the room sides along it and the corners on it. A point slides along the wall or room side it
belongs to, so a T-junction stays a T-junction. A wall moved up to a parallel wall leaves what lies on that wall's
face there: a point or room side within reach of both belongs to the closer wall, and on a tie a room side to the
wall it runs along most. A door or window keeps its place in the room when its wall grows or shrinks at the start. The consequences list what followed and the ceilings and stairs to check.

The result is refused when it would:

- change an exterior wall or the footprint (both are surveyed; doors and windows on exterior walls stay
  editable), or pull a room side off the exterior wall it lies on;
- make rooms overlap, fold a room over itself, give it a side shorter than 0.3 m, or pull a room side off its
  wall;
- shorten a wall below 0.1 m, turn it round, detach it from a wall it met, push it into a parallel wall beside
  it or bring one of its ends inside a parallel wall's body (touching is fine), or join it end to end with a wall
  in line with it (it would move with that wall from then on);
- split a room along one of its sides, even in part;
- put a door or window past its wall's end or top, over another opening or across a wall that meets its wall;
  widths are 0.3–4 m, heights 0.3–3 m, sills 0–2.5 m;
- break a home model rule (catalogue types, names, references).

The checks compare with the saved model, so an imperfection it already had is not reported.

### AR scan refinement

AR scans use the same endpoints as the manual editor; only `source` differs. The flow:

1. `GET /api/homes/:homeId/layout` returns `{ revision, managed, model }`. Align the walks against
   that `model` (the walk-geometry tool takes it as `baseModel`).
2. Measure the geometry from repeated walks. `pnpm locate:replay --walk-geometry … --proposal` writes an
   `ArLayoutImport` (`@my-home/shared/layout`): `homeId`, `levelId`, `modelSha256` (SHA-256 of the home JSON
   the walks were aligned to), the `operations`, `source` and `leftOut` (what the evidence did not support,
   and why; [Android](android.md#measuring-geometry-from-repeated-walks)).
3. `PUT /api/homes/:homeId/layout/proposals/:proposalId` with a `LayoutEditInput`:
   `{ baseRevision, version: 0, levelId, operations, source: { kind: 'ar', alignment, evidence } }`, for
   example `[{ kind: 'setOpening', openingId, offset: 1.42, width: 0.88, note: 'two walks' }]` for a door
   measured from both jambs, or `[{ kind: 'moveWall', wallId, by: 0.04 }]` for a measured wall face. The API
   resolves and checks the operations against the saved revision and answers with the `LayoutProposal`.
4. Another scan of the same feature adds evidence: `PUT` the same ID with the current `version`.
   The `before` snapshot stays the revision the first scan was aligned to.
5. `POST …/proposals/:proposalId/decision` with `{ action: 'accept', version }` or
   `{ action: 'reject', version }`. An AR proposal with `alignment: 'uncertain'` is refused (422)
   until a version with `alignment: 'verified'` is put. The first accepted geometry change of a
   git-managed home needs `manageLayout: true`.

In the viewer, **Load AR proposal** reads the import file, checks `modelSha256` against the home the
viewer reads, and opens its operations as the draft for the same review. Recordings and marker coordinates never
reach the API.

An owner explicitly confirms app-managed layouts on the first geometry acceptance. The API stores
the accepted revision in `userdata.layout_heads`, updates the home read by the viewer and Locate,
and applies any accompanying furniture edits in the same transaction. An acceptance that changes
only furniture leaves the home in its existing storage mode. For Git-managed homes the next
deployment can still replace placements from git. See [Deployment](deployment.md#homes-come-from-git).

## Home settings

Per-home settings stored on top of the home model from git, which every deploy replaces: today only the
**magnetic declination** that walk mode's compass calibration saves.

- `GET /api/homes/:homeId/settings` → `{ homeId, magneticDeclination: Bearing | null, version, updatedAt }`
  (`version: 0`, `null` when never set; 404 for an unknown home).
- `PUT /api/homes/:homeId/settings` `{ version, magneticDeclination: Bearing | null }`: `version: 0` creates them,
  a stale version is a 409 `Conflict`, `null` goes back to git's value, and a PUT that changes nothing writes
  nothing.
- `GET /api/homes/:id` and its export return the **effective** model: `building.magneticDeclination` replaced by
  the setting when one is set.
- Each change is a history row with `use_kind = 'home'` and `use_id` = the home id, so
  `GET …/uses/<homeId>/history` lists it ("magnetic declination from the home model → 2.5°") and the undo endpoint
  undoes it; that undo answers `{ entry, settings }` instead of `{ entry, use }`.

## Trash and retention

Removing a placement moves it to the trash (`removed_at`); it can be restored or the removal undone. After
`USERDATA_TRASH_RETENTION_DAYS` (default 30) the hourly purge in `server.ts` deletes it **with its history**; its id
stays in `issued_ids`. Opening overrides are never purged, and all other history is kept forever.

## Notes

Free-text notes on a **type** ("all souterrain windows were replaced in 2019") or on a **use** ("the bed-room window
sticks"). Type notes are environment-wide (`homeId` null); use notes belong to one home. A subject is
`{ kind: 'type' | 'use', id }` (`packages/shared/src/model/subjects.ts`), the same as photo subjects (`docs/photos.md`).

| Method and path                                  | Body → response                                           |
| ------------------------------------------------ | --------------------------------------------------------- |
| `GET /api/notes?subject=type:<typeId>`           | → `{ items: Note[] }`, oldest first (environment-wide)    |
| `GET /api/notes?subject=use:<useId>&homeId=<id>` | → `{ items: Note[] }`, oldest first; 400 without `homeId` |
| `POST /api/notes`                                | `{ subject, homeId?, body }` → 201 `Note`                 |
| `PATCH /api/notes/:id`                           | `{ body }` → 200 `Note`                                   |
| `DELETE /api/notes/:id`                          | soft delete → 204                                         |

- `body` is trimmed, 1 to 4000 characters.
- `createdBy` and `updatedBy` are the actor (§ Actor); a delete also sets `updatedBy`.
- POST checks the subject: a type must be in the catalogue (400), a type note has no `homeId` (400), a use note
  needs one (400), and the use must be in that home's model or placements, trashed ones included (404). Listing
  never checks it, so the notes of a use that left the model can still be read.
- The owner and agents may edit and delete any note. In the web app that takes edit mode: in view mode a piece
  page lists the notes read-only, with "Press Edit to add a note." (`docs/furniture.md` § View mode and edit
  mode); the api does not know the mode. Notes have **no history and no undo** (they are not part of
  the per-use history): an edit keeps only `updatedBy` and `updatedAt`. Deleted notes keep their row and are never
  listed, edited or deleted again (404); nothing purges them.

## Agents and test data

Agents write to a deployed environment only for a change the owner asked for (`uses.sh --allow-write`, see the
skill). There is no test home there and no smoke writes (they intercept writes in the browser); API write tests
run on a throwaway database in CI. Notes are the owner's data. A write is a draft until it is exported into the
seed (`seed.sh <env> export`, a pull request); the next deploy replaces it otherwise.
