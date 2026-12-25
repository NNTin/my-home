# HUD v2

A minimal game HUD for the full-bleed 3D viewer. Use clear space between compact controls and minimal translucent backing. Keep the paper colours and motion of the [Sakuga HUD](../hud.md). See the [layer behavior](layers.md), [hotkeys](hotkeys.md), [visual design](visual-design.md) and [current mockups](mocks/README.md).

See the [Walk, minimap, and Edit concepts](mocks/mode-study.md) for desktop and phone states.

## State

Built: the three layers below, the selection labels and inspectors, the compass with the minimap, Tools with
help, Effects and status, the shortcuts with their settings, and the two-point measurement with model
coordinates. [../../mobile.md](../../mobile.md) describes the layout as it is. The mock-ups show the direction,
not the built screens.

## Three layers

| Layer          | Starting layout                                                                                                                                    | Where the controls go                                                                                                                                                                                                                                                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Primary**    | Small groups anchored to the edges. Keep the active mode, level and essential actions visible, with the way out of Walk, Edit and temporary modes. | Home and Reset view, Orbit/Walk, level, Views, Edit and a Tools entry. Views opens the existing named views, view-specific settings, Save image and desktop Render. Photos and Catalogue sit under More on compact widths.                                                                                                                           |
| **Contextual** | Show the selection outline and a short edge label. Open one compact inspector or task surface at a time. On touch it uses the sheet slot.          | Existing selected-piece link, furniture edit actions and details, and task controls for placement or capture. Add room and door inspectors. Offer Room name, level and a way to focus the room, and show a door's linked spaces or available actions when the model supplies them. A catalogue selection exposes its piece page and, in Edit, Place. |
| **Utility**    | A compact orientation area and a Tools drawer on demand. Surface actionable status near the active task and keep routine feedback brief.           | Keyboard and gesture help, existing hints, status badges, warnings, quality and Effects settings, and entries for coordinates and measurement. Room names, plan colours and visibility stay in the View options reached from Primary.                                                                                                                |

### Compass, minimap and clock

- **Compass** sits in the Primary orientation area. Keep the current north-up action in Orbit. In Walk, the compass shows heading and the enlarged map offers orientation controls. A change to the map orientation should leave the walking pose alone.
- **Minimap** joins the compass in Walk. Keep the small map, tap to enlarge and walk-to-point behavior. In Orbit, start with the compass alone and make the floor overview a one-tap option. On a phone the expanded map uses the same sheet space as the inspector.
- **Clock** is a Utility control in the orientation area. Show the scene time and its live or manual state in a compact chip. Open the interactive clock for draggable hands and a keyboard-friendly time field. On narrow phones, put the chip in Tools when map and mode controls need the space.
- **Temporary states** give capture, rendering and measurement their own task controls and keep the way out visible. Image export continues to use the scene output.

## Layouts

[Corner clusters](mocks/README.md#corner-clusters) is the desktop layout and the [floating row](mocks/README.md#floating-action-row) the dark-scene contrast reference.
