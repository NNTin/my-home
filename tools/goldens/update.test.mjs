import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FILES, command, main } from './update.mjs';

describe('pnpm goldens:update', () => {
  it('runs both golden files with -u as the last word', () => {
    const [program, args] = command([]);
    assert.equal(program, 'pnpm');
    assert.deepEqual(args.slice(-3), [...FILES, '-u']);
  });

  it('refuses a file after it, which vitest would take as the only file to run', () => {
    assert.throws(() => command(['src/views']), /takes no arguments \(got: src\/views\).*-u last/);
  });

  it('refuses the old order, -u before the files', () => {
    const errors = [];
    const spawned = [];
    const status = main(['-u', 'src/catalog/golden.test.ts'], {
      error: (message) => errors.push(message),
      spawn: (...call) => spawned.push(call),
    });
    assert.equal(status, 2);
    assert.deepEqual(spawned, []);
    assert.match(errors[0], /pnpm --filter @my-home\/web exec vitest run <files>/);
  });

  it("passes on vitest's exit status", () => {
    assert.equal(main([], { spawn: () => ({ status: 1 }) }), 1);
    assert.equal(main([], { spawn: () => ({ status: 0 }) }), 0);
  });
});
