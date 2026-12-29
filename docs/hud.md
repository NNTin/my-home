# The HUD

The HUD is Sakuga VFX (`packages/sakuga-vfx`, read its `AGENTS.md` first), built family by family after the
design `docs/design/hud.md`. This page says what exists and how the app uses it.

## Loading

- `sakuga-progress-<hash>.js`, blocking in `<head>`: the loading bar with the core (`docs/loading.md`).
- `sakuga-hud-<hash>.js`, deferred right after it: every other element the app uses, each **without its copy of
  the core**, and the icons (`icons/icons.js`). `apps/web/sakuga-plugin.ts` builds it (`HUD_ELEMENTS`: a family's
  PR adds its elements there) and puts both scripts into `index.html`; `sakuga-plugin.test.ts` checks it
  offline. Budget: `first.sakuga-hud` in `apps/web/bundle-budget.json` (50 kB gzipped).
- If `sakuga-hud` did not load, `main.tsx` defines plain stand-ins for its tags (`apps/web/src/hud/fallback.ts`):
  the HUD works without reactions.
- An element that only an on-demand UI uses is a **lazy element** instead (`LAZY_ELEMENTS` in
  `apps/web/sakuga-plugin.ts`): its file, without its core, is an asset of its own (`sakuga-<name>-<hash>.js`,
  a lazy budget), and the UI's lazy chunk adds it as a script (`virtual:sakuga-element/<name>` gives its address)
  the first time it opens. The colour wheel of RGB lights (`sakuga-colour-wheel`, `apps/web/src/colour-wheel/`)
  is the first. Without it the control works the same, without reactions.

Use native scrolling for overflowing HUD content. The scrollbar theme in `apps/web/src/styles.css` applies
automatically, and the HUD CSS check in CI rejects local scrollbar resets. Keep the scroll surface limited to
the overflowing content so actions remain reachable. The Photos panel uses a Sakuga spring to shade its thumb
during a scroll.

## The look: paper

- **The HUD is white paper on the scene** (design §3): every panel, bar, sheet, floating tool and page an opaque
  white card with the ink line and the hard lavender shadow; no translucency, no blur. The values are the
  `:root` block of `apps/web/src/hud/tokens.css` (upstream's `--sk-*`, which win over the core's
  `:where(:root)`, plus the compact size `--hud-*-compact`, `--hud-line`, `--hud-focus` and `--hud-page`).
  `apps/web/src/styles.css` imports it first; the MCP App's viewer, a page of its own, imports it alone.
  Restyle through these variables, never with a colour of its own.
- **Today's native controls are drawn in paper** by the shared rules after it (compact line, 800 italic labels,
  pressed is an ink fill, the pink focus ring in `--sk-focus`), until their family makes them Sakuga elements. Warnings are ink
  text after a pink "!" and boxes with a pink shadow, never pink text. Room names are paper tags.
- The catalogue and piece pages are white (`--hud-page`); the 3D previews keep their backdrop in a paper frame.

## In React (`apps/web/src/hud/`)

- One wrapper per element (`SkButton`, `SkCheckbox`, `SkSlider`, `SkInput`, `SkTabs`, `SkToast`, …). Static
  strings are attributes; values are properties set through a ref (`useProperties`), so a value from code plays
  no reaction; events are `addEventListener` (`useListeners`). `className` stays on the host, for the stylesheet
  and the smokes. A wrapper never sets React state per frame.
- **Tests:** jsdom has no Sakuga. `test-setup.ts` installs the fallback, so tests find the HUD by role and name
  (`getByRole('button', { name: 'Walk' })`) and drive it with clicks and keys.
- `sakuga()` (`hud/sakuga.ts`) is `window.SakugaFX` with types, or undefined where it did not run.
- **What is Sakuga so far (buttons):** the phone's top bar (Walk, Photos with its count, Catalogue), the stage
  tools (the status badge, Reset view, Views, Edit, Tools: one order on a phone and in a desktop's lower right corner,
  `STAGE_TOOLS` in `overlay/StageTools.tsx`), the furniture and piece toolbars (`SkIconButton`), the hints' ✕, the
  edit badge and the viewer's warnings (`SkNotice`: `sakuga-toast kind="warn"`). `SkButton` and `SkIconButton` take
  `href` (a real link; `useLink` sends a plain click through the router, and with
  `navigation="document"` leaves it to the browser, for a download), `pressed` (a toggle, even when off) and
  `size="compact"`; `SkBadge` takes `shown` (it pops in or shrinks away), `kind`, `count`, `done`, `duration`.
  `HudIcon` puts an ink-line icon in a control's text.
- **Tooltips:** every icon without text in the corners (Reset view, Views, Tools, Floor overview, Undo, Redo) has
  `SkIconButton`'s `tip` (`tip` of `sakuga-icon-button`, with `tip-at="below"` and `tip-align="start|end"`): a paper
  hint with its name and key that shows on hover with a mouse, on keyboard focus and on a long press (which then
  does not press it), linked by `aria-describedby`; Escape, leaving or blur put it away. It replaces the browser's
  `title`, which comes late and never on touch. The text buttons keep their words.
- **Info tips:** every control of the five Views tabs has an ⓘ beside it (`InfoTip`, `sakuga-tooltip
size="compact"`, `docs/views.md` § Info tips): what it does and what it costs, and for one with a visual effect
  its two pictures.
- **Clear controls on a dark scene:** a clear icon keeps a crisp edge of the other tone around its line, as clear
  text does (four flat `drop-shadow`s, no blur), in `sakuga-icon-button` and for a `HudIcon` in a clear button.
- **The choices:** `SkSegmented` (the levels, the quality, the named views), `SkField` (the selects and
  the furniture panel's number), `SkToggle` (the painted switch: Edit, Room names, Plan colours, Ceiling lights, Effects, a cutaway's Apartment
  focus; its words flip it too), compact `SkCheckbox` in the panels' lists, `SkSlider` (Cut at, exposure, white
  balance, bounces, fixed time). Edit is in the stage tools, on a
  phone and in a desktop's lower right corner, and on the piece page's second header line.
- **Every slider and switch shows its words:** `SkSlider` puts its name and its value with the unit above the
  track (`text` for other words, rounded to the step otherwise; `head={false}` only where the row shows both
  already, as the playground and the pose editor do), `SkToggle` its label next to the switch. The test of the
  Views panel walks its five tabs with `unnamedControls` (`src/test/unnamedControls.ts`) and fails on one without.
- **The painted toggle's frames** come lazily (`hud/toggle.ts`, `virtual:sakuga-toggle-frames`): the two rest frames
  once the loading screen has gone, all 43 on idle with effects on; their files are `sakuga-toggle-rest-*.webp` and
  `sakuga-toggle-frames-*.webp` (lazy budgets with `ext: ".webp"`, checked by `check:bundle`).
- **Effects** (`hud/effects.ts`): on by default, one of the graphics settings (`docs/graphics.md`); off sets `SakugaFX.calm` (C3).
- **Touch size:** a compact control draws a 34 px face and takes touches 44 px across inside its shadow root. The
  smokes hit-test it (`elementFromPoint` at the edges of the 44 px square), never its box. A compact `SkField` is
  the exception: its frame is what a finger hits, so it is 44 px high on a phone (`--sk-field-min`, set in
  `styles.css` for the phone layouts) and 34 px on a desktop.

## The rules of a label, a link and a question

- **No emoji as an icon.** An icon is an ink-line icon of the HUD (`HudIcon`, `SkIconButton`), a catalogue type is
  its thumbnail (`catalog-page/TypeThumbnail`: the piece page's title; the Add list loads it lazily through
  `catalog-page/type-thumbnail`, and shows a paper tile until it is drawn), and anything else is words. The ESLint
  rule `hud/no-emoji-label` fails an emoji in a `.tsx` string or text; arrows and marks of ordinary text pass.
- **A link is paper.** A link that is an action or a destination is an `SkButton` with `href` (the piece page from
  the furniture panel, the measuring pages in Tools). A link inside a sentence takes the one style of `a` in
  `styles.css`: the text's own colour, a thin underline that thickens under the pointer.
- **A question is asked on paper.** `ask({ title, detail, confirm })` (`hud/ask.tsx`) opens a modal paper dialog
  over whatever is shown and answers `true` or `false`; Escape and **Cancel** answer no, and the focus starts on
  Cancel. `forGood(what, purge)` is the one question of a delete with no undo. The ESLint rule
  `hud/no-browser-box` fails `confirm`, `alert` and `prompt` of the browser.
- **A surface closes one way.** Every surface that opens has an ✕ at its upper right, named "Close" and what it
  closes ("Close Photos", "Close the map"): `SkClose` (`hud/SkClose.tsx`) is the only place that draws the ✕, and
  `SurfaceHead` puts it beside a surface's title. In the phone's sheet a panel's own ✕ is hidden: the sheet's
  closes it. Escape closes exactly one layer, the top one, and leaves a mode (Walk, Measure) only when nothing is
  open: the viewer's order is `escapeLayer` (`keys/escape.ts`), and a surface inside another (a photo's details,
  the enlarged map, the render) is a layer of its own with `<SkClose layer>` (`keys/closeLayers.ts`), closed before
  the surface it lies in. A layer counts only while its ✕ is shown (not in the phone's collapsed sheet), and a
  dialog opened over it (a question, Connect AI, the layout editor) keeps Escape for itself. Escape typed in a text field stays there. A word ends a task instead: **Done**,
  **Discard**, **Save**, **Cancel** in a question. A notice and the first-run hints have the ✕ and are no layer.
  A picker that belongs to one control (the level, the clock) has no ✕: it closes with its control, a choice or
  Escape, and is a layer too, so the one opened last closes first.
  `hud/SkClose.test.tsx` fails a button whose word is "Close", and `keys/closeRule.test.tsx` opens every surface
  of the viewer, finds its ✕ and closes it with one Escape.
- **A word or an icon means one thing.** The eye is Views; Walk's switch to the overview has its own icon and
  the walk bar's button is **Options**. Who turns the view is **Sensors** or **By hand**, who moves the figure
  **Pad** or **Automatic**. A photo request is **Withdrawn**, a question is **Cancelled**. It is a **Level**,
  never a floor, that is chosen.
- **An editor says how it saves** with a `SavingTag` (`hud/SavingTag.tsx`); the three ways are in
  [userdata.md](userdata.md#how-a-change-is-saved).

## Errors

One pattern, everywhere an error is shown (`apps/web/src/problem/`):

- **A sentence in plain words, the technical line behind "Details".** A place that shows a failure holds a
  `Problem` (`sentence`, `details`) and draws it with `ProblemNote`: the sentence (`role="alert"`, or `status`), and
  a compact **Details** button that opens the technical line. Nothing technical is on screen until it is pressed.
- **Each place chooses its sentence:** `failed('The photos could not be loaded.', error)` says what did not happen,
  and adds why when the failure has a meaning (`reasonOf`: the server could not be reached, the sign-in has
  expired, it was changed somewhere else, it is no longer there, the server's own words for a refusal, or its
  reason: too large, not allowed, format not supported, too many at once). `problem(sentence)` is a sentence of the
  page's own with no cause.
- **A sentence thrown by the page is shown as it is:** code that stops with words for the person throws
  `new Said('Accept or reject your unsaved changes before opening a stored layout proposal.')`; `failed` shows that
  sentence, with nothing behind "Details". Any other `Error`'s message is technical and goes behind "Details".
- **"Details" is safe to show and to copy:** `technicalLine` keeps the method, the path, the status and the
  server's words, on one line of at most 240 characters. It drops a host, a query and a fragment, and masks a
  bearer or basic credential, a named secret (`token=`, `authorization:`, `cookie:`, `api_key=`, `password=`) and
  any run of 40 or more letters and digits.
- **Words wrap.** An error, the signed-out notice (`docs/userdata.md`) and the viewer's warnings (`SkNotice`, a
  `sakuga-toast`) take as many lines as they need; none is cut off.
- Not in the pattern: the measuring pages (`/?render=measure`, `/?hud=measure`, `/?perf=measure`, `/?android=measure`), whose
  reports are technical on purpose, the MCP App's viewer, and Automatic's notices in walk mode.

## Scene clock

The orientation chip opens the scene clock. On narrow phones the chip is in Tools, and in Walk it sits beside the map. The clock starts in live mode and uses the home's civil time. Drag either hand or edit the 24-hour field to simulate a time on that day. The return icon restores live time. The existing light rig uses the selected time for daylight, twilight, and mirrored moonlight.

The check and pencil distinguish live and simulated time. Hover or keyboard focus reveals the labels. The dial springs out from the chip, a brisk release draws a small directional crescent, and the return button uses the compact rotate effect. Live ticks update quietly.

## The effects clock at rest

- **The Sakuga clock sleeps at rest** (C1): with nothing being used, no animation frame runs.
  `SakugaFX.stats` says how many frames it ran.
- **The effects canvas lies over what is alive** (C8): it is placed and sized to the effects that live, has no
  pixels at rest, and draws a large box with fewer pixels. `SakugaFX.stats` counts its paints and pixels; the perf
  check holds its paints of the whole viewport during the cold start at 0 (`perf-budgets.json`).
- **The effects are drawn four times a second while the loading screen shows, and on twos while the 3D view
  moves** (C9): the clock steps every spring on every frame, and draws the effect layers 4 times a second under
  the loading screen (the owner's choice: the loading bar's cloud moves in steps there) and 12 times a second
  while the view moves. `<html data-sk-pace="0.25">` paces the page from its first frame, `hud/pace.ts` then sets
  `SakugaFX.pace` from `data-app-boot` and `data-app-view`: 1/4 s until the loading screen is gone, 1/12 s while
  the view moves, every frame at rest. `SakugaFX.stats` counts the frames held back (`held`) and the front
  layer's paints made without a pace (`unpaced`); the perf check holds those during the cold start at 0, and
  prints the time `Paint` takes on `canvas.sakuga-fx` during a phone's cold start at 4x CPU.
- **Effects scale with their element** (C2): `--sk-fx-scale` (0.7 for compact controls).
- **`SakugaFX.calm = true`** turns every effect off (C3), as reduced motion does. The app's "Effects" switch sets
  it.

## The measuring page: `/?hud=measure`

What only the owner's phone can tell (`docs/design/hud.md` §10.2): whether effects over the 3D view cost frames
while orbiting and walking, and whether the Sakuga clock sleeps at rest on the phone.

- Open `https://home-staging.nntin.xyz/?hud=measure` (or production) and leave it in front, untouched, for about
  a minute: it orbits the camera for two runs of 5 s (without and with effects fired over the view four times a
  second), opens itself again walking (`&walk=first`) for two more, and checks the clock at rest in between.
- It ends with **"Copy the table"** (the commit, the device, the numbers) and the six words at compact size, each
  with "Save". Paste the table and attach the images where the issue asks.
- **Measured on the owner's phone: a pass** (design §10.2): 60 fps with and without effects,
  Sakuga about 1 ms a frame, asleep at rest.
- A lazy chunk (`hud-measure`, `apps/web/src/hud-measure/`), loaded only on that address. Its numbers are never
  made on the agents' machine: there the view draws about one frame a second.
