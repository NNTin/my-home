# geometry@3

A photo with its geometry drawn over it: planes coloured, edges and corners marked, openings and objects
outlined. For finding lines and corners, and for comparing with the model. `{{render_input}}` and
`{{render_rule}}` are empty with `--no-render`; otherwise they name the render of the model that is sent as a
second image, and say that the photo wins.

```text
Use case: precise-object-edit
Asset type: analysis overlay for checking a 3D model of a room against a photo, not for display
Input images: Image 1: edit target, a photo of a room{{render_input}}
Primary request: Keep this exact photo, slightly dimmed, and draw the room's geometry over it so it can be read at a glance.
Draw: a thin semi-transparent flat colour over each surface: the floor green, each wall its own blue or violet tone, the ceiling yellow; a crisp 3 px white line along every edge where two of these surfaces meet (floor to wall, wall to wall, wall to ceiling, around beams and soffits) and a small white dot at every corner where three meet; a red outline around every window and door opening; an orange outline around every piece of furniture and every fixture (radiator, lamp, sink, rail) where it stands, including its footprint on the floor. Loose items (what lies, stands or hangs on furniture, shelves, rails, sills and the floor: dishes, bottles, boxes, tools, plants, bags) get no outline and no colour: they stay as the photo shows them.
Keep unchanged: the camera position, framing, perspective and aspect ratio; the position, size and shape of every surface, opening and object: every line follows what the photo shows, pixel for pixel. Do not straighten, move, complete or invent anything; where an edge is hidden behind an object, leave the line out there.{{render_rule}}
Constraints: no text, no labels, no numbers, no legend, no logos, no watermark, no people.
```
