import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { manualClock } from '../test/manualClock';
import { createScope, latestWins, type Scope } from './scope';

type Command =
  | { kind: 'child'; of: number }
  | { kind: 'after'; in: number; ms: number }
  | { kind: 'end'; which: number }
  | { kind: 'advance'; ms: number };

const commandArb: fc.Arbitrary<Command> = fc.oneof(
  fc.record({ kind: fc.constant('child' as const), of: fc.nat() }),
  fc.record({
    kind: fc.constant('after' as const),
    in: fc.nat(),
    ms: fc.integer({ min: 0, max: 50 }),
  }),
  fc.record({ kind: fc.constant('end' as const), which: fc.nat() }),
  fc.record({ kind: fc.constant('advance' as const), ms: fc.integer({ min: 0, max: 60 }) }),
);

describe('a tree of scopes on any sequence of timers, children and ends', () => {
  it('never runs a timer of a scope that has ended, and ending a scope ends everything below it', async () => {
    await fc.assert(
      fc.property(fc.array(commandArb, { maxLength: 60 }), (commands) => {
        const { clock, advance } = manualClock();
        const scopes: { scope: Scope; parent: number | undefined }[] = [
          { scope: createScope(clock), parent: undefined },
        ];
        const pick = (n: number) => n % scopes.length;
        const below = (index: number): number[] =>
          scopes.flatMap((entry, i) => (entry.parent === index ? [i, ...below(i)] : []));
        for (const command of commands) {
          if (command.kind === 'child') {
            const of = pick(command.of);
            scopes.push({ scope: scopes[of]?.scope.child() ?? createScope(clock), parent: of });
          } else if (command.kind === 'after') {
            const owner = scopes[pick(command.in)]?.scope;
            owner?.after(command.ms, () => expect(owner.ended).toBe(false));
          } else if (command.kind === 'end') {
            const which = pick(command.which);
            scopes[which]?.scope.end();
            for (const i of below(which)) expect(scopes[i]?.scope.ended).toBe(true);
          } else advance(command.ms);
        }
        advance(1000);
      }),
      propertyConfig('pure'),
    );
  });
});

describe('latest wins', () => {
  it('has at most one live run, whatever starts and ends', async () => {
    await fc.assert(
      fc.property(fc.array(fc.boolean(), { maxLength: 40 }), (starts) => {
        const made: Scope[] = [];
        const runs = latestWins(() => {
          const scope = createScope();
          made.push(scope);
          return scope;
        });
        for (const start of starts) {
          if (start) runs.start();
          else runs.end();
          expect(made.filter((s) => !s.ended).length).toBeLessThanOrEqual(1);
          expect(made.slice(0, -1).every((s) => s.ended)).toBe(true);
        }
      }),
      propertyConfig('pure'),
    );
  });
});
