# Agent Headquarters

The ground floor of "Our home" is the **Agent Headquarters**: a designed digital space, not a real flat. Its rooms,
inner walls, doors, stair and finishes are invented on purpose inside the real exterior walls and windows, and
every value of them has `source: "designed"` ([home-model.md](home-model.md#digital-apartments)). The real ground
floor is someone else's home: none of its layout, furniture or photos is used, and no photo request is made for it.

- Apartment `apt-ground-floor`, "Agent Headquarters (designed)", `kind: "digital"`.
- The souterrain below is the one real apartment, modelled from photos; the HQ changes nothing in it
  (`apps/web/src/catalog/__golden__/souterrain.json` guards it).
- The attic above is the next designed floor; the HQ's stair already leads up to it.
- `packages/shared/src/model/agent-hq.test.ts` holds the plan to its rules: every room reachable through a door,
  no room under 6 m², the office the largest, doors at least 0.8 m wide, no inner wall across a window or door.

## Floor plan

North (`-z`) is up; the west entrance is on the left.

```text
 +----------+-------------------------------+---------+
 |  stair   |                               |         |
 |  well    |            Office             D Library |
 |  (down)  |                               |         |
 | ======== +-----------D-------------------+---------+
 |              Reception / hallway         D         |
 |entrance  +-----D--------D--------D-------+ Meeting |
 |          |         |          |          |  room   |
 |  stair   | Lounge  | Workshop | Kitchen  |         |
 |  (up)    |         |          |          |         |
 +----------+         |   +------+----------+---------+
 |                    |   |
 +--------------------+---+
```

`D` is a door; `====` the balustrade at the souterrain stair's well.

## Rooms

| Room            | Id                          | Area  | Purpose                                                                                 | Floor                |
| --------------- | --------------------------- | ----- | --------------------------------------------------------------------------------------- | -------------------- |
| HQ reception    | `ground-floor-reception`    | 30 m² | arrival from the west entrance and from the souterrain stair; circulation; the stair up | light tiles          |
| HQ office       | `ground-floor-office`       | 31 m² | the agents' shared workspace, under the north windows                                   | light oak            |
| HQ library      | `ground-floor-library`      | 8 m²  | reading and reference, off the office                                                   | dark oak, sage walls |
| HQ meeting room | `ground-floor-meeting-room` | 17 m² | meetings, with the French door to the terrace                                           | oak                  |
| HQ kitchen      | `ground-floor-kitchen`      | 11 m² | a tea kitchen under the recess window                                                   | light tiles          |
| HQ workshop     | `ground-floor-workshop`     | 8 m²  | building and repairing, at the recess door                                              | concrete screed      |
| HQ lounge       | `ground-floor-lounge`       | 17 m² | rest, under the south window                                                            | warm oak             |

Walls are warm whites and greys, ceilings plain white. The inner walls are light partitions, 0.12 m thick; the
doors are 0.9 m wide.

## Stairs

- The souterrain's stair arrives in the reception's north-west corner. A low balustrade closes its well on the
  south side, so the well is entered only from the stair.
- `stair-ground-floor-reception-first-floor` climbs from the reception's south-west corner northwards to the attic,
  one straight flight 1 m wide; the attic floor has its well.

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
| Lounge       | a sofa, two armchairs, nesting coffee tables, a rug                                              |
| Reception    | a counter facing the entrance, a coat rack                                                       |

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
