# Frigate and Home Assistant: a sketch of the interfaces

**State: not built, nothing decided.** This page lists the questions the owner decides before either is designed in
detail. It names options, and a recommendation only where the code already points one way. The system around it
is [system.md](../system.md).

- **Frigate** is a video recorder with object detection on fixed cameras: it reports tracked objects (a person, a
  cat) with a box in a camera's picture, and keeps clips and snapshots on its own disk.
- **Home Assistant** holds the state of the home's devices as entities: door and window contacts, lights, sensors,
  presence. It has a REST and a WebSocket API with access tokens, and often an MQTT broker beside it.

my-home has no code for either today. What it has is the [live feed](../live.md): leases of entities with poses,
live door angles and service status, written by publishers over HTTP and streamed to every viewer. Both
integrations would be publishers of that feed, and possibly readers of it.

## Where they would plug in

```mermaid
flowchart LR
  cams(["Fixed cameras"])
  frigate["Frigate (planned)"]
  ha["Home Assistant (planned)"]
  devices(["Contacts, lights, sensors"])
  bridge["Bridge publisher (planned)"]
  feed["api live feed: leases, doors, status"]
  lightsC["live light state (no contract yet)"]
  masks["masks service"]
  viewer["Viewer"]

  cams --> frigate
  devices --> ha
  frigate -.->|"tracked objects, MQTT or HTTP"| bridge
  ha -.->|"state changes, WebSocket or MQTT"| bridge
  bridge -.->|"person and cat poses"| feed
  bridge -.->|"door angles"| feed
  bridge -.->|"service status"| feed
  bridge -.->|"light states?"| lightsC
  bridge -.->|"a cat's crop?"| masks
  feed --> viewer
  lightsC -.-> viewer
  feed -.->|"positions back to HA?"| ha
```

Solid is built, dashed is planned or an option.

## Points the code already settles

These follow from what exists; they are recommendations, for the owner to overturn.

- **A publisher outside the api, not a client inside it.** [live.md](../live.md#adding-a-source) says a new source
  is a publisher, not a change of the feed, and the api probes only what it already talks to. A bridge that reads
  Frigate and Home Assistant and writes leases keeps the api free of their protocols and credentials.
- **Poses in the home's coordinates, converted by the publisher**, at the floor-contact point, with `yaw` and
  `levelId` only when known ([live.md](../live.md#adding-a-source)). A camera's frame is the publisher's business.
- **Only poses, qualities and ids leave the bridge.** No frame, clip, snapshot or crop goes to the viewer; the
  contract has no field for one, and `privateLeak` refuses URLs, host names and token-like strings in every
  message ([live.md](../live.md#the-stream)).
- **People stay anonymous.** The contract refuses an `actorId` on a person; Frigate's face recognition or a Home
  Assistant `person` would have no field to land in.
- **Door angles go through the existing door route** (`PUT /api/homes/:id/live/doors/:openingId`), keyed by the
  opening's stable id from the home model ([live.md](../live.md#live-doors)).
- **The api's clock rules.** `updatedAt` and every timeout are the api's; a source's own timestamps are never read
  for poses ([live.md](../live.md#the-endpoints)).
- **No address, camera name or entity id that says where the house is goes into the repository**
  (`AGENTS.md` § Privacy). A camera's place is a model position in metres.

## Frigate

### What it would give

| my-home entity                     | From Frigate                         | Today's contract                                                    |
| ---------------------------------- | ------------------------------------ | ------------------------------------------------------------------- |
| a `pet`, the cat on the floor plan | a tracked `cat` in a camera          | category `pet`; source `camera-track` (now the phone's), or new one |
| a known cat (Chili)                | a recognised cat, if any             | `actorId` of the home's actor ([live.md](../live.md#a-known-cat))   |
| a `person`, anonymous              | a tracked `person`                   | category `person`, no identity                                      |
| a camera                           | a camera's place and field of view   | none: a catalogue fixture placed through the seed?                  |
| the attic's status                 | Frigate's health, a camera that died | a service of `SERVICE_STATUS`, published like `ci` and `backups`    |

### Open questions

1. **Direction.** Frigate pushes events over MQTT and answers HTTP. Does the bridge subscribe to MQTT (push, low
   latency, needs the broker) or poll Frigate's API (pull, simpler, slower)? Either way the bridge pushes to my-home.
2. **From a box in a picture to a point on the floor.** Each camera needs a calibration: its pose in the home and
   a mapping from the picture to the floor (a homography of the floor plane, or the camera's intrinsics and pose).
   Where does it live: in the bridge's configuration, or in the home model as a camera fixture with its pose in
   the seed (so the viewer can draw the cameras, as it draws a photo's camera)? How is it measured: from photos
   with `my-home-photo-modelling`, or from marks on the floor?
3. **Which cat.** Frigate can tell a cat from a dog, not Chili from another cat, unless its own classification is
   trained. my-home's recognition today runs on the phone, against enrolled vectors that stay there
   ([design/object-tracking.md](object-tracking.md#privacy)). Options: (a) publish "a cat" and let the feed's
   nearest-unknown rule join it with the phone's sightings ([live.md](../live.md#a-pets-last-known-place)); (b)
   use Frigate's own sub-label as the `actorId` through a mapping; (c) send a cat's crop to the masks service for
   its appearance vector and match it in the bridge, which moves the enrolled vectors off the phone. (c) is a
   change of the object-tracking design's privacy rules.
4. **Source and quality.** A new source value (`frigate`, `fixed-camera`) is one line in `LIVE_SOURCES`; reusing
   `camera-track` would mix the phone's and the cameras' tracks in the walk map's icons. What is `quality` for a
   fixed camera: Frigate's score as `confidence`, `limited` near the picture's edge?
5. **People.** Show anonymous people from fixed cameras at all? The phone shows them only while its holder shares;
   a fixed camera would show everyone in its view to every signed-in viewer. Off by default, per camera, or never?
6. **Leases.** One lease of at most 8 entities per camera, or one for the bridge? A home holds 32 entities in all
   ([live.md](../live.md#the-lifecycle)); several cameras that each see the same cat would be several entities
   unless the bridge fuses them first.
7. **Where Frigate runs.** It needs the camera streams and an accelerator; my-home's namespace has a small quota
   ([deployment.md](../deployment.md#what-an-upgrade-asks-of-the-namespace)). In the cluster beside my-home, on its
   own machine, or not on the cluster at all? This decides how the bridge reaches it and my-home.

### Failure modes

- **Frigate or the bridge stops:** the lease expires within 5 s; people vanish, a cat stays at its last known
  place with its age. Nothing else to do.
- **A camera goes dark while Frigate runs:** the bridge should `hide` its entities rather than hold stale poses,
  and say so in the status.
- **False detections:** a cushion seen as a cat. A floor of `confidence`, a minimum track age, or only inside the
  modelled rooms?
- **The api restarts:** the feed is empty and the lease gone; the bridge takes a new one, as every publisher does.
- **Rate:** 10 updates a second per entity and 20 writes a second per lease; Frigate's event rate is higher in a
  busy scene, so the bridge throttles.

## Home Assistant

### What it would give

| my-home entity            | From Home Assistant                               | Today's contract                                                                                          |
| ------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| a live door angle         | a door's contact sensor (open or closed)          | `PUT …/live/doors/:openingId`, 0 to 90°, with a confidence                                                |
| a lamp on or off, its RGB | a `light` entity: on, brightness, colour          | none live: an RGB light's colour is a placement parameter in `userdata` ([furniture.md](../furniture.md)) |
| the attic's status        | Home Assistant's own health, the devices' battery | a service of `SERVICE_STATUS`, published like `ci` and `backups` ([live.md](../live.md#service-status))   |
| a cat or a vacuum         | a tracker, a robot vacuum's position              | category `pet`; `robot` and source `vacuum` are reserved ([live.md](../live.md#the-contract))             |
| my-home's cat position    | Home Assistant reading my-home                    | the snapshot and stream routes, behind the sign-in                                                        |

### Open questions

1. **Direction.** The bridge subscribes to Home Assistant's WebSocket for state changes (push to the bridge),
   or Home Assistant calls my-home from an automation or a webhook (push from HA, my-home holds the mapping)?
   The first keeps the mapping in one place; the second needs a my-home endpoint for HA's shape.
2. **The other way.** Should Home Assistant see where the cats are, or which agents work? It would read the live
   snapshot or stream, signed in like a viewer. Is that wanted, and with which identity?
3. **Doors from a contact.** A contact says open or closed, not an angle. Is "open" 90° (the model's open door)
   with a high confidence? Live doors never expire ([live.md](../live.md#live-doors)): a sensor that dies leaves its
   last angle forever. Should a sensor-fed door have an expiry, or the bridge forget it when the sensor is gone?
   And which wins when the phone's Locate measures the same door?
4. **Lights.** No live light state exists. Options: (a) a live light state per placement, in the api's memory like
   a door's angle, drawn over the model's lamp; (b) writing the placement's colour parameter, which makes a
   history row for every switch and is undone by the next deploy. The doors' pattern points to (a): what a sensor
   observes is not an edit. Which lights map: every Home Assistant light to a placement id, by a table in the
   bridge's configuration or in the seed's notes?
5. **Mapping ids.** Home Assistant's entity ids are the owner's names. Keep the table (HA entity → opening id,
   placement id, status id) outside the repository, in the bridge's configuration, or in git with neutral ids?
   An entity id may name a room or a person: only my-home's ids would ever leave the bridge.
6. **Presence and people.** Home Assistant knows who is home (`person`, device trackers). None of it fits the
   contract, and nothing about a person should be forwarded. Confirm it stays out entirely.
7. **The status lights.** New services `frigate` and `home-assistant` in the attic need equipment placements with
   status elements in the seed, and an entry in `SERVICE_STATUS` with its `staleAfterMs`
   ([agent-hq.md](../agent-hq.md#status-ids)). Wanted?

### Failure modes

- **Home Assistant restarts or the WebSocket drops:** the bridge resubscribes and writes the current states once;
  until then doors show their last angle and lights their last state (with option (a) of question 4). A stale flag per state?
- **A battery sensor goes silent** without Home Assistant noticing: the door looks closed forever.
- **The bridge writes a door the model does not have** (a wrong opening id): `404`; the bridge logs and skips it.
- **Rate:** door writes are limited to 10 a second per home; a flapping contact stays well under it, a bulk resync
  after a restart may not.

## Both: authentication

Every live route needs a signed-in identity from the edge in production ([live.md](../live.md#the-endpoints)): a
bridge inside the cluster that called the api's service directly would have none and be refused.

| Option                                                                  | For                                                             | Against                                                                     |
| ----------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------- |
| (a) Through the edge as an agent, like the agent and status publishers  | nothing new in the api; the actor is `agent`                    | the bridge holds a sign-in that can also edit the home                      |
| (b) An access key of `access` with a new write scope, e.g. `live:write` | narrow, revocable, listed in the access page; `mhk_` keys exist | MCP's scopes are read-only today; the live routes would accept a bearer too |
| (c) A cluster-internal route with a network policy                      | no credential to leak                                           | a new kind of trust; the edge's identity no longer covers every write       |

And the bridge's credentials for Frigate and Home Assistant (an MQTT login, a Home Assistant token) live with the
bridge, never in my-home's chart or repository.

## Before a design

- Where the bridge runs: beside Orchestrator like the other publishers, in the cluster, or beside Home Assistant.
- Staging, production or both. Today's agent and status publishers write to staging only.
- Whether the bridge is a program of this repository (`apps/` or a skill script) or of the infrastructure.
