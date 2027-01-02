# The loading screen

While the app loads, a card with Sakuga VFX's progress bar (`<sakuga-progress>`, `packages/sakuga-vfx/progress`)
stands in the middle of the page. Performance budgets and how to measure them are in
[deployment.md](deployment.md#measuring-a-performance-change).

## It comes first

- `apps/web/index.html` holds the screen: `#boot`, the card and the element, with a small style of its own (the
  app's CSS comes with the main chunk).
- The build puts `progress.js` in `<head>` as a classic, blocking `<script>`, before the module entry
  (`sakuga()` in `apps/web/sakuga-plugin.ts`). The file is copied as it is into
  `assets/sakuga-progress-<hash>.js` (cached for good, like every hashed asset); the dev server serves it from the
  package. So the element is defined before the parser reaches it, and the bar is on screen from the first
  paint, while the main chunk is still on its way. The browser fetches both at once.
- Upstream's rule holds: the file is loaded with a script tag, never bundled, split or rewritten
  (`packages/sakuga-vfx/AGENTS.md`).
- Right after it comes `sakuga-hud-<hash>.js`, **deferred**: the HUD's other elements without their copy of the
  core (the bar's core serves them all), and the icons (`docs/design/hud.md` §7.1, §9). Deferred scripts run in
  document order before the module entry, so every element is defined before React mounts; if it fails to load,
  the main chunk defines plain fallbacks (`apps/web/src/hud/fallback.ts`). Its budget: `first.sakuga-hud`, 50 kB
  gzipped.
- Its size has a budget of its own: `first` in `apps/web/bundle-budget.json` (25 kB gzipped).
  `pnpm check:bundle` measures each classic script of `index.html` and prints the first load in all (index.html,
  those scripts, the main chunk and its CSS).

## The main chunk is three files

What the entry imports statically (the "main chunk" of these documents and of `pnpm check:bundle`) is built as
three files, each requested from `index.html` (the entry as a module script, the other two as `modulepreload`),
so none waits for the one that imports it:

| File                    | Holds                                                                 | Its name changes with |
| ----------------------- | --------------------------------------------------------------------- | --------------------- |
| `vendor-<hash>.js`      | the packages every page needs: React and zod                          | a package             |
| `rolldown-runtime-*.js` | the bundler's few helpers, which `vendor` imports                     | the bundler           |
| `index-<hash>.js`       | what every page of the app needs: the routes, the api client, the HUD | the app               |

A deploy that changes only the app leaves `vendor` where it is: a returning browser keeps its copy and its
compiled code, and fetches `index` alone (about a third of the three). The split is the groups of
`build.rolldownOptions.output.codeSplitting` in `apps/web/vite.config.ts`; a chunk asked for later is cut as
before. One more group, `registry`, keeps the catalogue's registry of the web pieces together with `effective`
from `@my-home/shared`: the agent layer needs `effective` alone, and without the group it would be a chunk of its
own that the viewer and the piece page load beside the registry. Three groups (`TOGETHER`) keep modules together
that the viewer, the piece and pet pages and `/connect` load together: `problem` (the problem line, the panel,
checkbox and field, the save loop), `edit-toggle` (the edit toggle, the shortcuts, the close button, the photo
filters and requests) and `SkSegmented` (with `useRuns`). The person page needs `SkSegmented`, `useRuns` and
`PieceModelSlots` but none of the others, so without the groups the build cuts them into smaller chunks, and `/`
loads three more scripts for the same code.

`apps/web/bundle-budget.json` holds them: `main` is the three together, `initial` gives each its own budget, and
`pnpm check:bundle` fails on an initial chunk without one, on one that `index.html` does not request, and on a
`packagesOnly` chunk that holds a module of the app or imports a chunk that is not of that kind.

**zod and the shared schemas.** A chunk holds the schemas of `@my-home/shared` that its code uses and no other:
the build treats the shared package as free of side effects and a call on `z` as pure (`treeshake` in
`apps/web/vite.config.ts`, for the workers too), so a schema nothing reads is dropped. zod's conversion to JSON
Schema, which every schema of its classic API refers to, is left out of the web build
(`apps/web/zod-plugin.ts`): the api makes the home model's JSON schema, and a page that asked for one would get
an error that says so. A module of the shared package must therefore not rely on running for its effect alone.

**As sent.** The build writes a brotli file beside every script and stylesheet of `assets/`
(`apps/web/brotli-plugin.ts`, at the highest quality, once). nginx answers a browser that accepts brotli with
that file (`Content-Encoding: br`), and any other with gzip at level 6, both with `Vary: Accept-Encoding`
(`apps/web/nginx/default.conf.template`: the stock image has no brotli module, so a `map` of `Accept-Encoding`
sends the request to the `.br` file). `precompressed` in the budget file makes `pnpm check:bundle` fail on an
asset without its `.br` or with one that holds other bytes, and print the first load as it is sent. The
budgets themselves stay in gzip at level 9.

## A page loads its own chunks

The main chunk holds no page. Each one is a lazy entry that `App.tsx` imports for its address
(`loadPage`), the viewer at `/` like the catalogue, a piece, a pet, a person, `/connect` and `/agent-spots`:

| Address                    | Its entry                    | three.js                                                     |
| -------------------------- | ---------------------------- | ------------------------------------------------------------ |
| `/`                        | `home-viewer/home-viewer`    | yes                                                          |
| `/catalog`                 | `catalog-page/CatalogPage`   | no: a worker draws the thumbnails ([catalog.md](catalog.md)) |
| `/catalog/<type>`          | `piece-page/PiecePage`       | yes, for the piece in 3D                                     |
| `/catalog/pets/<pet>`      | `piece-page/pet-page`        | yes, for the pet in 3D                                       |
| `/catalog/people/<person>` | `piece-page/person-page`     | yes, for the person in 3D                                    |
| `/connect`                 | `connect-page/ConnectPage`   | no                                                           |
| `/agent-spots`             | `agent-spots/AgentSpotsPage` | no: plans in SVG ([agent-hq.md](agent-hq.md#the-spots-page)) |

- **`viewer-vendor-<hash>.js`** holds the packages of a 3D view: three.js, react-three-fiber and what they
  import. Of three.js it holds what the app uses: react-three-fiber's `Canvas` would register every class of
  three.js for JSX, so the build takes that line out (`registeredThree()` in `apps/web/mcp-app-plugin.ts`) and
  `controls/Canvas.ts` registers the classes of `controls/elements.ts` instead. The build fails when that list
  and the elements the app's JSX draws differ, in either direction. It is a chunk of packages like `vendor`, so its name changes only with a package, and only a page
  that draws in 3D asks for it. Its budget is `packages` in the budget file, with the same rule as a
  `packagesOnly` chunk.
- **The main chunk without the catalogue.** The router reads a piece's address by its form only; the piece
  page answers a type it does not know, or one under another kind, with "Page not found". The walk's saved
  session needs only the photo pose (`model/photo-pose.ts`), not the photos' schemas.
- **The type definitions in `catalog-types`.** `catalog-pieces/catalog-types.ts` provides the shared
  `catalog`, a lazy chunk that `index.html` asks for with the first view, so `/connect` and a pet's page load
  no definition. The catalogue and the piece page wait for it (`loadTypes()`), and `loadPieces()` loads it
  beside `catalog-pieces`, whose registry is built on its first use. The viewer asks for the bootstrap and the definitions at
  once and validates the bootstrap, whose home model names catalogue types, once both are in
  (`fetchBootstrap` in `api/index.ts`). The thumbnail worker and the walk's evidence worker load the
  definitions themselves. The catalogue's texts hold no definition: a page that shows them reads them once the
  definitions are in. The catalogue page loads the descriptions alone (`@my-home/shared/catalog-descriptions`),
  the piece page every text (`@my-home/shared/catalog-listing`).
- **The catalogue without three.js and without the piece modules.** Its thumbnails come from the worker, which
  builds, hashes and looks up each type's parts itself and imports three.js (`thumbnail-renderer`) only to draw
  one that is not cached. Only where a worker cannot draw does the page import `catalog-page/thumbnail-on-page`,
  and the piece modules and three.js with it.
- **`routes` in the budget file** is one budget per address: the main chunk and the chunks that hold the
  page's modules, with everything those import statically, in gzip. `pnpm check:bundle` prints each route with
  its number of scripts and its size as sent, and fails on a route over its budget, on a chunk the route is
  to be `without` (`viewer-vendor` at `/catalog` and `/connect`), on a module that is in no chunk, and at `/`
  (`fromThePage`) on a script that `index.html` does not ask for.
- **The viewer without `Suspense`.** `App.tsx` imports the viewer's entry from an effect and keeps the page in
  state. React reveals a `Suspense` boundary no sooner than 300 ms after its fallback, and a start from the
  browser's cache would wait for that.
- The viewer's chunks are requested from the document (the next section), so none of them waits for the main
  chunk to run. Split into its files, `/` is about 3 % more bytes than it was as one chunk.

## What starts with the document

The viewer's first view needs the main chunk, the viewer's chunks, its data, five more lazy chunks and the
textures. None of them waits for another that it does not need:

- **The data.** The first thing in `<head>` is a small inline script (`apps/web/early.js`, put there by
  `firstView()` in `apps/web/first-view-plugin.ts`). At `/` it asks for the bootstrap, one request:
  `GET /api/bootstrap`, with `?home=` when the address names a home. The api answers with the list of homes and,
  for the named home or else the first of the list, its model, opening overrides and placements (the removed
  ones too), in one shared schema (`BootstrapResponse`). The request travels while the main chunk downloads
  and compiles. `request()` (`apps/web/src/api/request.ts`) takes the answer over the first time the app asks
  for the bootstrap (`api/early.ts`) and reads it like any other: the same schema, the same failure and
  sign-out handling. An early answer is taken as it is, an error or the sign-on's redirect too. The app asks
  again itself when the early request got no answer or was for another home, and the early answer serves the
  first load only: whatever the app's first bootstrap request is, it drops the early one, so a later load
  never replays an answer from the page's start. A list that could not be read (the overrides or the
  placements) is left out of the answer and logged by the api; the home is drawn without it.
- **The chunks.** The same script adds a `modulepreload` for every chunk the default first view always imports
  (`FIRST_VIEW_MODULES`: the viewer itself, the catalogue's pieces, the named views, the photos panel, the live
  layer, the pets' layer), with the chunks those import, and a `preload` for their stylesheets. The build finds their files and
  fails when one of the modules is in no chunk. A preloaded chunk is fetched and compiled, and runs only when
  the app imports it, so `data-app-chunks` still says what ran.
- **Any other page** (`/catalog`, a piece, `?android=measure`) asks for nothing early.

Under the loading screen the viewer asks the api for three things: the bootstrap, the photos and the photo
requests (the perf check counts them, `perf-budgets.json`). The trash, the generated images and the
image-generation limit are asked for when the loading screen has gone (`loadingGone`). So is a texture from the
image store: the viewer asks for one only once that list has arrived and names it, a texture not in the trash
(`apps/web/src/finishes/storeTextures.ts`), so an environment without the image asks for nothing.

What the first view does not need waits for the loading screen to go (`afterLoading` in
`apps/web/src/loading/loading.ts`) and then for an idle moment: the pets' model and coat
([models.md](models.md)) and the toggle's frames ([hud.md](hud.md#loading)). Each is decoded off the main
thread (`createImageBitmap`); the toggle gets its decoder from the app (`apps/web/src/hud/toggle.ts`), since the
HUD's own file asks a network for nothing.

The `perf` check counts this order on a phone and a desktop, from the page's own resource timings
(`scripts/cold-start.mjs`, through a `PerformanceObserver`: the check's frozen clock empties `performance`'s own
list). Each is an exact budget of `perf-budgets.json`:

- one API request sent before the main chunk had arrived, the bootstrap (the check names the home in the
  address);
- three scripts requested after the main chunk while the loading screen is up: the readout of `?perf=1`, which
  the check itself turns on, and the two chunks it imports. Without `?perf=1` there is none;
- three API requests made under the loading screen;
- no file of the pets or of the toggle's frames requested under it;
- the texture files the first view asked for, under the loading screen or after it, and their bytes;
- no texture image uploaded by a frame of the cold start (`scripts/gl-tally.mjs` counts the images each frame of
  the scene's canvas uploads; the textures and the pets' atlases are uploaded between frames).

On the phone the check also loads `/catalog` cold: no script of the 3D packages (`viewer-vendor`) is requested,
an exact budget too, and it prints the number of scripts and their bytes as sent.

The health poll and the live feed go on for as long as the page is open, so they are not counted. The number of
all requests under the loading screen is printed and not a budget: it moves by one or two between machines.

## It shows real progress only

`apps/web/src/loading/loading.ts` drives the bar once the main chunk runs. A load follows a **plan** of steps, each
worth part of the bar, and a step moves only when what it names has arrived, never on a timer:

| plan                         | step    | when it is done                                         | share |
| ---------------------------- | ------- | ------------------------------------------------------- | ----- |
| `viewer` (`/`)               | `app`   | the main chunk runs (the bar sits at 0 until then)      | 25 %  |
|                              | `homes` | the bootstrap has arrived                               | 5 %   |
|                              | `home`  | the bootstrap holds a home                              | 15 %  |
|                              | `views` | the lazy chunk of the named views has arrived or failed | 5 %   |
|                              | `scene` | the first frame is drawn (`scene/Frame.tsx`)            | 50 %  |
| `page` (`/catalog`, a piece) | `app`   | the main chunk runs                                     | 50 %  |
|                              | `page`  | the page's lazy chunk has arrived                       | 50 %  |

- The bar is full when every step is done, and only then. A step never goes back.
- The home's document, its opening overrides and its placements are asked for together. Before the viewer mounts,
  `scene/prepare.ts` builds the first scene in turns (the house, each placement's piece, each mesh of the shell)
  and gives the main thread back after `TURN_MS` of work, so the bar keeps moving. The viewer's first render takes
  what was prepared (`scene/prepared.ts`): the house is built once for a load. The collision flags are taken when
  the page is idle, or at once in edit mode.
- The first frame fills the bar: the dark backdrop goes, and the view is seen and used under the card while it
  plays its end. The screen never catches a tap (`pointer-events: none`).
- The textures come after the first frame, uploaded one per task between frames (`renderer.initTexture`) and
  set on their surfaces as they are uploaded; the next frame draws every texture set since the last one, so a slow
  frame never holds the next texture back. The view stays `moving` until every texture asked for is drawn or has
  failed ([published-states.md](published-states.md#the-states)).
- At the end the bar plays its end (the burst, ドン! and the check). `HOLD_MS` later the card leaves by shrinking.
  From a full bar until the card has gone, `data-app-boot` is `ending`.
- A failure (an api error, no homes, an address with no page) takes the screen away at once, unfilled, with no
  end: the page says what went wrong. A step that never comes (no WebGL) lets it go after `GIVE_UP_MS`.
- A later load (the catalogue's chunk the first time it is opened, the viewer again after the catalogue) makes the
  screen again and starts from nothing.
- With reduced motion the bar still fills and says "Complete ✓"; its effects are off, and the screen goes as
  soon as it is full.

## A photo upload

The capture sheet (`capture/CaptureSheet.tsx`) shows the upload's bytes sent (`photosApi.upload`'s `onProgress`)
with the same bar, through `loading/SakugaProgress.tsx`. It stays after the photo is saved until it has played its
end, then shrinks away. Without `progress.js` (its script did not load, or in jsdom) it is the browser's own bar.

## The browser scripts

The HUD draws on canvases of its own (one over the page, one inside a control). The smokes and `screenshot.mjs`
name the scene's canvas with `SCENE` and wait for the screen to have gone (`loadingScreenGone`) before a shot:
`.claude/skills/my-home-environments/scripts/scene.mjs`. Each of `walk`, `mobile` and `catalog` checks that the
screen goes once the view or the page is in.
