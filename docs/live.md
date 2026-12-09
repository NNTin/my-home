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
  optional tracking `quality`, `updatedAt` (the api's time of the write that carried the pose) and a `source`.
  A viewer receives exactly these fields: never a lease, a secret, an account name, a device id or a camera frame.
- **Category:** `person`; `robot` and `pet` are reserved for later sources.
- **Source:** `walk` (the walk controls) and `android-tracking` (the Android app's tracking); `synthetic`,
  `vacuum` and `camera-track` are reserved. A value outside these lists is refused. Adding one is one line in
  `LIVE_CATEGORIES` or `LIVE_SOURCES`.
- **Pose:** `position` `{ x, y, z }` in metres in the home's coordinates (Y up), at the floor-contact point: the
  feet of a person, the centre of a vacuum or a cat on the ground ([home-model.md](home-model.md#conventions)).
  `yaw` in radians, zero facing `-z`, and `levelId` are optional: a cat track may have neither.
- **Quality** (optional, for physical sources): `{ state: 'tracking' | 'limited', confidence?: 0..1 }`. A walk
  pose has none.

Identity, credential and source are three things. An **entity** is what viewers see. A **lease** is a
publisher's credential: it owns a set of entities, from one (a walker) to several (a camera with many cat
tracks). The **source** says where an entity's poses come from; the feed itself has no code for any source.

## The endpoints

Every request needs a signed-in identity (the edge's sign-in) and a
home that exists. Outside production (development, tests) the sign-in is not needed.

| Request                                                         | What                                                                                                                                             |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/homes/:id/live/stream`                                | `text/event-stream`: a `snapshot` message first, then `pose` and `gone` messages as they happen                                                  |
| `GET /api/homes/:id/live`                                       | the same state as one JSON snapshot `{ entities }`, for polling                                                                                  |
| `POST /api/homes/:id/live/leases`                               | `{ entities: [{ category, source }] }` (1 to 8) → `201 { leaseId, secret, entityIds, keepaliveMs, expiryMs, updatesPerSecond }`                  |
| `PUT /api/homes/:id/live/leases/:leaseId`                       | `{ seq, poses: [{ entityId, pose, quality? }] }` with the header `x-live-lease: <secret>` → `{ accepted, seq }`; an empty `poses` is a keepalive |
| `DELETE /api/homes/:id/live/leases/:leaseId`                    | with `x-live-lease`: removes every entity of the lease and releases it (`204`)                                                                   |
| `DELETE /api/homes/:id/live/leases/:leaseId/entities/:entityId` | with `x-live-lease`: removes that entity (`204`); the lease is released with its last entity                                                     |

- The secret is shown once, in the answer of `POST`; the api keeps only its hash. A write needs the secret
  **and** the identity that took the lease: another lease, another identity or a wrong secret gets `403`.
- An expired lease is a normal event, not an error: a write to a lease the home does not have (expired,
  released, or another home's) answers `200 { accepted: false, seq: -1, expired: true }`, and the publisher
  takes a new lease at once; deleting such a lease answers `204`. A page whose timers stalled for 5 s (a phone
  that slept, a busy main thread) so comes back without an HTTP error, which a browser would log.
- **Sequence numbers** are the publisher's, one counter per lease. A write whose `seq` is not greater than the
  last accepted one is discarded with `{ accepted: false, seq: <the last accepted> }` and does not renew the
  lease. Client clocks are never read: `updatedAt` and every timeout are the api's.

### The stream

Each message is one event, `data: <json>`, with a `type`:

- `snapshot` `{ entities }`: the whole state. A viewer replaces everything it shows with it. It comes first, and
  again whenever the connection fell behind.
- `pose` `{ entity }`: an entity's new pose (and its first one: an entity appears with its first pose).
- `gone` `{ entityId, reason }`: `removed` (a delete) or `expired`.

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

## Adding a source

A new source (the Android app's tracking, a robot vacuum, a camera's cat tracks) is a publisher, not a change of
the feed:

1. Put its value in `LIVE_SOURCES` (and a new category in `LIVE_CATEGORIES`) if it is not there.
2. Convert its poses to the home's coordinates before publishing (a device's or a camera's frame is the
   publisher's business), at the floor-contact point, with `yaw` and `levelId` only when it knows them, and a
   `quality` when it has one.
3. Take one lease for all its entities, write with an increasing `seq` at most 10 times a second per entity,
   send a keepalive every second while nothing moves, and delete the lease when it stops. A lost connection is
   the expiry's business.

## Sharing from Walk

**Share position** (walk bar, [walking.md](walking.md#share-position); the button and the publisher are the lazy
chunk `live/live-share.tsx`) takes a lease for one `person` with the source `walk`. It reads the
figure's floor pose every 100 ms and writes it when it changed, and a keepalive once a second when it did not.
Stopping, or leaving Walk, deletes the lease at once. A write that fails makes the bar say "Sharing is not
available right now" and the next one sends the current pose; a lease that expired is taken again. The
publisher knows nothing of walking: it takes a source and a function that reads the pose, so the Android
tracking source uses it unchanged.

## What a viewer sees

The viewer shows the live layer, `live/live-layer.tsx`, a lazy chunk of about 3 kB loaded after the home, which
keeps the main chunk free of all of it. It follows the stream of the home (`live/follow.ts`; `EventSource`
reconnects by itself) into the store `live-feed/feed.ts`. On a lost stream it clears every marker and builds them again from the next snapshot; a stream the
browser gave up on is opened again after 5 s, then 10, up to a minute. The entities a page publishes itself are
never drawn on that page.

The layer draws one marker per remote entity in the 3D scene, the same in Orbit and Walk:

- a body per category (`person`: a capsule like the walk figure; any other category: a short cylinder, the
  fallback), a ring on the floor and, only when the pose has a `yaw`, a cone that shows the heading;
- a colour from the entity id, never from an account;
- hidden on a level the observer cut away or hid; walls hide it like everything else;
- between two poses it glides for 150 ms, the heading the short way round; a jump of more than 1.5 m (a Move on
  the map) snaps instead. The demand-rendered scene draws while a marker glides and says so to the frame governor.
- its shader programs are compiled once, when the layer loads, and kept while it is shown: a marker that comes
  later (a new lease, another viewer) reuses them instead of compiling on a frame, which on a slow GPU blocks the
  page for seconds.

The walk map shows each remote entity on its level as a dot in its colour, with its heading when it has one.
For assistive technology and for the checks, a visually hidden list says "Someone is walking here" for each.

The browser checks other than `live` get an empty feed in their browser (`infrastructure.mjs` of the
`my-home-environments` skill), so a figure of a concurrent check never draws into their pictures.

## One api replica

The feed lives in one api process. The chart runs one api replica; more replicas would need shared state and a
fan-out between them (a store all replicas read and a channel that carries each write to the replica that holds
the viewer's stream).
