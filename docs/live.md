# Live entities

The api keeps a live feed of where moving things are in a home: a person walking in the viewer, later a phone that
tracks itself, a robot vacuum or a cat seen by a camera. Publishers write poses over HTTP; viewers receive a
snapshot and then each change. Only the latest pose of each entity is kept, in the api's memory: nothing is
stored, and a restart empties the feed. Publishers write again and viewers reconnect to a fresh snapshot.

The contract is `@my-home/shared/live`, an entry of its own so that the main chunk stays lean
([architecture.md](architecture.md)). Both ends validate with it: the api its requests, answers and every stream
message, a client what it reads.

## The contract

- **Entity:** an opaque `entityId` (issued by the api), a `category` for drawing it, its latest `pose`, an
  optional tracking `quality`, for a pet an optional `actorId`, `updatedAt` (the api's time of the write that
  carried the pose) and a `source`.
  A viewer receives exactly these fields: never a lease, a secret, an account name, a device id or a camera frame.
- **Category:** `person`, `pet` for a cat or a dog the phone's camera sees during Locate
  ([android.md](android.md#objects-in-ar)), and `agent` for an agent of the Agent HQ
  ([agent-hq.md](agent-hq.md#live-agents)); `robot` is reserved.
- **Source:** `walk` (the walk controls), `android-tracking` (the Android app's tracking), `camera-track`
  (an animal tracked by the phone's camera), `agent-activity` (the agents of the HQ, [§ Agents from
  Orchestrator](#agents-from-orchestrator)) and `synthetic` (the api's own
  agent behind `AGENT_HQ_LIVE`); `vacuum` is reserved. A value outside these lists is refused. Adding one is one line in
  `LIVE_CATEGORIES` or `LIVE_SOURCES`.
- **Pose:** `position` `{ x, y, z }` in metres in the home's coordinates (Y up), at the floor-contact point: the
  feet of a person, the centre of a vacuum or a cat on the ground ([home-model.md](home-model.md#conventions)).
  `yaw` in radians, zero facing `-z`, and `levelId` (an id of the home model) are optional: a cat track may have
  neither.
- **Device** (optional, in the pose): `device` `{ height, pitch, roll }` for a source that knows how a device
  is held. `height` is metres above `position.y` (0 to 3), `pitch` radians up from level (±π/2) and `roll`
  radians about the viewing direction (±π); the heading stays the pose's `yaw`. All three or none. A walk pose
  has none, and a viewer draws a pose without it as before.
- **Quality** (optional, for physical sources): `{ state: 'tracking' | 'limited', confidence?: 0..1 }`. A walk
  pose has none. A viewer can also receive the state `last-known`, which only the api sets
  ([§ A pet's last known place](#a-pets-last-known-place)); a publisher that sends it is refused.

- **Actor** (optional, only for a `pet`): `actorId`, the id of one of the home model's `actors`
  ([models.md](models.md#an-actor)), from a source that recognised the cat. It comes with every pose that is
  known to be that cat; a pose without it says "a cat". Every source uses the same id for the same cat, so it is
  what makes two sources' observations one marker ([§ A known cat](#a-known-cat)). A person or a robot
  with an `actorId` is refused. The phone's camera tracking sends it for a
  cat the phone has learned ([android.md](android.md#objects-in-ar)).

- **Agent** (only for an `agent`, and always with its pose): `agent` `{ slot, role, activity, spotId }`, a strict
  object: `slot` 1 to 8, `role` `orchestrator` or `worker`, `activity` one of the agent spots' activities
  ([agent-hq.md](agent-hq.md#agent-spots)) and `spotId` the activity spot it is at. The pose is the spot's floor
  pose: its point, its yaw and its level. A person, a robot or a pet with `agent`, an agent pose without it, or an
  agent field the object does not know is refused, so nothing else of an agent (a name, a title, a host) can reach
  a viewer. The figure's name comes from the slot ([agent-hq.md](agent-hq.md#live-agents)).

Identity, credential and source are three things. An **entity** is what viewers see. A **lease** is a
publisher's credential: it owns a set of entities, from one (a walker) to several (a camera with many cat
tracks). The **source** says where an entity's poses come from; the feed itself has no code for any source.

## The endpoints

Every request needs a signed-in identity (the edge's sign-in) and a
home that exists. Outside production (development, tests) the sign-in is not needed.

| Request                                                         | What                                                                                                                                                                                                    |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/homes/:id/live/stream`                                | `text/event-stream`: a `snapshot` message first, then `pose` and `gone` messages as they happen                                                                                                         |
| `GET /api/homes/:id/live`                                       | the same state as one JSON snapshot `{ entities, doors?, status? }`, for polling                                                                                                                        |
| `POST /api/homes/:id/live/leases`                               | `{ entities: [{ category, source, pose?, quality? }] }` (1 to 8; an entity with a pose is shown at once) → `201 { leaseId, secret, entityIds, keepaliveMs, expiryMs, updatesPerSecond }`                |
| `PUT /api/homes/:id/live/leases/:leaseId`                       | `{ seq, poses: [{ entityId, pose, quality? }], hide?: [entityId] }` with the header `x-live-lease: <secret>` → `{ outcome, accepted, seq }`; an empty `poses` is a keepalive                            |
| `DELETE /api/homes/:id/live/leases/:leaseId`                    | with `x-live-lease`: removes every entity of the lease and releases it (`204`)                                                                                                                          |
| `DELETE /api/homes/:id/live/leases/:leaseId/entities/:entityId` | with `x-live-lease`: removes that entity (`204`); the lease is released with its last entity                                                                                                            |
| `PUT /api/homes/:id/live/doors/:openingId`                      | `{ angle, confidence }` → `200 { openingId, angle, confidence, observedAt }`; `404` when the opening is no hinged door with a leaf ([§ Live doors](#live-doors))                                        |
| `DELETE /api/homes/:id/live/doors/:openingId`                   | forgets a door's live angle (`204`), so viewers show the model's again; `404` when the door has none                                                                                                    |
| `PUT /api/homes/:id/live/status`                                | `{ service, observedAt, status: [{ statusId, state }] }` from a status publisher, `ci` only → `200 { status }`; `400` for a status id its service does not map to ([§ Service status](#service-status)) |

- The secret is shown once, in the answer of `POST`; the api keeps only its hash. A write needs the secret
  **and** the identity that took the lease: another lease, another identity or a wrong secret gets `403`.
- An expired lease is a normal event, not an error: a write to a lease the home does not have (expired,
  released, or another home's) answers `200 { outcome: 'expired', accepted: false, seq: -1, expired: true }`, and the publisher
  takes a new lease at once, with its pose in it, so that viewers see it again after one request. The stream
  can bring that pose before the lease's answer names the publisher's own entity, so the page holds back every
  entity that first appears while its lease is asked for and shows the others once the answer came; it never
  sees itself. A publisher
  counts `expiryMs` from when it sent its last accepted request, not from the answer: the api renews when the
  request arrives, which is after it was sent, so the publisher never thinks a lease alive that the api has let
  expire. Once that time is up it releases the old lease and takes the new one without writing to the old one
  first; deleting a lease the api has already let expire answers `204`. A page whose timers stalled for 5 s (a phone
  that slept, a busy main thread) so comes back without an HTTP error, which a browser would log.
- **Hiding.** `hide` takes entities of the lease off the feed without giving them up: viewers get `gone`
  (`removed`) for each one that was shown, the lease keeps the entity, and its next pose shows it again under
  the same `entityId`. While hidden, an entity sends viewers nothing and is in no snapshot, so a viewer who
  joins meanwhile does not learn of it. Only its own lease can hide it or show it again (`403` otherwise).
  Keepalives hold the lease as for any entity, and a lease that is not renewed for 5 s expires with it. A physical source that loses its position hides its entity and keeps the lease alive
  with keepalives; if the publisher itself dies, the expiry removes everything as before.
- **Sequence numbers** are the publisher's, one counter per lease. A write whose `seq` is not greater than the
  last accepted one is discarded with `{ outcome: 'stale', accepted: false, seq: <the last accepted> }` and does
  not renew the lease. Client clocks are never read: `updatedAt` and every timeout are the api's.
- **The answer** of a write is told by `outcome`: `accepted` (with its `seq`), `stale` or `expired`. `accepted`
  and `expired` repeat it for publishers that read them; new code reads `outcome`, and the two fields go later.
- A write names each entity once: twice in `poses`, twice in `hide`, or in both is refused (`400`).
- Every answer of these routes, a refusal too, is `Cache-Control: no-store`; an `onSend` hook of
  `routes/live.ts` sets it and a test calls every route for it.

### The stream

Each message is one event, `data: <json>`, with a `type`:

- `snapshot` `{ entities, doors?, status? }`: the whole state; `doors` is left out when no door has a live angle,
  `status` when no service was observed. A viewer replaces everything it shows with it. It comes first, and
  again whenever the connection fell behind.
- `pose` `{ entity }`: an entity's new pose (and its first one: an entity appears with its first pose).
- `gone` `{ entityId, reason }`: `removed` (a delete) or `expired`.
- `door` `{ door }`: a door's new live angle; `door-gone` `{ openingId }`: it was forgotten.
- `status` `{ status: [{ statusId, state, observedAt }] }`: the status elements whose state changed
  ([§ Service status](#service-status)).

No message carries a URL, an IP address, a host-like name or a token-like string: `privateLeak` of
`@my-home/shared/live` refuses them, and tests run it over one message of every type and over every
message the api's feed sends in a scenario that produces each type.

A comment line (`: keepalive`) every 15 s keeps proxies from closing a quiet stream. The api answers the stream
with `X-Accel-Buffering: no`, so nginx's API proxy passes each event on at once; the preview check `live`
measures it through the edge and the proxy ([deployment.md](deployment.md#checks-on-staging)).

A viewer that loses the stream clears what it shows and reconnects; the new snapshot is the whole state. When a
viewer's connection is slower than the updates, the api skips writes to it until the connection drains and then
sends one fresh snapshot, so a slow viewer recovers with the current state rather than a backlog.

## The lifecycle

The values are trials, in one place (`LIVE_LIFECYCLE` and `LIVE_LIMITS` of `@my-home/shared/live`):

| Value              | Trial | Meaning                                                                                             |
| ------------------ | ----- | --------------------------------------------------------------------------------------------------- |
| `keepaliveMs`      | 1 s   | a publisher with nothing new writes an empty `poses` this often                                     |
| `expiryMs`         | 5 s   | after the last accepted write a lease expires: its entities are `gone` (`expired`) for every viewer |
| `updatesPerSecond` | 10    | at most this many `pose` messages per entity and second; a newer pose replaces a pending one        |
| `writesPerSecond`  | 20    | writes per lease and second (a burst of 20); more get `429` (`too-many`)                            |
| `bodyBytes`        | 4 kB  | the largest lease or write body (`413`)                                                             |
| `entitiesPerLease` | 8     | entities one lease may own                                                                          |
| `entitiesPerHome`  | 32    | entities in a home's feed; a lease beyond it gets `429`                                             |

Removal reaches viewers at once on a delete and within the expiry on a closed tab or a lost connection.

### A pet's last known place

A person's marker goes when its lease does. A `pet` does not: the home keeps showing where it was last seen,
with the time, until it is seen again.

- **When a pet stops being seen** (its lease hides it, ends or expires) the entity stays on the feed with the
  same `entityId`, its last `pose` and its `updatedAt`, and the quality state `last-known` (the confidence it
  had is kept). Viewers get that as a `pose` message, not a `gone`. A pet that was never shown leaves nothing.
- **Seen again by the same lease**, it is live again under the same id.
- **Seen by another lease**, or by another entity of the same one, a known cat moves to its new place
  ([§ A known cat](#a-known-cat)). A pet that is shown for the first time without one replaces the last known
  _unknown_ pet nearest to it, if a cat can have walked that far since: 1.5 m plus 1.5 m for every second since
  it was last seen, measured in all three directions. That one is `gone` with the reason `replaced`. Otherwise
  the new pet is one more marker. Two unknown cats can take each other's place; an unknown cat never takes a
  known one's.
- **At most 8** last known places a home (`LIVE_LAST_KNOWN`); a ninth drops the one seen longest ago
  (`gone`, `expired`), an unknown cat's before a known one's.
- **Kept in the api's memory**, like the rest of the feed: a restart of the api forgets every last known place.
  The home is kept in memory for them also when nobody watches and no phone shares.

### A known cat

Entities of a home with the same `actorId` are the same cat, whatever lease or source they come from, and
viewers see **one marker** for it:

- **Seen again** by any source, the cat leaves its last known place, however far away that was (`gone`,
  `replaced`), and is live where it was seen.
- **Seen by two sources at once**, it stays the marker of the source that had it. It passes to the other when
  that one tracks the cat and the first is `limited`, hides it, ends or expires; on a tie it stays where it is. Viewers
  hear nothing of the entity behind; its lease is written as before.
- **Recognised late:** a source publishes "a cat" until it is sure, so for that time a second marker stands beside
  the cat's last known place. With the first pose that carries the `actorId` the two become one.
- **An entity used for another animal** leaves the known cat behind: when a hidden entity is posed again without its
  cat's `actorId` or with another's, the last known place stays, under an entity id of its own
  (`gone`, `replaced`, for the old one).
- **A corrected identity:** an entity that takes back its `actorId` while it is live frees the cat for
  another source that sees it. Without one, the cat has no marker until it is recognised again.

## Adding a source

A new source (the Android app's tracking, a robot vacuum, a camera's cat tracks) is a publisher, not a change of
the feed:

1. Put its value in `LIVE_SOURCES` (and a new category in `LIVE_CATEGORIES`) if it is not there.
2. Convert its poses to the home's coordinates before publishing (a device's or a camera's frame is the
   publisher's business), at the floor-contact point, with `yaw` and `levelId` only when it knows them, and a
   `quality` when it has one. A source that can tell the home's cats apart sends the `actorId`, and leaves it out
   when it is in doubt.
3. Take one lease for all its entities, write with an increasing `seq` at most 10 times a second per entity,
   send a keepalive every second while nothing moves, `hide` an entity whose position it has lost, and delete
   the lease when it stops. A lost connection is the expiry's business.

## Sharing from Walk

Walk shares from the moment it opens, with the pad ([walking.md](walking.md#sharing-and-moving); the publisher is the
lazy chunk `live/live-share.tsx`): it takes a lease for one `person` with the source `walk`. It reads the
figure's floor pose every 100 ms and writes it when it changed, and a keepalive once a second when it did not.
Leaving Walk, or turning to Automatic, deletes the lease at once; Automatic shares the phone's own tracking
instead (below). A write that fails makes the bar say "Sharing is not
available right now" and the next one sends the current pose; a lease that expired is taken again. The
publisher knows nothing of walking: it takes a source and a function that reads the pose, so the Android
tracking source uses it unchanged.

## Sharing from the phone's tracking

**Share position** in Locate on the Android measure page ([android.md](android.md#locate-the-measurement)), and
Walk's Automatic always, publishes where the phone's holder really stands: one `person` with the source `android-tracking`. It is the
same publisher as Walk's (`live-feed/publish.ts`); only the function that reads the pose differs
(`android-measure/locate/live-pose.ts`):

- **What is sent:** the position Locate tracks, on the floor of the located level, with the heading when Locate
  knows it, and a `quality`: `tracking` while the position is depth-checked and steady, `limited` otherwise,
  with the matcher's score of the last search as `confidence` (0 to 1, in steps of 0.05).
- **When:** only after a depth-checked position. The position from the walk-mode start alone is never sent.
- **The phone:** the pose's `device`, read from the same camera view as the position (`deviceOf`): the phone's
  height above the located floor in centimetres, its pitch and its roll in milliradians. Pitch and roll are
  taken against gravity, so they do not depend on the alignment with the plan.
- **How often:** a new pose when the holder moved 3 cm or turned 2°, or the phone rose 3 cm or tilted 2°, at
  most 10 a second; a keepalive once a second otherwise.
- **Loss:** when Locate has no position, the last pose stays for up to 2 s as `limited`; then the entity is
  hidden. A position that stays `limited` for 10 s is hidden too. It returns under the same `entityId` with the
  next depth-checked position.
- **A failed write** does not change this: the publisher keeps apart what the feed may still show and the last
  reading it sent. After a write that failed it sends the pose again, and when the position is lost it still
  hides the entity.
- **Privacy:** only the pose and the quality leave the phone: no frame, no depth and nothing of a recording.

Today the phone aligns itself and the feed receives poses already in the home's coordinates. A shared
localization service would later change where the pose comes from, not the feed or the renderer.

## What a viewer sees

The viewer shows the live layer, `live/live-layer.tsx`, a lazy chunk of a few kB loaded after the home, which
keeps the main chunk free of all of it. It follows the stream of the home (`live/follow.ts`; `EventSource`
reconnects by itself) into the store `live-feed/feed.ts`. On a lost stream it clears every marker and builds them again from the next snapshot; a stream the
browser gave up on is opened again after 5 s, then 10, up to a minute. The entities a page publishes itself are
never drawn on that page.

The layer draws one marker per remote entity in the 3D scene, the same in Orbit and Walk:

- a figure per kind (`figureKind` of `live-feed/figures.ts`, from the category and the source), each on a ring
  on the floor:
  - **the phone holder** (a `person` from `android-tracking`): a capsule an arm's length behind a phone. The
    phone hangs at the published `device` height and is turned by its pitch and roll
    (`phoneTransforms`, unit-tested); a translucent view beam leaves it when the pose has a `yaw`. Without a
    `device` the phone is level at 1.35 m. A low phone makes the holder shorter, down to 0.9 m;
  - **the walker** (a `person` from `walk`): the capsule of the walk figure with a heading cone and two
    footprints ahead of it, and no phone. The page's own walk figure carries the same footprints;
  - **another person:** the capsule and the cone alone; **anything else:** a short cylinder, the fallback;
- a second, wider ring when the entity carries a `quality` (a physical source), and the whole marker pale
  while that quality is `limited`;
- a colour from the entity id, never from an account, carried by the marker's geometry: every marker shares the
  layer's four materials (ring, body, solid, beam), so a marker that comes or goes, turns pale or changes its
  kind never compiles or releases a shader program;
- hidden on a level the observer cut away or hid; walls hide it like everything else;
- between two poses it glides for 150 ms, the heading and the phone's roll the short way round; a jump of more than 1.5 m (a Move on
  the map) snaps instead. The demand-rendered scene draws while a marker glides and says so to the frame governor.
  A write that leaves the place and the look as they are (the same pose again, or only another confidence) starts no
  glide and draws nothing.

The walk map shows each remote entity on its level in its colour, with its heading when it has one and an
icon per kind: a phone for the phone holder, two footprints for the walker, a dot for the rest; a tracked one is
ringed and a `limited` one pale.

A pet has no marker. A known cat (an `actorId` the home has an actor for) is the cat's own model
([models.md](models.md#a-cat-the-home-sees)): it stands where it was seen and walks or runs to where it is seen next,
with its name over it, "Chili", and "Chili, seen 5 min ago" at its last known place, also beside its paw on the
map and in the list of pets. The age counts on by itself, in whole minutes, hours and days
(`live-feed/seen.ts`). An unknown cat, or an `actorId` the home has no actor for, is drawn nowhere. A photo request is no live entity: it stands as a camera on a tripod
([photos.md](photos.md#browsing-photos)), on the map as a camera icon.
An agent has no marker either: the live layer loads the agents' lazy chunk `agents/agent-layer` after the loading
screen, when the feed has one, and it draws the agent's figure at its spot, walks it to the next and, when it is
`gone`, out through the Reception ([agent-hq.md](agent-hq.md#live-agents)). The feed keeps the last pose of a gone
agent (at most 32) until it is posed again, a snapshot comes or the stream is lost, for that walk. The walk map shows
it as a dot with its roster name.

For assistive technology and for the checks, a visually hidden list says "Someone is walking here" for each,
"Someone is here" for a tracked person, "Someone is here, position uncertain" while its quality is `limited`,
"Ada is working here" for an agent, with its roster name, and "Something is moving here" for a robot; it lists no pet.

The browser checks other than `live` get an empty feed in their browser (`infrastructure.mjs` of the
`my-home-environments` skill), so a figure of a concurrent check never draws into their pictures.

## Agents from Orchestrator

The agents of the [Agent HQ](agent-hq.md#live-agents) are the Orchestrator sessions of the `my-home` project: the
orchestrator and its workers, at most eight. Their publisher is `agent-publisher.sh staging` of the
`my-home-environments` skill (`src/agents/`), run on the machine that runs Orchestrator with the agents' sign-in;
staging only, as `AGENT_HQ_LIVE` is.

- **Reading:** every 5 s it reads `ao session ls --all --project my-home --json`: each session's role, status,
  whether its agent is active and when it last was (`lastActivityAt`), and its pull requests' CI;
  `ao review ls <session>` for a session with a pull request, whether Orchestrator's reviewer is reading it; and
  whether one of the session's processes holds the machine's heavy-job slot (`ao-heavy` exports `AO_HEAVY_ACTIVE=1`
  once it holds it; the publisher reads only that and `AO_SESSION_ID` from a process's environment). Nothing else
  of a session is parsed.
- **Mapping** (`activityOf`): needs input or stuck `wait`; a heavy job `build`; the orchestrator working `meet`; a
  worker working `code`; a worker whose pull request is reviewed `read`; a worker waiting on the CI of its own pull
  request `monitor`; idle `idle`; done, merged or ended leaves. In this order: a working agent codes even while its
  CI runs. An agent is working while it is active and for a minute after (`IDLE_AFTER_MS`), so a pause between its
  turns does not walk its figure to the Lounge and back.
- **Slots:** a session keeps its slot while it is there; a new one takes the lowest free slot. A slot freed in a
  round is free from the next one, so its figure walks out before another comes. A ninth session waits for a slot.
- **Spots:** `allocateSpots` over `GET /api/homes/:id/agent-spots`, read every round, with the last round's spots
  as `previous`, so a worker keeps its desk. Agents at one spot are posed at their places in its queue
  (`spotPlace`, [agent-hq.md](agent-hq.md#allocation)).
- **The lease of eight slots:** on start one lease of eight pose-less `agent` entities, source `agent-activity`,
  the slot's entity at the slot's index. A session that takes a slot poses its entity with its spot's floor pose
  and its `agent` fields; one that ends is hidden (`hide`), never deleted; the next session in the slot poses the
  same entity again. A pose when a spot or an activity changes, a keepalive every second otherwise. An expired lease
  (an `expired` answer, or no accepted write for `expiryMs`) is released and taken again with what is shown. Ctrl-C
  or `SIGTERM` deletes the lease, and every figure walks out.
- **What leaves the machine:** per slot only `slot`, `role`, `activity`, `spotId` and the spot's pose. Never a
  session's id, display name, prompt or content, a branch, a path, an issue or its title, a pull request, a
  hostname, a secret or a token. A test runs the publisher over sessions that carry such strings and holds every
  write to these fields and to `privateLeak`.

`agent-publisher.sh staging --dry-run` prints one round, `slot role activity spotId` per agent, and writes nothing.

## Live doors

A door's place belongs to the home model; only how far it is open is live. Its state is
`{ openingId, angle, confidence, observedAt }`: `angle` in degrees from 0 (closed) to 90 (open as far as the model
draws a door, `DOOR_OPEN_DEGREES`), `confidence` 0 to 1 and `observedAt` the api's time of the write.

- **Which doors.** An opening of type `door` whose catalogue type swings (`hingeSide`) and has a leaf with the
  home's opening overrides. Its hinge, its direction closed and fully open and its width are `doorSwing` of
  `@my-home/shared`, the same that the placement check uses for a door's swing; a test holds the 3D leaf to it.
- **It persists until the next observation.** Unlike an entity it has no lease and never expires: the api keeps
  the latest state per door in its memory until a new one comes, someone forgets it, or the api restarts. A door
  never observed shows the model's default.
- **Writes** need a signed-in identity, as every request. At most `LIVE_DOORS.writesPerSecond` (10) a second per
  home, observations and forgets together (`429` beyond); the limit outlives the home's last door. A publisher sends a change of more than `LIVE_DOORS.changeDegrees` (5°), or the same angle
  again after `LIVE_DOORS.repeatMs` (2 s) while the door is in view, and nothing below
  `LIVE_DOORS.leastConfidence` (0.6).

What a viewer sees: in Orbit, Walk and the phone's AR view, the door of the model turning to the live angle over
300 ms, while the model's own door is hidden. `live/live-doors.tsx`, in the live layer's chunk, draws the label;
`scene/door-places.tsx` gives it each door's place and builds the door once from its catalogue piece, at closed
and fully open: the parts that move are the leaf, which turns about the hinge those two give, so a new angle
turns one group each frame and nothing is built again. Shadows follow once the leaf stops. The
label says "Open 30°, seen 5 min ago" or "Closed, seen …" and has a **Forget** button. The walk map draws the leaf
as a line from the hinge at the live angle, and a visually hidden list (`live-doors`) names each door's opening and
angle.

The publisher is the phone under Locate: it fits each door's angle from its depth whenever it has a checked
position, whether or not Share position is on, since a door's angle says nothing about who looked at it
([android.md](android.md#doors-in-ar)).

## Service status

The attic's equipment shows the state of my-home's services ([agent-hq.md](agent-hq.md#status-lights)). A status is
state per status element, like a door's angle: `{ statusId, state, observedAt }`, with `statusId` a
[status id](agent-hq.md#status-ids) (`<placement id>/<element id>`), `state` one of `ok`, `degraded`, `down` and
`unknown`, and `observedAt` the api's time of the last observation.

- **The mapping** is `SERVICE_STATUS` of `@my-home/shared/live` (`model/service-status.ts`): per service a
  `label`, its `statusIds` and `staleAfterMs`, how long an observation counts: 45 s for each probed component
  (api, web, database, render, masks), 7 days for CI on the automation board's 14 nodes, 26 h for the backups on
  every box of the backup shelf. The overview and the environments' screens have none: they are derived
  ([agent-hq.md](agent-hq.md#status-lights)). An offline test holds every status id to a status element of the
  seed's placements (by `statusOf`), none twice.
- **The store** keeps the latest state per status id in the api's memory, with no lease, until the next
  observation. Once a service's last observation is older than its `staleAfterMs`, the api sets its ids
  `unknown` itself, keeping `observedAt`, so a viewer needs no clock. Only changes of state are sent; the
  snapshot has the latest `observedAt`. The status is the environment's: every home's viewers get the same.
- **The probes.** With `AGENT_HQ_LIVE` on (the api's environment, off by default; the chart sets it for staging
  only), the api probes what it already talks to, each every `LIVE_STATUS.probeEveryMs` (15 s)
  (`apps/api/src/live/services.ts`): itself (`ok` while it runs), its database (`select 1`), the web server
  (`GET $WEB_URL/commit.txt`, the chart's web service), render (`GET $RENDER_URL/health`) and masks
  (`GET $MASKS_URL/health`); a service whose address the api does not have is not probed, and its unit stays
  unlit. A probe is `ok`, `degraded` when the answer took over 1 s or the probe failed once (an answer other than
  2xx is a failure), `down` after two failures in a row; no answer within 10 s is a failure. Every change also
  sets the overview and the api's own environment's screen to the worst probed state, in the same message. The
  targets are the api's configuration; no message names one, and an api test holds a snapshot to the privacy
  check.
- **The backup Jobs.** With `AGENT_HQ_LIVE` and `BACKUP_JOBS` on (the chart sets both for staging, never for
  production), the api reads `backups` itself (`apps/api/src/live/backups.ts`): at start and every 5 minutes it
  lists the Jobs of its own namespace through the Kubernetes API (`GET /apis/batch/v1/namespaces/<ns>/jobs`), with
  the ServiceAccount token, CA and namespace the kubelet mounts and the address it sets (`KUBERNETES_SERVICE_HOST`).
  It keeps the Jobs owned by the CronJob `postgres-backup` (`KubeJobList` and `backupStatus` of
  `@my-home/shared/live`) and writes the newest finished night into the store: every box `ok` or `down`, observed
  when it finished, so the 26 h count from the night. Kubernetes cannot narrow `list` to one CronJob's Jobs; the api
  reads only their owner and status. Before a night has finished, or while the read fails (the files missing, a
  refusal, no answer within 10 s), it writes nothing: the shelf keeps its last result until that goes stale, and is
  grey without one; a failure is logged and the next read tries again. The chart's ServiceAccount `<release>-api`
  may only `get` and `list` `batch` Jobs in the release's namespace ([deployment.md](deployment.md#the-apis-access-to-the-backup-jobs)).
- **A status publisher** writes the service the api cannot see, `ci` (`PUBLISHED_SERVICES`), with
  `PUT /api/homes/:id/live/status`: one service a request, a state for each of its status ids and the time of the
  observation, `observedAt`. The api refuses (`400`) a status id the service does not map to, one named twice, one
  of its ids left out, a state outside the four, a probed service and `backups`, which only the api writes. The window counts from `observedAt`, capped at
  the api's time: an observation older than the window is stored `unknown` at once, so writing the same result again
  never keeps it fresh. A published state sets no derived screen. The route needs the sign-in like every live route.
- **The publisher** is `status-publisher.sh staging` of the `my-home-environments` skill, on the machine that runs
  Orchestrator, with the agents' sign-in. Every 60 s it reads `develop`'s latest CI run that was not cancelled with
  `gh` and writes `ci`: one state per top-level job of `develop.yml`, in the workflow's order, the worst of its matrix
  and reusable-workflow jobs (`success` `ok`, `failure` and a timeout `down`, `cancelled` `degraded`, skipped
  `unknown`); a job still running keeps its state of the run before. Its `observedAt` is the run's last update.
  Only states and times leave the machine, never a job's log, name, URL or a secret.

What a viewer sees: `live/status-store.ts`, in the live layer's chunk, keeps the status from the stream. Once it has
one, the live layer loads the lazy chunk `live/live-status`, which draws one `InstancedMesh` of small unlit
lights at the `placementStatus` positions of the status ids the feed has, and one of translucent tints over the
screens' faces (a screen's `size`, turned with its placement), a colour each: green `#3fb950` (`ok`),
amber `#d29922` (`degraded`), red `#f85149` (`down`) and grey `#6e7681` (`unknown`). They are steady, so the status
draws no frames of its own, hide with their level, and are an overlay, left out of exported pictures. A visually
hidden list (`live-status`) says each service's label and worst state ("Database: ok", "Overview: ok"). With the flag off the feed
has no status, and the chunk is never loaded.

## One api replica

The feed lives in one api process. The chart runs one api replica; more replicas would need shared state and a
fan-out between them (a store all replicas read and a channel that carries each write to the replica that holds
the viewer's stream).
