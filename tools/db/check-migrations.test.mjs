import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { main } from './check-migrations.mjs';

let repo = '';
const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
const write = (file, text) => {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  writeFileSync(path.join(repo, file), text);
};
const run = (generate) => {
  const errors = [];
  const logs = [];
  const status = main({
    repo,
    generate,
    error: (line) => errors.push(line),
    log: (line) => logs.push(line),
  });
  return { status, errors: errors.join('\n'), logs: logs.join('\n') };
};
const writes = (files) => () => {
  for (const [file, text] of Object.entries(files)) write(file, text);
  return { status: 0, stdout: '', stderr: '' };
};

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'check-migrations-'));
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  write('apps/api/drizzle/0000_create_homes.sql', 'create table homes ();\n');
  write('apps/api/drizzle/meta/_journal.json', '{"entries":[0]}\n');
  git('add', '-A');
  git('commit', '-qm', 'one');
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('the migrations check', () => {
  it('passes when drizzle-kit generate writes nothing', () => {
    const result = run(writes({}));
    assert.equal(result.status, 0, result.errors);
    assert.match(result.logs, /matches apps\/api\/src\/db\/schema\.ts/);
  });

  it('fails on a schema change without its migration, naming what generate wrote', () => {
    const result = run(
      writes({
        'apps/api/drizzle/0001_new_column.sql': 'alter table homes add column a text;\n',
        'apps/api/drizzle/meta/_journal.json': '{"entries":[0,1]}\n',
        'apps/api/drizzle/meta/0001_snapshot.json': '{}\n',
      }),
    );
    assert.equal(result.status, 1);
    assert.match(
      result.errors,
      /apps\/api\/drizzle\/0001_new_column\.sql {2}written by drizzle-kit generate/,
    );
    assert.match(result.errors, /apps\/api\/drizzle\/meta\/_journal\.json/);
    assert.match(
      result.errors,
      /run pnpm db:generate and commit what it writes in apps\/api\/drizzle\//,
    );
  });

  it('cannot tell when the folder has changes before it runs', () => {
    write('apps/api/drizzle/0001_draft.sql', 'select 1;\n');
    let ran = false;
    const result = run(() => {
      ran = true;
      return { status: 0 };
    });
    assert.equal(result.status, 2);
    assert.equal(ran, false);
    assert.match(result.errors, /has changes already/);
  });

  it('fails when drizzle-kit generate fails', () => {
    const result = run(() => ({ status: 1, stdout: '', stderr: 'schema.ts: syntax error' }));
    assert.equal(result.status, 2);
    assert.match(result.errors, /drizzle-kit generate failed:\nschema\.ts: syntax error/);
  });
});
