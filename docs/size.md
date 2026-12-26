# Size: files, components and state with one owner

A file or a component that holds too much hides its state: the next change adds one more `useState` and one more
effect next to the others. The rules on this page hold every file, component and function at a size, and the
baseline holds the ones that were already larger: they may shrink, never grow, and a new file starts within the
limits.

Performance budgets and how to measure them are in [deployment.md](deployment.md#measuring-a-performance-change).

What a page downloads is cut into chunks, each with a budget in `apps/web/bundle-budget.json`: the main chunk
of every page (`vendor` with React and zod, `index` with the app's shell), `viewer-vendor` with three.js and
react-three-fiber for a page that draws in 3D, one lazy chunk per page and per feature opened on demand, and a
budget for each address's first load. [loading.md](loading.md#the-main-chunk-is-three-files) says what each
holds and what keeps it small.

## The rules

`tools/eslint/size/`: one file and one test per rule, errors in `pnpm lint` (the commit hook and CI's `check`
job), with no options and no list of exceptions. They hold every JavaScript and TypeScript file ESLint reads;
the component and state rules hold `apps/web`, the only React code.

| Rule                       | What it reports                                                                        | Limit                   | What to use instead                                                    |
| -------------------------- | -------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------- |
| `size/max-lines`           | each line of code past the limit of its file                                           | 400; a test or fake 800 | a module of its own in the feature folder                              |
| `size/max-component-lines` | each line of code past the limit of a component or a hook                              | 150                     | the owner hook of its state; a component of its own for part of markup |
| `size/max-state`           | each `useState`, `useReducer` or `useRef` of a component or hook past the limit        | 8                       | the owner module of that state (below)                                 |
| `size/complexity`          | each point of complexity of a function past the limit                                  | 20                      | functions named for each branch, a lookup table, an owner's reducer    |
| `size/max-depth`           | each block nested deeper than the limit in one function                                | 4                       | an early return; the inner loop or branch as a named function          |
| `size/no-root-file`        | a file at the root of `apps/web/src` other than `main.tsx`, `App.tsx`, `test-setup.ts` | none                    | the feature folder of what it serves or tests                          |

A line of code holds a token: blank lines and comments do not count. A component or hook is a function named
`Name` or `useName`, `memo` and `forwardRef` included. Complexity counts 1, plus each `if`, `?:`, `&&`, `||`, `??`,
logical assignment, loop, `catch`, `case` and default value. Each rule reports once per unit past its limit, so
the baseline's count is the size past the limit, not a yes or no: one more line, state or branch fails.

## The baseline

The same `eslint-suppressions.json` as the escapes (`docs/escapes.md` § The baseline), checked by the same
`tools/eslint/escapes/ratchet.mjs`. A change that shortens a held file or component fails until the baseline is
lowered in the same commit: run the lint command of `pnpm lint` with `--prune-suppressions`. Pruning only lowers.

## An owner module

Each piece of a component's state belongs to the feature it is about, and the component composes owners:

- **One module per owner, in its feature folder** (`walk/`, `photos/`, `views/`, `overlay/`, `measure/`,
  `placements/`), obeying the layers of `docs/architecture.md`.
- **A reducer and a hook.** The module exports its state type, a pure `reducer(state, action)` and the hook that
  wraps it in one `useReducer` and returns the state and its actions. The reducer is tested by itself, without
  React.
- **States that depend on each other are one state:** where two cannot both be true, the state is a union, so
  the impossible combination cannot be written.
- **What is derived is computed,** in the module or where it is read, never stored next to its source.

## The viewer's owners

`apps/web/src/home-viewer/Viewer.tsx` composes these; each is tested by its own `*.test.ts` next to it:

| Owner       | Module                      | State                                                                                                                                         |
| ----------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Feedback    | `hud/notice.ts`             | the notice shown; a drag's refusal, held until the drag ends                                                                                  |
| Measuring   | `measure/measuring.ts`      | off, or on with its points, a miss and the cross                                                                                              |
| Selection   | `placements/selection.ts`   | nothing, a piece or a room; the highlight of a piece, until it ends                                                                           |
| Named views | `named-views/namedViews.ts` | the views chunk, a view asked by the address, the view shown (on or left) with the visibility from before it, the backdrop, render on, saving |
