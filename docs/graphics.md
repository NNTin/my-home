# Graphics settings

The viewer's graphics settings are kept on the device, in one `localStorage` key, and are never sent to the API:
what looks good and runs smoothly depends on the device. `apps/web/src/graphics/settings.ts` owns them; the schema
is `StoredGraphics` of `@my-home/shared` (`packages/shared/src/model/browser-storage.ts`).

## What is stored

`my-home.graphics` holds `{ "v": 1, "value": { … } }`: only the options a person set, each by its name. An
option that is not there has its device's default.

- **A field that does not parse is left out alone:** the others are kept.
- **Another `v`** is not read: every option has its default. There is no migration and no older key is read.

| Option             | Values                               | Default: desktop, phone |
| ------------------ | ------------------------------------ | ----------------------- |
| `quality`          | `fast`, `auto`, `beautiful`          | `beautiful`, `auto`     |
| `gpu`              | `auto`, `performance`, `battery`     | `auto`                  |
| `pixelRatio`       | `1`, `1.5`, `2`, `screen`            | `2`, `1.5`              |
| `antialiasing`     | `best`, `fxaa`, `off`                | `best`                  |
| `stepDown`         | `true`, `false`                      | `true`                  |
| `dynamicLighting`  | `true`, `false`                      | `true`                  |
| `lamps`            | `0`, `2`, `6`, `12`                  | `12`, `6`               |
| `environmentLight` | `true`, `false`                      | `true`                  |
| `ambientOcclusion` | `high`, `low`, `off`                 | `high`                  |
| `sun`, `sunMinute` | `live`, `fixed`; a minute of the day | `live`; 720             |
| `shadows`          | `true`, `false`                      | `true`                  |
| `sunShadowMap`     | `1024`, `2048`, `4096`               | `2048`, `1024`          |
| `softShadows`      | `true`, `false`                      | `true`                  |
| `shadowLamps`      | `0` to `4`                           | `4`, `0`                |
| `tufts`            | `true`, `false`                      | `true`                  |
| `effects`          | `true`, `false`: the HUD's effects   | `true`                  |
| `motion`           | `system`, `calm`                     | `system`                |
| `backdrop`         | `sky`, `studio-light`, `studio-dark` | the view's own          |
| `renderSamples`    | `64`, `128`, `256`, `512`, `1024`    | `256`                   |
| `renderBounces`    | `2` to `12`                          | `8`                     |
| `denoiser`         | `small`, `default`, `off`            | `small`                 |
| `renderWidth`      | `1280`, `1920`, `2560`               | `1920`                  |
| `handDelegate`     | `GPU`, `CPU`                         | `GPU`                   |

The defaults are the numbers the viewer has always drawn with: with nothing stored, no view and no counted budget
of the perf check changes.

## Which value wins

For each option, the first of:

1. a value chosen in a control during this visit;
2. the address, for one visit, never stored: `?quality=`, `?stepdown=off` (`stepDown: false`), `?backdrop=`;
3. the device's stored value, unless the address has `?graphics=default`;
4. the device's default.

`?graphics=default` is for the smokes and the visual diff: whatever a device has stored, the page draws with the
defaults. A choice made on such a page is still stored, and wins for the rest of the visit.

**Reset to defaults** stores an empty value and sets every option to its default for the visit, those of the
address too.

## In code

- `useGraphics(phone)`: the effective settings in a component; every user renders again when one changes.
- `graphicsNow(phone)`: the same outside React (`applyEffectsSetting` before the first render).
- `setGraphics(option, value)`, `resetGraphics()`: the only writes.
- `resolveGraphics({ search, stored, chosen, phone })`: the order above, a pure function
  (`graphics/settings.test.ts` checks it by properties).
- The module is in the main chunk: the pixel ratio, the shadow map and the lamp pool are fixed when the canvas
  and the lights are made, before any panel is opened.
