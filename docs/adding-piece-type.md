# Adding a piece type

Every window, door, roof window, gate, furniture and fixture type is a **piece type** in two parts:

1. a **shared definition** in [`packages/shared/src/catalog/definitions/`](../packages/shared/src/catalog/definitions/):
   its id, kind, family, name, placement (and, placed in a room, its mounting) and **parameters** (colours and sizes, `basic` or
   `design`, with limits). Both the api and the web app read it from `@my-home/shared` `catalog`. Its **texts**
   (the description, the parameters' and options' labels, the reasons of an allowance and of a shared space) are
   in the family's `<family>.about.ts` beside it, read from `@my-home/shared/catalog-listing` only where they are
   shown ([§ The texts](#the-texts)).
2. a **piece module** in [`apps/web/src/catalog/<family>/<variant>/index.ts`](../apps/web/src/catalog/):
   how the type is drawn, as plain data (boxes, cylinders, rounded boxes, extruded outlines and lathed
   profiles), from its parameter values.

The registry ([`catalog/registry.ts`](../apps/web/src/catalog/registry.ts)) checks every module against the
shared catalogue: exactly one module per type, the folder `window/casement` for the id `window.casement`.
[`catalog-pieces/builders.ts`](../apps/web/src/catalog-pieces/builders.ts) finds the modules with
`import.meta.glob`, so every piece module is in the lazy chunk `catalog-pieces` and none in the main chunk;
the piece page loads its type's module alone (`piece-page/load-piece.ts`) (`docs/design/hud.md` §9.4). The
definitions are in a lazy chunk of their own: the shared `catalog` is a registry that `catalog/all-types.ts`
provides, in the web app through `catalog-pieces/catalog-types.ts`, so a page reads `catalog` after
`loadTypes()` or `loadPieces()` (`catalog/load.ts`, [loading.md](loading.md)). The api, the scripts and the
tests have every type from the start: `@my-home/shared` outside a browser is `src/with-all-types.ts`. Import a
piece module from nowhere else, and put what the house itself needs of
a type beside `catalog/fence.ts` and `catalog/gate.ts`. There is no other list to update: the viewer,
the editor and the furniture catalogue panel pick the new type up. Openings refer to their type by
`typeId` in the home model ([home-model.md](home-model.md)); furniture and fixtures are placements, versioned in
the home's seed (`data/homes/home.seed.json`, [userdata.md](userdata.md)).

| Kind        | Families                                                                                                                                | Placed                               |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `openings`  | `window`, `door`, `gate` (`definitions/windows.ts`, `doors.ts`, `gates.ts`)                                                             | in the home model: wall, roof, fence |
| `furniture` | `furniture`, `kitchen`, `appliance`, `bath`, `decor`, `electric` (`furniture.ts`, `kitchen.ts`, `appliances.ts`, `bath.ts`, `walls.ts`) | in a room (`placement: 'floor'`)     |
| `fixtures`  | `fixture` (`fixtures.ts`): lights, the radiator                                                                                         | in a room (`placement: 'floor'`)     |
| `outdoor`   | `garden` (`garden.ts`): patio and garden pieces                                                                                         | on the ground outside (`'floor'`)    |

## 1. Define the type

Add it to the family's file in `packages/shared/src/catalog/definitions/` (a new family needs a new
file, an entry in `definitions/all.ts` and its texts in `catalog/descriptions.ts` and `catalog/listing.ts`). The spec shorthands are in `definitions/specs.ts`:

```ts
export const lamp = defineType({
  id: 'furniture.lamp',
  kind: 'furniture',
  family: 'furniture',
  name: 'Floor lamp',
  category: 'Lighting',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#e8d9a8'),
    diameter: length(0.4, 0.3, 0.6),
    height: fixedLength(1.6),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
});
```

- `id` is `<family>.<variant>` and never changes once used. `category` (furniture and fixtures) is the
  catalogue group, spelled like the rooms ("Bed room"). `placement: 'floor'` puts furniture and fixtures in a
  room. `snapping.wall` is `'back'`, `'any'` or `'none'`; `footprint` is `'rectangle'` (the default, from the
  effective width and depth), `'ellipse'`, `'corner'` (a quarter round about the back corner that the type's
  `corner` choice, `left` or `right`, names), `'chamfer'` (the triangle between that corner and the piece's
  front, for a panel across a corner) or `'none'`. Lengths are metres: `length(0.4, 0.3, 0.6)`
  is a basic parameter with its limits, `fixedLength` a design one.
- `sharesSpaceWith: [{ with: '<type id>' }]` names a type this one may overlap in plan and height (a
  chair under a table): the only exception to the geometry check's overlap rule
  ([furniture.md](furniture.md#the-geometry-check)), both ways; its reason is in the texts.
- A piece one sits on has a design parameter `seat` (`fixedLength(0.46)`): the walk world, and so a
  cat, stands on it at that height rather than on its top (`seatOf`).
- `spots: (values) => AgentSpot[]` gives a piece an agent can use its agent spots, in the piece's own frame from
  the effective values; the helpers in `packages/shared/src/catalog/spots.ts` (`inFront`, `onTheSeat`,
  `seatsAround`, `seatsOnIt`) cover most pieces ([agent-hq.md](agent-hq.md#agent-spots)).
- A piece with parts that will show live state gets a `(values) => StatusElement[]` in its group's
  `*.status.ts`, joined in `statusOf` (`packages/shared/src/catalog/status-of.ts`): each element an `id`
  (`unit-7`, `screen-1-2`), a `kind` and the point `at` of its lit part in the piece's frame
  ([agent-hq.md](agent-hq.md#status-ids)); the piece draws a glowing part there. It stays out of the type's
  definition, so the catalogue pages load none of it.
- **Basic** parameters are what a use may override (within `min`/`max`); **design** parameters belong
  to the type. Furniture sizes come from `width`, `depth` (or `length`) and `height`, or `diameter`
  (`furnitureSize`).
- Openings name the home model's `Opening.type` values they may carry (`openingTypes`) and a
  `preview` hole for the piece page. A count with a minimum width per part (`sashes`, `leaves`)
  gets `each: { minWidth, one, other }`; `openingFitIssues` reports a count that does not fit.
- Besides colours, lengths, counts and design numbers there are **angles** (`angle(0)`: whole degrees,
  shown with a slider), **fractions** (`fraction(0)`: 0 to 1 in 5 % steps, shown in %), **factors**
  (`factor(1, 1, 1.5)`: a factor within its limits in 5 % steps, shown in %, such as a camera's zoom) and
  **choices** (`choice(['none', 'both'])`: one of a fixed list, the first the default). All are basic; the
  playground and the per-use editor give them a slider and a drop-down list.
- A **choice of finish** (`finishChoice(['plastic.matt', 'wood.veneer'])`) is a choice whose values are
  finish ids, labelled in the listing with the finishes' names, the first the default. `catalog` refuses, at import, an id the
  finish library does not have and a finish that is not for parts (its `surfaces` lack `part`). Like every basic
  parameter it is stored per use, in the seed, only where a use changes it; the api takes the type's options and
  nothing else. The piece module passes the value to its parts as `material.finish` (`kitchen.wall-shelf`).
- **Mounting** (furniture and fixtures): `floor` (the default), `wall` (a wall cabinet, the shelf, the radiator)
  or `ceiling` (a downlight), and an optional `elevation`: the default height of the piece's bottom above the
  floor (a wall cabinet 1.33, the microwave on the worktop 0.90). A ceiling piece has none. A new placement
  gets them (`mountingsFor`, `defaultElevation`); each placement then stores its own
  ([furniture.md](furniture.md#mounting-walls-and-ceilings)).
- **Plan pieces** (`plan: (values) => PlanPiece[]`): a piece whose footprint is not one rectangle (an L-shaped
  sofa, a set of tables) lists its parts in plan, each a box with its `center`, `rotationY`, `width`, `depth`
  and `height` in the local frame. The geometry check, the walking figure and the api's plan drawing take each
  part (`footprintsOf`); snapping and the room's edge take their hull (`footprintOf`). Every part of the drawn
  piece stays inside the size, as before.
- **Cells** (`cells: (values) => PieceCell[]`): the inside of a piece that other pieces stand in, a cube of a
  shelf or the inside of a tray, each a box in the local frame: its `center` in plan, `width`, `depth`, its
  `floor` above the piece's bottom and its clear `height`. A piece on a cell's floor is carried, and one wholly in
  a cell does not overlap the piece around it ([furniture.md](furniture.md#the-geometry-check)). The layout is
  shared code (`packages/shared/src/catalog/cells.ts`) that the piece module draws from too, so the boards and the
  cells cannot part (`cubeLayout` for the cube towers).
- **A loose piece** (`loose: { piece, x, z, turn }`): one plan piece moves on its own in the editor, like a
  table of a set. `x` and `z` name the two `length` parameters that hold its centre and `turn` the `angle`
  parameter (`angle(0)`: whole degrees, −180 to 180) that holds its turn, all relative to the piece's
  origin. The module marks that piece's parts `loose: true`; the property test holds them inside that plan
  piece instead of the size ([furniture.md](furniture.md#a-loose-piece)).
- **Footprint** `none`: the piece takes no floor space, so it collides with nothing and never blocks the walking
  figure: an open pergola you sit under, a stepping stone you walk over. A size without a `height` parameter
  falls back to the `diameter` (a log lying down).
- **Outdoor pieces** (kind `outdoor`, family `garden`, mounting `floor`) stand on the ground where they are
  placed, the terrain's surface there (`groundAt` in the builder), not on their level's floor: the patio, a
  step of the sunken entry, a slope. They have no ceiling over them, show whatever the cutaway, and move within
  the outdoor areas (not on the roads) in edit mode ([furniture.md](furniture.md#outdoor-pieces)).

### The texts

A type's description is in its family's `definitions/<family>.descriptions.ts`, its other words in
`definitions/<family>.about.ts`, each under its id:

```ts
'furniture.lamp': 'Shown as the catalogue tooltip.',
```

```ts
'furniture.lamp': {
  labels: { height: 'Height to the shade' },
  options: { shade: { globe: 'Paper globe' } },
  allowance: 'The switch on the cord.',
  shares: { 'furniture.side-table': 'The lamp stands over the table.' },
},
```

- A parameter is labelled by its key, `glassColor` "Glass colour", and an option by its value, `walk-in` "Walk
  in"; `labels` and `options` name only those that read otherwise, and a label the key already gives is refused.
  A finish choice takes the finishes' names. `allowance` is the allowance's reason, in a sentence, and `shares`
  the reason of each `sharesSpaceWith`.
- `@my-home/shared/catalog-descriptions` gives the descriptions alone (`describedTypes()`, `descriptionOf`), for
  the catalogue page and the furniture panel. `@my-home/shared/catalog-listing` joins every text to the catalogue
  as `catalogListing` (`ListedType`s) and refuses, on its first use, a type without its description, a text for a parameter, option, allowance or shared space the
  type does not have, and an empty one. The piece page, the light colour, the api and its MCP tools read it; the viewer's own chunk and the MCP App, which show none, never load it; a test reads it whole, so CI refuses what it
  would refuse.

## 2. Draw it

Create `apps/web/src/catalog/<family>/<variant>/index.ts` and default-export `definePiece({...})`
([`types.ts`](../apps/web/src/catalog/types.ts) has the contract):

```ts
import { colorParam, cylinder, shade } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

export default definePiece({
  id: 'furniture.lamp',
  parts: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    return [
      cylinder([0, 0.015, 0], w, 0.03, shade(color, -0.4), 'body'),
      cylinder([0, h / 2, 0], 0.04, h, shade(color, -0.4), 'body'),
      cylinder([0, h - 0.15, 0], 0.36, 0.3, color, 'detail'),
    ];
  },
  dimensions: furnitureDimensions,
});
```

- The piece's `id` is the type's, and its folder is the id's: `furniture.lamp` lives in
  `catalog/furniture/lamp/`.
- `parts(values, ctx)` is **pure**: the same values give the same parts, and valid values never
  throw (clamp instead, as `fittingCount` does for sashes that do not fit). `values` are the
  effective values (defaults plus a use's overrides); read them with `numberParam`/`colorParam`.
- **Local frame.** Openings: centred on the hole, width along x, height along y, the wall's depth
  along z; `ctx` is the hole (`width`, `height`, `wallDepth`), the `sill` height and `outside` (which
  way local z points to the outdoors: the builder derives it from the footprint; the catalogue and
  piece pages show the room side, `-1`) and, in the house, `headroom` (from the hole's top to the lowest
  ceiling in front of it, inside the room), `ceilingStep` (a lowered box over the hole: its face is `reach` in
  front of the wall, at most 0.6 m, and the ceiling beyond it is `headroom` over the hole's top) and `pier` (half
  the wall to the next opening `before` and `after` the hole along x). Doors use [`openings/frame.ts`](../apps/web/src/catalog/openings/frame.ts),
  the wall windows [`openings/window.ts`](../apps/web/src/catalog/openings/window.ts). Furniture: origin on the floor at
  the centre of the footprint, the front faces **+z** (a headboard or backrest sits at `-depth / 2`).
  A wall piece uses the same frame: its back (-z) against the wall, the origin at its bottom (the mounting
  height is the placement's). A ceiling piece's origin is on the ceiling's surface, +y up into it: what shows
  hangs below 0 (a downlight's trim), what is hidden sits above (its housing).
  The builder or the editor places the piece, so a module never sees world coordinates.
- A `Part` is one solid: a shape (below), turned by `rotationY` and
  optionally tilted by `rotationX` (about its own x axis, before the turn: a sloping roof sheet, a leaning
  backrest, `tilted(cylinder(…), Math.PI / 2)` for a log lying on its side), with a colour, a
  `role` (`frame`, `glass`, `body`, …) and optional `material` settings (transparency, metalness,
  shadows). [`PartsMesh`](../apps/web/src/scene/PartsMesh.tsx) draws every piece the same way,
  in the order of its parts (keep glass after the frame), and adds the selection and collision
  highlight to furniture.
- **Shapes**, each with a helper in [`parts.ts`](../apps/web/src/catalog/parts.ts) that works out the part's
  `center` and `size` (always the box around the part, before it is turned):

  | Helper                                          | Shape                                                                                       | For                                | Triangles           |
  | ----------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------- |
  | `box(center, size, …)`                          | A box                                                                                       | Boards, carcasses, panes           | 12                  |
  | `cylinder(center, diameter, height, …)`         | An upright cylinder, elliptic with a `depth`                                                | Posts, discs, trunks               | 96; 48 to 5 cm wide |
  | `roundedBox(center, size, radius, …)`           | A box whose edges and corners are rounded by `radius` (at most half its smallest side)      | Cushions, fronts, appliances       | 300; 108 to r 2 cm  |
  | `extrude(origin, outline, depth, …, rotationY)` | A closed outline in x/y about `origin`, extruded through `depth` along z, half to each side | Handles, legs, mouldings, worktops | 4 n − 4 (n corners) |
  | `lathe(origin, profile, …)`                     | A profile of `[radius, y]` points about `origin`, turned about the y axis                   | Lamp shades, pots, turned legs     | 24–48 (n − 1)       |
  - **Small round parts take fewer triangles:** a cylinder or a lathe up to 5 cm across has 12 sides instead of
    24, and a rounded box with a radius up to 2 cm one step a quarter round instead of two (`segmentsAround`,
    `roundingSegments` in `builder/segments.ts`). The eye cannot tell them apart at that size.
  - **`extrude`** takes its turn as an argument, because the outline turns about `origin`, not about the middle
    of its box: `-Math.PI / 2` lays the outline's x along the piece's z, for a side view that runs along x (the
    hooks of `kitchen.wall-shelf`). The outline may wind either way.
  - **`lathe`**: give the profile from the bottom up along the outside (and back down the inside for a hollow
    pot). A point given twice is a sharp edge; a single point is a soft one. A profile that starts and ends on
    the axis (radius 0), or ends where it starts (a ring), is a solid. Any other is an open skin (a bowl, a
    lamp shade): it is drawn from both sides, as a mesh of its own, and a section does not cap it
    (`garden.planter` is a pot and a bush).
  - **Parts that lie down, and outlines** (the same file): `rod(center, diameter, length, …, 'x' | 'z')` is a
    cylinder lying along x or z (a rail, a knob); `slab(center, [width, thickness, depth], radius, …)` a flat
    plate with rounded corners in plan (an inset sink, a hob); `plank(center, [length, thickness, depth], …)` a
    board whose grain runs along it (below). For `extrude`: `strip(path, gauge)` is the outline of a bent bar or
    a tube seen from its side (a handle, a hook, a tap: `kitchen.base-cabinet`), `arc(center, radius, from, to)`
    the points of a bend, `roundedRect(width, height, radius)` a rectangle with rounded corners.
  - **Joins** (the same file): place a part from the part it meets, so that a gap cannot be written.
    `onTopOf(base, part)`, `under(above, part)`, `inFrontOf(back, part)` and `behind(ahead, part)` move a part
    along one axis until it meets the other part's face, or a height or depth given as a number; `topOf`,
    `bottomOf`, `frontOf` and `backOf` read a face. They take parts that are neither turned nor tilted, and
    throw for any other (the oven of `kitchen.base-cabinet` stands under the worktop, in front of the carcass).
    `leaningBack(part, lean, top, back)` tilts a board back and places it so that its highest point is `top` and
    its rearmost `back` (the back of `garden.bench`).
    `endUnder(top, from, rake, gauge)` is where the centre line of a leaning bar ends for its highest point to be
    `top` (the back posts of `furniture.chair`): never a constant that fits the default size only.
  - **A plan outline standing up:** `upright(outline, bottom, top, …)` takes `[x, z]` points in the piece's frame
    and stands them from `bottom` to `top`: a tub's rim round its front, a bowl (`bath.corner-tub`, `bath.toilet`).
    With `strip` it is a bent wall. Its `size` is `[x, z, height]`, the box before the tilt.
  - **Everything else ignores the shape.** Dimensions, the footprint, collisions and snapping come from the
    type's parameters (`furnitureSize`), as for boxes. The piece page frames a part by its `size`, and a
    section (`sectionOf`) cuts a rounded box and an extruded outline by that box and a lathed part by the
    cylinder around it, unless the module gives its own `section`.
  - **Budget:** at most 5,000 triangles per piece (`docs/design/realistic-render.md` §10.1). The count of every
    type at its default size is recorded in `apps/web/src/catalog/__golden__/triangles.json` and checked by
    `catalog/shapes.test.ts`; a design change updates it with the other goldens.
  - **Shadow:** a piece whose casting parts have more than 2,000 triangles draws none of them into a shadow map.
    It casts by its module's `shadow(values, ctx)`, a low-poly copy of at most 10 % of those triangles: in the
    view the piece is drawn as before, and the copy is drawn only by the shadow cameras, on their own layer
    (`scene/shadowProxies.ts`, `graphics/shadowLayer.ts`). `lowPoly(parts)` makes the usual copy: a rounded box
    becomes a box, a cylinder or a lathe a six-sided prism of its area, and a part that casts nothing is left
    out (`furniture.armchair`, `garden.tree`); `{ details: false }` leaves out the `detail` parts too
    (`furniture.cat-tree`). A type with its own shape gives its own (`bath.laundry-hamper`: three bands and the
    lid; `garden.rock-pile`: a box a layer). `catalog/shadow-proxies.test.ts` fails a type at its defaults or a
    placement of the home above the limit without a copy, a copy above 10 %, and a type with loose parts above
    the limit; a door or a window has no copy and stays under the limit.

- **Finishes** (`docs/design/realistic-render.md` §5.7): a part may name a finish of the library that is for
  parts, `material: { finish: 'wood.veneer' }` (`wood.veneer`, `fabric.weave`, `metal.brushed`, `ceramic.white`,
  `plastic.matt`, `glass.clear`; the catalogue page lists them).
  - The part's colour is the **tint**: the texture is multiplied by it, so a white part shows the finish as it
    is. A finish that is not tintable (`ceramic.white`) keeps its own colour.
  - The finish gives the roughness and the metalness; the part's own are ignored. `transparent`, `opacity`,
    `depthWrite` and the shadow flags still count (`glass.clear`).
  - A texture is laid on by a box projection **in the part's own frame**, in metres: it turns and tilts with the
    part, and two parts of the same size show the same piece of it. Around a cylinder or a lathe it is poor: use a
    plain finish there.
  - The parts of one finish are one mesh; a part without a finish draws as before. **Give every part of a piece
    a finish,** and at most four finishes a piece: a plain part with its own roughness or shadow flags is one
    more mesh, and the default view has a draw-call budget (§10.1 of the design). `catalog/cabinet.ts` has the
    usual ones: `LACQUER` (`plastic.matt`: carcasses, fronts, laminate), `METAL` (`metal.brushed`, tinted by the
    part's colour: dark hardware only, because a metal mirrors the room and bright steel reads as charcoal under
    a ceiling and on a piece page; draw steel and chrome as `LACQUER` in their colour), `GLASS` (`glass.clear`: glossy; see-through only with `transparent`),
    `FABRIC` (`fabric.weave`: cloth, a woven sling, a curtain).
  - **A texture from the image store:** a type whose main surface is a pattern no finish gives (a rug, an
    upholstery) sets `texture: '<the surface it covers>'` in its definition, and its module wraps the material
    of those parts in `textured(FABRIC, values)` of `catalog/parts.ts`. A placement may then name a
    generated texture (`docs/catalog.md` § A texture from the image store); without one the part draws its
    finish. The part's colour does not tint that texture.
  - **Wood:** the veneer's grain runs along the part's own z on a face that looks up, and up a face that looks
    sideways. A board that lies along x is a `plank` (a box turned a quarter). A tint multiplies the texture, so
    a colour used as the tint comes out far too dark: `wood(color)` of `catalog/cabinet.ts` gives the colour and
    finish of a stained board (`veneerTint`: the colour divided by the oak's own), or lacquer for a colour
    lighter than oak, which no stain gives.
  - **Handles:** `handle(x, y, face, length, color, upright?)` of `catalog/cabinet.ts` is a bar of brushed metal
    on two posts, 3 cm off its front.
  - `catalog/partFinishes.test.ts` fails for a part of any type, at any of its choices, that names a finish the
    library does not have or one that is not for parts. In the app such a part draws plain.
- `dimensions(values, ctx)` lists the measurements the piece page shows: lines in the local frame
  with a `value` in metres, a `label` in cm with one decimal and a `name` ("Width", "Sill height"),
  built with `dimension(from, to, value, name)`. At most 8 lines (the piece page labels at most 8 in
  3D). Windows and doors use `framedDimensions` (hole, sill when `ctx.sill` is known, frame width,
  each sash or leaf; the window board, outside sill and shutter box are measured in the section), furniture `furnitureDimensions` or `roundDimensions`.
- Optional `section(values, ctx)` (openings): the piece's own section as `SectionShape`s (rectangles
  in depth × height, tagged by role), when the generic cut of its parts through the centre
  (`sectionOf` in [`piece-page/section.ts`](../apps/web/src/piece-page/section.ts)) is not right,
  e.g. once a design draws real sill or sash profiles. The wall around the hole is added by the page.
- Optional `emits(values, ctx)` (placed kinds): the light the piece gives, as `PieceEmitter`s in the local
  frame: a `position`, a `color`, an `intensity` in candela and a `range` in metres (`fixture.downlight`), and
  for a light that shines downward a `beam`: the half-angles off straight down where its full light ends
  (`inner`) and its fall-off ends (`outer`), and the share left beyond (`residual`). The
  viewer lights the nearest emitters with its fixed lamp pool and ends each range at the piece's room
  (`docs/design/realistic-render.md` §6.4). A piece never adds a light to the scene itself.

### An RGB light

- A light whose colour the owner picks names that colour in its type: `light: { rgb: '<key>' }`, where `<key>`
  is a **basic colour** parameter (the catalogue refuses anything else). The viewer's edit mode and the piece page
  then offer the colour wheel for it, and the value is a parameter of each placement.
- The piece draws the light's own part with `material: { glow: <intensity>, lamp: true }`: the part glows in
  its colour while its room's lamps are on, and goes dark with them (`ledStrip` in
  `apps/web/src/catalog/furniture/work-room.ts`); `emits` gives the light it casts in the same colour
  (`stripLight`). `furniture.hutch` and `furniture.printer-cabinet` are the examples. A glow without `lamp` (a
  screen, a status LED) stays lit when the room's lamps are switched off.
- A white light of a colour temperature takes its colour from `blackBody(kelvin)` and its intensity as
  `candela / luminance(colour)` (`apps/web/src/catalog/kelvin.ts`), so a warm lamp gives as much light as a cool
  one of the same candela (`fixture.downlight`).

## 3. Check it

- `pnpm --filter @my-home/web test`: registry parity, the properties of every piece (below), piece and golden tests
- `pnpm dev`: furniture: the type appears in the "Add to ..." catalogue

The registry rejects a module whose `id` does not match its folder, that lacks `parts` or
`dimensions`, has no shared type or is missing for a type, with the file path in the error, so a
broken piece fails the tests and the build.

The catalogue smoke checks the "Fixtures" section against the catalogue the environment serves
(`catalog-sections.mjs`): every type of kind `fixtures`, grouped by category, and nothing else. A new fixture type
or category needs no change to the smoke.

## What every piece is checked for

[`catalog/properties.test.ts`](../apps/web/src/catalog/properties.test.ts) checks **every type of the catalogue
over its whole parameter range**. It reads `catalog.types`, so a new type is covered without a line of test:

- **The cases** ([`test/pieces/cases.ts`](../apps/web/src/test/pieces/cases.ts)): the defaults; each parameter at
  each end of its range, the others at their defaults; every corner of all ranges together (at most 256, drawn
  by seed when there are more); 64 seeded values in between. A choice counts with all its options. An opening
  also varies its hole: 0.4 to 3 m wide, 0.4 to 2.6 m high, a wall of 0.05 to 0.6 m, a sill of 0 to 1.5 m or
  unknown, either side or no side outdoors, a headroom of 0 to 1.5 m or unknown, a ceiling step or none, and a
  pier or none. That is every `PieceContext`
  the builder and the pages give. A case has a name (`height = 1.2`, `corner seed 2139429493`), and
  `seededCase(type, kind, seed)` gives a seeded one again.
- **The properties** ([`test/pieces/properties.ts`](../apps/web/src/test/pieces/properties.ts)):

  | Property     | What must hold                                                                                                                                                                                                                                                                                                                              |
  | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `builds`     | `parts`, `dimensions`, `emits` and `section` do not throw, every number is finite, and no part has a size of 0 or less                                                                                                                                                                                                                      |
  | `inside`     | every part, as it is drawn (turned and tilted), is inside the type's size: `furnitureSize` of its values from the floor up, or the hole. In a wall opening, a part that reaches into the room also stays over the floor and under the ceiling (past a ceiling step: under the ceiling beyond it), where the sill and the headroom are known |
  | `attached`   | nothing floats: from every part a chain of touching parts (within 0.1 mm, measured as drawn) leads to what the piece is mounted on: the floor, the wall of a wall piece (and of a piece that snaps its back to a wall, with the side wall of one that has a `corner`), the ceiling, the hole and the wall of an opening                     |
  | `slits`      | no part is more than 6 mm and less than 20 mm over another with nothing between them. Up to 6 mm is a reveal, as round a front. Side by side, parts may stand apart (cushions, bins)                                                                                                                                                        |
  | `dimensions` | each line's `value` is its length, and each end is on a face of a drawn part, within 0.5 mm (half the last digit of the label), or in a reveal of at most 6 mm between two parts, or on the centre line of a round bar (a `cylinder`), or on the floor (a sill height)                                                                      |
  | `emitters`   | each light is inside the size, with an intensity and a range above 0                                                                                                                                                                                                                                                                        |
  | `sections`   | each shape of the piece's own section is inside the size                                                                                                                                                                                                                                                                                    |
  | `monotone`   | a larger width, depth, length, height or diameter, and a larger hole, never gives a smaller box round the parts: each from its least to its greatest value in 8 steps, from the defaults and from 4 seeded cases                                                                                                                            |

- **A failure names** the part or line, by how much, the case, and the values that are not the defaults. The piece
  is wrong, or it reaches out on purpose.

### Declaring an allowance

A part that is meant to reach past the size (a handle, a tap, a headboard, a curtain) is declared **on the type,
beside its parameters**, never in the test:

```ts
allowance: { front: 0.03 },
```

| Field            | Allows                                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `sides`          | metres past the width, on each side                                                                                          |
| `above`, `below` | metres past the top, and under the bottom                                                                                    |
| `front`, `back`  | metres past the depth. Of a placed piece the front is +z. Of an opening the front is the room, the back outdoors             |
| `toFloor`        | a wall opening only: down to the floor of the room, where the sill is known (a curtain)                                      |
| `pastStep`       | a wall opening only: `front` counts from the face of a lowered box over the opening, where one is known (a curtain's rod)    |
| `swing`          | a wall opening only: a leaf swings out of the wall, on either side, by up to the width of the hole (a door)                  |
| `emitter`        | metres a light may be outside the size (a downlight's light hangs under the ceiling)                                         |
| `clearance`      | metres: a gap of exactly this height between one part and the part over it is meant (a bin hangs clear of the board over it) |
| `nominal`        | a grown or piled shape: the fraction of a measure by which the drawn outline may fall short of it (a shrub)                  |

Its reason, in a sentence, is the type's `allowance` text ([§ The texts](#the-texts)). Give the smallest number that holds over the whole range: the test's message has it. An allowance is the only
way to pass: no type can be left out of the test.

### The lint rules

`tools/eslint/pieces` holds the test and the modules to it, as errors in `pnpm lint`, with no options and no
list of exceptions (one file and one test file a rule; their tests run first in `pnpm test`):

| Rule                | Where                                                                 | Fails                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pieces/every-type` | `catalog/properties.test.ts`, `test/pieces/*.ts` (not their own test) | a type id written in the test or its support; a `describe.each` that is not over `catalog.types` itself, or over a part of it; `.skipIf`, `.runIf`, `.skip`, `.only`, `.fails`                                                                                                                                                                                                                                                                 |
| `pieces/pure`       | `catalog/<family>/<variant>/index.ts`                                 | `Math.random`; `Date`, `performance`; the page (`window`, `document`, `navigator`, `globalThis`); storage (`localStorage`, `sessionStorage`, `indexedDB`, `caches`); the network (`fetch`, `XMLHttpRequest`); `crypto`; timers and frames (`setTimeout`, `setInterval`, `queueMicrotask`, `requestAnimationFrame`, `requestIdleCallback` and what cancels them); an import that is not the catalogue, `geom` or `@my-home/shared` (no `three`) |
| `pieces/no-disable` | both                                                                  | an `eslint-disable` of one of these                                                                                                                                                                                                                                                                                                                                                                                                            |

So no type can be left out of the test, and the only way to pass is the piece or an allowance. A test of one
family states a fact of that family (a sofa has two meshes, a tub's rim is 7 cm): it does not state again what
the property test holds for every type.

## Golden draw lists

[`catalog/golden.test.ts`](../apps/web/src/catalog/golden.test.ts) builds the **draw list** of both homes and of
every furniture and outdoor type at its default size, without WebGL, and compares every draw item (shape, world
matrix, finish and tint, material settings, shadow flags, in draw order) with the records in
`apps/web/src/catalog/__golden__/`. The draw list ([`builder/drawList.ts`](../apps/web/src/builder/drawList.ts)) is
everything the renderer is given; how it is merged into meshes is not recorded. **A design change updates the
goldens in the same PR and says so**: run `pnpm goldens:update` and review the diff (one line per solid). A refactor must leave them unchanged. A piece of another family may use a shared helper
(`catalog/cabinet.ts`): changing one changes that family's goldens too, so read `git diff --stat` of `__golden__`
before a commit. CI's `check` job fails until the pull request's description names each type whose goldens
changed while its own module did not (`tools/goldens/check-named.mjs`). A new type changes no golden until a home or the furniture list uses it (the furniture
golden lists every furniture type, so a new furniture type adds its lines). `triangles.json` beside them
lists the triangles of every type; a new type adds its line.

## Removing or renaming a type

Never rename a type id once a home or a placement uses it. Placements whose type is unknown are kept:
they are drawn as grey boxes and listed under **Needs attention**, never deleted. An opening's
`typeId` must be a known type, or the home model fails validation.
