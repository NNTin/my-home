# Testing: property tests

A property test states what holds for every input and lets [fast-check](https://fast-check.dev) look for an input where
it does not. When it finds one, fast-check shrinks it to a small counterexample.

## Writing a property

```ts
import fc from 'fast-check';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';

it('gives every route back from its path', () => {
  fc.assert(
    fc.property(route, (any) => {
      expect(parseRoute(pathOf(any))).toEqual(any);
    }),
    propertyConfig(),
  );
});
```

- Pass `propertyConfig()` to every `fc.assert`. Pass `propertyConfig('pglite')` for a property that writes through
  PGlite, because those runs are slow.
- Put arbitraries more than one package needs in
  [`packages/shared/test-fixtures/arbitraries.ts`](../packages/shared/test-fixtures/arbitraries.ts), beside
  [`property.ts`](../packages/shared/test-fixtures/property.ts). An arbitrary only one test needs stays in that test.
- The first examples are the route round trip
  ([`apps/web/src/routing/routes.property.test.ts`](../apps/web/src/routing/routes.property.test.ts)) and the OAuth
  scope parameter ([`packages/shared/src/access/scopes.test.ts`](../packages/shared/src/access/scopes.test.ts)).
- A model-based test runs `fc.commands` on fake timers and lets `fc.scheduler` decide when each fake api call answers:
  [`apps/web/src/save/drafts.property.test.ts`](../apps/web/src/save/drafts.property.test.ts) and
  [`apps/web/src/placements/sync.property.test.ts`](../apps/web/src/placements/sync.property.test.ts). Finish with
  the network healed and every timer run, then check the end state.

## Seeds and runs

| `PROPERTY_SEED`  | Where                  | Seed              | Runs: pure / PGlite |
| ---------------- | ---------------------- | ----------------- | ------------------- |
| unset            | pull requests, locally | 528, fixed        | 100 / 20            |
| `random`         | the nightly            | a new one per run | 1000 / 200          |
| an integer, `-7` | replaying a night      | that seed         | 1000 / 200          |

A pull request always runs the same inputs, so its result never depends on luck. The nightly job `properties` in
[`nightly.yml`](../.github/workflows/nightly.yml) runs every vitest suite with `PROPERTY_SEED=random`. A failed property
prints `seed: …, path: "…"` and its counterexample, and the job copies those lines into the run summary.

## Turning a nightly counterexample into a fixed example

1. Replay it: `PROPERTY_SEED=<seed> pnpm --filter <package> exec vitest run <file>`.
2. Fix the cause.
3. Keep the counterexample, so that every pull request runs it from then on:

   ```ts
   fc.assert(property, { ...propertyConfig(), examples: [['/catalog/openings/']] });
   ```

   Each `examples` entry is the tuple of the property's arguments.

## The CI budget

All property tests together add at most about 30 s to `pnpm test` on a pull request. A property that needs more
belongs in the nightly: give it fewer runs on pull requests, or lighter inputs.

The three older harnesses keep their own random generators and fixed seeds:
`apps/web/src/catalog/properties.test.ts` (with `apps/web/src/test/pieces/`), `apps/web/src/builder/generated.test.ts`
and `apps/web/src/editor/operations.property.test.ts`.
