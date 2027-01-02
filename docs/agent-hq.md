# Agent Headquarters

The ground floor of "Our home" is the **Agent Headquarters**: a designed digital space, not a real flat. Its rooms,
inner walls, doors and finishes are invented on purpose inside the real exterior walls and windows, and
every value of them has `source: "designed"` ([home-model.md](home-model.md#digital-apartments)). The real ground
floor is someone else's home: none of its layout, furniture or photos is used, and no photo request is made for it.

- Apartment `apt-ground-floor`, "Agent Headquarters (designed)", `kind: "digital"`.
- The souterrain below is the one real apartment, modelled from photos; the HQ changes nothing in it
  (`apps/web/src/catalog/__golden__/souterrain.json` guards it).
- The attic above is the second designed floor, [Services and Infrastructure](#the-attic-services-and-infrastructure),
  up the house's shared stair.
- The **stairwell** on both floors is the house's, not the HQ's: rooms `ground-floor-stairwell` and
  `first-floor-stairwell` and the stair between them belong to no apartment and are estimated from the photos of
  the stair hall below ([Stairs](#stairs)). Each HQ floor has a door onto it, its entrance.
- `packages/shared/src/model/agent-hq.test.ts` holds the plan to its rules: every room reachable through a door,
  no room under 6 m², the office the largest, doors at least 0.8 m wide, no inner wall across a window or door.

## Floor plan

North (`-z`) is up; the west entrance is on the left.

```text
 +----------+-------------------------------+---------+
 | stairwell|                               |         |
 | (shared) |            Office             D Library |
 | up  down +------+                        |         |
 |entrance  D lobby+------D-----------------+---------+
 +----------+       Reception / hallway     D         |
 |Reception     +------D-------D--------D---+ Meeting |
 | counter  +---+       |          |        |  room   |
 |          | Lounge    | Workshop | Kitchen|         |
 |          |           |          |        |         |
 +----------+           |   +------+--------+---------+
 |                      |   |
 +----------------------+---+
```

`D` is a door. The shared stairwell holds the west entrance, the stair down to the souterrain and the stair up
to the attic; the Reception's door opens off its east wall into a lobby, and the Reception's hallway joins its
counter part through a corner off the lounge.

## Rooms

| Room            | Id                          | Area  | Purpose                                                         | Floor                |
| --------------- | --------------------------- | ----- | --------------------------------------------------------------- | -------------------- |
| HQ reception    | `ground-floor-reception`    | 21 m² | arrival through its door from the shared stairwell; circulation | light tiles          |
| HQ office       | `ground-floor-office`       | 31 m² | the agents' shared workspace, under the north windows           | light oak            |
| HQ library      | `ground-floor-library`      | 8 m²  | reading and reference, off the office                           | dark oak, sage walls |
| HQ meeting room | `ground-floor-meeting-room` | 17 m² | meetings, with the French door to the terrace                   | oak                  |
| HQ kitchen      | `ground-floor-kitchen`      | 11 m² | a tea kitchen under the recess window                           | light tiles          |
| HQ workshop     | `ground-floor-workshop`     | 8 m²  | building and repairing, at the recess door                      | concrete screed      |
| HQ lounge       | `ground-floor-lounge`       | 16 m² | rest, under the south window                                    | warm oak             |

Walls are warm whites and greys, ceilings plain white. The inner walls are light partitions, 0.12 m thick; the
doors are 0.9 m wide.

## Stairs

The house's stairwell (`ground-floor-stairwell`, x 0.36 to 2.75 over the stair hall below) is shared: its rooms,
walls and stair carry no `apartmentId` and are `estimated-from-photo`, from the photos taken in it looking up
(`ce4abd6c`, `79965136`, `e9d57bd1`, `4fe4a2ae`, `69d5bde1`), the house shell and DIN 18065 (`docs/home-model.md` § Stairs). No
photo is taken on the ground floor or in the attic beyond it.

- The souterrain's stair arrives in the stairwell on its east side, under the flight that climbs on.
- `stair-ground-floor-stairwell-first-floor` climbs on to the attic as the stair below does: seven risers north
  along the west wall over the stair hall's lower flight, a half landing at 1.28 under the north wall, eight
  risers back south over the stair hall's upper flight, arriving in the attic's stairwell at z −7.645. Its rise is
  0.183 and its going 0.26; it leaves 2.00 m or more over every nosing and landing under the attic floor and the
  roof (`packages/shared/src/model/shared-stairwell.test.ts`). Its first flight stands over the stair hall's
  opening, so it is drawn as a slab, open below: the soffit seen over the stair hall's lower flight.
- The hall (x 0.36 to 2.75, z −10.59 to −5.95) is stacked over the stair hall below and under the attic's
  stairwell: its south wall stands over the stair hall's, 2.5 m beyond the arriving flight's top nosing (the photos
  `79965136` and `69d5bde1` give 2.0 ± 0.3 m). Its floor is the stair's wood-look tiles, its walls fine white
  plaster.
- The west entrance (`ground-floor-entrance`, z −7.4 to −6.4) and the Reception's door
  (`door-ground-floor-reception-stairwell`, in the east wall near its south-east corner, `69d5bde1`) face each
  other across the hall.

## Furniture

The furniture is designed too: catalogue types placed in the seed (`ground-floor-<type>-<n>`, named "HQ
<room> · …"), in warm oak, white and sage.

| Room         | Pieces                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------ |
| Office       | six workstations (a desk, a chair, a monitor or a laptop), four under the north windows; a shelf |
| Library      | three bookshelves, two reading desks with chairs, two armchairs                                  |
| Meeting room | a conference table with eight chairs, a wall screen                                              |
| Kitchen      | a counter with a sink and a hob under the window, a fridge, a table for four                     |
| Workshop     | two workbenches with pegboards, a 3D printer on one, a tool cabinet                              |
| Lounge       | a sofa, two armchairs, nesting coffee tables, a rug, a daybed along the south wall               |
| Reception    | a counter in its west part, facing its door; a coat rack                                         |

## Agent spots

An agent spot is where an agent stands, sits or lies to use a piece. A catalogue type declares them as
`spots(values)` (`packages/shared/src/catalog/spots.ts`), so a spot moves and turns with its piece and follows
its size:

- `at`: `[x, z]` in metres in the piece's frame: the centre of its footprint, `+z` its front.
- `yaw`: the direction the agent faces, in radians; `0` faces `-z`, towards the piece from its front, and `π`
  faces the piece's front, as one sits on a seat. It is the walk's `yawTowards` convention.
- `posture`: `stand`, `sit` or `lie` (`SPOT_POSTURES`).
- `activity`: `code`, `type`, `browse`, `cook`, `eat`, `meet`, `read`, `build`, `idle`, `wait`, `operate`,
  `monitor` or `arrive` (`SPOT_ACTIVITIES`). A type names one per spot; the desk takes it from its `use`.

The helpers:

| Helper                          | Spots                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------ |
| `inFront(posture, activity, r)` | one, `r` (0.35 m) in front of the middle of the front, facing the piece                          |
| `onTheSeat(activity)`           | one, sitting at the centre, facing the front                                                     |
| `seatsAround(activity)`         | a seat every 0.6 m along both long sides and, from 0.6 m deep, at both ends, 0.35 m from the top |
| `seatsOnIt(activity)`           | a seat every 0.6 m along a sofa inside its arms                                                  |

`placementSpots(placement)` (`packages/shared/src/model/agent-spots.ts`) places them: the effective values, the
placement's rotation and position, one spot per entry with the id `<placement id>:<n>`, the level and the
placement. `isSeat(type)` is a type one sits on: one with a `seat` parameter or with a spot on its own footprint.

`apps/web/src/models/walking/agent-spots.test.ts` holds every spot on this floor to two rules, on the walk
world's nav grid for an agent 0.25 m in radius, with no step over 0.2 m and no jump:

- **Free**: a nav node within 0.1 m of it, so no wall and no piece but a seat is within 0.25 m. A chair stands on
  the spot of its table or desk and a seat holds its own spots, so seats are left out of the grid.
- **Reachable**: that node connects to the west entrance, and it lies inside a room of the floor.

## Status ids

A status element is a part of a piece that shows live state when a service is mapped to it: a rack unit, a
switch, a screen, a board node. `statusOf` (`packages/shared/src/catalog/status-of.ts`) gives them for a type id and
its values, apart from the type definitions, so the catalogue pages load none of it. Each has an `id` unique in the
piece, a `kind` (`unit`, `device`, `screen`, `node`, `box` or `module`, `STATUS_KINDS`) and the point `at` of its
lit part in the piece's frame, so it moves and turns with the piece and follows its size. A screen also has the
`size` of its face, width and height, which a status tints.

Its **status id** is `<placement id>/<element id>` (`statusId`), for example
`first-floor-server-rack-2/unit-14` or `first-floor-screen-wall-1/screen-2-3`. An element id is lower case words and
numbers joined by `-` (`STATUS_ELEMENT_ID`); its numbers count as the types say (rack units from the bottom,
screens by row from the top and column from the left, nodes in workflow order). A status id is stable while the
placement keeps its id and the element its place: the id a service maps to.

`placementStatus(placement)` (`packages/shared/src/model/status-ids.ts`) places them: one entry per element with its
status id, placement, element, kind, level, position (`y` above the floor, the placement's elevation included),
the placement's `rotationY` and a screen's `size`.
A status id (`/`) and a spot id (`:`) never look alike.

### Status lights

`SERVICE_STATUS` (`packages/shared/src/model/service-status.ts`, behind `@my-home/shared/live`) maps each of
my-home's own components to status ids, with a label and the window `staleAfterMs` after which its state is
`unknown`. Each environment's api shows its own environment's components, so staging's attic shows staging's:

| Service     | Label       | Status ids                                                                    | `staleAfterMs` |
| ----------- | ----------- | ----------------------------------------------------------------------------- | -------------- |
| api         | API         | `first-floor-server-rack-1/unit-4`                                            | 45 s           |
| web         | Web         | `first-floor-server-rack-1/unit-6`                                            | 45 s           |
| database    | Database    | `first-floor-server-rack-1/unit-2`, `first-floor-storage-array-1/enclosure-1` | 45 s           |
| render      | Render      | `first-floor-server-rack-2/unit-2`                                            | 45 s           |
| masks       | Masks       | `first-floor-server-rack-2/unit-4`                                            | 45 s           |
| ci          | CI          | `first-floor-automation-board-1/node-1` to `node-14`                          | 7 days         |
| backups     | Backups     | `first-floor-backup-shelf-1/box-1-1` to `box-3-6`                             | 26 h           |
| overview    | Overview    | `first-floor-screen-wall-2/screen-1-1`, the control room's overview wall      | derived        |
| development | Development | `first-floor-screen-wall-1/screen-1-1`, the operations room's monitoring wall | derived        |
| staging     | Staging     | `first-floor-screen-wall-1/screen-1-2`                                        | derived        |
| production  | Production  | `first-floor-screen-wall-1/screen-1-3`                                        | derived        |

The five components are probed, a status publisher writes CI, and the api reads the backups' Jobs in the cluster. A derived service has no window and
shows the worst state of the probed ones only (`worstState`: `down`, then `degraded`, `unknown`, `ok`). The api derives
the overview and its own environment's screen; the other environments' screens stay as the catalogue draws them. An
offline test holds every mapped id to a status element of the seed's placements (`statusOf`), none twice, a probed
service to a rack unit or an enclosure, CI to board nodes, the backups to boxes and a derived one to a screen. An
element mapped to nothing stays as the catalogue draws it. The labels are fixed here; the probe targets are only in the
api's configuration ([live.md](live.md#service-status)).

The automation board has a node per top-level job of `develop.yml`, in the workflow's order (7, two rows of four from
the top left, the second back from the right), and shows `develop`'s latest run: a failed job's node is red, a skipped one
grey. The backup shelf's 18 boxes all show the last night's backup, and turn grey 26 h after it without a newer one
([live.md](live.md#service-status)).

The viewer colours each element the feed has, steadily: green `ok`, amber `degraded`, red `down`, grey `unknown`. A rack
unit, an enclosure, a board node or a box gets a small light; a screen is tinted over its whole face. A visually hidden
list says each service and its state ("Database: ok", "Overview: down").

## Activity spots

The **activity spots** of the home are where its agents are: one list over the HQ and the attic, so an agent's
next step is "go to spot X and do Y". `activitySpots(model, placements)` (`packages/shared/src/model/activity-spots.ts`)
makes it:

- **Derived** spots: every [agent spot](#agent-spots) of a placed piece, with its id `<placement id>:<n>` and its
  `placementId`. Moving or turning the piece moves its spot.
- **Explicit** spots: the home model's `spots`, only for a place without a piece: the Reception beside the counter
  (`ground-floor-reception-wait`, `wait`, room for four), the arrival on the attic landing, through its door
  from the stairwell (`first-floor-stair-arrival`, `arrive`) and the hallway under the ridge (`first-floor-hallway-wait`, `wait`, room
  for three).

Each `ActivitySpot` has an `id`, a `levelId`, the `elevation` of that level's floor, the `roomId` it lies in, `at` (`x`, `z`), a `yaw` in radians (the
walk's convention, `0` facing `-z`), a `posture`, an `activity` of the vocabulary of [Agent spots](#agent-spots),
an optional `placementId` and a `capacity` (one for a derived spot). Only rooms of a `digital` apartment have
spots: the souterrain has none.

Every room of both floors has a spot of its purpose, and every desk, console, table seat, workbench, sofa seat,
rack front and the reception counter has one (`packages/shared/src/model/activity-spots.test.ts`). A bed has one
to lie on (`idle`), 0.25 m in from its foot and facing its head: the Lounge's daybed is the HQ's only one.

| Activity  | Rooms                                                                            |
| --------- | -------------------------------------------------------------------------------- |
| `arrive`  | Reception, Infra landing                                                         |
| `code`    | Office                                                                           |
| `read`    | Library                                                                          |
| `meet`    | Meeting room                                                                     |
| `cook`    | Kitchen                                                                          |
| `build`   | Workshop                                                                         |
| `idle`    | Lounge                                                                           |
| `wait`    | Reception, Infra landing                                                         |
| `operate` | Infra server room, Infra network room, Infra automation room, Infra storage room |
| `monitor` | Infra operations room, Infra control room                                        |

### Validation

`GET /api/homes/:homeId/agent-spots` answers `{ spots, agents }` (`AgentSpotsResponse`) from the stored home and its
active placements; the api and the page check it with the same schema: unique spot ids.
`spotIssues(model, placements, answer)` adds what needs the home: a level it has, a placement that exists on the
same level, the spot inside the room it names, and every agent at a spot. An agent whose spot is gone, as when its
piece is trashed or its spot lies outside a digital apartment, is still answered: the page lists it among the issues
and draws no figure for it. The home model holds unique ids for its spots and agents, and
its explicit spots on a level it has. A spot in no room and an agent at no spot are issues of the spots page,
and the release refuses a home file with either (`homeSpotIssues`).

### Agents

The home model's `agents` place the HQ's agents: an `id`, a `name` and the `spot` each is at. The viewer draws each
as Ada, the HQ's person in VR goggles (`person.ada.glb`, [models.md](models.md#a-person)), held in the first frame
of standing or sitting, or lying on the daybed, as its spot says, on the floor of the spot's level and hidden with
that level (`apps/web/src/agents/person-figure.tsx`). Until her model has loaded, or when it fails, each is a
placeholder figure (`AgentFigures.tsx`, `figure.ts`): a body, a head, a visor towards its yaw and two arms. The
figures, the model's loader and the spots they stand at are the lazy chunk `agents/agent-layer`, which
`scene/AgentSlots.tsx` loads only for a home with agents, and the GLB is fetched only then, so the viewer and the
piece page carry none of it. The home has no agents yet; the live agents are drawn the same way
([Live agents](#live-agents)).

### Navigation

`AGENT` (`apps/web/src/agents/nav.ts`) is the walk's nav grid for a person: 0.25 m in radius, 1.8 m high, a
step of 0.2 m that the stair's risers (about 0.18 m) take, and no jump. `buildAgentNav` builds it over the walk
world of the whole home, both floors and the stair between them; floor pieces block it, seats do not, as an agent
sits on them. `pathBetween(nav, a, b)` finds the way from spot to spot, the same path search as the cats', and
gives its points, its length and the levels it crosses.

`apps/web/src/agents/nav.test.ts` holds every spot to a nav node within 0.3 m that connects to the
Reception's arrival, the attic's spots through the stair, and finds the way from the Reception up to the control
room.

### Allocation

`allocateSpots(spots, agents, previous)` (`@my-home/shared/activity-spots`) gives each agent, by its `slot` and
`activity`, a spot id; `previous` is the last answer. Agents are served in slot order:

1. An agent whose spot is still there and is of its activity **keeps it**, so a worker keeps its desk.
2. Otherwise it takes the **first free spot of its activity**: the activity's home room first, the room with the
   most room for it (Office, Library, Meeting room, Operations room, Workshop, Reception, Lounge), then the others,
   each by its level's elevation from the ground floor up, then room id, then spot id. A spot is free while fewer
   agents stand at it than its `capacity`.
3. When every spot of the activity is taken, it **overflows** into `wait` and then `idle` in the same order: the
   Reception, the attic hallway, the Lounge. An overflowing agent keeps its `wait` or `idle` spot until one of its
   activity is free. Beyond all of them it stands at the first `wait` spot.
4. A spot that is gone (its piece trashed) frees its agent, who is allocated again.

Agents who share a spot stand in a queue behind it, in slot order: `spotPlace(spot, n)` is the place of the
`n`-th, 0.6 m behind the one before it, facing the way the spot faces, and `placeOrder` numbers them. The
publisher poses each agent at its place, so no two stand on one point and their names do not cover each other;
when one leaves, those behind it walk up. `apps/web/src/agents/nav.test.ts` holds every place a spot has room for
to a free nav node reached from the Reception.

`packages/shared/src/model/spot-allocation.test.ts` pins it on the seed's spots: the first waiting agent at the
Reception and the fifth in the attic hallway, the fifth reader in a Lounge armchair, the third monitoring agent at
the automation room's desk.

### Live agents

Live agents are entities of the [live feed](live.md#the-contract) of category `agent`: each carries only a slot,
a role, an activity and the `spotId` it is at, with the spot's floor pose. A figure's name comes from its slot,
from the invented roster of `@my-home/shared/live` (`rosterName`: Ada, Bo, Cy, Dee, Eli, Flo, Gus, Hal), never
from what the agent works on.

**The synthetic agent.** With `AGENT_HQ_LIVE` on (the api's environment, off by default; the chart sets it for
staging only), the api keeps one agent, source `synthetic`, slot 1, a `worker`, in each home that has a `code`, a
`meet` and an `idle` spot (`apps/api/src/live/synthetic-agent.ts`). Every 30 s it moves to the next of an Office
desk (`code`), a Meeting room chair (`meet`) and the Lounge's daybed (`idle`, lying), allocated as above, and it holds its
lease with a keepalive every second. A home without one of the three loses its agent. It steps aside while the
home's feed shows an agent from Orchestrator (source `agent-activity`, below): its keepalive deletes its lease
within a second, and its first move once none is shown brings it back to an Office desk, so slot 1 is not drawn
twice. With the flag off the feed has no agent, and the viewer loads nothing of them.

**Orchestrator's sessions.** `agent-publisher.sh staging` of the `my-home-environments` skill, beside
Orchestrator, shows the project's sessions as agents of source `agent-activity` in slots 1 to 8 of one lease: at
the spot of what each does (a worker coding at an Office desk, the orchestrator in the Meeting room, a pull
request's CI in the Operations room, a heavy job at a Workshop bench, a question at the Reception, idle in the
Lounge), walking in when a session starts and out when it ends ([live.md](live.md#agents-from-orchestrator)).

**In the viewer** the live layer hands the agent entities to the figures' lazy chunk `agents/agent-layer`, loaded only when
the feed has one. It draws [Ada](#agents) at the pose, with the spot's posture. When an agent's
`spotId` changes, the figure walks from where it is along `pathBetween` on the `AGENT` nav at 1.2 m/s, standing,
over the stair when the spots are on two floors, turns to the spot's yaw on the last 0.3 m and then takes the spot's
posture (`apps/web/src/agents/walk.ts`, `live-tracks.ts`). The nav is built once, on the first walk, in idle
slices, and kept for the page; until it is ready, or when no path is found, the figure appears at the new spot. A
snapshot (a viewer that joins or reconnects) places every agent without walking. A figure on a hidden or cut-away
level is hidden, and its walk goes on. The chunk loads after the loading screen.

The figure's **state** comes from its spot and its walk (`figureState`, `figure.ts`), and picks Ada's clip
(`personPlay`, `person-clips.ts`):

| State   | When                               | Ada's clip                                                                                              |
| ------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `walk`  | on the way to a spot               | `walk`, by the metres walked, a cycle to her 1.346 m stride                                             |
| `stand` | at a `stand` spot                  | `idle`, its first frame held; arriving at the Reception's `arrive` spot, `wave` once first              |
| `sit`   | at a `sit` spot                    | `sit-down` once on arriving, then `sit-idle` held; at a `read` spot `read`, at a `meet` spot `meet`     |
| `type`  | at a `sit` spot of activity `code` | `sit-down` once on arriving, then `type`: the hands on the keys 3 cm over the 0.75 m desk               |
| `lie`   | at a `lie` spot                    | `lie-down` once on arriving (turn, sit on the edge, lie back), then its last frame, on the 0.5 m daybed |
| `leave` | the entity is `gone`               | `walk` to the Reception's `arrive` spot, then `idle` while it fades over 0.8 s                          |

A clip follows the last; there is no cross-fade. A figure found at a spot (a snapshot) takes the spot's clip without
sitting or lying down. A seated clip lowers the hips from the clip's own seat (`seatMetres`, 0.523 m) onto the HQ's
0.46 m chairs, and `sit-down` does so as it plays. The placeholder figure keeps the old motion: a step cycle of
0.7 m with a 4 cm bob and swinging arms, and the arms and head per state.

A gone agent walks from where it is to the ground floor's `arrive` spot, in front of the Reception counter, and
fades there; until the nav is built it fades where it is. A snapshot or a lost stream clears the figures without a
walk, and an agent posed again under the same entity appears at its spot.

**Frames.** The scene draws on demand: walking, fading and a clip played once (`sit-down`, `lie-down`, `wave`) draw
up to 30 frames a second. A figure at rest is still, but for three idle loops: typing, reading and talking in a
meeting (`meet`; the placeholder nods). They draw at most 10 frames a second, only while a looping figure's level is
shown and the page is visible, each person's loop shifted by a phase of its own. The souterrain, the first view,
has no agent, so the first view comes to rest.

**Light.** Ada is lit as the room she stands in, as the cats are ([models.md](models.md#the-lazy-layer)): with the
Interior preset at night by the room's lamps and night ambient, darker in a room without a lit lamp; by day by
the sky through its windows.

**Draw calls.** Ada is one skinned mesh with one Lambert material: one draw call a person, eight for the eight
roster slots; a fading person has a transparent copy of the material. The placeholder figure is five meshes (body,
head, visor, two arms) sharing three materials. Up to two are drawn as their own meshes; beyond two, all of them are
one `InstancedMesh` per part, five draws for any number, and a fading one is drawn on its own with transparent
copies of the materials. So the figures cost at most ten draw calls either way: `apps/web/src/scene/budgets.test.ts`
holds the first view with them to the phone's 150 and every floor's view to its 252 for the whole house.

**Names.** In Walk each figure on the walker's level has its roster name over its head, a label of the page that
follows the figure; the floors hide the figures of other levels, so their names are not shown. The label carries
the figure's state (`data-state`: `stand`, `walk`, `sit`, `type`, `lie`, `leave`), which the staging check `live`
reads. The walk map writes the names of the agents at one spot once, beside the first of them ("Ada, Eli"), and
the visually hidden list says "Ada is working here".

### The spots page

`/agent-spots` draws the plan of each floor with its spots: the activity's icon, a line for the facing, and the
agents. Choose two spots, or click them on the plans, to draw the path between them over both floors. Below the
plans it lists the issues: those of `spotIssues`, a spot with no room to stand, a spot not reachable from the
entrance. A worker (`apps/web/src/agent-spots/spots-worker.ts`) builds the house, the walk world and the
navigation from the home and its placements, checks the spots and answers each path: as a bundle of its own it
shares no chunk with the viewer or the piece page.

## The attic: Services and Infrastructure

The attic under the gable roof is **Services and Infrastructure**, the second designed digital space: a technical
floor for the owner's hosted services, infrastructure and automation. Apartment `apt-first-floor`, "Services and
Infrastructure (designed)", `kind: "digital"`; every room, inner wall and door has `source: "designed"`. The real
attic is someone else's home: none of its layout, furniture or photos is used, and no photo request is made for it.
The exterior walls, their windows, the roof and its roof window stay as they are.

`packages/shared/src/model/agent-hq-attic.test.ts` holds the plan to its rules: the shared stair lands in the
stairwell, whose door opens onto the landing,
every room is reachable through a door from it, no room under 6 m², doors at least 0.8 m wide with standing
headroom on both sides, the walking path from the stair to the control room under at least 2.1 m of roof, no inner
wall across a window or under the roof window.

### Floor plan

North (`-z`) is up; the shared stair arrives in the stairwell on the left, the ridge runs along the hallway.

```text
 +----------+--------------------+-------------+-----------+
 | stairwell|      (low)         |   (low)     |   (low)   |
 | (shared) | .................. | ........... | ......... |
 | well ==  |    Server room     | Operations  D  Control  |
 | arrival v|                    |             |   room    |
 +----D-----+-------D------------+------D------+           |
 | landing      hallway, under the ridge       D           |
 |          +-----D---+----D-----+----D--------+           |
 |          | Network |Automation| Storage     |           |
 | ........ | ....... | ........ | ........... | ......... |
 |  (low)   |  (low)  |  (low)   |  (low)      |   (low)   |
 |          |         |  +-------+-------------+-----------+
 +----------+---------+--+
```

`D` is a door; `==` the balustrade on the well's free edge; `....` is where the roof is 2.1 m above the floor.
Between the two dotted lines is the standing band; outside it the roof comes down to the knee walls.

### Rooms

| Room                  | Id                            | Area  | Purpose                                                                                      | Floor                       |
| --------------------- | ----------------------------- | ----- | -------------------------------------------------------------------------------------------- | --------------------------- |
| Infra landing         | `first-floor-landing`         | 22 m² | the door from the stairwell and the hallway under the ridge to every room; low storage south | screed                      |
| Infra server room     | `first-floor-server-room`     | 25 m² | racks of the hosted services, in the standing band                                           | raised floor of 60 cm tiles |
| Infra operations room | `first-floor-operations-room` | 17 m² | monitoring: a wall of screens and consoles, dark slate walls                                 | light grey tiles            |
| Infra control room    | `first-floor-control-room`    | 22 m² | the central console and the overview, at both east windows; a door from operations           | grey-washed oak             |
| Infra network room    | `first-floor-network-room`    | 10 m² | the network cabinet and the routers                                                          | screed                      |
| Infra automation room | `first-floor-automation-room` | 7 m²  | the automation board, on the hallway wall                                                    | pale grey tiles             |
| Infra storage room    | `first-floor-storage-room`    | 7 m²  | storage and databases: arrays and the backup shelf, under the south roof window              | darker screed               |

Walls are cool greys and blue-greys; the attic has no ceiling of its own, the roof is its ceiling. The inner walls
are light partitions, 0.12 m thick, drawn taller than the ridge so the builder cuts them to the roof planes; the
doors are 0.9 m wide and 2.1 m high.

### Headroom

The roof's underside is 0.65 m above the attic floor at the knee walls and 3.59 m at the ridge (z −5.475). It is
2.1 m or more in the **standing band**, z −8.15 to −2.80, across the whole attic:

- the hallway (z −5.2 to −4.0), the stair's arrival, the landing's door and every other door lie in it;
- racks and other tall equipment, about 2.0 m, stand in it: the server and operations rooms have 2.95 m of it, from
  their hallway wall north;
- the low zones under the eaves, north of the band and south of it, take low furniture and storage.

`headroomAt(model, levelId, x, z)` (`@my-home/shared`) gives the height at a point; the builder draws the roof the
same way (`apps/web/src/builder/buildHome.attic.test.ts`).

### Equipment

The equipment is designed: catalogue types of the Infrastructure set ([catalog.md](catalog.md#infrastructure-set)),
placed in the seed as `first-floor-<type>-<n>`, named "Infra <room> · …". Tall pieces stand in the standing band,
low ones under the eaves; `apps/web/src/models/walking/attic-equipment.test.ts` holds every piece under the roof
(`headroomAt` at its corners), every status id unique, and every agent spot free and reachable from the stair, a
standing one under 1.7 m or more.

| Room            | Pieces                                                                                 | Status elements             |
| --------------- | -------------------------------------------------------------------------------------- | --------------------------- |
| Server room     | four racks in a row facing the hallway, a UPS beside them, a cable tray over the door  | rack units, battery modules |
| Network room    | a network cabinet on its east wall, a router shelf on its west wall, a cable tray      | switches, routers           |
| Operations room | a monitoring wall of 2 × 3 screens on its west wall, two consoles facing it            | screens                     |
| Automation room | the automation board on its west wall, a desk with a screen on its east wall           | board nodes, the screen     |
| Storage room    | a storage array on its west wall, the backup shelf on its east wall                    | enclosures, backup boxes    |
| Control room    | an overview wall of 2 × 2 screens, the central console of three screens, two armchairs | screens                     |

### Stair

The shared `stair-ground-floor-stairwell-first-floor` ([Stairs](#stairs)) arrives southwards in the attic's
stairwell (`first-floor-stairwell`, x 0.36 to 2.75, z −10.59 to −5.95) at z −7.645, under 2.10 m of roof or more.
Its well is open from the lower flight's third step on; the floor west of the arriving flight stays floor, and a
balustrade 1 m high (`first-floor-wall-stairwell-well`) closes the well's edge there. The landing's door
(`door-first-floor-landing-stairwell`) is south of the west window; from it the walk goes south and turns east
into the hallway.
