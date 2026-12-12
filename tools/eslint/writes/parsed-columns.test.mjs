import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('parsed-columns');

const A_HISTORY_TABLE_READ_BY_CAST = `
import type { UseState } from '@my-home/shared';
import { jsonb, pgSchema, text } from 'drizzle-orm/pg-core';

export const userdata = pgSchema('userdata');

export const history = userdata.table('history', {
  id: text('id').primaryKey(),
  useKind: text('use_kind').$type<'placement' | 'opening'>().notNull(),
  before: jsonb('before').$type<UseState | null>(),
});
`;

const THE_HISTORY_TABLE_PARSED = `
import { UseKind, UseState } from '@my-home/shared';
import { pgSchema, text } from 'drizzle-orm/pg-core';
import { columnsOf } from './columns';

export const userdata = pgSchema('userdata');
const historyColumns = columnsOf('userdata.history');

export const history = userdata.table('history', {
  id: text('id').primaryKey(),
  useKind: historyColumns.textOf('use_kind', UseKind).notNull(),
  before: historyColumns.jsonbOf('before', UseState),
});
`;

describe('writes/parsed-columns', () => {
  it('fails a jsonb column and every .$type<…>() of a schema', () => {
    const messages = lint(A_HISTORY_TABLE_READ_BY_CAST, 'userdata-schema.ts');
    assert.equal(messages.length, 3);
    assert.match(messages[0], /^A schema does not type a column with \.\$type/);
    assert.match(messages[1], /^A schema does not declare a bare jsonb column/);
    assert.match(messages[2], /^A schema does not type a column with \.\$type/);
    assert.match(messages[1], /columnsOf in apps\/api\/src\/db\/columns\.ts/);
  });

  it('passes the columns of columnsOf', () => {
    assert.deepEqual(lint(THE_HISTORY_TABLE_PARSED, 'userdata-schema.ts'), []);
  });
});
