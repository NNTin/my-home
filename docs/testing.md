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
  [`apps/web/src/placements/sync.property.test.ts`](../apps/web/src/placements/sync.property.test.ts). Finish with
  the network healed and every timer run, then check the end state.

## Seeds and runs

| `PROPERTY_SEED`  | Where                  | Seed              | Runs: pure / PGlite |
| ---------------- | ---------------------- | ----------------- | ------------------- |
| unset            | pull requests, locally | 528, fixed        | 100 / 20            |
| `random`         | the nightly            | a new one per run | 1000 / 200          |
| an integer, `-7` | replaying a night      | that seed         | 1000 / 200          |

A property that runs ten times the cases needs ten times the time: give a PGlite property's `it` the timeout
`propertyTimeout(15_000)`, which is 15 s on a pull request and 150 s in the nightly. A case that is slow on its own
is a finding; the timeout grows only with the number of runs.

A pull request always runs the same inputs, so its result never depends on luck. The nightly job `properties` in
[`nightly.yml`](../.github/workflows/nightly.yml) runs every vitest suite with `PROPERTY_SEED=random`. A failed property
prints `seed: …, path: "…"` and its counterexample, and the job copies those lines into the run summary.

## When the nightly runs

`nightly.yml` has no schedule on GitHub: its cron fired 14 to 15 hours late, in the afternoon, while agents load
the NUC that hosts staging, and the night's checks on staging timed out against it. The NUC starts the night
instead: an Orchestrator automation of the project runs [`tools/ci/nightly-on-nuc.sh`](../tools/ci/nightly-on-nuc.sh)
at 02:30 Europe/Berlin. The script takes the shared heavy-job slot (`ao-heavy`), dispatches `nightly.yml` on `main`,
and holds the slot until the run ends, so no other heavy job on the NUC runs during the night. Its last line is the
result and the run's address (`nightly success https://github.com/…/actions/runs/<id>`); it exits 0 only on a green
night. A night started by hand (`gh workflow run nightly.yml`) does not take the slot.

## Turning a nightly counterexample into a fixed example

1. Replay it: `PROPERTY_SEED=<seed> pnpm --filter <package> exec vitest run <file>`.
2. Fix the cause.
3. Keep the counterexample, so that every pull request runs it from then on:

   ```ts
   fc.assert(property, { ...propertyConfig(), examples: [['/catalog/openings/']] });
   ```

   Each `examples` entry is the tuple of the property's arguments.

## Mutation testing

Mutation testing changes the code one small step at a time (a condition to `true`, a string to `""`) and runs the
tests: a change no test notices is a surviving mutant, behaviour nothing checks.

| Where          | What runs                                                                                                                                                                                                                                |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a pull request | the job `mutation` in `ci.yml`: the lines it changes in a target file, reported, never blocking; a target whose tests it changes, in full, against its floor; and `check` refuses a floor in `tools/mutation/floors.json` that went down |
| locally        | one target at a time in a `/tmp` copy, through the heavy queue: `MUTATION_IN_PLACE=1 stryker run`                                                                                                                                        |
| the nightly    | the job `mutation` in [`nightly.yml`](../.github/workflows/nightly.yml): every target                                                                                                                                                    |

The targets are in [`tools/mutation/targets.mjs`](../tools/mutation/targets.mjs): the files to mutate, the tests that
kill them, and whether they need Postgres. Each has a Stryker config (`tools/mutation/<target>.stryker.mjs`) and a
vitest config in its package (`<package>/mutation/<target>.vitest.mts`, which merges the package's own). All of them
run two workers, `perTest` coverage and `incremental`, with one incremental file per target kept in the Actions cache
from night to night, `ignoreStatic` and no type checker. Stryker mutates in place only on the runner's checkout and
with `MUTATION_IN_PLACE=1` in a `/tmp` copy; elsewhere it works in a sandbox, where a test that imports from another
package cannot run. On Postgres each Stryker worker gets a database of its own (`<database>_worker_<n>`,
`apps/api/mutation/worker-database.ts`), so one worker's clears and inserts never reach another's assertions.

Each night's summary shows every target's score and its surviving mutants (file and line, mutator, replacement), and
the report stays as the artifact `mutation-<target>` for 30 days. A score below its floor fails the night from
2026-12-27 (`reportOnlyUntil`); until then it is only reported. Floors only go up: raise a floor in a pull request when
the nights beat it. A mutant that cannot change behaviour is excluded in the target's config, with a `mutate` range or
`excludedMutations`, never by a comment in the code.

On a pull request that changes a target file, `mutation-plan` turns its diff into Stryker line ranges
(`tools/mutation/changed.mjs --plan`), and `mutation` runs Stryker on only those lines, starting from the nightly's
incremental file of `main`, two workers, at most 9 minutes. The summary lists the survivors on the changed lines and
the time it took. It never fails the pull request; whether it ever blocks is decided once the nightly floors have held
for four weeks.

A pull request that changes a target's tests (a file its `tests` match, before or after, its test list in
`targets.mjs`, or its vitest config; a new target too) runs that target in full instead, in the same job and budget,
and judges its score against its floor like the nightly: reported only until `reportOnlyUntil`, blocking from then on,
and a run that did not finish counts as below its floor. The diff runs from the merge base with the pull request's base,
the stack's base at the top of a stack, and `origin/<default branch>` when the event has no stack but a base other
than the default branch (a stack top's first run), the rule `docs-only.ts` decides with (`baseOf`).

A target is added in `targets.mjs`, with its two configs, a floor and a matrix entry in the job;
`node tools/mutation/ratchet.mjs` (in `pnpm lint`) checks that the four agree.

## The CI budget

All property tests together add at most about 30 s to `pnpm test` on a pull request. A property that needs more
belongs in the nightly: give it fewer runs on pull requests, or lighter inputs.

The three older harnesses keep their own random generators and fixed seeds:
`apps/web/src/catalog/properties.test.ts` (with `apps/web/src/test/pieces/`), `apps/web/src/builder/generated.test.ts`
and `apps/web/src/editor/operations.property.test.ts`.
