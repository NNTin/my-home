# Stepper

Made for my-home (the guided setup of the Connect AI page, `docs/mcp.md` § Connect AI, in the app), not from upstream. Where a
person is in a few numbered steps: "Step 2 of 4" and a row of dots. The dots behind are filled with ink; the one now
is under a raised piece in the primary tone.

It **shows a state and takes no input**: Back and Next are the page's own buttons. When the step is set after the page
is built, the piece **slides** to its dot on a spring, stretched by its speed. Forward it **lands** with a squash,
three wedges above and a puff below its tail, and with a **ring** on the last step; the dot it left fills and pops
once. Back it only lands. **No word:** the button that was pressed has said one.

## Run it

```sh
python3 -m http.server 8000     # from packages/sakuga-vfx
# open http://localhost:8000/stepper/
```

## Use it

```html
<script src="stepper.js"></script>
<sakuga-stepper step="2" total="4"></sakuga-stepper>
```

| attribute | what it sets |
|---|---|
| `step` | the step now, from 1; below 1 is the first, past `total` is the last. Also a property |
| `total` | how many steps (1 to 12). Also a property. A change builds the dots again, without effects |
| `label` | the words, with `{n}` and `{total}`: `"Step {n} of {total}"` when left out |
| `size="compact"` | 13 px words, smaller dots and piece, effects at 0.7 |

- The words are a `role="status"`: a screen reader says the new step when it changes. The dots are decoration
  (`aria-hidden`).
- As the page is built, on a resize and with effects off it is just there; the words and the dots always change at
  once.
- Parts: `stepper`, `text`, `dots`, `dot`, `marker`.

## Limits

- One line: the words do not wrap. Past about eight steps at 390 px the row is wider than a phone; use fewer steps
  or `size="compact"`.
- The ring of the last step crosses the dot before it for a few frames.
