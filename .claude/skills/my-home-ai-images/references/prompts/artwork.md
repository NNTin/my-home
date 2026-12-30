# artwork@1

The image of a framed picture itself, flat and seen front-on, in the picture's own shape, to be drawn once over
the picture's piece. `{{object}}` names the picture (`--object`); `{{width}}` and `{{height}}` are its visible
size inside the frame in metres (`--size`), `{{shape}}` its orientation. Only the crop of the photo is sent.

The figures rule: a person the artwork itself shows is left out and the scenery continued in its place, until
the owner decides otherwise.

```text
Use case: stylized-concept
Asset type: flat image of a printed artwork, to be shown on a picture in a 3D model
Input images: Image 1: reference photo of {{object}}, hanging on a wall in a frame behind glass, seen at an angle
Subject: the artwork inside the frame only, with its composition, its shapes, its colours and its lettering as printed.
Primary request: one {{shape}} image of exactly this artwork, rectified to a flat rectangle seen straight on (orthographic, no perspective, no keystone), with a width to height ratio of {{width}} to {{height}}, the artwork filling the whole image edge to edge.
Lighting: completely even and neutral; no reflections, no glare, no highlights from the glass, no shadows, no vignette, no colour cast from lamps; the colours as printed.
Constraints: without the frame, the mat edge, the wall and the glass; keep any lettering as the artwork prints it; draw nothing the photo does not show and add nothing; no person: where the artwork shows a person, leave the person out and continue the scenery around it in their place; no watermark, no border.
```
