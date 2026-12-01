# cleanup@1

A photo of a room without its mess: the same framing, for seeing the room, its surfaces and its furniture.
`{{keep}}` is empty or one more line of things to keep (`--keep`).

```text
Use case: precise-object-edit
Asset type: reference image for 3D modelling of a room, not for display
Input images: Image 1: edit target, a photo of a room
Primary request: Remove the mess from this room photo so the room, its surfaces and its furniture are clearly visible.
Remove: loose items lying on the floor, on the bed and on top of furniture (bags, clothes, boxes, cables, bottles, papers), people and their reflections, documents, the content of screens, framed photos, name plates and anything legible.
Keep unchanged: the camera position, framing, perspective and aspect ratio; every wall, the floor, the ceiling, windows, doors, radiators, sockets, switches and lamps; every piece of furniture at the same position, size, shape and colour; rugs, curtains and plants; the lighting and the colours.
{{keep}}
Where something is removed, continue the surface behind it plainly (the floor boards, the wall paint, the rug). Do not invent furniture, objects, openings or decoration.
Blur any view out of a window that shows other buildings or a street.
Constraints: photorealistic, the same look as the source photo; change only what is listed under Remove; no text, no logos, no watermark, no people.
```
