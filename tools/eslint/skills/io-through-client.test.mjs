import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('io-through-client');

describe('skills/io-through-client', () => {
  it('fails the raise-env-issue whose own tool failure was read as a broken environment', () => {
    const before = `
      import { execFileSync } from 'node:child_process';
      const runs = execFileSync('gh', ['run', 'list', '--json', 'conclusion']);
      const live = await fetch(\`https://\${host}/api/health/live\`);
      const { spawn } = await import('child_process');
      const other = require('child_process');
      const again = await globalThis.fetch(url);`;
    const found = lint(before);
    assert.equal(found.length, 5);
    assert.match(
      found[0],
      /ghJson \(gh\.ts\) for gh, runTool, capture and spawnInherit \(tool\.ts\)/,
    );
  });

  it('passes the same calls through the client, which answers a failure as a result', () => {
    const after = `
      import { ghJson } from '../client/gh';
      import { capture } from '../client/tool';
      const runs = await ghJson(Runs, ['run', 'list', '--json', 'conclusion']);
      const page = await api.get('/api/health/live');
      const fetched = cache.fetch(key);`;
    assert.deepEqual(lint(after), []);
  });
});
