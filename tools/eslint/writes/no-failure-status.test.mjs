import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-failure-status');

const EVERY_ERROR_THAT_WAS_NO_CONFLICT_WAS_RETRIED_FOR_EVER = `
class LayoutSaver {
  private async run() {
    try {
      const saved = await this.api.update(this.id, { version: this.version, items: this.draft });
      this.version = saved.version;
      this.set('saved');
    } catch (err) {
      if (err instanceof LayoutConflictError || (err as ApiRequestError).status === 409) {
        this.set('conflict');
        return;
      }
      this.set('offline');
      this.timer = setTimeout(() => void this.run(), this.retryMs);
    }
  }
}
`;

const THE_SYNC_READ_THE_STATUS_ITSELF = `
try {
  await this.perform(op);
} catch (err) {
  if (err instanceof ApiRequestError && (err.status === 409 || err.status === 404)) {
    await this.reload(op.id);
  } else if (err instanceof ApiRequestError && err.status >= 400 && err.status < 500) {
    this.revert(op.id);
  } else {
    this.fail(err);
  }
}
`;

const THE_KIND_IS_READ_ONCE = `
const { failure } = await attempt(() => usesApi.undo(homeId, useId, entry.id));
if (failure?.kind === 'conflict') setUndoError('Changed again later.');

try {
  setEntries((await usesApi.history(homeId, useId, scope.signal)).items);
} catch (err) {
  const failure = failureOf(err);
  if (failure.kind === 'gone') setEntries([]);
  else setError(failure.message);
}

const save = sync.status === 'saved' && response.status === 200 && request.body;
`;

describe('writes/no-failure-status', () => {
  it('fails the layout saver that retried a 400 and a 404 for ever', () => {
    const messages = lint(EVERY_ERROR_THAT_WAS_NO_CONFLICT_WAS_RETRIED_FOR_EVER, 'saver.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^\.status of a caught error outside apps\/web\/src\/api\/index\.ts/);
    assert.match(messages[0], /failureOf\(err\).*attempt\(\(\) => …\) \(apps\/web\/src\/save\)/);
  });

  it('fails the placement sync as it classified the status itself', () => {
    const messages = lint(THE_SYNC_READ_THE_STATUS_ITSELF, 'sync.ts');
    assert.equal(messages.filter((m) => m.startsWith('instanceof ApiRequestError')).length, 2);
    assert.equal(messages.filter((m) => m.startsWith('.status of a caught error')).length, 4);
  });

  it('passes code that switches on the kind, and a status that is no caught error', () => {
    assert.deepEqual(lint(THE_KIND_IS_READ_ONCE, 'History.tsx'), []);
  });

  it('fails the body of a caught error too', () => {
    assert.equal(
      lint('try { a(); } catch (e) { UseConflict.safeParse((e as ApiRequestError).body); }').length,
      1,
    );
  });
});
