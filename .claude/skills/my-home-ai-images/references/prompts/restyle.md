# restyle@1

A render of the model, drawn again as an architectural render with better light, shadows and materials, and
nothing else changed: the "after" of a before/after comparison for a rendering change. Only the render is sent,
never the photo whose pose it was shot from. `{{look}}` is the one improvement to show (`--look`), or empty for
all of them.

```text
Use case: photorealistic architectural visualisation
Asset type: the "after" image of a before/after comparison of a real-time 3D renderer
Input images: Image 1: a real-time render of a 3D model of an apartment, the "before"
Primary request: the same image, drawn again as a high-quality architectural render of the same model: soft indirect light that bounces between the surfaces, daylight through the existing windows and doors, warm interior light of about 2700 to 3000 K from the lamps the model has, soft contact shadows and ambient occlusion where furniture meets the floor and walls meet floor and ceiling, soft physically plausible shadows, filmic tone mapping with natural contrast, believable wood, fabric, plaster, concrete, tiles, glass and metal in the colours of the render. {{look}}
Keep unchanged: the camera position, framing, field of view, perspective and aspect ratio; every wall, the floor, the ceiling, every opening, door, window, stair and outdoor structure at the same position, size and shape; every piece of furniture and every fixture at the same position, size, shape, proportions and colour; the time of day that the render's daylight shows.
Do not add anything (no decoration, plants, books, cushions, rugs, curtains, lamps, objects or openings), do not remove or move anything. Keep what is seen through windows as plain as in the render; blur any view that would show other buildings or a street.
Constraints: no bloom beyond the lamps themselves, no vignette, no oversaturation, no artificial sharpening; no text, no labels, no logos, no watermark, no people.
```
