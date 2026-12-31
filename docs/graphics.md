# Graphics settings

The viewer's graphics settings are kept on the device, in one `localStorage` key, and are never sent to the API:
what looks good and runs smoothly depends on the device. The same key keeps the device's AR diagnostics options
([diagnostics.md](diagnostics.md)). `apps/web/src/graphics/settings.ts` owns them; the schema
is `StoredGraphics` of `@my-home/shared` (`packages/shared/src/model/browser-storage.ts`).

## What is stored

`my-home.graphics` holds `{ "v": 1, "value": { … } }`: only the options a person set, each by its name. An
option that is not there comes from the preset, or has its device's default.

- **A field that does not parse is left out alone:** the others are kept.
- **Another `v`** is not read: every option has its default. There is no migration and no older key is read.

| Option                                                      | Values                                                                                                                                                    | Default: desktop, phone |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `preset`                                                    | `performance`, `balanced`, `high`, `cinematic` (§ Presets)                                                                                                | `high`, `balanced`      |
| `quality`                                                   | `fast`, `auto`, `beautiful`                                                                                                                               | `beautiful`, `auto`     |
| `gpu`                                                       | `auto`, `performance`, `battery`                                                                                                                          | `auto`                  |
| `pixelRatio`                                                | `1`, `1.5`, `2`, `screen`                                                                                                                                 | `2`, `1.5`              | `2`    |
| `antialiasing`                                              | `supersampled`, `best`, `fxaa`, `off`                                                                                                                     | `best`                  | `best` |
| `renderScale`                                               | `0.5`, `0.75`, `1`                                                                                                                                        | `1`                     |
| `stepDown`                                                  | `true`, `false`                                                                                                                                           | `true`                  |
| `dynamicLighting`                                           | `true`, `false`                                                                                                                                           | `true`                  |
| `lamps`                                                     | `0`, `2`, `6`, `12`                                                                                                                                       | `12`, `6`               |
| `environmentLight`                                          | `true`, `false`                                                                                                                                           | `true`                  |
| `reflections`                                               | `box`, `room`, `studio`                                                                                                                                   | `box`, `room`           |
| `indirectLight`                                             | `room`, `studio`                                                                                                                                          | `room`                  |
| `lampLight`                                                 | `dynamic`, `baked`                                                                                                                                        | `dynamic`               |
| `nightAmbient`                                              | `readable`, `subtle`, `off`                                                                                                                               | `readable`              |
| `ambientOcclusion`                                          | `ultra`, `high`, `low`, `off`                                                                                                                             | `high`                  |
| `sun`, `sunMinute`                                          | `live`, `fixed`; a minute of the day                                                                                                                      | `live`; 720             |
| `renderSamples`, `renderBounces`, `denoiser`, `renderWidth` | render mode's still: its sample target, bounces, denoiser weights (`off`: raw) and largest width (`docs/render-mode.md`); `?render=measure` keeps its own | the next still          |
| `shadows`                                                   | `true`, `false`                                                                                                                                           | `true`                  |
| `sunShadowMap`                                              | `1024`, `2048`, `4096`                                                                                                                                    | `2048`, `1024`          |
| `softShadows`                                               | the sun shadow's wider filter, in every frame, moving or at rest                                                                                          | `true`                  |
| `contactHardening`                                          | `true`, `false`                                                                                                                                           | `false`                 |
| `shadowLamps`                                               | `0` to `4`                                                                                                                                                | `4`, `0`                |
| `tufts`                                                     | `true`, `false`                                                                                                                                           | `true`                  |
| `bloom`                                                     | `true`, `false`                                                                                                                                           | `true`                  |
| `surfaceNoise`                                              | `true`, `false`                                                                                                                                           | `true`, `false`         |
| `effects`                                                   | `true`, `false`: the HUD's effects                                                                                                                        | `true`                  |
| `motion`                                                    | `system`, `calm`                                                                                                                                          | `system`                |
| `backdrop`                                                  | `sky`, `studio-light`, `studio-dark`                                                                                                                      | the view's own          |
| `toneMapping`                                               | `neutral`, `agx`, `aces`                                                                                                                                  | `neutral`               |
| `exposure`                                                  | stops on the rig's exposure, −2 to 2                                                                                                                      | `0`                     |
| `whiteBalance`                                              | kelvin, 4000 to 12000                                                                                                                                     | `6500`                  |
| `contrast`                                                  | `off`, `low`, `medium`, `high`                                                                                                                            | `medium`, `off`         |
| `dither`                                                    | `true`, `false`                                                                                                                                           | `true`                  |
| `renderSamples`                                             | `64`, `128`, `256`, `512`, `1024`                                                                                                                         | `256`                   |
| `renderBounces`                                             | `2` to `12`                                                                                                                                               | `8`                     |
| `denoiser`                                                  | `small`, `default`, `off`                                                                                                                                 | `small`                 |
| `renderWidth`                                               | `1280`, `1920`, `2560`                                                                                                                                    | `1920`                  |
| `handDelegate`                                              | `GPU`, `CPU`                                                                                                                                              | `GPU`                   |
| `diagnostics`, `diagnosticsFrames`                          | `true`, `false`: AR diagnostics sent, with camera frames                                                                                                  | `false`                 |

With nothing stored a device draws with its defaults, and the visual diff shoots them (`?graphics=default`).

## Which value wins

For each option, the first of:

1. a value chosen in a control during this visit;
2. the address, for one visit, never stored: `?preset=`, `?quality=`, `?stepdown=off` (`stepDown: false`),
   `?backdrop=`;
3. the device's stored value, unless the address has `?graphics=default`;
4. for an option a preset sets, the preset's value (§ Presets);
5. the device's default.

The preset itself is found the same way, and without one it is the device's: High on a desktop, Balanced on a
phone. An option set by hand, stored or chosen, so wins over its preset.

`?graphics=default` is for the smokes and the visual diff: whatever a device has stored, the page draws with the
defaults. A choice made on such a page is still stored, and wins for the rest of the visit.

`?light=` keeps, with `baked`, only the layers it names, comma-separated: `ambient` (the night ambient), `lamps` (the
lamp bake), `sky` (the sky through the windows); `?light=none` keeps none of them, leaving the sun, the lit lenses
and the outdoor light. It is not an option and never stored; it isolates a layer for calibration against render mode. Each kept layer
has its gain from that calibration, `BAKED_GAIN` in `scene/bakedFrame.ts` (D140).

`?adapt=off` holds the eye's adaptation to its room at no change (`scene/adaptation.ts`). It is not an option and
never stored; the light check draws the calibration pose (photo `31ca7d51`'s place and heading) with and without it,
and walks out of the apartment at dusk without it too.

**Reset to defaults** stores an empty value and sets every option to its default for the visit, those of the
address too.

## Presets

A preset sets these options, and the device's defaults are its preset's values (`graphics/presets.ts`):

| Option                         | Performance            | Balanced (phone)       | High (desktop)         | Cinematic              | Interior             |
| ------------------------------ | ---------------------- | ---------------------- | ---------------------- | ---------------------- | -------------------- |
| `quality`                      | `fast`                 | `auto`                 | `beautiful`            | `beautiful`            | `beautiful`          |
| `pixelRatio`                   | `1`                    | `1.5`                  | `2`                    | `screen`               | `2`                  |
| `antialiasing`                 | `fxaa`                 | `best`                 | `best`                 | `supersampled`         | `best`               |
| `lamps` / `shadowLamps`        | 2 / 0                  | 6 / 0                  | 12 / 4                 | 12 / 4                 | 12 / 0               |
| `sunShadowMap` / `softShadows` | 1024 / off             | 1024 / on              | 2048 / on              | 4096 / on              | 2048 / on            |
| `contactHardening`             | off                    | off                    | off                    | on                     | off                  |
| `reflections`                  | `studio`               | `room`                 | `box`                  | `box`                  | `box`                |
| `indirectLight`                | `studio`               | `room`                 | `room`                 | `room`                 | `room`               |
| `ambientOcclusion`             | `off`                  | `high`                 | `high`                 | `ultra`                | `high`               |
| `tufts` / `surfaceNoise`       | off / off              | on / off               | on / on                | on / on                | on / on              |
| `bloom`                        | off                    | off                    | on                     | on                     | on                   |
| `contrast`                     | `off`                  | `off`                  | `medium`               | `medium`               | `medium`             |
| `lampLight` / `nightAmbient`   | `dynamic` / `readable` | `dynamic` / `readable` | `dynamic` / `readable` | `dynamic` / `readable` | `baked` / `readable` |

Choosing a preset stores it and removes the options it sets from the store and from the visit, so they take
its values; the other options keep theirs. The control shows **Custom** when an option it sets differs from it;
Custom is not stored and cannot be chosen. The governor's step-down steps the `quality` tier, never the preset.

## What each option changes

The home viewer draws with these settings (`scene/Scene.tsx` reads them and passes them down); the MCP App's
viewer and the Android AR scene draw with the device's defaults.

| Option                 | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Applies                                                       |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `preset`               | the options of § Presets that are not set by hand                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | as each of those options does                                 |
| `quality`, `stepDown`  | the tier policy and stepping down (`docs/mobile.md` § the Quality control); switching step-down off goes back to the setting at once                                                                                                                                                                                                                                                                                                                                                                                        | at once                                                       |
| `gpu`                  | the `powerPreference` of the WebGL context and of render mode's WebGPU adapter: `high-performance`, `low-power`, or the browser's choice; a hint the browser may ignore                                                                                                                                                                                                                                                                                                                                                     | on the next load                                              |
| `pixelRatio`           | the cap of the canvas's pixel ratio: four times the pixels at 2 as at 1                                                                                                                                                                                                                                                                                                                                                                                                                                                     | at once                                                       | `2`    |
| `antialiasing`         | `best`: FXAA on fast frames, 4 samples on beautiful ones; `supersampled`: also, a view at rest in `beautiful` and an exported image are the average of 16 frames, each moved by a fixed part of a pixel (realistic-render.md §3.3); `fxaa`: FXAA on every frame; `off`: neither                                                                                                                                                                                                                                             | at once, after linking the FXAA program                       | `best` |
| `renderScale`          | the share of the canvas's pixels across and down that the scene is drawn at, scaled up to the canvas by the output pass with a linear filter: at `0.75` a frame has 56 % of the pixels. `pixelRatio` stays the canvas's. The measure page's what-ifs draw at `scale-0.75` and `scale-0.5`, and at `moving-scale-0.75`, which draws only the frames while the view moves at 0.75 and the settled frame whole: the output then owes the settle one more frame                                                                 | at once                                                       |
| `lamps`, `shadowLamps` | how many lamps are lit at once and how many of them cast a shadow (at most the lamps); the view's pool of point lights and its lamp shadows are made for the settings it starts with, and each light of them is shader work on every pixel until the next load                                                                                                                                                                                                                                                              | at once, or after linking (below)                             |
| `shadows`              | `false`: no light shows a shadow, the sun included, and no shadow map is drawn; the view keeps the shadows it was made with, faded out                                                                                                                                                                                                                                                                                                                                                                                      | at once, or after linking (below)                             |
| `sunShadowMap`         | the sun's shadow map, 1024 to 4096 px a side: sharper edges, four times the memory per step                                                                                                                                                                                                                                                                                                                                                                                                                                 | at once, drawing the map again                                |
| `softShadows`          | the sun shadow's wider filter in beautiful frames                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | at once; with `contactHardening`, after linking every program |
| `contactHardening`     | with `softShadows`, the sun's shadow in beautiful frames is sharp where it meets what casts it and widens with the distance to it, as the sun's disc makes it (`lighting/contactShadow.ts`); every shadow map holds raw depth then, and the lamps' shadows keep their width; a switch either way drops every light's map, the sun's and each lamp's, drawn or not, so each is made anew for the samplers of the new programs and no draw samples one of the other kind; about 1 to 2 ms a beautiful frame on a desktop      | after linking every program                                   |
| `toneMapping`          | the tone mapper of the output pass: Neutral with a softer toe than three's, AgX or ACES, the last two scaled to draw 18 % grey as Neutral (`docs/design/realistic-render.md` § 6.6)                                                                                                                                                                                                                                                                                                                                         | after linking the output program                              |
| `exposure`             | the stops on the rig's exposure, before the tone mapper; the eye's adaptation to its room adds to them (`docs/design/realistic-render.md` § 6.6)                                                                                                                                                                                                                                                                                                                                                                            | at once                                                       |
| `whiteBalance`         | the white balance of the frame in linear light, as a camera's: above 6500 K warmer, below cooler                                                                                                                                                                                                                                                                                                                                                                                                                            | at once; to or from 6500 K after linking the output program   |
| `contrast`             | a gentle S-curve after the tone mapper: `low`, `medium` and `high` mix 10, 20 and 30 % of it in                                                                                                                                                                                                                                                                                                                                                                                                                             | at once; to or from `off` after linking the output program    |
| `dither`               | a fixed noise of one step by pixel position before the 8-bit output, so dark gradients do not band                                                                                                                                                                                                                                                                                                                                                                                                                          | after linking the output program                              |
| `dynamicLighting`      | `true`: the lamps nearest the view are chosen again as the camera moves; `false`: they are chosen once for a view (a new view, a jump or eye level choose again)                                                                                                                                                                                                                                                                                                                                                            | at once                                                       |
| `environmentLight`     | the studio environment's light on every surface; off, only the sun and the lamps light the home                                                                                                                                                                                                                                                                                                                                                                                                                             | at once                                                       |
| `reflections`          | what glossy surfaces, glass and metal reflect in the eye view inside a room: `box`, that room's own light, captured into a cube and box-projected by its bounds; `room`, the same cube without the projection; `studio`, the maps of the finishes, as everywhere else. A capture draws the scene six times, once per room and light; with `baked`, each surface reflects its own room's cube (realistic-render.md §6.3)                                                                                                     | at once                                                       |
| `indirectLight`        | the diffuse light of the environment in the eye view inside a room or under a porch or carport: `room`, that room's own irradiance, nine coefficients of a 64 px capture with the sun and the lamps, on the surfaces in its box, blended with the next room within a metre of a door; a porch's box reaches an outer wall's depth past its footprint toward a wall of the house it meets, so a door's niche in that wall shares its light; `studio`, the studio's light by the `interior` factor (realistic-render.md §6.3) | at once                                                       |
| `lampLight`            | how the lamps light a room: `dynamic`, by the pool of point lights and the room's capture (`lamps`, `shadowLamps`, `indirectLight`); `baked`, by the room's night ambient, its lamps and the sky through its windows, baked once by position into each room box, with no capture; `lamps` and `dynamicLighting` are greyed out, and `shadowLamps` pool lights add the shadows of the lamps nearest the view to it; without bloom small halos mark the lit lenses (realistic-render.md §6.3)                                 | at once                                                       |
| `nightAmbient`         | with `baked`, the light a room keeps when the sky is dark, the same at every minute and eye: `readable` the daylit studio's, `subtle` 0.4 of it, `off` none; a room without a lit lamp keeps half of it                                                                                                                                                                                                                                                                                                                     | at once                                                       |
| `ambientOcclusion`     | beautiful frames' ambient occlusion and its contact term: the occlusion darkens by its own share (`OCCLUSION_INTENSITY` 1), so a door frame in a niche's corner keeps more of its leaf's light, and the contact term draws its lines at 3 times its strength, as dark as the photos show; `ultra` 48 and 12 samples, `high` 32 and 8, `low` 12 and 4 at half resolution, `off` none; at `high` and `ultra` also a desktop's moving frames after a step down, at half resolution                                             | after rebuilding it and linking                               |
| `tufts`                | the grass tufts of frames with ambient occlusion                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | after rebuilding them and linking                             |
| `bloom`                | the faint glow around lit lamps and the brightest highlights in beautiful frames and in the moving frames the AO shades, from a half-float frame only ([design §6.6](design/realistic-render.md#66-post-processing))                                                                                                                                                                                                                                                                                                        |
| `surfaceNoise`         | Surface variation: the roughness of floors, walls and the ground rises and falls by up to 0.08 from place to place, and the colour of the ground by up to 12 %, from one shared 256 px noise texture made in code that repeats every 4 m; nothing else takes it                                                                                                                                                                                                                                                             | at once                                                       |
| `sun`, `sunMinute`     | `fixed`: the sun stands at that minute of today instead of the live clock; the scene clock still scrubs it, and its reset goes back to the fixed minute                                                                                                                                                                                                                                                                                                                                                                     | at once                                                       |
| `motion`               | `calm` (or the system's `prefers-reduced-motion`): the HUD's effects are calm, the orbit stops when the finger lifts (no damping), the walking camera takes a new floor's height in one frame, and a curtain jumps to a new value; named views, focus, levels and photo viewpoints already jump at once                                                                                                                                                                                                                     | at once                                                       |
| `handDelegate`         | the MediaPipe delegate the Android measuring page's hand tracking starts with (Hands, Locate); its own switch still changes it for a run                                                                                                                                                                                                                                                                                                                                                                                    | the next AR session                                           |

A change that links programs holds the next frame until they are linked (the warm-up of `scene/Frame.tsx`), so
moving the view after it links none. Without `KHR_parallel_shader_compile`, each step of the warm-up (a link, a
shadow, a texture) waits for the GPU to finish the step before it by polling a fence (`gpuIdle`), never with
`gl.finish()`: a finish blocks the page's main thread, its timers, live writes and input, until the GPU has drawn
everything queued, which on a slow GPU (CI's SwiftShader) takes seconds. A light setting links none unless it needs more lights or shadows than the
view was made with.

## Where they are set

The Views panel (`V`, `overlay/ViewPanel.tsx`) has five tabs. **View** is the named views, Save image, Render,
the room names, the plan colours and the show/hide groups. The other four are the settings, in their own lazy
chunk `graphics-settings` (`graphics-panel/GraphicsSettings.tsx`), loaded when one of them is opened:

- **Rendering**: the preset (§ Presets), with a line that counts the options that differ from it or names the
  device's default, the graphics card, the quality, resolution and anti-aliasing, the group **Colour** (tone mapping,
  exposure, white balance, contrast, dithering), and the group **Render mode (path
  tracing)** (samples, bounces, denoiser, largest width; on a phone or without WebGPU on a graphics card, the
  sentence of **Render**). A change of the graphics card offers **Reload**: it is read once, when the canvas is made.
- **Lighting**: dynamic lighting, lamps lit at once, environment light, ambient occlusion, grass tufts, bloom, surface
  variation, and the shadows group (shadows, shadow quality, soft shadows, contact-hardening shadows, lamps with
  shadows).
- **Environment**: the backdrop ("The view's own" clears the stored one) and the sun: real time, a fixed
  time of day in steps of 15 minutes, or a **time lapse** at 60×, 360× or 1440× (`lighting/timeLapse.ts`).
  The lapse is not stored: a reload is back to real time or the fixed time. It moves the scene clock one
  minute at a time, so one frame is drawn a scene minute; it holds Auto on fast frames, and the refined
  frame comes when it stops. The scene clock says "Time lapse, 360×" while it runs, and a press on it stops it.
- **Advanced**: automatic step-down, the performance readout, Effects, reduced motion ("Follow the system" or
  "Always calm"), inside the Android app the hand tracking's delegate, **Diagnostics** (Send AR diagnostics, and
  while it is on Include camera frames, [diagnostics.md](diagnostics.md)) and **Reset to defaults**, which stores
  no option.

`?tab=rendering|lighting|environment|advanced` opens the panel's tab; the panel opens again on the tab last
shown.

## In code

- `useGraphics(phone)`: the effective settings in a component; every user renders again when one changes.
- `graphicsNow(phone)`: the same outside React (`applyEffectsSetting` before the first render).
- `setGraphics(option, value)`, `setPreset(preset)`, `resetGraphics()`: the only writes.
- `resolveGraphics({ search, stored, chosen, phone })`: the order above, a pure function
  (`graphics/settings.test.ts` checks it by properties).
- The module is in the main chunk, so the canvas and its lights are made with the stored settings (the pixel
  ratio, the lamps, the shadows) before any panel is opened.
- `SceneLights` (`lighting/sceneLights.ts`) is the canvas's one light set. `setOptions` shows each light setting
  on it with uniforms (lamps lit, shadow intensity, the sun's map size) and makes more lights, once, only for a
  setting beyond the ones it has. Its first point lights are the ones that cast a shadow, so the pool's light `i`
  is three.js's point light `i` for the canvas's life.
