# Layout proposals from AR walks, on the phone: design

The owner walks the souterrain with Locate on the phone. The app should locate them, and **on its own** propose wall
and door or window corrections as an `ar` layout proposal of [layout operations](../userdata.md#layout-operations).
The owner then reviews Before and After side by side and accepts or rejects. Today this is an offline tool
([android.md](../android.md) § Measuring geometry from repeated walks). It needs tape-measured floor marks and a
worker who runs `pnpm locate:replay --walk-geometry` on the agents' machine.

This design replaces the marks with the live fix and the worker with checks the phone runs itself. Owner rules
that hold throughout: matching is tolerant and automatic, and there is never any hand alignment. Exterior walls are
fixed. Nothing leaves the phone except numbers.

## What the first two recordings taught

Two recorded walks were evaluated by hand before this design (the numbers stay in the worker's private report). Three
lessons set the defaults below:

- **Depth is noisy at the scale of the corrections.** The points one depth frame sees on one flat wall 1–2.6 m away
  spread over 13 cm (median interquartile range). Between frames, the same wall's median moves by ±15 cm as the
  phone turns.
- **A pass can only judge itself with something known.** The exterior walls are surveyed and locked, so their true
  offset is 0. Measured the same way as the interior walls, they read −13 to +25 cm in those walks, and interior
  walls fell in the same band. Without that control, the noise would have been proposed as corrections.
- **One walk is not enough.** Some features were seen on one walk only, and one walk never got a live fix at all.
  A change must repeat on independently anchored walks.

On those two recordings the right answer is **no proposal**, with the reasons. The implementation is tested
against that.

## What the walks of 2026-12-09 taught

Five more walks, three of them by the recipe below, with Locate holding its position throughout:
no pass was usable. The exterior walls spread 15 to 40 cm within a pass against the 10 cm asked
for, and passes of 5 to 20 s spread as much, so it is the depth frames and not drift. Averaged
over a walk a wall is known to 3 to 5 cm at best, and the same wall differs by 13 to 30 cm between
two walks in four of seven cases. The gate below is right to abstain, and loosening it would
propose noise.

The measurement by depth frames is therefore not tuned further. The phone's own wall planes are
measured first ([android.md](../android.md#the-phones-wall-planes)); one walk decides whether
this design is rebuilt on them or parked.

## The flow

```mermaid
flowchart TD
    Walk["Walk with Locate (measure page)"] --> Fix["Live fix: tracker status 'tracking'"]
    Fix --> Views["Depth views anchored by the live plan"]
    Views --> Pass["Pass = one uninterrupted tracking section"]
    Pass --> Refine["Refine the pass against the model, furniture left out"]
    Refine --> Control["Controls: exterior faces must read within ±4 cm"]
    Control -->|fails| Kept["Pass kept, marked not usable, with the reason"]
    Control -->|holds| Faces["Face and jamb offsets, each with its own wall left out"]
    Faces --> Store["Evidence on the phone, per home, floor and saved revision"]
    Store --> Gate{"Repeated on two walks, agrees, above the noise?"}
    Gate -->|no| Needs["Summary: what to walk again, and why"]
    Gate -->|yes| Ops["moveWall / setOpening / moveOpening"]
    Ops --> Resolve["resolveLayout: invariants, exterior lock"]
    Resolve --> Put["PUT ar proposal (owner session)"]
    Put --> Review["Review Before / After in the layout workbench"]
```

### 1. Live fix, then anchored views

- A depth view counts only while the walking tracker publishes `tracking` (a verified fix, not `pending`). It
  also needs a floor height the tracker trusts.
- Views are taken about 4 times a second while tracking. That is the same depth the tracker reads, so it costs no
  extra depth reads. Views are dropped for a second after a re-anchor. The live plan itself moves by 15–50 cm when
  the tracker re-fits. That does not drop views: they are kept in the phone's own coordinates, which only a reset
  changes, and the refinement fits the pass as a whole.
- A view keeps its camera position and its depth points 1.1–2.3 m above the floor, in the phone's own (XR)
  frame. It also keeps the live plan transform at that moment. Points within 8 cm of any placed piece's footprint
  on the floor are dropped. Cabinets, shelves and sofas stand in front of walls and are not walls.

### 2. Passes and refinement

- A **pass** is an uninterrupted tracking section: it ends at an ARCore reset, a tracking break, or the end of the
  walk. A pass needs at least 20 views over 8 s.
- When a pass ends, its alignment is **refined** automatically. A robust point-to-wall registration (Huber 4 cm,
  gates shrinking from 45 to 12 cm) starts from the live plan and fits one rigid transform for the whole pass.
  That is tolerant matching: no marks, no taps, no hand alignment. If the refined plan moves more than 40 cm or
  10° from the live one, the pass is not usable.
- Each face (`wall:<id>:<face>`) and each door or window jamb (`jamb:<id>:start|end`) is measured with **its own
  wall left out** of the registration, so a wrong wall cannot pull the fit towards itself.

### 3. Controls: is this pass good enough?

- Every exterior face seen in the pass is measured like any other face. A pass is **usable** only if at least one
  exterior face was seen (3+ views, coverage ≥ 0.4 m, 10–90 % spread ≤ 10 cm) and every exterior face seen
  reads within **±4 cm**.
- The pass's **noise** is the largest exterior reading. A change measured in that pass must exceed twice its
  noise, and never less than 2 cm.

### 4. Minimum evidence before proposing

A wall line or an opening is proposed only when all of these hold:

|                             | Default                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| Walks                       | 2 or more separate walks (separate AR sessions, so independently anchored)               |
| Usable passes with evidence | 2 or more, from 2 or more walks                                                          |
| Per pass, a wall face       | 3+ views, camera positions ≥ 0.25 m apart, coverage ≥ 0.4 m, spread ≤ 10 cm              |
| Per pass, a jamb            | 3+ views, coverage ≥ 4.5 cm, spread ≤ 6 cm, both jambs of the opening in the same pass   |
| Agreement                   | the passes' offsets within 4 cm of each other                                            |
| Size                        | median offset ≥ max(2 cm, 2 × the noise of the passes used)                              |
| Wall line                   | its measured faces move together within 3 cm, or it is a thickness question and left out |

### 5. Operations

- A wall line that passes becomes **`moveWall`** by the median offset along its normal. The existing rules apply:
  exterior lines are never moved, they are reported. Changes under 2 cm are dropped. `resolveLayout` must accept
  each operation alone and all of them together.
- An opening whose two jambs pass becomes **`setOpening`** with the new offset and width when the width changes by
  2 cm or more. When only the position changes, it becomes **`moveOpening`** on the same wall with the new offset.
- Each operation has `source: 'measured'` and a note with its numbers, for example "2 walks, 3 passes, offsets
  +6.1/+5.4/+6.8 cm, controls ≤ 2.2 cm".
- Anything held back goes in the summary with its reason: one walk only, passes disagree, under the noise, or
  exterior.

### 6. Evidence across walks

- The phone keeps each usable pass's per-feature numbers. These are offsets, spreads, view counts and coverage,
  about 1 kB per pass, never depth or images. They sit in `localStorage`, keyed by home, floor and the saved
  layout revision the walk was matched against.
- When the saved revision changes (a proposal was accepted, or the owner edited the layout), the stored evidence
  for the old revision is dropped. It measured a different model.
- At most 10 walks per key are kept, the oldest dropped first. The measure page shows the walks kept and has a
  **Forget these walks** button.

### 7. Upload as an `ar` proposal

- After each walk the phone runs the gate over all kept evidence. If operations come out, it reads the saved
  layout (`GET /api/homes/:homeId/layout`, owner only) and checks that the revision is still the one the walks
  were matched against. It then sends `PUT /api/homes/:homeId/layout/proposals/:proposalId` with
  `source: { kind: 'ar', alignment: 'verified', evidence: [...] }`.
- The proposal id is fixed per floor and revision, `ar-<level>-<revision prefix>`. A later walk with more evidence
  puts the next version of the same proposal, so the review always shows the latest.
- The measure page runs in the owner's signed-in session. When the API refuses (signed out, not the owner, a newer
  revision), nothing is lost: the evidence stays on the phone and the page says what happened.

### 8. Review

- After an upload the measure page shows **Layout proposal: N changes · Review**. It opens the viewer at
  `/?layout-proposal=<id>`, which opens the layout workbench in review on that proposal: Before and After side by
  side, the same camera, the changed features highlighted, and each operation's note with its numbers.
- In the desktop workbench, **Edit layout** lists pending `ar` proposals for the home
  (`GET /api/homes/:homeId/layout/proposals?source=ar&status=pending`).
- Accept saves the next revision, and the kept evidence goes with the old revision. Reject keeps the saved layout,
  and the evidence stays for the next walk. **Scan again** leaves the proposal pending; the next walk adds evidence
  and puts a new version.
- When nothing can be proposed, the measure page lists what is missing. Examples: "corridor walls: one walk; walk
  it again", "living room pass: exterior walls read +9 cm, alignment not good enough", "kitchen door jambs: seen
  under 3 views".

## How to record for F3

The owner records new walks once this lands, on the measure page, step 8 "Locate", with **Record this session** on.

- **Start where Locate finds you.** Walk the figure in the viewer to where you stand, then start. Wait for
  the room name before walking; a pass only counts from the live fix on.
- **Which rooms.** Living room, corridor and kitchen first: those are the rooms of the first two
  recordings. Then the work room and bath room off the corridor. Each pass must see an exterior wall
  (window walls count) well enough to check itself, so in every room turn to face an outside wall for a
  few seconds.
- **Walk pattern.** In each room, stand about 1.5 m from a wall, face it, and walk slowly along it, about
  2 m, keeping the phone at chest height and level. Do this for each wall you want measured. At a doorway,
  stop in front of it so both sides of the frame are in view, then pass through and look back at it from
  the other side.
- **Speed.** Slow: about half walking pace, and turn slowly (a full turn in no less than 10 s). Pause a
  second when the room name changes.
- **Depth coverage per wall.** At least 3 s facing each wall, from two places at least 0.5 m apart, and at
  least 0.5 m of the wall in view below the ceiling and above the furniture.
- **Repeat passes.** Do the same walk twice, as two separate sessions, the second in the opposite
  direction. A change is proposed only when two walks agree.
- **Keep each session under 3 minutes**, without stopping the camera in between. An ARCore reset (the
  room name disappears and comes back) starts a new pass, which is fine.

The recorder changes in the first pull request, so that the new recordings say why depth went missing.
The first walk had no depth at all for 19 s while the tracker kept running. Every depth read that was
due but came back empty is now recorded with its reason (`depth-missing`). The walk report shows the
depth frame count, the longest gap and those reasons. Nothing else about recording changes.

## How it is checked

- Synthetic walks in tests: a wall moved 6 cm in the model is found on two walks and becomes `moveWall`. A door
  shifted 5 cm becomes `moveOpening`. Noisy controls stop a pass. A single walk proposes nothing.
- The replay tool runs the same code on recordings: `pnpm locate:replay --auto-proposal <a.zip> <b.zip>`. It prints, per walk, the passes, their controls and the gate's decision, with numbers only. On the
  first two recordings it must propose nothing and give the reasons the manual evaluation gave.

## Not in this design

- Building a layout for an unfamiliar home from scratch, and adding rooms beyond the sketch.
- Catalogue placements measured from walks.
- Changing how Locate finds its first fix. A walk without a fix adds no evidence here.
