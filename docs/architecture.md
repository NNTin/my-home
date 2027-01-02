# Architecture: layers and import rules

The folders of each package import each other in one direction only. The order is declared once, in
[`tools/eslint/layers.mjs`](../tools/eslint/layers.mjs), and `pnpm lint` checks every import against it (the
commit hook and CI's `check` job). This page explains the order and the rules. The tables below repeat the
file, and a test fails when they differ from it.

Why: without an order the folders form import cycles, a folder says nothing about what its files can depend on,
and a lazy chunk grows by one import from the wrong side. A folder's place in the table says what it may use, and
a file that needs more is in the wrong folder.

## The layers

A folder imports only folders of a layer with a lower number. Folders of one layer do not import each other.
`(root)` is the files directly in `src`.

### `apps/web`

| Layer | Folders                                                                                                                                  | What is there                                                                                                                                                                                                                                                                                                                    |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | `scope`, `published`, `storage`                                                                                                          | the one owner of "is this still wanted": scopes, timers, latest wins (`docs/scope.md`); the states the app publishes for a test (`docs/published-states.md`); every read and write of the browser's storage, parsed by its versioned schema                                                                                      |
| 1     | `geom`, `keys`, `loading`, `routing`, `api`, `beautiful`, `native`, `controls`, `graphics`, `light-layers`                               | leaves: vectors and plan maths, the api client, the addresses, the page's end of the Android app's channel, the default orbit controls typed once, the `Canvas` of a 3D view with the three.js elements the app draws; the graphics settings, saved on the device (`docs/graphics.md`); the `?light=` parser, a chunk of its own |
| 2     | `save`                                                                                                                                   | the one way to save from the page: the queue, the retry, what a failure means (`docs/userdata.md`)                                                                                                                                                                                                                               |
| 3     | `hud`, `live-feed`, `actors`, `cameras`, `curtains`                                                                                      | the Sakuga wrappers; the live feed a viewer follows (`docs/live.md`); where the home's pets are (`docs/models.md`); the cameras' runtime PTZ state (`docs/cameras.md`); the curtains' runtime open and closed state (`docs/furniture.md`)                                                                                        |
| 4     | `catalog`, `vision`, `live`, `models`, `problem`                                                                                         | the piece modules; the photo suggestions of the Android app; the GLB models (lazy); an error as a sentence with its technical line behind "Details" (`docs/hud.md` § Errors)                                                                                                                                                     |
| 5     | `builder`, `catalog-pieces`                                                                                                              | home model to draw list; the chunk of every piece module (lazy)                                                                                                                                                                                                                                                                  |
| 6     | `editor`                                                                                                                                 | the furniture editor's maths                                                                                                                                                                                                                                                                                                     |
| 7     | `finishes`, `lighting`                                                                                                                   | materials and textures; lamps and the light rig                                                                                                                                                                                                                                                                                  |
| 8     | `placements`, `editMode`, `quality`, `compass`, `measure`                                                                                |                                                                                                                                                                                                                                                                                                                                  |
| 9     | `photos`, `info-tips`                                                                                                                    | the info tips of the Views panel and their comparison images (`docs/views.md`)                                                                                                                                                                                                                                                   |
| 10    | `walk`, `photos-panel`                                                                                                                   | the photos panel (lazy)                                                                                                                                                                                                                                                                                                          |
| 11    | `overlay`, `capture`, `android-app`, `colour-wheel`, `panels`, `agents`, `walk-hud`                                                      | the viewer's HUD, the photo capture (lazy), the Android entry of Tools (lazy), the colour wheel of RGB lights (lazy), the panels opened on demand (lazy); the agents' placeholder figure (`docs/agent-hq.md`), the walk HUD and the map (lazy)                                                                                   |
| 12    | `scene`, `graphics-panel`                                                                                                                | composes the 3D view; the Views panel's graphics tabs                                                                                                                                                                                                                                                                            |
| 13    | `views`, `layout-review`                                                                                                                 | named views and the 3D layout review, both loaded on demand                                                                                                                                                                                                                                                                      |
| 14    | `render-mode`, `catalog-page`, `hud-measure`, `perf-measure`, `connect-page`, `mcp-app`, `android-measure`, `named-views`, `agent-spots` | lazy pages and render mode; the MCP App's viewer, a page of its own; the Android measurement page; the owner of the named view shown, the render and the export (`docs/size.md`), above `views` for its types and not lazy, so the viewer imports it; the agent spots page and the agents' navigation (lazy)                     |
| 15    | `piece-page`, `home-viewer`                                                                                                              | lazy pages: a piece, a pet; the home in 3D, `Viewer.tsx` and what loads its home                                                                                                                                                                                                                                                 |
| 16    | `(root)`                                                                                                                                 | `main.tsx`, `App.tsx`                                                                                                                                                                                                                                                                                                            |

### `apps/api`

| Layer | Folders                            | What is there                                                                                                                                                     |
| ----- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | `core`, `paths.ts`                 | configuration, errors, the actor; the folders the api reads                                                                                                       |
| 1     | `photos`, `write`, `live`, `masks` | image handling; the one way to write a row (`docs/userdata.md`); the live pose feed in memory (`docs/live.md`); the client of the masks service (`docs/masks.md`) |
| 2     | `db`                               | the database                                                                                                                                                      |
| 3     | `routes`, `read`                   | the HTTP routes; the read model of a home (`HomeReader`)                                                                                                          |
| 4     | `mcp`                              | the MCP endpoint: the tools, their registry, the route                                                                                                            |
| 5     | `(root)`                           | `app.ts` and the programs (`server`, `migrate`, `seed`, more)                                                                                                     |

`paths.ts` is a file of `src` with a layer of its own. It finds the migrations and the homes from its own place
(`import.meta.url`), and the bundle in `dist/` is at the same depth as `src/`: it cannot move into a folder.

### `apps/masks`

| Layer | Folders  | What is there                                                                                           |
| ----- | -------- | ------------------------------------------------------------------------------------------------------- |
| 0     | `(root)` | the service that answers a crop of a cat with its mask and its appearance vector ([masks.md](masks.md)) |

It is bundled like the api. Of the repository's packages it imports `@my-home/shared/masks` alone.

### `packages/shared`

| Layer | Folders                                            | What is there                                                                                                                                                                                                                                                                                            |
| ----- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | `finishes`, `access`, `android`, `locate`, `masks` | the finish library; the scopes of an AI's access (the entry `./access`); the shapes of the Android app's channel (the entry `./android`); a Locate recording (the entry `./locate`) and what Locate keeps in the browser (the entry `./locate-kept`); a crop's mask and appearance (the entry `./masks`) |
| 1     | `catalog`                                          | the catalogue types                                                                                                                                                                                                                                                                                      |
| 2     | `model`                                            | the home model, the seed, the api's shapes                                                                                                                                                                                                                                                               |
| 3     | `viewer`, `layout`, `live`                         | the scene the MCP App's viewer loads (the entry `./viewer`); the layout operations (the entry `./layout`); the live pose contract (the entry `./live`)                                                                                                                                                   |
| 4     | `diagnostics`                                      | an AR diagnostics run, its schemas and its stored ZIP (the entry `./diagnostics`)                                                                                                                                                                                                                        |
| 5     | `(root)`                                           | `index.ts`, the entry `.` (`./finish-listing`, `./catalog-descriptions`, `./catalog-listing` and `./access` are others)                                                                                                                                                                                  |

`packages/sakuga-vfx` is upstream's code and outside these rules (ESLint ignores it).

`apps/render` is the render service of the MCP App's 3D pictures (`docs/mcp.md`): three files of plain
JavaScript without a layer, which import no package of this repository. The viewer it runs comes with each
request from the api.

`apps/android` is the Gradle project of the two Android apps ([android.md](android.md)): Kotlin without a layer,
no `package.json`, and no import to or from a package of this repository.

## Lazy entries

These modules are loaded with `import()`, and each is the entry of a chunk of its own (`docs/views.md`,
`docs/render-mode.md`, `docs/catalog.md`, `docs/hud.md`):

| Entry                                       | Loaded by                                                            |
| ------------------------------------------- | -------------------------------------------------------------------- |
| `beautiful/render-beautiful`                | `scene/Frame.tsx`                                                    |
| `catalog-pieces/catalog-pieces`             | `catalog/load.ts`                                                    |
| `catalog-pieces/catalog-types`              | `catalog/load.ts`                                                    |
| `views/render-views`                        | `home-viewer/Viewer.tsx`                                             |
| `photos-panel/PhotosPanel`                  | `home-viewer/Viewer.tsx`                                             |
| `capture/capture`                           | `walk/WalkHud.tsx`                                                   |
| `android-app/AndroidApp`                    | `overlay/ToolsMenu.tsx`                                              |
| `colour-wheel/colour-wheel`                 | `overlay/FurniturePanel.tsx`, `piece-page/Playground.tsx`            |
| `panels/panels`                             | `home-viewer/Viewer.tsx`, `overlay/ToolsMenu.tsx`, `scene/Scene.tsx` |
| `panels/param-controls`                     | `overlay/FurniturePanel.tsx`, `piece-page/LazyBasicControl.tsx`      |
| `graphics-panel/graphics-settings`          | `overlay/ViewPanel.tsx`                                              |
| `walk-hud/walk-hud`                         | `walk/LazyWalk.tsx`                                                  |
| `layout-review/LayoutWorkbench`             | `scene/LayoutEditEntry.tsx`                                          |
| `render-mode/render-path`                   | `views/RenderMode.tsx`                                               |
| `render-mode/render-denoise`                | `render-mode/tracer.ts`                                              |
| `catalog-page/CatalogPage`                  | `App.tsx`                                                            |
| `agent-spots/AgentSpotsPage`                | `App.tsx`                                                            |
| `catalog-page/type-thumbnail`               | `panels/AddFurniturePanel.tsx`                                       |
| `catalog-page/thumbnail-on-page`            | `catalog-page/thumbnails.ts`                                         |
| `catalog-page/thumbnail-renderer`           | `catalog-page/thumbnail-worker.ts`                                   |
| `hud-measure/hud-measure`                   | `scene/measurePages.tsx`                                             |
| `perf-measure/perf-measure`                 | `scene/measurePages.tsx`                                             |
| `scene/roomSight`                           | `scene/RoomCulling.tsx`                                              |
| `piece-page/PiecePage`                      | `App.tsx`                                                            |
| `piece-page/pet-page`                       | `App.tsx`                                                            |
| `piece-page/person-page`                    | `App.tsx`                                                            |
| `connect-page/ConnectPage`                  | `App.tsx`, `panels/ConnectAiPanel.tsx`                               |
| `home-viewer/home-viewer`                   | `App.tsx`                                                            |
| `mcp-app/main`                              | `mcp-app.html`                                                       |
| `android-measure/android-measure`           | `App.tsx`                                                            |
| `android-measure/hands/android-hands`       | `android-measure/android-measure.tsx`                                |
| `android-measure/locate/android-locate`     | `android-measure/android-measure.tsx`, `walk/WalkMoving.tsx`         |
| `android-measure/locate/objects/xr-objects` | `android-measure/locate/xr-cube.ts`                                  |
| `android-measure/locate/doors/xr-doors`     | `android-measure/locate/xr-cube.ts`                                  |
| `live/live-layer`                           | `scene/LiveSlots.tsx`, `walk/MapMarks.tsx`                           |
| `live/live-status`                          | `live/live-layer.tsx`                                                |
| `live/live-share`                           | `walk/WalkMoving.tsx`                                                |
| `agents/agent-layer`                        | `scene/AgentSlots.tsx`, `live/live-layer.tsx`                        |
| `models/model-layer`                        | `scene/ActorSlots.tsx`                                               |
| `light-layers/light-layers`                 | `scene/bakedFrame.ts`                                                |

A folder with an entry is a lazy folder. An `import()` goes where it has to, whatever the layers: the views
load render mode from below it.

`mcp-app/main` is loaded by no `import()`: it is the entry of a build of its own, the one-file viewer of the
MCP App (`apps/web/mcp-app.html`, [design/mcp-app-viewer.md](design/mcp-app-viewer.md)). It is declared here so
that the same rules hold for it: nothing of the main chunk imports it, and it may import the lazy `views`.

What only a lazy page reads is not exported by `@my-home/shared`'s index: the index is in the main chunk, and a
bundler keeps a module where its first importer is. It goes in a module behind an entry of its own
(`@my-home/shared/finish-listing`, `@my-home/shared/catalog-descriptions`, `@my-home/shared/catalog-listing`, `@my-home/shared/access`, `@my-home/shared/activity-spots`, `@my-home/shared/viewer`, `@my-home/shared/android`, `@my-home/shared/layout`, `@my-home/shared/live`, `@my-home/shared/locate`, `@my-home/shared/locate-kept`, `@my-home/shared/diagnostics`, `@my-home/shared/hud-measure`, `@my-home/shared/perf-measure`). What the main chunk does read of such a module gets
an entry of its own again: the Tools badge reads `@my-home/shared/access-status`, not the whole of `access`.

## The rules

`import-layers/order`, for every file of the three packages:

1. **No relative import leaves its package.** A test file may read `data/homes/` and
   `packages/shared/test-fixtures/`, nothing else. A file beside `src` in the same package (`bundle-budget.json`)
   is inside.
2. **`@my-home/shared` only by its entries**, `@my-home/shared`, `@my-home/shared/access`,
   `@my-home/shared/access-status`, `@my-home/shared/android`, `@my-home/shared/catalog-descriptions`, `@my-home/shared/catalog-listing`, `@my-home/shared/finish-listing`, `@my-home/shared/hud-measure`, `@my-home/shared/layout`, `@my-home/shared/live`, `@my-home/shared/locate`, `@my-home/shared/locate-kept`, `@my-home/shared/perf-measure` and `@my-home/shared/viewer`. The apps
   never import each other.
3. **No production file imports a test file** (`*.test.ts`, `src/test/`, `test-setup.ts`, a package's `test/`).

And for the production files of `src` (test files are held to rules 1 to 3 only: the catalogue's tests use
`scene/batches` on purpose):

4. **Its folder is in the table.** A new folder is placed in the pull request that adds it.
5. **It imports only lower layers.** `import type` and `export … from` count.
6. **`import()` only of a lazy entry**, and `typeof import()` likewise.
7. **No static import of a lazy entry, and none from a folder that is not lazy into a lazy one.** It would put
   the chunk into the main one. `import type` is allowed where the layers allow it: the whole
   declaration, since `import { type A }` keeps the import itself (`verbatimModuleSyntax`).
8. **A lazy entry of `@my-home/shared` only in a lazy folder.** `@my-home/shared/locate`,
   `@my-home/shared/locate-kept` and `@my-home/shared/hud-measure` (`lazySharedEntries` of `tools/eslint/layers.mjs`) hold the schemas of a
   recording and of what a measure page keeps: outside a lazy folder only their types are imported.

`import-layers/no-cycle`:

8. **No import cycle between files**, `import type` counted. `import()` does not count: it is the lazy boundary.

A file that finds others from its own place breaks silently when it moves: `tsc` sees nothing in
`new URL('../…', import.meta.url)` (the fixtures of `packages/shared`'s tests) or in `import.meta.glob`.
`apps/api/src/paths.ts` stays directly in `src`: the bundle in `dist/` resolves the same paths from there.

## No exceptions

The rules have no options, and there is no list of allowed imports. A test fails when an `eslint-disable`
comment names one of them, or names no rule at all. If an import seems to need an exception, a file is in the
wrong folder: move it, or move the part of it that both sides need into a lower folder.

What to do with a report:

- **"may not import"**: the importing file belongs higher, or the imported thing belongs lower. A type that many
  folders share goes to the lowest folder that names it (`geom/types.ts`, `builder/types.ts`).
- **"is in no layer"**: add the folder to `layers.mjs`, on the lowest line that is above everything it imports,
  and to the table on this page.
- **"only a declared lazy entry"**: a new chunk is a decision (`apps/web/bundle-budget.json`). Add its entry to
  `lazy` with the budget, and its name to `LAZY_CHUNKS` (`apps/web/src/published/states.ts`): the entry announces
  itself when it runs (`docs/published-states.md`). A file the first load fetches is a decision too: `initial`
  (`docs/loading.md` § The main chunk is three files).
- **"Import cycle"**: the message names the files. Move what both need into a file that imports neither.

## The rule itself

- [`tools/eslint/layers.mjs`](../tools/eslint/layers.mjs): the table.
- [`tools/eslint/import-layers.mjs`](../tools/eslint/import-layers.mjs): the two rules, an ESLint plugin of the
  repository (no dependency). It resolves `.ts`, `.tsx` and `index.ts` itself.
- [`tools/eslint/import-layers.test.mjs`](../tools/eslint/import-layers.test.mjs): one made-up tree that follows
  every rule and one per rule that breaks it, and the checks of the table, of this page and of the disable
  comments. `pnpm test` runs it first (`node --test`, about 3 s, offline).

A file that finds others from its own place (`import.meta.url`, `import.meta.glob`) is not seen by the rules or
by `tsc`: `catalog-pieces/builders.ts` (`../catalog/*/*/index.ts`), `finishes/urls.ts` (`./textures/*/*.webp`), the api's
`paths.ts`, and the fixtures of the shared package's tests. Run their tests after a move.
