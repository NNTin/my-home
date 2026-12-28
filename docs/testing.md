# Testing: property tests

A property test states what holds for every input and lets [fast-check](https://fast-check.dev) look for an input where
it does not. When it finds one, fast-check shrinks it to a small counterexample.

## Before a push

A push to a pull request starts a run of about 13 minutes without browser checks: `develop`'s run has them, after the
merge ([ci.md](ci.md#from-develop-to-main)), and what fails there fails for everyone. The commit hook lints the
staged files with the plain ESLint config only, so run what your change needs, heavy ones through `ao-heavy`. Each
takes less than a minute on this machine:

| Your change                                     | Run                                                                                                                                                                                                                                    |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any TypeScript, tests included                  | `tsc` of the package, and `pnpm exec eslint -c eslint.types.config.js <files> --suppressions-location eslint-suppressions.types.json`                                                                                                  |
| Code in a folder                                | that folder's tests, not only the test files you edited                                                                                                                                                                                |
| `data/homes`, a catalogue type, a shared schema | `pnpm goldens:update` and read its diff; the tests of `packages/shared/src/model`, `apps/web/src/catalog-page` and `apps/web/src/piece-page`                                                                                           |
| A schema of the home model or of a route        | `pnpm schema:generate` (the home model's JSON schema) and `pnpm openapi:generate` (the api's OpenAPI document); commit what changed                                                                                                    |
| A new lazy chunk                                | its entry in `lazy` (`tools/eslint/layers.mjs`), its name in `LAZY_CHUNKS` (`apps/web/src/published/states.ts`), its `chunkLoaded` call and its budget in `apps/web/bundle-budget.json`; then `apps/web/src/published/entries.test.ts` |
| A three.js element new to the app's JSX         | its class in `apps/web/src/controls/elements.ts` (the build of `check` fails on a list that differs), and `Canvas` from `controls/Canvas`; then `apps/web/src/controls/Canvas.test.ts`                                                 |
| An assertion added to or renamed in a check     | its row in `.claude/skills/my-home-environments/src/checks/inventory.json`; then `.claude/skills/my-home-environments/src/checks/inventory.test.ts`                                                                                    |
| More code in a chunk                            | no build: the job `bundle` of `develop`'s last run prints each chunk's size and budget                                                                                                                                                 |

A bundle budget (a chunk, `viewer.html`) that `bundle` fails on `develop` is raised by a pull request of its own
from `develop`, measured, with the reason and the numbers before and after ([hud.md](design/hud.md), Raising a
budget); the code grows. The draw calls and a counted perf budget are not raised to make room: report them.

## A measurement only another device can make

Add a lazy page that prints paste-ready markdown, like `/?render=measure`, and never fake its numbers.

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

A pull request always runs the same inputs, so its result never depends on luck, and a counterexample there fails
it. The nightly job `properties` in [`nightly.yml`](../.github/workflows/nightly.yml) runs every vitest suite with
`PROPERTY_SEED=random`, every package even after one failed. It is a finder, not a gate: see
[a finding of the nightly](#a-finding-of-the-nightly).

## When the nightly runs

`nightly.yml` has no schedule on GitHub: its cron fired 14 to 15 hours late, in the afternoon, while agents load
the NUC that hosts staging, and the night's checks on staging timed out against it. The NUC starts the night
instead: an Orchestrator automation of the project runs [`tools/ci/nightly-on-nuc.sh`](../tools/ci/nightly-on-nuc.sh)
at 02:30 Europe/Berlin. The script takes the shared heavy-job slot (`ao-heavy`), dispatches `nightly.yml` on `main`,
and holds the slot until the run ends, so no other heavy job on the NUC runs during the night. Its last line is the
night's result and the run's address (`nightly pass https://github.com/…/actions/runs/<id>`, or `not-counted`, or
`fail`), read from the run's job `night` ([`ci.md`](ci.md#what-a-nights-result-means)). It exits 0 only on a pass,
6 on a night that was not counted and 1 on a failed one. A night started by hand (`gh workflow run nightly.yml`)
does not take the slot, and one started on a branch runs `properties` and `mutation` only.

## A finding of the nightly

A random seed reaches bugs that are weeks old: one needed 905 cases, after nine nights had passed. So a
counterexample of the night is a finding with an issue, not a red night that stops the day's work.

- A test that failed with a fast-check counterexample opens the issue `[property] <package>: <test name>`
  (`[property] web: the wall faces › cover every wall once`). The same property found again comments on its open
  issue instead of opening another.
- The issue holds the seed, the path, the shrunk counterexample, the commit, the run and the replay command.
  Strings of `data/homes` that are no id (names, descriptions, notes) are left out of it; the seed gives them back.
- The lane `properties` then reads `found 1` in the night's table, with the issue, and the night still passes.
- Anything else that failed is no finding and fails the lane: a timeout, a test that failed without a
  counterexample, a file that did not load, a package that failed without a report, an issue that could not be
  written.
- A night dispatched on a branch opens no issue: a finding there fails the lane, like on a pull request.
- A finding open for more than 7 days fails the night (`limitDays` in
  [`night-findings.json`](../.claude/skills/my-home-environments/scripts/night-findings.json), with its reason).

Each package's vitest config spreads `propertyReport()` into `test`: with `PROPERTY_REPORTS` set it writes the JSON
report the job reads.

Fixing one:

1. Replay it with the command in the issue: `PROPERTY_SEED=<seed> pnpm --filter <package> exec vitest run <file>`.
2. Fix the cause.
3. Keep the counterexample, so that every pull request runs it from then on:

   ```ts
   fc.assert(property, { ...propertyConfig(), examples: [['/catalog/openings/']] });
   ```

   Each `examples` entry is the tuple of the property's arguments.

4. Close the issue with that pull request (`Fixes #<issue>`). A property that fails again later opens a new one.

## Mutation testing

Mutation testing changes the code one small step at a time (a condition to `true`, a string to `""`) and runs the
tests: a change no test notices is a surviving mutant, behaviour nothing checks.

| Where          | What runs                                                                                                                                                                           |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a pull request | the job `mutation` in `pr.yml`: every target it changes, in full, **blocking** below the target's floor; and `check` refuses a floor in `tools/mutation/floors.json` that went down |
| locally        | nothing: mutation runs in CI only                                                                                                                                                   |
| the nightly    | the job `mutation` in [`nightly.yml`](../.github/workflows/nightly.yml): every target, the backstop and the trend                                                                   |

The targets are in [`tools/mutation/targets.mjs`](../tools/mutation/targets.mjs): the files to mutate, the tests that
kill them, and whether they need Postgres. Each has a Stryker config (`tools/mutation/<target>.stryker.mjs`) and a
vitest config in its package (`<package>/mutation/<target>.vitest.mts`, which merges the package's own). All of them
run two workers, `perTest` coverage, `ignoreStatic` and no type checker, and every run tests every mutant: Stryker's
incremental mode keeps a result while the killing test's own text is unchanged, so a weakened helper or fixture would
stay hidden. Stryker mutates in place only on the runner's checkout and
with `MUTATION_IN_PLACE=1` in a `/tmp` copy; elsewhere it works in a sandbox, where a test that imports from another
package cannot run. On Postgres each Stryker worker gets a database of its own (`<database>_worker_<n>`,
`apps/api/mutation/worker-database.ts`), so one worker's clears and inserts never reach another's assertions.

Each run's summary shows the target's score and its surviving mutants (file and line, mutator, replacement); the
nightly also keeps the report as the artifact `mutation-<target>` for 30 days. The same code scores the same every
time, so a floor is the measured score, rounded down to two decimals. Floors only go up: raise one in the pull request
whose run beats it. A mutant that cannot change behaviour is excluded in the target's config, with a `mutate` range or
`excludedMutations`, never by a comment in the code. A run that did not finish fails like a score below the floor.

On a pull request, `mutation-plan` (`tools/mutation/changed.mjs --plan`) runs a target in full when any of these
changes:

- a file it mutates, or a file its `tests` match;
- its entry in `targets.mjs`, or anything else that changes the config Stryker gets (`mutate`, `excludedMutations`, a
  shared option);
- its `tools/mutation/<target>.stryker.mjs` or its vitest config;
- its floor. A new target runs too.

The diff runs from the merge base with the pull request's base, the stack's base at the top of a stack, and
`origin/<default branch>` when the event has no stack but a base other than the default branch (a stack top's first
run), the rule `baseOf` in `changed.mjs` decides with.

So a night below a floor means the selection missed a change, such as one to a module the target only imports, a test
helper or a dependency, or that two pull requests crossed the floor only together. A missed change is a CI bug: extend
`runsInFull` in `changed.mjs` in its own pull request, and kill the mutants there or in a second one. Never lower the
floor.

A target is added in `targets.mjs`, with its two configs, a floor and a matrix entry in the job;
`node tools/mutation/ratchet.mjs` (in `pnpm lint`) checks that the four agree.

## The CI budget

All property tests together add at most about 30 s to `pnpm test` on a pull request. A property that needs more
belongs in the nightly: give it fewer runs on pull requests, or lighter inputs.

Three harnesses keep their own random generators and fixed seeds:
`apps/web/src/catalog/properties.test.ts` (with `apps/web/src/test/pieces/`), `apps/web/src/builder/generated.test.ts`
and `apps/web/src/editor/operations.property.test.ts`.
