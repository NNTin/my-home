# The live Agent HQ: agents and service status

The two designed floors come alive: the owner's agents appear in the Agent Headquarters and walk between activity
spots to show what they are doing, and the attic's equipment lights up with the state of the services
([agent-hq.md](../agent-hq.md)). This document answers the open questions of that work with a recommendation each,
and splits it into issues with a first slice. The owner has decided the choices that were
theirs ([§ The owner's decisions](#the-owners-decisions)); every recommendation below follows them.

It builds on what exists: the activity spots, the `AGENT` nav and `pathBetween`, the agent figures and their lazy
layer, the [status ids](../agent-hq.md#status-ids) and `statusOf` (kept apart from the type definitions), and the live feed with its leases ([live.md](../live.md)).

## In short

1. **Agents are live entities:** a new category `agent` with the source `agent-activity` (and `synthetic` for the
   slice) on the existing feed, with leases, keepalive and expiry unchanged. An entity carries a coarse `activity`
   and the `spotId` it is at, nothing else of the agent.
2. **A publisher pushes; the api polls nothing.** A small process beside Orchestrator maps each session's state to an
   activity, allocates a spot with a shared pure function and writes the spot's pose. The feed keeps no code for any
   source.
3. **Viewers walk the figure** from its old spot to its new one along `pathBetween`, over the stair when the spots
   are on two floors, and sit, stand or lie as the spot says.
4. **Service status is a second part of the feed,** like the live doors: per status id a state `ok`, `degraded`,
   `down` or `unknown`, kept until the next observation, turning `unknown` when it is older than its service's window. The api probes the
   components it already talks to; nothing new reaches into the cluster.
5. **Everything stays behind the sign-in and `no-store`,** carries no hostname, address, prompt or secret, and is off
   behind `AGENT_HQ_LIVE` until switched on for staging.
6. **The first slice:** one synthetic agent that walks between three spots on a timer, and one rack unit that follows
   the database's health, both on staging behind the flag.

## 1. Agent activity sources

### Which agents, which activity

The agents are the owner's Orchestrator sessions of this project: the orchestrator and its workers (decided by the owner,
question 1). Orchestrator knows for each session its `kind` (orchestrator, worker), its `status` (for example `working`,
`needs-input`, `stuck`, `done`) and whether its agent is active or idle. CI runs are not agents: they are scheduled
jobs and belong on the attic's automation board (§ 4).

| Session                                          | Activity  | Where                                 |
| ------------------------------------------------ | --------- | ------------------------------------- |
| a worker, working                                | `code`    | an Office desk                        |
| a worker reviewing a pull request                | `read`    | the Library                           |
| the orchestrator, working                        | `meet`    | a Meeting room chair                  |
| a worker waiting on CI of its own pull request   | `monitor` | the Operations room (attic)           |
| a worker running a heavy job (build, test suite) | `build`   | a Workshop bench                      |
| needs input or stuck                             | `wait`    | the Reception, then the attic hallway |
| idle                                             | `idle`    | the Lounge                            |
| done, or the session ends                        | none      | leaves through the Reception          |

The vocabulary is `SPOT_ACTIVITIES` of the [agent spots](../agent-hq.md#agent-spots); `cook`, `eat`, `type`, `browse` and `operate` stay for later variety.
**Recommended:** this table, in the publisher as one mapping function with offline tests. The publisher decides; a
viewer only sees the activity.

### The interface

| Option                                                      | For                                                                                                                                                                   | Against                                                                                           |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **A publisher beside Orchestrator pushes to the live feed** | the state never leaves the machine but as the mapped activity; the api needs no credential for Orchestrator or GitHub; it is "a new source is a publisher" of live.md | one more process to run; it needs a sign-in to the environment                                    |
| The api polls Orchestrator                                  | nothing to run beside it                                                                                                                                              | the cluster would reach into the owner's machine with a credential; the raw state reaches the api |

**Decided: the publisher.** It runs on the machine that runs Orchestrator, reads the session
list locally every 5 s, and writes with the agents' existing sign-in (the `my-home-environments` skill's way in, a
token from the environment, never in the repo). Its lease holds a fixed set of entities, so it holds all eight slots from the start:

- **On start** it takes one lease with eight `agent` entities, one per slot, all without a pose, so none is shown
  (`entitiesPerLease` is 8). A slot's entity id is the slot's for the lease's life.
- **A session that starts** takes the lowest free slot, and the slot's entity appears with its first pose.
- **A session that ends** is hidden (`hide`): viewers get `gone` (`removed`) and walk the figure out (`leave`); the
  lease keeps the entity, never deleting it, and the slot is free.
- **A new session in a freed slot** poses the same entity again; it appears under the same entity id with the slot's
  roster name.
- **Otherwise** it writes a pose when an agent's spot changes and a keepalive every second, and deletes the lease
  when it stops. No session ever needs a second lease or a new one, so no figure walks out and back because another
  agent came.

### Privacy

Only three things about an agent leave the machine: a **slot** (`1` to `8`, the lowest one free when the publisher first
saw the session), a **role** (`orchestrator`, `worker`) and the **activity**. The figure's name comes from the slot,
an invented roster fixed in the repo ("Ada", "Bo", "Cy", …, decided, question 2), never from the session's display name,
which carries the issue's title. Never a prompt, a session's content, a branch, a path, an issue title, a hostname,
a secret or a token. The contract enforces it: the agent's fields are a strict object of enums and small numbers,
so the api refuses a write with any string it does not know.

## 2. Mapping

### Activity to spot, allocation and capacity

The spots are `activitySpots(model, placements)`, as `GET /api/homes/:homeId/agent-spots` answers them. A
derived spot holds one agent; an explicit one its `capacity`.

**Recommended:** a pure function in `@my-home/shared/activity-spots`,
`allocateSpots(spots, agents, previous) → Map<slot, spotId>`, which the publisher calls and the tests hold.

Each activity has a **home room**, the room the § 1 table names; the other spots of that activity are its overflow:

| Activity  | Home room       | Its spots there                              | Other spots of the activity, in order                          |
| --------- | --------------- | -------------------------------------------- | -------------------------------------------------------------- |
| `code`    | Office          | six desks                                    | none                                                           |
| `read`    | Library         | two reading desks, two armchairs             | the Lounge's two armchairs, the control room's two             |
| `meet`    | Meeting room    | eight chairs                                 | none                                                           |
| `monitor` | Operations room | two consoles                                 | the automation room's desk, the control room's console         |
| `build`   | Workshop        | two benches                                  | none                                                           |
| `wait`    | Reception       | `ground-floor-reception-wait`, room for four | the attic hallway's `first-floor-hallway-wait`, room for three |
| `idle`    | Lounge          | the sofa's seats                             | none                                                           |

The armchairs' spots are `read` (a seat's spot is the type's, not the room's), and a desk's `use` makes its spot
`code`, `read` (`reading`) or `monitor` (`console`), so the attic's four console desks are all `monitor`.

1. An agent whose activity did not change **keeps its spot**, so a worker keeps its desk.
2. Otherwise it takes the **first free spot of its activity**: the home room's spots first, then the others; within
   each, by level from the ground floor up (the level's elevation), then room id, then spot id. A worker's new desk
   so never depends on timing. Agents are served in slot order.
3. When every spot of the activity is taken, it **overflows** into `wait` and then `idle`, in the same order: the
   Reception, the attic hallway, the Lounge. With eight agents at most and room for seven waiting, this always
   fits; should it not, the agent stands at `ground-floor-reception-wait` beyond its capacity.
4. A spot whose piece is gone (trashed) frees its agent, who is allocated again.

The ground floor has no `wait` spot today: the implementation adds `ground-floor-reception-wait`, an explicit spot
beside the counter with `capacity: 4`. A waiting agent so goes to the Reception, and only the fifth to the seventh
go up to the attic hallway. The other spots of the HQ are no activity's place for agents of the table: `eat` (the
kitchen table), `cook`, `browse` (the shelves), `operate` (the racks, the cabinets and the Reception counter's
seat) and `arrive` (in front of the counter, and the attic's stair arrival).

Only `read` and `monitor` can overflow into other rooms, and only past four and two agents. The `allocateSpots`
tests of the first slice pin it on the seed's spots: the first waiting agent at the Reception and the fifth in the
attic hallway, the fifth reader in a Lounge armchair, the third monitoring agent at the automation room's desk.

### Walking

The publisher writes the new spot's pose (its floor point, its yaw and its level) and its `spotId`. A viewer that
has the figure at another spot walks it there:

- along `pathBetween(nav, from, to)` on the `AGENT` nav, over the stair between the floors, at 1.2 m/s;
- turning to the spot's yaw on the last 0.3 m, then taking its posture;
- when no path is found, or the nav is not built yet, the figure appears at the new spot (the snap of live.md);
- a viewer that joins later, or reconnects, places every agent at its spot from the snapshot, without walking;
- a hidden or cut-away level hides the figure as now, and the walk goes on, so it comes out where it should be.

Every viewer walks the same path at the same speed, so two screens agree within the network's delay. The nav is
built once, in the agent layer, when the first agent needs to walk, and is kept for the page.

### Animation states

| State   | When                     | Figure (procedural, today's placeholder with arms) |
| ------- | ------------------------ | -------------------------------------------------- |
| `walk`  | on the way               | a step cycle, the body bobbing                     |
| `stand` | a `stand` spot           | still                                              |
| `sit`   | a `sit` spot             | seated, as today's `sit`                           |
| `type`  | sitting at a `code` spot | seated, the hands at the desk; a typing loop later |
| `lie`   | a `lie` spot             | lying, as today's `lie`                            |
| `leave` | the entity is `gone`     | walks to the Reception's `arrive` spot and fades   |

**Recommended:** the scene draws on demand, so only walking draws frames; a resting figure is still. Idle loops
(typing, reading, nodding) come in a later issue, at most 10 frames a second, only while the floor is in view.

## 3. The live layer

| Option                                                            | For                                                                                                                                | Against                                          |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| **live.md's entities: category `agent`, source `agent-activity`** | leases, keepalive, expiry, the stream, reconnects, the snapshot and the lazy layer exist and are tested; the walk map's list works | the entity gets two optional agent fields        |
| A separate feed `/agent-activity`                                 | its own shape                                                                                                                      | a second stream, a second set of lifecycle rules |

**Recommended: the live feed.**

- `LIVE_CATEGORIES` gets `agent`, `LIVE_SOURCES` gets `agent-activity`; `synthetic` is already reserved.
- An `agent` entity carries `agent: { slot, role, activity, spotId }` beside its `pose`; any other category with
  `agent`, or an agent without it, is refused, as an `actorId` on a person is today. Its pose is the spot's floor
  pose, so the walk map's dot and the visually hidden list ("An agent is working here") need nothing new.
- Lifecycle unchanged: a keepalive every second, the lease gone after 5 s. Eight agents are 8 of the home's 32
  entities.

**When a source goes away**, its lease expires and each agent is `gone` (`expired`): the viewer walks it out
through the Reception (`leave`). A lost stream clears every figure, as for every marker, and the next snapshot puts
them back at their spots. There is no "last known" agent: an agent the publisher no longer reports is not there.
The home model's `agents` are a separate, static list; with the feed on they are drawn as before.

## 4. Service status

### Which services, from where

**Decided:** my-home's own components first, whose names are public in `charts/my-home` already. Each environment's api reports its own environment, so staging shows staging's services:

| Service  | Status from                                                             | Status ids                                                           |
| -------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| api      | itself: up while it answers                                             | `first-floor-server-rack-1/unit-<n>`                                 |
| web      | the api asks the web server's health through the cluster's service name | a unit of `first-floor-server-rack-1`                                |
| database | the api's `select 1`, with its time                                     | `first-floor-storage-array-1/enclosure-1`, and the slice's rack unit |
| render   | the api's existing `RENDER_URL` health                                  | a unit of `first-floor-server-rack-2`                                |
| masks    | the api's existing `MASKS_URL` health                                   | a unit of `first-floor-server-rack-2`                                |
| backups  | the nightly backup's result                                             | `first-floor-backup-shelf-1/box-<l>-<n>`                             |
| CI       | `develop`'s latest run, its jobs in order                               | `first-floor-automation-board-1/node-<n>`                            |
| overview | the worst state of the rest                                             | `first-floor-screen-wall-2/screen-1-1`                               |

| Option for the source                       | Verdict                                                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **the api probes what it already talks to** | **recommended first:** no new credential, no new network reach, nothing it does not know already         |
| the Kubernetes API (pod readiness)          | later, if wanted: needs a Role in the chart to read the namespace, and tells little more than the probes |
| the Helm release (`charts/my-home`)         | says what was deployed, not whether it works: a version on a screen at most                              |
| an uptime check from outside                | the staging checks already do it on deploy; not continuous                                               |
| CI results                                  | a status publisher on the owner's machine reads them with `gh` and pushes, like the agents               |
| the nightly backup                          | the api lists its namespace's Jobs with a Role in the chart (`get`/`list` Jobs, staging only)            |

Services beyond my-home's own come only when the owner asks for them; then their names and their mapping live in a
cluster ConfigMap, never in this repository.

### The mapping

A service maps to one or more status ids (`<placement id>/<element id>`): **a rack unit per service**, the
storage array's enclosures for databases, the backup shelf's boxes for backups, **the automation board's nodes per
CI job** in workflow order, a screen per environment on the monitoring wall and the overview on the control room's
wall. **Recommended:** the mapping for my-home's own services as data in the shared package
(`packages/shared/src/model/service-status.ts`): `{ service, label, statusIds, staleAfterMs }`, checked offline against the seed's
placements and `statusOf` (every id exists, none twice). An element mapped to nothing stays as the catalogue draws it.

`staleAfterMs` is how long a service's last observation counts, set from how often it is written:

| Service                           | Written                     | `staleAfterMs` |
| --------------------------------- | --------------------------- | -------------- |
| api, web, database, render, masks | the api's probe, every 15 s | 45 s           |
| backups                           | once a night                | 26 h           |
| CI                                | when `develop` runs         | 7 days         |
| overview                          | the worst of the rest       | none: derived  |

The window is the mapping's, in the repo, not the writer's: a publisher cannot keep a status fresh by asking for a
longer window. The offline test holds every service to one.

### States and colours

| State      | Meaning                                                                    | LED and screen colour |
| ---------- | -------------------------------------------------------------------------- | --------------------- |
| `ok`       | the last probe passed                                                      | green `#3fb950`       |
| `degraded` | it passed slowly (over 1 s) or a part of it failed                         | amber `#d29922`       |
| `down`     | it failed twice in a row                                                   | red `#f85149`         |
| `unknown`  | no observation yet, or the last is older than the service's `staleAfterMs` | grey `#6e7681`, unlit |

Colours are steady; nothing blinks, so the status draws no frames of its own. A visually hidden list says each
service's label and state ("Database: ok"), for assistive technology and the checks.

### In the feed

Status is state per element, like a door's angle: it has no lease and persists until the next observation. The
live snapshot gets `status: [{ statusId, state, observedAt }]` beside `doors`, and the stream a `status` message
on each change. The api probes every 15 s and sends only changes; it sets `unknown` itself when a service's last
observation is older than its `staleAfterMs`, so a viewer needs no clock. A status publisher (CI) writes
`PUT /api/homes/:id/live/status` with the list it owns; the api's probes write the same store from inside.

## 5. Security

These feeds tell what runs where, so:

- they are on the live endpoints, which need the sign-in; the publisher uses the agents' identity;
- every live and agent-spot answer is `Cache-Control: no-store` (the web server already marks what it serves behind the
  sign-in private; a test holds `no-store` for the new routes), and the lazy chunks carry code only, no state, so the
  edge's cache of `/assets` learns nothing from them;
- a status carries a status id, a state and a time; the labels are fixed in the repo; the probe targets stay in the
  api's configuration. No hostname, address, URL, port or secret is in a message, in the 3D view or in an MCP
  picture. An offline test feeds every message type through a check that refuses a URL, an IP address, a host-like
  name or a token-like string;
- the MCP App's pictures (`apps/render`) draw the floors without live state.

## 6. Performance

- **Rates:** an agent changes activity every few minutes, its keepalive is once a second; the status changes rarely
  and the api sends only changes. Both are tiny beside a walker's ten poses a second.
- **Draw calls:** the figures share their materials; with arms a figure is five meshes. Beyond two agents they
  become one `InstancedMesh` per part, five draws for all of them. The status lights are one `InstancedMesh` of small
  emissive quads at `placementStatus` positions over the equipment's LEDs, with a colour per instance: one draw for every
  status element of the attic. The phone's budget of 150 holds; the PR measures it.
- **Bundle:** the agents' walking, the nav and the status lights are in the lazy chunks `agents/agent-layer` and
  `live/live-layer`, loaded only when the feed has an agent or a status; the main chunk and the catalogue pages carry
  none of it. `statusOf` is already apart from the type definitions .
- **The nav:** `buildAgentNav` covers the whole home; it is built once, on the first walk, in an idle callback, and
  the figure snaps until it is ready. The PR measures its time on the phone.

## The flag

`AGENT_HQ_LIVE` (the api's environment, a boolean, off by default) switches on the synthetic agent and the api's
probes. The chart sets it for staging only (decided, question 6). The viewer needs no flag of its own: with the flag off
the feed has no agent and no status, and the viewer loads nothing new.

## The owner's decisions

The owner took every recommendation:

1. **Which agents:** the Orchestrator sessions of this project only, at most eight.
2. **Their names:** an invented roster name per slot and the role, never a session's display name or its issue.
3. **What leaves the machine:** a slot, a role and a coarse activity, nothing else.
4. **The publisher:** a process on the machine that runs Orchestrator, with the agents' sign-in.
5. **Which services:** my-home's own first; others only with their names and mapping outside the repository.
6. **Production:** staging only; production only when the owner asks for it.

## Implementation issues

1. **First slice, the agent.** `agent` and `agent-activity` in the contract, the entity's `agent` fields, refused
   elsewhere; the roster of names per slot in the shared package. The Reception's `wait` spot,
   `ground-floor-reception-wait` with `capacity: 4`, in `home.json`. `allocateSpots` with offline tests, pinned on
   the seed's spots as § 2 says. Behind `AGENT_HQ_LIVE`, the api runs one synthetic agent (source `synthetic`) that
   moves between an Office desk (`code`), a Meeting room chair (`meet`) and a Lounge sofa seat (`idle`) every 30 s.
   The live layer draws it with the agent figure, and the viewer walks it with `pathBetween`. The chart sets the flag
   on staging. Offline tests for the mapping and the walk; visible on staging.
2. **First slice, the rack unit.** `status` in the snapshot and the stream, the store with staleness, and
   `service-status.ts` with its first entry: the database, its rack unit `first-floor-server-rack-1/unit-2` (the
   bottom server) and `staleAfterMs` 45 s. Behind the flag, the api probes the database every 15 s. The status light
   in the viewer, the hidden list. The privacy check of § 5 on every message type, and `no-store` on the live
   routes, each held by a test. Visible on staging.
3. **The agent publisher.** The process beside Orchestrator: read sessions, map with the table of § 1, allocate,
   publish with the lease of eight slots.
4. **The figure's states.** Arms, `walk`, `type`, `leave`; instancing beyond two agents; the roster names over the
   figures in Walk; idle loops at a low frame rate.
5. **My-home's services.** The mapping of § 4 for api, web, render and masks and the database's enclosure, the
   overview screen, the colours on every element kind (units, enclosures, screens).
6. **CI and backups on the board.** `PUT /api/homes/:id/live/status`, which takes only status ids its service maps
   to, under the sign-in and `no-store`; the mapping's CI and backup entries; a status publisher for `develop`'s jobs
   on the automation board's nodes; the api's read of the backup Jobs for the nightly backup on the backup shelf.

1 and 2 are independent and start first; 3 and 4 wait on 1, 5 and 6 on 2. Whichever of 1 and 2 merges second adds
its messages to the other's privacy check. They are filed as issues once this design and the activity spots' work
are merged.
