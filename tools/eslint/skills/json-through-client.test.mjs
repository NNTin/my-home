import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('json-through-client');

describe('skills/json-through-client', () => {
  it("fails the env-status that read a run's fields from gh's output by hand", () => {
    const before = `
      const out = await capture('gh', ['run', 'list', '--json', 'databaseId,status,conclusion']);
      const [run] = JSON.parse(out) as { databaseId: number; status: string; conclusion: string }[];`;
    assert.deepEqual(lint(before).length, 1);
    assert.match(
      lint(before)[0],
      /jsonOf\(schema, text\) in my-home-environments\/src\/client\/json\.ts/,
    );
  });

  it('passes the same read through a schema, where a missing conclusion is null and not a shifted field', () => {
    const after = `
      const runs = await ghJson(Runs, ['run', 'list', '--json', 'databaseId,status,conclusion']);
      const pose = jsonOf(PoseFile, text);`;
    assert.deepEqual(lint(after), []);
  });
});
