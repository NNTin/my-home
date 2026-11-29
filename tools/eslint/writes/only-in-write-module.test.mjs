import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('only-in-write-module');

const FIRST_OVERRIDE_LOCKED_NOTHING_SO_TWO_PUTS_BOTH_INSERTED = `
export function openingOverrideStore(db: Db) {
  return {
    async put(homeId: string, useId: string, input: Input, actor: HistoryActor) {
      const row = await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(openingOverrides)
          .where(and(eq(openingOverrides.homeId, homeId), eq(openingOverrides.useId, useId)))
          .for('update');
        const currentVersion = current?.version ?? 0;
        if (currentVersion !== input.version) {
          throw conflict(\`Version \${input.version} is stale\`, currentVersion, ['version']);
        }
        const [written] = current
          ? await tx
              .update(openingOverrides)
              .set({ params: input.params, version: current.version + 1, updatedAt: new Date() })
              .where(and(eq(openingOverrides.homeId, homeId), eq(openingOverrides.useId, useId)))
              .returning()
          : await tx
              .insert(openingOverrides)
              .values({ homeId, useId, typeId: type.id, params: input.params })
              .returning();
        await recordHistory(tx, { homeId, useId, useKind: 'opening', action: 'update', actor });
        return written;
      });
      return toOpeningOverride(row);
    },
  };
}
`;

const THE_FIX_BY_HAND_REPEATED_IN_FIVE_STORES = `
const [written] = await tx
  .insert(homeSettings)
  .values({ homeId, magneticDeclination: declination })
  .onConflictDoNothing()
  .returning();
`;

const THE_STORE_STATES_WHAT_CHANGES = `
export function openingOverrideStore(db: Db) {
  return {
    async put(homeId: string, useId: string, input: Input, actor: HistoryActor) {
      const row = await versionedWrite(db, {
        table: openingOverrides,
        row: and(eq(openingOverrides.homeId, homeId), eq(openingOverrides.useId, useId))!,
        expected: input.version,
        words: WORDS,
        within: (tx) => requireHome(tx, homeId),
        absent: 'first write',
        change: (current) =>
          current
            ? { set: { typeId: type.id, params: input.params } }
            : { insert: { homeId, useId, typeId: type.id, params: input.params } },
        record: (tx, current, written) =>
          recordHistory(tx, { homeId, useId, useKind: 'opening', action: 'update', actor }),
      });
      return toOpeningOverride(row!);
    },
    async lockState(tx: Tx, homeId: string, useId: string) {
      const [row] = await lockRows(tx, openingOverrides, eq(openingOverrides.homeId, homeId));
      return row;
    },
  };
}
`;

describe('writes/only-in-write-module', () => {
  it('fails the first opening-override store, whose lock held nothing for a first write', () => {
    const messages = lint(FIRST_OVERRIDE_LOCKED_NOTHING_SO_TWO_PUTS_BOTH_INSERTED, 'store.ts');
    assert.equal(messages.length, 2);
    assert.match(messages[0], /^\.transaction\( outside apps\/api\/src\/write\/index\.ts/);
    assert.match(messages[0], /versionedWrite\(db, \{ table, row, expected, within, absent/);
    assert.match(
      messages[1],
      /^\.for\('update'\) outside .*locks nothing when the row is not there/,
    );
    assert.match(messages[1], /lockRows\(tx, table, where\)/);
  });

  it('fails the conflict clause that fixed it by hand, and names what does it', () => {
    const messages = lint(THE_FIX_BY_HAND_REPEATED_IN_FIVE_STORES, 'store.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^\.onConflictDoNothing\( outside/);
    assert.match(messages[0], /insertIfAbsent\(tx, table, values\).*absent: 'first write'/);
    assert.equal(
      lint('await tx.insert(t).values(v).onConflictDoUpdate({ target, set });').length,
      1,
    );
  });

  it('passes the store that states the change and leaves the steps to the module', () => {
    assert.deepEqual(lint(THE_STORE_STATES_WHAT_CHANGES, 'store.ts'), []);
  });

  it('fails a snapshot opened by hand, and passes a for loop and a for of another kind', () => {
    assert.equal(
      lint(`await db.transaction(run, { isolationLevel: 'repeatable read' });`, 'route.ts').length,
      1,
    );
    assert.deepEqual(lint('for (const row of rows) use(row); label.for(3);', 'store.ts'), []);
  });
});
