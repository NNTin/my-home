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
