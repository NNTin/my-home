# The catalogue pages

Next to the 3D viewer the app has pages of its own, each with an address that can be linked to, reloaded and
reached with the browser's back and forward buttons.

| Address                    | Page                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `/`                        | the viewer                                                                           |
| `/catalog`, `/catalog/`    | the catalogue: every piece type, by kind                                             |
| `/catalog/<kind>/<typeId>` | one piece type, e.g. `/catalog/furniture/furniture.bed`                              |
| `/catalog/pets/<model>`    | a pet's playground, e.g. `/catalog/pets/cat.chili` ([models.md](models.md#an-actor)) |
| `/catalog/people/<person>` | a person's playground, e.g. `/catalog/people/ada` ([models.md](models.md#a-person))  |
| anything else              | "Page not found", with a link home                                                   |

`<kind>` is a `CatalogKind` (`openings`, `furniture`, `fixtures`, `outdoor`) and `<typeId>` a known type of that kind
(`packages/shared/src/catalog`); a type under the wrong kind is not found. The piece page is described
[below](#the-piece-page), its uses [after it](#uses-on-the-piece-page).

The document title follows the page: `my-home`, `Catalogue · my-home`, `<Type name> · my-home`.

## Entry points

- **Catalogue** in **Tools**: the desktop's lower right corner, or the stage tools on a phone
  ([mobile.md](mobile.md#stage-tools-and-tools)).
- On the catalogue, **← Home** goes back to the viewer; on a piece page, **← Catalogue** goes back to the list.

All of these are real links (`<a href>`): a long press, open in a new tab and copy link work as everywhere.

## Query parameters

- `?home=` is kept on every page and by every link between them, and **Home** on the viewer keeps writing it.
- `?walk=`, `?panel=`, `?sheet=` and `?hints=` mean something on `/` only. Links from a catalogue page back to the
  viewer keep `?home=` and drop the rest.
- Leaving `/` unmounts the viewer: coming back starts a fresh view. A walk saved for a reload
  ([walking.md](walking.md)) is forgotten when another page is opened.

## The catalogue

- A header (sticky on scroll) with **← Home**, the title and a search field. The search matches the name,
  type id and category, in any case, as you type; types matched only by their description follow in a last
  section, "Mentioned in the description" (so "bed" lists the beds before the kerb "along a bed").
- A section per kind: "Windows & doors" (windows, doors and gates in catalogue order), "Furniture",
  "Fixtures" (lights, the radiator) and "Outdoor" (patio and garden pieces), the last three by category, then by
  name, as the furniture panel.
- Each card shows the thumbnail, name, short description and **N uses**, from `GET /api/catalog/usage`: the uses
  in this environment over all its homes. While they load the card says "…"; if the api fails, the counts are
  hidden with a short notice and the page still works.
- The card is a link named "<Type name>, N uses", with its description as the link's description.
- On a phone (`useLayoutMode`): one column, safe-area insets, cards and controls at least 44 px tall, and no
  sideways scrolling upright (390×844) or across (844×390).
- After the kinds, a section **Finishes**: every finish of the library (`packages/shared/src/finishes/`,
  `docs/home-model.md` § Finishes) with its name, id, description, the kinds of surface it is for, whether it
  can be tinted, how many metres one repeat covers, and for a textured finish a link to its source and the
  licence (always CC0). The swatch is the finish's colour map, in the one size this device fetches (512 px on
  a phone, 1024 px on a desktop), or its tint for a plain or relief-only finish. The search covers finishes
  too (name, description, id). A finish card is not a link: finishes are chosen in the home file, and have no
  page of their own.

## The piece page

`/catalog/<kind>/<typeId>` (`apps/web/src/piece-page/`, a lazy chunk with its own CSS) shows one type on its
own, and loads that type's piece module alone (`piece-page/load-piece.ts`), not the whole `catalog-pieces`. The preview and the **try-out save nothing**: they send no request but GETs, whatever is changed.
What the page writes is in [its uses](#uses-on-the-piece-page), below the try-out, and only in edit mode.

- **Header**: **← Catalogue**, the name, the kind and family (and the category); the description below, and for
  furniture and fixtures how the piece is mounted ("Hangs on a wall, its bottom 133.0 cm above the floor by
  default.").
- **Layout**: on a desktop the preview on the left (about 60 %), with the type's **Photos & notes** under it (the
  left column stays in view and scrolls on its own), and the panel on the right; on a phone held
  upright the preview on top (40 % of the height) and the panel below as one scrolling page; on a phone held
  across (844×390) side by side again, the preview as high as the screen allows. Controls are at least 44 px.
- **3D inspector** (`Inspector.tsx`): an R3F canvas of `pieces.get(id).parts(values, ctx)` with the
  [preview context](#thumbnails). An opening stands in a short wall stub (`wallStub`: wall beside, over and
  under the hole, down to the floor), gates on the ground, furniture and fixtures by their mounting: on the floor,
  on a worktop block at their elevation (the microwave), on a wall stub behind them with the floor at their
  elevation, or under a ceiling slab seen from below (with a light from below). Orbit and zoom (with damping), framed
  to fit whenever the parameters change (keeping the direction), **Reset view**, and frames drawn on demand
  only. Wall openings get their preview `sill` in `ctx` (`PieceContext.sill`).
- **Dimensions**: the piece module's `dimensions(values, ctx)` as lines with end ticks and labels in cm with
  one decimal (e.g. "92.5 cm"); the **Dimensions** checkbox hides them. The labels are plain DOM over the
  canvas placed on every frame drawn (not drei `Html`, see `RoomLabels`), at most 8 per piece. The same list
  is shown as text under the preview.
- **Section** (openings; **3D / Section** swaps the views): `sectionOf(parts, ctx)` cuts the parts with the
  vertical plane through the opening's centre, perpendicular to the wall, into rectangles in (depth, height)
  tagged by role, plus the wall stub; a piece may give its own `section()`. It is drawn as SVG
  (`SectionView.tsx`) with a legend by role and, in cm, the wall, frame, sash, glass (or panel), window board
  and outside sill depths, a shutter box's height and depth, and the sill and opening heights. The
  outdoors is on the left, the room on the right. Rounded boxes and extruded outlines are cut as the box around
  them and a lathed part as the cylinder around it ([adding-piece-type.md](adding-piece-type.md) § 2).
- **Try it out** (`Playground.tsx`, the playground), a dashed card of its own tagged "Nothing here is saved",
  generated from the type's `params`:
  - a basic colour: a colour picker, a hex field (`#rgb` or `#rrggbb`, lower-cased) and a swatch; any colour;
  - a basic length: a slider in 1 cm steps and a field in cm with one decimal (`92,5` and `92.5` both work),
    with its limits ("80.0–220.0 cm"); a value beyond them says so and is not applied;
  - a basic count: − / value / + within its limits;
  - a basic fraction: a slider from 0 to 100 % in 5 % steps, with the value in %;
  - a basic factor: a slider within its limits in 5 % steps, with the value in % (a zoom of 1.5 is 150 %);
  - a basic choice: a drop-down list of its options;
  - **Reset to defaults**; openings show `openingFitIssues` against the preview hole.
  - The design parameters are listed read-only under "Fixed by the design".
- **`?p=`** holds the playground's overrides (base64url JSON, written a moment after the last change, replacing
  the history entry), so a playground state can be shared. It is used only if it is valid against
  `basicOverridesSchema(type)`; otherwise the defaults are shown.

## Uses on the piece page

Below the playground and the design parameters, the page acts on **this environment's** data (APIs in
[userdata.md](userdata.md) and [photos.md](photos.md)). Agents may use all of it; photos are never deleted here.

- **View mode and edit mode** ([docs/furniture.md](furniture.md#view-mode-and-edit-mode)): the page's header has
  **Edit** / **Done**. Without edit mode there is no **Place**, no per-use editor (`#use=` opens the history
  instead), no **Remove** or **Restore**, no **Undo**, and no note or photo-link control; the history, the notes
  and the photos are read-only. View mode writes nothing.
- **Place** (furniture and fixture types, on the floor, a wall or the ceiling as the type says):
  **Place…** opens a form, home → level → room (only levels with rooms; defaults:
  the `?home=` home, its first level with rooms, that level's first room). It finds a free spot in the room with
  the editor's `createItem` against the home's current placements, `POST`s the placement with the values tried
  out above as `params`, and opens `/?home=<id>&focus=<newId>&panel=furniture` to move and turn it in the viewer.
  The server gives the id and the name.
- **Uses** (`Uses.tsx`): `GET /api/homes/:homeId/uses?typeId=` for every home of `GET /api/homes`, plus each
  home's model, photos, photo requests and (furniture) placements with the trash. "N uses in this environment"
  equals the catalogue card (orphan overrides are not counted). Each home is a collapsible group, then a level
  (in the model's order), rows sorted by room. A row shows the name, where ("Souterrain · Bedroom"), the
  overrides ("frame colour #383e42", "2 sashes", "width 180.0 cm", with swatches) or "Type defaults", photo and
  request counts, and **Show in model** (`/?home=<id>&focus=<useId>`), **Edit** and **History**.
  - **Needs attention** comes first, and those uses are not listed again below: `Use.problems` (orphan overrides,
    "type changed from …", ignored keys, a placement's missing level or room, fit problems). Nothing is deleted:
    the actions are **Show history** (with its Undo) and, for placements, **Remove** (to the trash).
  - Placements of the type in the trash are listed per home under **In the trash** with **Restore**.
  - **`#use=<useId>`** (the viewer's piece links, photos, agents' links) opens that use's editor and scrolls to
    it, on load and on `hashchange`; `?home=` picks the home when several have the id. Opening a row writes the
    anchor (replacing the history entry), and the playground's `?p=` keeps it.
- **Per-use editor** (`UseEditor.tsx`), "Change this use" with its accent edge and "Saved at once, and History
  can undo it": the playground's controls (`BasicControl`), initialised with the use's
  overrides, each marked **Overridden** (with **Reset to type default**, which removes the key) or **Type
  default**. Keys the type ignores are dropped from the form. While a row is open, the preview and dimensions
  show that use: an opening **in its real hole** (width, height, wall depth and sill from the model), furniture at
  its size, with the unsaved values. **Save** sends `PUT …/opening-overrides/:useId` or `PATCH …/placements/:id`
  with the use's `version` and the whole override object:
  - 422: the fit issues are listed inline ("4 sashes need at least 100.0 cm, the opening is 90.0 cm"); openings
    also show them before saving;
  - 409: "Changed elsewhere", with **Reload (keeps your values)**, which shows what is saved now next to the
    unsaved form; saving then replaces it.
  - Furniture can also be renamed and removed (to the trash); restore it from **In the trash**.
- **History** (`History.tsx`): `GET …/uses/:useId/history`, newest first: when (relative, the exact time in the
  tooltip), who ("You" for the owner, "Agent", "System", and "(declared)" or "(default)" when the actor did not
  come from the sign-on), and the `changes` texts. **Undo** when `canUndo`: one click, no confirmation (the undo is
  recorded and can be undone). A 409 says "Changed again later: undo the later change first." Undone entries are
  struck through, "undone by … at …".
- **Photos and notes** (`Photos.tsx`, `Notes.tsx`):
  - type level, in **Photos & notes**: the photos linked to `type:<id>` or to any of its uses; a tap opens the
    photo (with **Open in the gallery**, no delete); the type's notes (environment-wide);
  - use level, in the open row: the photos linked to the use (with **Unlink**), **Link a photo…** (the home's
    photos, newest first, only the use's rooms unless unticked) → `PATCH /api/photos/:id { subjects }`; the open
    photo requests about the use ("Requested by agent: …", **Open in walk mode** → `/?home=<id>&walk=first`, where
    the request cameras are); the use's notes (add, edit, delete).
  - Adding, editing and deleting notes, **Link a photo…** and **Unlink** take edit mode; in view mode the notes
    and photos are read-only, with "Press Edit to add a note." and "Press Edit to link a photo.".
  - There is **no** delete control for photos or requests: deleting stays the owner's, in the gallery.

The viewer picks up edits made here when it is opened again (it remounts) or when its tab becomes visible.

## Thumbnails

Thumbnails are drawn in the browser from the type's own geometry, so they always show the design as it is in
git. `apps/web/src/catalog-page/thumbnails.ts`:

- **In a worker.** A module worker (`thumbnail-worker.ts`) answers the page: the page sends a type's id and
  gets a PNG back (`workerRender.ts`), so the page's thread neither builds a part nor draws, and the catalogue
  page loads without the piece modules (`catalog-pieces`) and without three.js. The worker holds the piece
  modules, `thumbnail-keys.ts` and `thumbnail-cache.ts`: it builds the type's parts, hashes them and answers from the cache; only
  for a thumbnail that is not cached does it import its renderer, the lazy chunk `thumbnail-renderer`
  (three.js, the finishes, an `OffscreenCanvas`), which tells the page it has loaded
  (`chunkLoadedInWorker`). The catalogue page starts the worker as soon as its chunk runs, so the worker
  loads while the page draws its cards. The page renders instead, with the same code on a canvas of its own
  (the lazy chunk `thumbnail-on-page`, which loads the piece modules and brings three.js to the page only
  then), where the browser has no worker or no `OffscreenCanvas`, once the worker has stopped, and for the one
  thumbnail the worker could not draw (a finish texture it could not load, no WebGL). `data-app-thumbnails`
  says which (`docs/published-states.md`).
- **One renderer.** A single offscreen three.js `WebGLRenderer` (256×256, transparent; `renderThumbnail.ts`)
  draws each type's `parts(defaultParams(type), preview)` with a fixed light and a three-quarter camera, **one
  at a time**. There is never a canvas per card: phones allow only a few WebGL contexts per page. Furniture is
  drawn at its default size, an opening in its type's `preview` hole. Each part is drawn with the viewer's own
  geometry of its shape (`shapeGeometry` in `scene/batches.ts`). A part that names a finish is drawn with the finish's
  material; the thumbnail waits up to 10 s for its texture (the 512 px files) and draws the tint if none comes.
- **Lazy.** A card asks for its thumbnail when it comes near the screen (an `IntersectionObserver` per card),
  and shows an empty paper tile until it is ready, or for good where WebGL is missing.
- **Cached.** Each image is kept in the Cache Storage API (cache `my-home-thumbnails`, by the worker or by
  `thumbnail-on-page`, with the same keys) under
  `thumb:<typeId>:<hash>` (stored as a request to `/__thumbnails/<key>`, never fetched), where `hash` is a short
  hash (FNV-1a) of `JSON.stringify(parts)`. A ceiling piece is drawn turned over (`thumbnailParts`), so the camera
  from above sees its room side. A design change gives new parts and so a new key: the old image is
  never shown again, and is deleted when the new one is stored: the store lists the cache once and keeps each
  type's entries in memory, so storing a thumbnail lists nothing. An unchanged design is never drawn twice. Where
  the Cache Storage API is missing (not a secure context), thumbnails are kept in memory while the page is open.
- **Pruned.** Once per page load, the cached thumbnails of types no longer in the catalogue are deleted.

In jsdom tests the renderer module is mocked and the worker is a fake; no test needs WebGL.

## Routing

There is no router library: `apps/web/src/routing/`.

| Export                          | What                                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| `Route`, `parseRoute(pathname)` | the page of a path (see the table above)                                                      |
| `href(route, query?)`           | the path of a route with a query (empty values left out)                                      |
| `keptQuery(search?)`            | `{ home }` from the address: what every link carries                                          |
| `navigate(to, { replace })`     | `history.pushState` (or `replaceState`) and a re-render; a new page starts at the top         |
| `useRestoredScroll()`           | back on a page, scrolls to where it was (`scrollY` kept in its history entry)                 |
| `useRoute()`                    | the current route, following `navigate()` and `popstate` (back and forward)                   |
| `Link`                          | an `<a href>`; a plain left click navigates in place, modified clicks are left to the browser |
| `useDocumentTitle(page?)`       | sets the title                                                                                |

`navigate` keeps the scroll position of the page it leaves in that page's history entry (`history.state`), and
`useRestoredScroll` (the catalogue and piece pages) puts it back on back, forward or a reload. The browser's own
restoration is off (`history.scrollRestoration = 'manual'` in `main.tsx`): it ran before a lazy page had drawn its
content, so a long catalogue came back at the top.

`App.tsx` switches on the route. The catalogue pages are `React.lazy` chunks with their own CSS, so the viewer's
first load does not grow with them (about 3 kB gzip for the router and entry points).

## Serving deep links

nginx (`apps/web/nginx/default.conf.template`) proxies `/api/` first, serves `/assets/` as immutable files, and
answers every other path with `index.html` (`try_files $uri $uri/ /index.html`, `Cache-Control: private, no-cache`).
Every answer a cache may keep is `private`: all of it is behind the sign-in, and a shared cache that kept an
answer would give it to a visitor who is not signed in (`tools/ci/web-cache.test.mjs`).
Assets use absolute `/assets/` URLs (Vite `base: '/'`), so a deep link loads the same app. CI's docker smoke test
curls `/catalog`, `/catalog/` and `/catalog/furniture/furniture.bed` (each must be `index.html`, not cached) and
checks that an unknown `/api/…` path is still the api's 404.

Behind the sign-on, forward auth returns to the address that was asked for after a login. If a deep link lands
on `/` after the login instead, that is a setting of the sign-on (infrastructure), not of the app.

A page's code loads when the page is first opened. When it does not load (the sign-in ended, so the edge sends
the request to the sign-on, or the connection dropped), `overlay/PageFailed.tsx` asks the session again: signed
out, the signed-out notice shows and the page reloads once signed in; otherwise the page says it did not load,
with a Reload button, instead of staying blank.

## Testing on an environment

CI runs `catalog-smoke.sh` on every preview of `develop`: the job `staging-checks (catalog)`
([deployment.md](deployment.md#checks-on-staging)). Read the job; run it by hand only for an environment CI does
not check.

With `S=.claude/skills/my-home-environments/scripts`:

- `$S/catalog-smoke.sh staging`: desktop and phone: deep links, reload, back, every piece page, sections, the playground, uses: editor, history, Place (all writes faked)
- `$S/screenshot.sh staging --path '/catalog' --out /tmp/catalog.png`
- `$S/screenshot.sh staging --viewport 390x844 --touch --path '/catalog' --out /tmp/catalog-phone.png`

Tests: `apps/web/src/routing/routing.test.tsx`, `apps/web/src/catalog-page/Catalog.test.tsx`,
`apps/web/src/catalog-page/thumbnails.test.ts`, `apps/web/src/piece-page/*.test.ts(x)` (playground, section,
page, uses, editor, history, Place, notes and photos; the fake api in `test/fakeApi.ts` has uses, history with
undo, notes and photo subjects), `apps/web/src/catalog/dimensions.test.ts`, `apps/web/src/catalog/shapes.test.ts` (the part shapes, and the
triangles of every type against the budget of 5,000), `App.test.tsx` § pages and `Mobile.test.tsx`. The piece page's
tests mock `Inspector` (no WebGL in jsdom); the section is SVG and is tested as it is.

## Wall windows (`window.casement`, `window.tilt-turn`)

The standard German uPVC window, from the owner's photos (`apps/web/src/catalog/openings/window.ts`).
From the outdoors in:

- an aluminium **outside sill** (Fensterbank außen), 5 cm past the facade;
- the **frame** (Blendrahmen), 6.5 cm wide and 7 cm deep, set back 12 cm from the facade (clamped in thin walls);
- per division a **sash** (Flügel), 6 cm wide and 7.8 cm deep, 1.8 cm proud of the frame into the room, with
  2.4 cm double glazing, a white **handle** (Olive, pointing down: closed) at mid-height on the opening side
  and two **hinges** on the other; several sashes have fixed mullions between them and their handles
  towards the middle;
- the inside **window board** (Fensterbank innen), 3 cm thick, 3 cm past the inner wall face.

Basic parameters a use may set (all off by default, so a window looks the same everywhere until its use
says otherwise): `handleSide` (`right`/`left`, as seen from the room), `glazing` (`clear`, or `frosted`: pale
and nearly opaque, its pattern not drawn), `boardColor`, a **roller shutter**
(`shutter`: `none`, `outside` = a box on the facade, `inside` = a lid over the window in the room with the
slats in the outer reveal; `shutterClosed` 0–100 %; `shutterColor`) and an eyelet **curtain** (`curtain`:
`none`, `both`, `left`, `right`, the side a panel stacks at; `curtainClosed` 0–100 %; `curtainColor`;
`curtainHem`, the lower edge above the floor, 0 = down to the floor; `curtainFabric`, a panel's width laid
flat, 1.40 m by default; `curtainRodReach`, how far the rod runs past the opening, 25 cm by default).

- **Rod:** a round black rod 2.2 cm thick, 15 cm above the opening (but at least 3 cm under the ceiling:
  `headroom`), 14 cm in front of the wall, with an end cap and a bracket at each outer end. Where a lowered box
  over the window leaves it no room (`ceilingStep`), it hangs on the box's face, 11 cm in front of it at half
  its height. Beside another opening the rod ends in the middle of the pier (`pier`), where one bracket holds
  both halves, so two windows side by side read as one rod.
- **Panel:** an eyelet every 18 cm of fabric, 4 cm of cloth past the outer ones, the cloth between two eyelets
  alternately in front of and behind the rod. The fabric keeps its width: open (0 %), a panel stacks at its end
  in 0.3 of its width, in deep folds; closing spreads it towards the other end (or the middle, for `both`), the
  waves growing wider and shallower, until it reaches the end or its fabric lies nearly flat. Its heading
  stands 2.5 cm above the rod, and its waves are 15 % shallower at the hem. Where there is little room behind
  the rod, the stack widens rather than press the cloth into the wall.
- **Cloth:** a front face in `curtainColor` and a lining behind it in the design colour `curtainLining` (white).
  Its UVs are metres of flat fabric along the cloth and up from the hem, so a texture follows the folds without
  stretching. A panel takes at most 600 triangles.
- **Daylight through the cloth:** the front face lets 35 % (`CURTAIN_TRANSMITTANCE`) of the daylight on the window
  through to the room side, where it hangs in front of the opening (a 5 cm soft edge; none where an open panel is
  stacked in front of the wall). Each vertex carries that share (`backlight`); its material compiles with
  `SURFACE_BACKLIGHT`, which adds the share times `surfaceDaylight` to its diffuse light
  ([`finishes/surface.ts`](../apps/web/src/finishes/surface.ts)). `surfaceDaylight` is the sky's light on a
  vertical face outdoors at the scene's time, 0 at night ([`lighting/backlight.ts`](../apps/web/src/lighting/backlight.ts));
  the sun's own beam is not added. Phones draw it the same way: no extra draw call or pass, one more program. A **blind** (`blind`: `none`,
  `pleated`, `roller`; `blindClosed` 0–100 %; `blindColor`) is clamped onto each sash, in front of its room face: a
  pleated blind (Plissee) between a rail at the top of the glass and one that closing moves down to its bottom, in
  2 cm folds of slightly translucent cloth with a cord 9 cm inside each edge; a roller blind from a cassette on the
  sash's top down to a bar, its cloth nearly opaque. The shutter, the curtain and the blind are drawn in
  [`openings/windowCoverings.ts`](../apps/web/src/catalog/openings/windowCoverings.ts). Privacy film is not
  modelled. Per-window values are overrides in
  the seed (`data/homes/home.seed.json`: set on staging with `uses.sh set`, then exported), never in `home.json`. Both types share every parameter, so a git
  change from one to the other keeps a use's overrides.

## Hinged doors (`door.interior`, `door.exterior`)

Door overrides choose a solid leaf or, for exterior doors, a three-pane glazed leaf. The hinge side is
the left or right jamb as seen from the side the door opens into. Exterior doors open inward. For
interior doors, the swing side is left or right in plan when facing from the wall's start to its end.
The open amount sets the displayed angle from fully closed to 90°. The apartment seed uses open poses
to keep the walking routes clear. Openings without a leaf override use the frame-only style.

An exterior door's frame stands in the middle of the wall or at its inside face (`frameAt`); at the inside
face the wall's depth less the frame's is left open outside it, as a niche.

An interior door's solid leaf may carry a board (`leafBoard`: none or a pegboard): a white board of staggered
slots with four hooks and two small shelves, hung by a dark board over the leaf's top. It is centred on the leaf,
at most as wide as the leaf less 1 cm each side, `leafBoardTop` below the leaf's top, on the face the leaf opens
to or the other one (`leafBoardSide`). It turns with the leaf, so an open leaf's board stands past the side of the
hole (the type's `sides` allowance). Defaults 74 × 60 cm, 6 cm below the top.

## Kitchen, corridor and fixture types

From the corridor survey: the souterrain kitchen and corridor. Sizes are defaults (basic parameters with
limits); each placement sets its own. The kitchen soffit is geometry, not a type.

| Type                       | Mounting                     | Defaults                                                                          | Basic besides colours and sizes                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------- | ---------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kitchen.base-cabinet`     | floor                        | run 240 cm (20 to 420), depth 60, worktop at 90 (4 cm thick), plinth 10, units 60 | fronts (drawer over door, doors, 3 drawers); sink (width, drainer grooved or a recessed tray with a waste knob, tap arc or angular), hob (induction, downdraft), built-in oven, integrated dishwasher, each at its distance from the left end; a drawer unit under the hob and a door unit under the sink, each by its width (0: the run's own units); an open stretch at the right end without units (as long as the run: a worktop leaf) and a round steel leg under it; splashback height and colour |
| `kitchen.wall-cabinet`     | wall, bottom at 133 cm       | 68 × 68 × 35 cm, concrete-look front, white carcass                               | doors (1–4), front style (push to open, bar handles, bar handles along the bottom); an open shelf under the doors and a band over them (0: none)                                                                                                                                                                                                                                                                                                                                                        |
| `kitchen.wall-shelf`       | wall, bottom at 152 cm       | 300 × 25 cm, 3 cm dark wood                                                       | finish (lacquer, oak veneer stained to the colour); rail 12 cm below: its length, its centre from the left end, its number of hooks; a back panel standing on the board (0: none)                                                                                                                                                                                                                                                                                                                       |
| `kitchen.tall-cabinet`     | floor                        | 50 × 199 × 48 cm, white carcass                                                   | door (smoked glass, solid, all glass: glass sides, back, shelves and two doors with knobs between a top and a base of the carcass colour); shelves (1–6)                                                                                                                                                                                                                                                                                                                                                |
| `appliance.fridge-freezer` | floor                        | 60 × 185 × 65 cm, steel, freezer door 70 cm                                       | doors (fridge over freezer, side by side: two full-height doors, the freezer behind the narrower left one, bar handles at their joint, a display in the right one)                                                                                                                                                                                                                                                                                                                                      |
| `appliance.microwave`      | floor, on a worktop at 90 cm | 48 × 28 × 38 cm, black                                                            |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `furniture.shoe-cabinet`   | floor                        | 60 × 90 × 35 cm, white, open shelf at 15 cm                                       | doors (1–3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `furniture.storage-shelf`  | floor                        | 99 × 94 × 44 cm, pine frame                                                       | columns (1–4), rows (1–5) of bins                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `fixture.downlight`        | ceiling                      | 8.5 cm round, white trim, 7 cm housing                                            | light colour (2700 K, 3500 K, 5000 K)                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `fixture.ceiling-panel`    | ceiling                      | 30 cm square, white, 5 cm thick, a diffuser that glows                            | shape (square, round); light colour (2700 K, 4000 K, 5000 K); a wider beam than a downlight's                                                                                                                                                                                                                                                                                                                                                                                                           |
| `fixture.smoke-detector`   | ceiling                      | 10 cm round, white, 5 cm thick, a vent ring and a test button                     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `fixture.radiator`         | wall, bottom at 10 cm        | 75 × 60 cm, 14 cm from the wall (4 cm brackets: two panels)                       | valve side                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `fixture.door-canopy`      | wall, bottom at 200 cm       | 140 cm wide, 80 cm from the wall, 25 cm rise; milky panel on a grey frame         | frame and panel colour; width, projection, rise                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `fixture.outdoor-lamp`     | wall, bottom at 210 cm       | 12 × 25 × 10 cm, dark grey, horizontal slots; gives no light                      | slots (3–8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `fixture.outdoor-tap`      | wall, bottom at 86 cm        | 8 cm chrome rosette, round knob, hose outlet down                                 | colour, knob colour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

The kitchen types and the kitchen's appliances are kind `furniture` (category "Kitchen"; the washing machine is
in "Bath room", below); the fixtures are kind `fixtures`
(categories "Lighting", "Heating", "Facade" and "Safety"), placed like furniture, each with its own stable placement id
([userdata.md](userdata.md#ids-and-names-of-new-furniture-and-fixtures)).

**Every room of the souterrain has a light fixture** (`lighting/lamps.test.ts` reads the home and the seed):
nothing else lights a room but daylight. Where photos show recessed lights, the room has downlights (the living
room: `4fb097dc`, `f8876a17`; the bed room: `e9a72127`); the stair hall has a ceiling panel (`e57eea24`). A room whose own light no photo shows has one downlight
at the middle of its ceiling, as a stand-in of unknown type. A placement whose type, count or position is not
established says "(placeholder)" or "(placeholder position)" in its name, to be refined from a photo.

## Bath room types

From the owner's photos of the souterrain bath room (`2505beb2`, `5726165a`, `c3d258bf`). All are kind
`furniture`, category "Bath room"; the sanitary ware is the family `bath`. Sizes are defaults: each placement
sets its own. Everything is parametric (no mesh files); ceramic is the finish `ceramic.white`, chrome is lacquer
in its colour (D81).

| Type                        | Mounting             | Defaults                                                           | Basic besides colours and sizes                                              |
| --------------------------- | -------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `bath.corner-tub`           | floor                | 140 × 140 cm, rim at 58, a quarter-round apron                     | corner (the second wall left or right), a mixer with a hand shower on a wall |
| `bath.shower`               | floor                | 90 × 90 cm, glass to 200 on the front and one side, a rail, level  | corner, step height, entry, the drain's wall, a thermostat, the rail's place |
| `bath.toilet`               | wall, bottom at 8 cm | 36 × 54 cm, seat at 43, the flush plate's middle 58 above the seat |                                                                              |
| `bath.vanity`               | wall, bottom at 30   | 60 × 46 cm, 55 high with its basin (5), two drawers, a tap         | drawers (1 to 3)                                                             |
| `bath.ledge`                | floor                | 200 × 20 cm, 105 high: a tiled wall in front of a wall             | ends in the tile of the top, tile joints, a toilet-roll holder               |
| `bath.corner-panel`         | floor                | 30 × 30 cm, 215 high: a tiled panel across a corner                | corner (the second wall left or right), tile joints                          |
| `appliance.washing-machine` | floor                | 60 × 60 × 85 cm; from 120 cm of height a dryer stacked on it       |                                                                              |
| `bath.trolley`              | floor                | 48 × 30 × 72 cm, wood, four castors, a rail frame round the top    | shelves (2 to 4, slatted)                                                    |
| `bath.mirror-cabinet`       | wall, bottom at 134  | 57 × 72 × 15 cm, white body, mirrored doors                        | doors (1 to 3)                                                               |
| `bath.laundry-hamper`       | floor                | 33 × 32 × 56 cm, tapered off-white basket with a lid and handhold  | colour and size                                                              |
| `bath.fitting`              | wall, bottom at 150  | 8 × 8 × 2 cm, a chrome cover                                       | kind (a round cover or a hook)                                               |

- A **corner piece** stands with its back and one side at walls: `corner` says which side. The tub's front is a
  quarter of an ellipse about that corner; the shower's glass is on the front and on the other side.
- The **shower** is level with the floor (`step` 0) or stands on a tiled step up to 30 cm high. A step fills the
  footprint, in lacquer of the step's tile colour (the room's floor tile), with a metal trim along its two open
  edges; the glass then stands 8 cm in from those edges, and `height` is still the top of the glass above the
  room's floor, so the panes are shorter by the step. The rail ends 5 cm under the top of the glass.
  `entry` is `side` (one pane in front, a door pane with a handle in the side) or `corner`: on each open side a
  fixed pane at the wall, a post and a door of up to 50 cm, the two doors meeting at the free corner with no
  post, a bar handle on each and a brace from each fixed pane's top to its wall.
  `drain` is the wall its channel runs along: the back wall (70 % of the width), or the side wall from the back
  wall to 13 cm before the glass. `mixer: side` hangs a thermostat on the middle of the side wall,
  `mixerHeight` above the shower's floor (at most 10 cm under the top of the glass), with the hand shower and its
  hose under it; the rail at the back then carries no hand shower. `rail` is `middle` (in the middle of the
  back wall, with an arm and a head) or `side`: a plain riser `railFrom` from the side wall (kept 15 cm clear of
  both sides), with a slider and no head.
- The **tub**'s `mixer` hangs on the back or the side wall, 17 cm over the rim and `mixerFrom` from the corner
  (kept 12 cm inside the tub's far end): a body with a spout, the hand shower lying on it, and the hand shower's
  holder 50 cm nearer the corner when there is room for it.
- The **tiled corner** is a triangle in plan, from the corner to a panel across it (`width` along the back,
  `depth` along the side): the boxing of a pipe. Its footprint is that triangle, so the floor in front is free.
- The **ledge**'s `tiles` are `plain` (lacquer in the tile's colour) or `joints`: the front takes
  `tile.light-20x50` and the top and the ends `tile.light-60`, tinted by `color` and `topColor`. The front's
  courses count from the floor and its joints from its left end, so the top course is cut under the top, as
  the real ones are; the ends count from the floor and the back. A part names that texture frame (`uv` on
  the part: an origin and two directions in the piece's own space), and the viewer projects the finish's
  repeat from it instead of from the part's middle. `holder` hangs a toilet-roll holder on the front,
  `holderFrom` from the end it names and `holderHeight` above the floor: a plate, an arm, a drop and a bar
  that turns towards the middle of the ledge, the roll on the bar. The tub's apron is plain (the real one is
  a mosaic).
- The **tiled corner** with `tiles: joints` takes `tile.light-60` on its faces, the courses from the floor and
  the joints from the panel's end at the back wall.
- A **wall fitting** is a small piece on a tiled wall: `kind: round` is a cover over a valve or a pipe, its rose
  as wide and high as the piece; `kind: hook` is a thin rose with a peg out of its middle that turns up at
  the tip.
- The **mirror cabinet**'s doors are `glass.clear`, opaque, in a pale grey: no finish mirrors, and bright metal
  reads dark. The library has no gloss lacquer either: the gloss wall cabinet beside the window is
  `kitchen.wall-cabinet` in white lacquer, with its open shelf and its band.
- The **trolley**'s wood is oak veneer stained to its colour; its shelves are slats on two stringers each, the
  lowest just over the castors and the top one 12 cm under the rail frame.

## Wall pieces

What hangs flat on the walls at eye level, from the owner's photos (`31ca7d51`, `8a0bef5d`, `e653ea97`,
`46d299e6`, `5e391f1d`, `f4f88317`). Both are kind `furniture`, category "Walls", in lacquer only, so the merged
furniture meshes draw them with no draw call of their own.

| Type                    | Mounting            | Defaults                                                 | Basic besides colours and sizes                               |
| ----------------------- | ------------------- | -------------------------------------------------------- | ------------------------------------------------------------- |
| `decor.wall-art`        | wall, bottom at 124 | 52 × 71 cm (a 50 × 70 print), 2 cm thin frame, 2 cm deep | shape (rectangle, round), frame (thin, none), a second colour |
| `electric.wall-fitting` | wall, bottom at 106 | 8 × 8 cm white plate, 1.2 cm from the wall               | fitting (light switch, socket, double socket), plate width    |

- A **picture** is never its image: no texture from a photo, and a print is someone else's work. Its field is
  one colour, or the second colour under the first by `secondShare` (0 to 1). A round picture is a disc of the
  smaller of width and height, in the first colour, in a frame ring when it has one.
- A **switch or socket** has no footprint: it collides with nothing and stands behind furniture, like the real
  one. A double socket is a plate of 15 cm (`width`) with two inserts. On a splashback it stands off the wall by
  the splashback's 1.2 cm, within the 3 cm a wall piece may be from its wall.

## Street side

From the street-side reference images (`1bc79960`, `56b09dad`, `8808ee82`, `a8359a1e`; cited by id only). The
wheelie bin, the brick pillar at the end of the trellis fence and the kerb along the front garden are outdoor
types (below). The **satellite dish** hangs on the facade: an outdoor piece stands on the ground, so it is kind
`furniture` (family `appliance`, category "Facade"), mounted on a wall of the ground floor outside its rooms.
It shows and hides with that level, like the rest of the facade it hangs on.

| Type                       | Mounting               | Defaults                                                       | Basic besides colours and sizes |
| -------------------------- | ---------------------- | -------------------------------------------------------------- | ------------------------------- |
| `appliance.satellite-dish` | wall, bottom at 240 cm | 80 cm across, as deep; a bracket, the receiver on an arm; open |                                 |

## Hall, living and work room types

From the photo drift audit: objects in the owner's photos that no type drew (`8631d272`, `95302bfd`,
`0b683b6f`, `458ffbe5` for the stair hall; `bcc9f58e` for the living room). Kind `furniture`; sizes are
defaults, each placement sets its own.

| Type                     | Mounting | Defaults                                                                                                        | Basic besides colours and sizes |
| ------------------------ | -------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `furniture.shoe-rack`    | floor    | 90 × 40 × 30 cm, white end frames, bars 1.4 cm a tier                                                           | tiers (1–4)                     |
| `furniture.rug`          | floor    | 80 × 50 cm, 1.2 cm thick, a 4 cm border (2 to 20 cm, at most a fifth of the shorter side); takes no floor space |                                 |
| `furniture.dining-table` | floor    | 160 × 90 cm, 75 high, wood top on four square metal legs                                                        | legs (corner legs, two frames)  |

- A **rug or mat** is footprint `none`: it collides with nothing and the walking figure walks over it, like a
  stepping stone. A doormat and a living-room rug are the same type in another size.
- The **wardrobe**'s depth is a basic parameter (35 to 65 cm, 60 by default) and its height starts at 120 cm: the
  stair hall's cabinet is shallower and lower than a bedroom wardrobe, and hangs on the wall.

## Bed room set

From the owner's photos of the Bed room (`56a78f4d`, `882384cd`, `c5c644d8`, `307bf122`, `8d2b716f`). Kind
`furniture`; sizes are defaults, each placement sets its own.

| Type                         | Mounting | Defaults                                                                            | Basic besides colours and sizes                                                 |
| ---------------------------- | -------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `furniture.wardrobe`         | floor    | 120 × 200 × 60 cm, two doors with bar handles, on a plinth set back                 | doors (1–8), a mirror door (which one from the left, its width), handles or not |
| `furniture.bed`              | floor    | 160 × 200 cm, 50 high, a headboard panel                                            | headboard (panel, none), the sheet and cover colour, the pillow colour          |
| `furniture.chest-of-drawers` | floor    | 78 × 41 × 95 cm, white, three drawers with frosted glass in a frame, a pull on each | drawers (1–6), fronts (frosted glass in a frame, solid)                         |
| `furniture.armchair`         | floor    | 82 × 96 × 101 cm wing chair, seat at 44 cm, dark grey, on short legs                | style (wing chair, footstool)                                                   |
| `furniture.floor-lamp`       | floor    | 28 cm round foot, 175 cm high, black, a dome uplighter                              | head (dome uplighter, ring)                                                     |
| `furniture.desk-lamp`        | floor    | 12 cm round foot, 50 cm high, white, a gooseneck arm reaching 19 cm, at 95 cm       | reach (the arm, foot to head)                                                   |

- The **wardrobe**'s doors share its width; a **mirror door** (`mirrorDoor`: the first, second, … from the left
  seen from the front, 0 for none) has a width of its own (`mirrorWidth`) and the others share the rest: a wall of
  50 cm doors with one mirror door of 25 cm. A mirror is `glass.clear`, opaque and pale, as on the bath room's
  cabinet. `handles: none` is a push-to-open front.
- The **footstool** is the armchair's type in its `stool` style with its own size (60 × 40 × 44 cm): a placement
  of its own, moved on its own.
- The **floor lamp** is drawn switched off and casts no light, as in the photos it was made from.
- The **desk lamp** (photos `6f475fad`, `ee036151`, `c8e8a1ec`, `307bf122`) stands on a chest or a desk by its
  `elevation` (95 cm, the chest of drawers' top): its gooseneck rises from the foot and bends forward by its `reach`
  to a small head, past the foot by the type's allowance. It is drawn switched off, like the floor lamp.
- A **bookcase with glazed doors** is `furniture.display-cabinet` in its `glazed-doors` layout with frames in the
  cabinet colour (80 × 30 × 202 cm in the Bed room).

## Living room set

Modelled from the owner's photos of the living room (`1e6b09e1`, `c8ca1908`, `6ba55550`, `66f083f7`, `4a2f0645`,
`29fa6dc9`) and the owner's reference pictures of the tables. Kind `furniture`, category "Living room".

| Type                          | Mounting      | Defaults                                                                                           | Basic besides colours and sizes                                                                                                                                                                                                                                                       |
| ----------------------------- | ------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `furniture.corner-sofa`       | floor         | 272 cm long, 175 cm with the chaise, 89 cm chaise, 90 high, seat 106 deep, padded arm, chrome feet | chaise side, bed pulled out (0–100 %)                                                                                                                                                                                                                                                 |
| `furniture.tv-lowboard`       | floor         | 178 × 36 × 33 cm, oak, an open bay of 58 cm with a shelf, one flap with a long dark handle         | open bay side                                                                                                                                                                                                                                                                         |
| `furniture.display-cabinet`   | floor or wall | 115 × 36 × 200 cm, two lit glazed bays above solid doors                                           | glazed upper, glazed lower, glazed-left, glazed-right (its mirror, the handle at the top), glazed-open or glazed-doors (two doors, glass over a panel in each, with a knob) layout, the glazed doors' frames (dark or the cabinet colour), shelf lights (on or none) and their colour |
| `furniture.screen`            | floor         | 61 cm wide (27 inch), 16:9, 50 cm high with its stand, standing at 75 cm                           | support: a central stand, two feet or a wall bracket                                                                                                                                                                                                                                  |
| `furniture.coffee-table-pair` | floor         | a long table 90 × 40 × 38 cm with a shelf, a square table 50 × 50 × 44 cm; glass tops, dark frames | the square table's place (across, forwards) and turn                                                                                                                                                                                                                                  |
| `electric.speaker`            | floor         | 21 × 30 × 35 cm, black, a subwoofer box with a driver and a port, standing at 75 cm                | style: subwoofer, or satellite (a slim column on a foot plate)                                                                                                                                                                                                                        |

- The **corner sofa**'s footprint is three pieces (the seat with its back and arm, the chaise, the pulled-out
  bed), not its bounding box: a table stands in the corner between the chaise and the bed. The bed reaches at
  most to the chaise's end and stands on two legs of its own.
- The **nesting coffee tables** are one piece of furniture with a **loose piece**: the square table moves and
  turns on its own ([furniture.md](furniture.md#a-loose-piece)), its place stored in the use's parameters
  relative to the long table. The two tables may stand over each other: the square one is taller and its frame
  straddles the long one.
- A **speaker**'s satellite may stand inside a television's footprint: in front of its panel, by its edge
  (`sharesSpaceWith`).

## House plants

From the owner's photos of the Bed room, the Bath room, the Kitchen and the Living room (`882384cd`, `fec8c08f`,
`572a0e4e`, `f4f88317`, `e653ea97`). Kind `furniture`, category "Plants" (the outdoor `garden.planter` is the
patio's).

| Type                    | Mounting | Defaults                                                    | Basic besides colours and sizes                                                     |
| ----------------------- | -------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `furniture.house-plant` | floor    | a pale pot 17 cm across and 15 high, a bushy plant, 45 high | plant (bushy, upright leaves, a small tree on a stem, a cactus), leaf spread, stand |

- Its **footprint is the pot** (a low stand takes the pot's diameter): pots stand side by side on a ledge while
  their leaves meet. `height` is the whole piece, from what it stands on to the top of the leaves, so the ceiling
  and overlap rules see the leaves; the stand and the pot take their heights from it when it is too low for them.
- It stands on the floor, or by its `elevation` on a shelf, a ledge, a worktop or a window board
  ([furniture.md](furniture.md#the-geometry-check)).
- Every part is lathed or a cylinder in one finish: a plant is one mesh of about 800 triangles, so several stand
  in one view.

## Work room set

Modelled from the owner's photos of the work room (`7a062c8e`, `0c05d024`, `dad26277`, `878e335b`, `39b60bac`,
`f2e66653`) with the perspective sheets as aids. Kind `furniture`, category "Work room".

| Type                         | Mounting | Defaults                                                                                                 | Basic besides colours and sizes                                                                                   |
| ---------------------------- | -------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `furniture.hutch`            | floor    | 108 × 41 × 180 cm, white with an oak worktop at 90 cm and an oak back, an upper cabinet 23 deep, 38 high | worktop height, upper depth and height, strip colour                                                              |
| `furniture.cube-tower-doors` | floor    | 77 × 39 × 147 cm, 2 × 4 cubes: two rows of glass doors, a row of two drawers per cube, a row of doors    | columns, rows, rows of glass doors, drawers and doors                                                             |
| `furniture.cube-tower-open`  | floor    | 77 × 39 × 147 cm, 2 × 4 open cubes                                                                       | columns, rows                                                                                                     |
| `furniture.printer-cabinet`  | floor    | 90 × 42 × 63 cm on brass feet, two arched-panel doors with round knobs, open compartments with a shelf   | open side, LED strip (back, under, none), its colour                                                              |
| `furniture.desk`             | floor    | 140 × 70 cm worktop at 75 cm, panel sides, a drawer pedestal on the right                                | worktop height, sit/stand T-base, privacy panel width, pedestal (right, left, none), use (work, reading, console) |
| `furniture.pc-tower`         | floor    | 22 × 45 × 47 cm, black, three fans behind the front, standing at 75 cm                                   | glass side (left, right, none)                                                                                    |
| `furniture.printer-3d`       | floor    | 42 × 42 × 65 cm, a dark box with a glass door under a tinted hood, standing at 63 cm                     | spools (right, left, none)                                                                                        |
| `furniture.monitor-riser`    | floor    | 70 × 24 × 9 cm, a dark board on two thin black frames, standing at 75 cm                                 | board colour and sizes                                                                                            |
| `furniture.storage-tray`     | floor    | 30 × 30 × 6 cm, an open white box with 8 mm walls and bottom                                             | colour and sizes                                                                                                  |
| `electric.emeet-pixy`        | floor    | 5.6 × 5.5 × 9.2 cm, the EMEET PIXY webcam drawn from its model, standing at 75 cm                        | `homePan`, `homeTilt`, `homeZoom`: its home position ([cameras.md](cameras.md)); its size is the model's          |

- The **display cabinet**'s `glazed-open` layout is the Work room's tall cabinet (`925491bb`, `7e112a2d`): on
  the left two thirds a pair of glass doors over one wide drawer over two doors, on the right third an open
  column of three compartments and a low one over three drawers, all on a plinth. Its levels are fractions of the
  height (at 2 m: plinth 0.07, drawers to 0.61, the wide drawer 0.62 to 0.79, shelves at 1.20 and 1.60).
- The **screen** is one type for a monitor and a television: the panel is 16:9 of the width and sits at the top
  of the height, and the support fills the rest, a central stand, two feet, or a bracket to the wall behind (the
  panel then fills the height). It stands on another piece by its `elevation`, as the microwave does, and so do
  the **PC tower** and the **3D printer** (`bad29b49`, `f98a456f`, `f48afd42`). The printer's spools reach 7 cm
  past its width, outside its footprint.
- The **monitor riser** is a board on two frames with room under it (`f98a456f`, `bad29b49`, `f48afd42`): it
  stands on a desk by its `elevation`, and the screen stands on it by its own (the desk's top plus the riser's
  height).
- The **desk**'s privacy panel is a white frame around a grey face, 32 cm high, at the right end of the back edge
  seen from the front. The Work room's reaches from the middle of the desk to its east end, behind the monitor
  and the PC tower (`f98a456f`, `bad29b49`).
- The **two cube towers** are two catalogue items, each placed, moved, saved and exported on its own; they share
  the frame and its inserts in code (`cubeTower` in `apps/web/src/catalog/furniture/work-room.ts`). Inserts fill
  the rows from the top: glass doors (with a glass shelf), then drawers, then doors; the rest are open.
- Pieces stand **in a cube** of either tower and in the **storage tray**: their cells carry them, and a piece that
  fits in one does not overlap its tower or tray ([furniture.md](furniture.md#the-geometry-check)). The tray is the
  one under the two cameras in the right top glass-door cube of the Work room's tower with inserts (`20e36a22`,
  `deee27c9`, `4aa0a71e`): about 30 cm wide (0.83 to 0.9 of the cube) and 6 cm high (±2 cm), on the cube's floor
  under its glass shelf.
- The **desk**'s pedestal stands at the right or the left end (seen from the front), or nowhere. Between panel
  sides it is built in, three drawers under the top, where the desk leaves 75 cm of knee room. Under a sit/stand
  top it is a container of its own: 40 cm wide, 60 high, two drawers, on the floor inside the leg, from a desk
  width of 1 m.
- A **chair** (`furniture.chair`, category "Dining") has a `style`, all in the same 45 × 50 × 90 cm with the seat
  at 46: `dining`, a wooden slat-back chair; `shell`, an upholstered seat in a fabric shell that bends round its
  back, with a seam down the middle, on four thin splayed metal legs; `round`, a round seat with a lighter
  cushion and a round back on four bent tube legs with small feet.
- A **dining table on frames** (`legs: frames`) stands on two closed loops of flat steel instead of four corner
  legs and an apron: 20 cm in from each end, 10 cm in from each long edge, under a 4 cm top.
- The **hutch**: glass-front bays with a drawer beneath each at both ends, an open bay with a shelf over two
  drawers in the middle; above the worktop, open shelves either side of a door. Its LED strip runs under the
  upper cabinet's front edge and lights the back and the worktop.
- The hutch's and the low cabinet's strips are **RGB lights** ([furniture.md](furniture.md#the-colour-of-an-rgb-light)):
  the strip glows in the placement's colour and casts a light of that colour.

## Agent Headquarters set

Designed for the Agent Headquarters on the ground floor ([agent-hq.md](agent-hq.md)), not modelled from photos.
Kind `furniture`, each in the category of its room. Every type here has agent spots
([agent-hq.md](agent-hq.md#agent-spots)).

| Type                          | Category     | Defaults                                                                                   | Basic besides colours and sizes |
| ----------------------------- | ------------ | ------------------------------------------------------------------------------------------ | ------------------------------- |
| `furniture.laptop`            | Office       | 34 × 24 cm, open, 24 cm high with its screen leaning back, standing at 75 cm               | screen colour                   |
| `furniture.conference-table`  | Meeting room | 240 × 110 cm top at 75 cm on two panel legs and a beam, seats all round                    | leg colour                      |
| `furniture.workbench`         | Workshop     | 160 × 70 cm wooden top at 90 cm on a steel frame with a shelf, a 70 cm pegboard with tools | worktop height, pegboard        |
| `furniture.tool-cabinet`      | Workshop     | 70 × 46 × 90 cm, red steel, six drawers with bar handles, on castors                       | drawers                         |
| `furniture.coat-rack`         | Reception    | a 45 cm round foot, a pole 175 cm high, two pairs of crossed pegs                          | —                               |
| `furniture.reception-counter` | Reception    | 180 × 70 cm, a front panel with a ledge at 110 cm, a worktop at 75 cm behind it            | ledge colour                    |
| `furniture.bookshelf`         | Library      | 90 × 32 × 200 cm, open, five shelves with books in three groups each                       | shelves                         |

- The **workbench**'s pegboard stands on the back edge of its top, 70 cm high, above the declared height: its
  `allowance.above`. A 3D printer or another piece stands on the top by its `elevation`.
- The **reception counter** has a visitor's spot in front of the ledge and a seat behind the worktop.
- The **desk**'s `use` (work, reading, console) changes only its spot: an agent codes at a work desk, reads at a
  reading desk and monitors at an operator console.

## Infrastructure set

Designed for Services and Infrastructure in the attic ([agent-hq.md](agent-hq.md#equipment)), not modelled from
photos. Kind `furniture`, category "Infrastructure". The lit parts that will show live state are its **status
elements** ([agent-hq.md](agent-hq.md#status-ids)); their layout functions (`rackLayout`, `screenWallLayout`, …)
are in `packages/shared/src/catalog/definitions/infrastructure-layout.ts`, so a drawn light and its status point
come from one place.

| Type                         | Mounting      | Defaults                                                                                   | Status elements                       |
| ---------------------------- | ------------- | ------------------------------------------------------------------------------------------ | ------------------------------------- |
| `furniture.server-rack`      | floor         | 60 × 100 × 200 cm (42 units), glass front door, twelve 2-unit servers from the second unit | `unit-<bottom unit>` per server       |
| `furniture.network-cabinet`  | floor         | 60 × 60 × 120 cm, two patch panels, two switches of 24 ports, a router, from the top down  | `switch-<n>`, `router-<n>`            |
| `furniture.router-shelf`     | floor         | 100 × 40 × 90 cm, three steel boards, four routers with two antennas                       | `router-<n>`                          |
| `furniture.screen-wall`      | wall at 90 cm | 240 × 110 cm, 2 × 3 lit screens on one frame                                               | `screen-<row>-<column>`, row 1 on top |
| `furniture.storage-array`    | floor         | 60 × 80 × 160 cm, four 2-unit enclosures of twelve drive bays                              | `enclosure-<n>` from the bottom       |
| `furniture.backup-shelf`     | floor         | 120 × 40 × 120 cm, three boards of six boxes                                               | `box-<board>-<n>` from the bottom     |
| `furniture.automation-board` | wall at 90 cm | 160 × 90 cm, eight lit nodes in two rows, joined in turn by connectors                     | `node-<n>` in workflow order          |
| `furniture.cable-tray`       | wall at 2.2 m | 3 m long, 30 cm wide, a ladder of two rails and rungs                                      | —                                     |
| `furniture.ups`              | floor         | 60 × 80 × 140 cm, a lit display over four battery modules                                  | `module-<n>` from the bottom          |

- Every type but the screen wall and the cable tray has a standing agent spot in front of it (`operate`); the
  automation board's is 0.5 m off the wall. The consoles are desks with `use: console`, screens and chairs.
- The **screen** (`furniture.screen`) has one status element, `screen`, the middle of its panel.
- Status lights are small glowing parts of one colour per piece, so a rack of any size draws in four meshes.

## Pets

From the owner's photos of the cat tree, the litter boxes, the feeding place and the scratching mat (`bad29b49`,
`f98a456f`, `7e112a2d`, `925491bb`, `685c4d87`, `5423ff89`, `90d68fcd`, `31ca7d51`, `8a0bef5d`, `29c96017`).
Kind `furniture`, category "Pets". Their mats are rugs (`furniture.rug`).

| Type                       | Mounting              | Defaults                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Basic besides colours and sizes                                                                                                         |
| -------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `furniture.cat-tree`       | floor                 | 76 × 62 × 82 cm, the compact layout: a plywood base with a sisal mat, a sisal post, a 52 cm top bed, a 40 cm cave beside it. The tower layout (the living room's tree, from `6c12d96e`, `609d22da`, `4ac8bd04`, `a58032de`): a plush base, 9.5 cm sisal posts, a lower platform at 0.27 of the height, a cube cave of up to 35 cm at 0.36, ending at the tall post, a 38 cm basket on the tall post at 0.52 and a 50 × 35 cm bolster bed on top; fixed lengths, scaled to the size | layout (compact, tower), top bed diameter (compact), cave (round, cube, none), basket (right, left, none; tower: left mirrors the tree) |
| `furniture.litter-box`     | floor                 | 55 × 42 × 40 cm, a dark tray 15 cm high under a pale rim                                                                                                                                                                                                                                                                                                                                                                                                                           | style (open, covered)                                                                                                                   |
| `furniture.cat-bowls`      | floor                 | two white bowls of 13 cm across, 5.5 cm high, in a row 29 cm wide                                                                                                                                                                                                                                                                                                                                                                                                                  | bowls (1–3)                                                                                                                             |
| `furniture.cat-fountain`   | floor                 | 20 × 20 × 15 cm, a steel-grey tank under a brushed lid, the pump on the lid                                                                                                                                                                                                                                                                                                                                                                                                        |                                                                                                                                         |
| `furniture.radiator-bed`   | wall, bottom at 40 cm | 45 cm wide, 44 cm from the wall, 30 cm high: a 30 cm cradle of slats, hooks back to the wall                                                                                                                                                                                                                                                                                                                                                                                       | style (cradle, tube)                                                                                                                    |
| `furniture.scratching-mat` | wall, bottom at 20 cm | 25 × 55 cm sisal with a bound edge, 1.2 cm thick                                                                                                                                                                                                                                                                                                                                                                                                                                   |                                                                                                                                         |

- The **cat tree**'s post stands at the back left corner seen from the front, under the centre of the top bed: a
  plywood disc with a fabric rim around a plush cushion. The cave hangs from the post on a bracket at about half
  the height, its round entrance to the front and a cushion on its lid; it is left out when it does not fit
  beside the post, or with `cave: none`. The sisal mat lies on the base plate in front of the post.
- An **open litter box**'s rim is lower at the front, where the cat steps in, over a layer of litter; a
  **covered** one has a rounded hood with a round entrance at the front and a filter on top.
- The **food bowls** share the width; one bowl stands in the middle and draws no width line.
- The **radiator bed** hangs on the wall over a radiator, which it may overlap: its cradle is at the front of its
  depth, and two hooks run along its top back to the wall. A **tube** is a cylinder of slats open along its top
  third between two dark round ends, at the front of the depth; its diameter is the height, or the depth less
  18 cm for the radiator behind it if that is smaller, and its hooks rise from its back up to the height.
- The **scratching mat** takes no floor space, like a rug: a piece may stand in front of it.

## A texture from the image store

A type with `texture` in its definition (the text says which surface it covers) lets a placement, or a window's
override, show a generated texture instead of its finish there ([home-model.md](home-model.md#a-texture-from-the-image-store)):

| Type                    | The texture covers          |
| ----------------------- | --------------------------- |
| `window.casement`       | the front of the curtains   |
| `window.tilt-turn`      | the front of the curtains   |
| `furniture.sofa`        | the upholstery              |
| `furniture.rug`         | the field inside the border |
| `furniture.corner-sofa` | the upholstery              |

- The placement's parameters take `textureImageId` (`ai-<uuid>`) and `textureMetres` (the metres one tile
  covers), together or not at all: `PATCH /api/homes/:homeId/placements/:id` with both in `params`, or for a
  window `PUT /api/homes/:homeId/opening-overrides/:useId` in its whole `params`, then the seed's export. A type
  without `texture` refuses them.
- **A window's curtains** take the texture on the front of each panel, with the fold model's UVs in metres of flat
  cloth, so the weave runs straight down and does not stretch over the folds; the lining and the rod keep their
  colours. Opening or closing a curtain, by the slider, the key or a slide, keeps it. The app has no field for them; editing the piece's other parameters keeps
  them.
- Without the texture (not in this environment, in the trash, still loading) the piece draws its colour and
  finish as before. The catalogue's thumbnail and the playground show the type without one.

## A picture's artwork

A picture (`decor.wall-art`) may show the real picture's image: its `artwork` parameter names one of the
artworks committed with the app (`ARTWORKS` in `packages/shared/src/finishes/artworks.ts`, the files in
`apps/web/src/finishes/artworks/`). `none`, the default, draws its colours.

- **Drawn once** over the area inside the frame, edge to edge, upright, clamped and never tiled; a round picture
  shows the middle of the image, which covers the circle's square. The image is stretched to that area, so it is
  made in its shape: `width` and `height` of the artwork are the piece's less twice its frame.
- **Committed, not loaded from the image store:** the picture is part of the 3D environment. Each artwork was a
  generated `artwork` image the owner chose, named by its `ai-` id in `ARTWORKS` and in
  [`ARTWORKS.md`](../apps/web/src/finishes/artworks/ARTWORKS.md): two WebP files, 512 and 1024 px on the longer
  side, without metadata, loaded as a phone and a desktop load a finish's colour map.
- **The colours stay the fallback:** while the file loads, and in the MCP App's view, which inlines no artwork.

## A type drawn from a model

A type with `model` in its definition names a GLB model of the assets ([models.md](models.md), the piece models
of `@my-home/shared`: `PIECE_MODEL_IDS`). The first is `electric.emeet-pixy`.

- **Its size is the model's:** `width`, `height` and `depth` are fixed lengths, equal to the model's size
  (`PIECE_MODEL_SIZES`), so the footprint, the placement check, the walk blockers and the furniture editor's
  outline are the model's bounds. The catalogue refuses an unknown model, a model on a piece that is not placed,
  and a free size; a test holds the manifest's size to the shared one.
- **Its piece module draws the bounds as a box** in the type's `color`. That box is what the viewer draws while
  the model loads and when it failed, what the catalogue's thumbnail shows, and what the MCP App's viewer and the
  path-traced render show: they load no models.
- **The model layer draws the model** at each placement, in Orbit and in Walk, and on the piece page
  (`/catalog/furniture/electric.emeet-pixy`) at the preview's place. Once a frame was drawn with it, the box is
  hidden but stays where it was: a click on the piece still selects it, the furniture editor drags and turns it,
  and the model follows. A hidden box is kept out of the merged furniture meshes. While the piece is selected or
  collides, its box is drawn again around the model, with the glow or the red tint of that state.
- **Facing:** a model faces `-z` and a placed piece's front is `+z`, so the layer turns the model half a turn in
  its placement: the PIXY's lenses look where the piece's front does.
- **A camera:** a type with `camera` (the PIXY) is a PTZ camera: its limits, its field of view, the pivots of its
  model's `pan`, `tilt` and `lens` nodes, and a home position as its parameters `homePan`, `homeTilt` and
  `homeZoom`. The model layer turns its head to the camera's runtime state ([cameras.md](cameras.md)).

## Patio and garden types (outdoor)

Identified in the owner's photos of the souterrain patio and garden. Kind `outdoor`, family `garden`: they stand on
the ground outside ([furniture.md](furniture.md#outdoor-pieces)). Their piece pages say so and offer no **Place**
(agents place them).

| Type                    | Category     | Defaults                                                                                 | Basic besides colours and sizes |
| ----------------------- | ------------ | ---------------------------------------------------------------------------------------- | ------------------------------- |
| `garden.pergola`        | Patio        | lean-to, 320 × 260 cm, 245 cm at the facade, 215 at the posts; open                      | posts (2–4)                     |
| `garden.table`          | Patio        | 140 × 80 × 74 cm, dark metal frame, glass top                                            |                                 |
| `garden.chair`          | Patio        | 58 × 62 × 105 cm, seat at 45 cm, mesh seat and back                                      |                                 |
| `garden.bench`          | Patio        | 120 × 55 × 85 cm, seat at 45 cm, weathered slats, leaning back                           |                                 |
| `garden.planter`        | Plants       | 38 cm across, pot 50 cm, plant 40 cm (zinc pot, lavender)                                | shape (round, square)           |
| `garden.shrub`          | Plants       | 90 cm across, 110 cm high                                                                | flowers (none, roses)           |
| `garden.grass`          | Plants       | 60 cm across, 120 cm high                                                                |                                 |
| `garden.hedge`          | Plants       | 200 × 60 × 150 cm, a clipped run of rounded blocks; 50 cm to 12 m                        |                                 |
| `garden.tree`           | Plants       | crown 350 cm across, 500 cm high, 180 cm of clear trunk; open                            |                                 |
| `garden.rock-pile`      | Stone & wood | 160 × 80 × 60 cm of dry-laid natural stones                                              |                                 |
| `garden.stepping-stone` | Stone & wood | 45 cm round, 3 cm thick; open                                                            |                                 |
| `garden.log`            | Stone & wood | 80 cm long, 35 cm across, lying                                                          |                                 |
| `garden.bird-house`     | Garden       | 150 cm high on a three-legged stand 60 cm wide, two-tier roof                            |                                 |
| `garden.bin`            | Garden       | 58 × 73 × 107 cm, a 240 l wheelie bin, wheels and handle at the back                     |                                 |
| `garden.bin-enclosure`  | Garden       | 220 × 80 × 115 cm, stained boards, a post at every bay                                   | bays (1–4)                      |
| `garden.dustbin`        | Garden       | 36 cm across, 62 high, galvanised, a lid and two handles                                 |                                 |
| `garden.pillar`         | Stone & wood | 49 cm square, 120 cm high, clinker bricks under a concrete cap                           |                                 |
| `garden.kerb`           | Stone & wood | 100 cm long, 15 thick, 25 high; up to 15 m; open (you step over it)                      |                                 |
| `garden.composter`      | Garden       | 80 × 80 × 100 cm, black plastic narrowing to the lid, a green hatch                      |                                 |
| `garden.deck-box`       | Garden       | 120 × 50 × 60 cm, grey plastic, panelled front, a lid                                    |                                 |
| `garden.raised-bed`     | Plants       | 80 × 50 × 80 cm, a 25 cm bed of boards on four legs, a shelf, plants 20 cm               |                                 |
| `garden.fire-bowl`      | Garden       | 65 cm across, 35 high, a rusty steel bowl on short legs                                  | legs (3–4)                      |
| `garden.parasol`        | Garden       | 350 × 300 × 250 cm, a mast on a 100 cm cross base with four slabs, an arm, a grey canopy | canopy (closed, open)           |
| `garden.paling-edging`  | Garden       | 100 cm long, 28 high, chestnut palings on two wires; up to 2.5 m; open                   |                                 |
| `garden.feeder-post`    | Garden       | 200 cm high, a 90 cm crossbar, in a 50 cm rubber tub, two feeders                        | feeders (0–2)                   |

- The **bin enclosure** and the **dustbin** are from the driveway photos (`ff771272`, `d630b29e`), their sizes
  scaled on the 240 l wheelie bin: estimates that each placement refines. Both are drawn plainly, for the whole
  house's triangle budget: the enclosure is boards with 2.5 cm gaps across its front behind a post at every bay,
  solid sides, back and lid; the dustbin a cylinder with a lid and two handles, which are its widest part, so its
  diameter is measured across them. The doors and lids do not open.
- The **composter**, the **deck box** and the **raised bed** are from the garden and patio photos (`18c36948`,
  `26bc18ad`, `cd9e7326`; `d4eb17a1`, `33332418`): estimates that each placement refines. All three are boxes
  only (48, 60 and 132 triangles at their defaults), so placing several costs the house little: the composter's
  ribs, the deck box's wood grain and the raised bed's single boards are not drawn, and its plants are one block.
  Their lids and the composter's hatch do not open.
- The **fire bowl**, the **parasol**, the **paling edging** and the **feeder post** are from the garden photos
  (`18c36948`, `26bc18ad`, `cd9e7326`, `91915e85`, `b5322b32`, `467038c6`, `d35352ff`): estimates that each
  placement refines. The parasol's size is its open canopy's, the width from the base's edge to the canopy's;
  only its base stands in plan, so you walk under the canopy. The canopy is at most the width less 54 cm across,
  so its edge stays clear of the mast. Closed, the canopy hangs from the arm's end as a
  slim cone. The palings are drawn straight and a curved bed takes several pieces; the kerb is one concrete
  strip and the pillar a brick column, so neither draws them. The feeders are plain boxes on a cord.
