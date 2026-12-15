# Type escapes: casts, assertions and disabled rules

When the types do not fit, the shortest path that compiles is a cast or a disabled rule, and the next change copies
it from the nearest file. The rules on this page report every such escape, and a baseline holds the ones that
were already there: a file may lose escapes, never gain one, and a new file has none, unless it is a file moved with its escapes (the check in CI allows a move: the rule's total stays the same).

## The rules

`tools/eslint/escapes/`: one file and one test per rule, errors in `pnpm lint` (the commit hook and CI's `check`
job), with no options and no list of exceptions. They hold the TypeScript of `apps/`, `packages/shared` and the
skills, tests included; `escapes/exception` holds the scripts too. `packages/sakuga-vfx` is upstream's code and
outside them (ESLint ignores it).

| Rule                                            | What it reports                                                        | What to use instead                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `escapes/no-double-cast`                        | `x as unknown as T`, `x as any as T`, and the `<T>` forms              | a type guard; a zod parse at a boundary; the library's typed wrapper module; a typed builder for a fake |
| `escapes/no-non-null`                           | a `!` assertion                                                        | a check that throws or returns; `?.` and `??`; a type that cannot be missing                            |
| `escapes/no-caught-cast`                        | a caught value cast to a type, `(err as Error).message`                | `err instanceof Error ? err.message : String(err)`, or an `in` check                                    |
| `escapes/no-parse-cast`                         | `JSON.parse(…) as T` outside tests, `as unknown` allowed               | a stored key through `readStored` of `src/storage/stored.ts` with a version literal; a zod schema       |
| `@typescript-eslint/consistent-type-assertions` | an object literal asserted to a type, and the `<T>x` form              | `const x: T = { … }`, or `{ … } satisfies T`                                                            |
| `@typescript-eslint/no-explicit-any`            | `any` in a type position                                               | `unknown`, then narrow it                                                                               |
| `@typescript-eslint/ban-ts-comment`             | `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`                        | fix the type; `@ts-check` heads a script and stays allowed                                              |
| `escapes/exception`                             | an `eslint-disable` without an end, after its end, or of a held family | fix what the rule reports                                                                               |

`comments/no-comments` already refuses `prettier-ignore`, a file-wide `eslint-disable`, and a disable that does
not name one rule with a reason (`tools/eslint/comments.mjs`).

## The type-aware rules

`eslint.types.config.js` holds the rules that need the types of the program, for `apps/web/src`, `apps/api`
(`src` and `test`), `packages/shared/src` and the skills:

| Rule                                                                                                                             | What it reports                                                     |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `@typescript-eslint/no-floating-promises`, `no-misused-promises`                                                                 | a promise nobody waits for (`docs/scope.md`); never in the baseline |
| `@typescript-eslint/no-unsafe-assignment`, `no-unsafe-member-access`, `no-unsafe-call`, `no-unsafe-return`, `no-unsafe-argument` | an `any` that flows on: parse it with a zod schema, or type it      |
| `@typescript-eslint/no-unnecessary-type-assertion`                                                                               | a cast to the type the value already has: delete it                 |
| `@typescript-eslint/switch-exhaustiveness-check`                                                                                 | a `switch` over a union that misses a member, `default` or not      |

`pnpm lint` runs it once per group (`apps/web/src` with the skills, `apps/api`, `packages/shared/src`): one
process for all of them runs out of memory. It takes about 2 minutes on the NUC, 1 minute more than the two
promise rules for the web app alone did. The commit hook and the editors do not run it.

## The baseline

The baseline is ESLint's own bulk suppressions: `eslint-suppressions.json` for `eslint .`, and
`eslint-suppressions.types.json` for the type-aware run (`eslint.types.config.js`). Each holds a count per file
and per rule. ESLint then:

- **fails every report of a rule in a file when the file has more than its count**, and a file that is not in
  the baseline has a count of 0;
- **fails when a file has fewer than its count**: "There are suppressions left that do not occur anymore". Lower
  the baseline in the same commit with the command `pnpm lint` ran, plus `--prune-suppressions`. Pruning only
  lowers.

`tools/eslint/escapes/ratchet.mjs` closes what ESLint leaves open. In `pnpm lint` it fails an entry of a rule that
is not one of the table above or of the size rules (`docs/size.md`, held by the same baseline), and an entry of a file that no longer exists. In CI's `check` job it compares the
baseline of the pull request with the base: a count that grows fails, `--suppress-all` included, and a file that
moves keeps its count only when the rule's total does not grow.

Never run `--suppress-all` or `--suppress-rule` to make a report go away: the check fails it, and the diff shows
it.

## An exception

A remaining escape that cannot be fixed yet is an exception on its line, with a reason, an end at most 90 days
ahead, and the owner's approval asked in the pull request:

```ts
// eslint-disable-next-line no-console -- the program prints its report; until 2027-01-31, approved by the owner
```

The rule fails it after the date. `react-hooks`, `import-layers`, `escapes`, `comments` and `size` rules are never
disabled. A rule that needs many exceptions is the wrong rule: say so in the pull request instead.

## The typed wrappers

Each library object that the types do not describe is declared once, and every caller goes through it:

| Library                                 | Module                                        | What it declares                                                                               |
| --------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `@react-three/fiber`'s default controls | `apps/web/src/controls/orbit.ts`              | `useOrbitControls()`, `orbitControls(state.controls)`: drei's orbit controls, or a clear error |
| `three-gpu-pathtracer`                  | `apps/web/src/render-mode/pathtracer.ts`      | `useMegakernel()` and the denoiser slot, checked when the tracer is made; `withoutDenoiser()`  |
| `three`'s `Scene.onBeforeRender`        | `apps/web/src/beautiful/scene-hook.ts`        | `beforeSceneRender()`: the render target three passes to a scene's hook, and the undo          |
| `n8ao`                                  | `apps/web/src/beautiful/n8ao.d.ts`            | the pass, with the render targets it keeps                                                     |
| WebXR raw camera access                 | `apps/web/src/android-measure/xr-camera.d.ts` | `XRView.camera`, `XRWebGLBinding.getCameraImage()`                                             |

A web API that the DOM types already describe needs no wrapper: `CompressionStream` takes a
`ReadableStream<Uint8Array<ArrayBuffer>>`, `ImageCapture` is a global, and a constructor's optional static
(`DeviceOrientationEvent.requestPermission`) is found with a type guard.

## Branded ids

An id that names one kind of thing carries a zod brand (`packages/shared/src/model/dimensions.ts`,
`catalog/ids.ts`), so a string or the id of another kind does not fit where it is meant: `HomeId`, `LevelId`,
`RoomId`, `WallId`, `OpeningId`, `PlacementId`, `UseId`, `PhotoId`, `PhotoRequestId`, `GeneratedImageId` and
`TypeId`. An opening and a placement are uses: `OpeningId` and `PlacementId` carry the `UseId` brand too, so
they fit where a `UseId` is meant and not the other way round. A note's `Subject` is a union on its `kind`, and a
note on a use needs its `homeId`.

The brand is a type only: the wire format and the JSON Schema are those of `Id`. A value gets the brand by a parse:
the route and request schemas of `@my-home/shared`, the parsed columns (`textOf('room_id', RoomId)`), or
`RoomId.parse()` / `RoomId.safeParse()` where a string comes from elsewhere (a test literal, a setting, a stored
receipt). A catalogue type id in code is written `typeId('door.interior')`, which the compiler checks against the
catalogue; `brandTypeId()` brands a string that is checked at runtime. A module that may import `@my-home/shared`
only as types (a Vite plugin loads it, or a small bundle) names them with `CatalogTypeName`, the same ids without
the brand. A lookup keyed by a string from outside is a `Map<string, …>`. Never cast to a brand.

## What to do with a report

- **A library object that has no type for what the code uses**: one module declares what is used, checks it at
  runtime and fails with a clear message when an upgrade removes it. Every caller imports the module.
- **Data from outside** (the api, the storage, a message, a file): parse it with its schema of `@my-home/shared`.
- **A value of a union**: a type guard or an `in` check, not a cast.
- **A fake in a test**: a typed builder in `apps/web/src/test/` that returns the full type, so a fake that lacks a
  member the code starts to use fails to compile.
- **An index that may be out of range** (`noUncheckedIndexedAccess` is on): check it, or iterate the values
  instead of the indices.
