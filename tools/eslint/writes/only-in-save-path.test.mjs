import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('only-in-save-path');

const THE_PAGE_PUT_THE_WHOLE_HOME_IT_HAD_LOADED = `
import { fetchHome, photosApi, saveHome } from './api';

function Viewer({ model }: Props) {
  const [declination, setDeclination] = useState(() => magneticDeclinationOf(model.building));
  const saveDeclination = async (degrees: number, source: DeclinationSource) => {
    const saved = await saveHome({
      ...model,
      building: { ...model.building, magneticDeclination: { value: degrees, source } },
    });
    setDeclination(magneticDeclinationOf(saved.building));
  };
}
`;

const A_4XX_NEVER_LEFT_PENDING = `
import { ApiRequestError } from '../api';

export class PlacementSync {
  private async loop() {
    for (;;) {
      const op = this.pending()[0];
      if (!op) return;
      try {
        await this.perform(op);
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 409) {
          await this.reload(op.id);
        } else {
          this.fail(err);
          return;
        }
      }
    }
  }

  private async perform(op: PendingOp) {
    const { api, homeId } = this.options;
    if (op.op === 'delete') {
      this.remember(await api.remove(homeId, op.id, op.baseVersion));
      return;
    }
    this.remember(await api.update(homeId, op.id, { version: op.baseVersion, ...body }));
  }
}
`;

const THE_SAVE_PATH_DECIDES = `
import { homeSettingsApi, notesApi, usesApi, type PlacementsApi } from '../api';
import { attempt, saveLoop, savedOrThrow, work } from '../save';

export class PlacementSync {
  constructor(private readonly options: SyncOptions) {
    this.loop = saveLoop({ retryMs: 5000, next: () => this.next() });
  }

  private work(op: PendingOp) {
    return work({
      run: async () => {
        const { api, homeId } = this.options;
        this.remember(await api.update(homeId, op.id, { version: op.baseVersion, ...body }));
      },
      changed: () => this.reload(op.id),
      refused: () => this.revert(op.id),
    });
  }

  private async reload(id: string) {
    const { items } = await this.options.api.list(this.options.homeId);
    return items.find((p) => p.id === id);
  }
}

const saveDeclination = async (degrees: number) => {
  const { version } = await homeSettingsApi.get(homeId);
  return savedOrThrow(await attempt(() => homeSettingsApi.put(homeId, { version, degrees })));
};

const add = async () => {
  const { failure } = await attempt(() => notesApi.create({ subject, body: text.trim() }));
  if (failure) setError(failure.message);
};

const history = await usesApi.history(homeId, useId, scope.signal);
`;

describe('writes/only-in-save-path', () => {
  it('fails the viewer that PUT the whole home it had loaded', () => {
    const messages = lint(THE_PAGE_PUT_THE_WHOLE_HOME_IT_HAD_LOADED, 'Viewer.tsx');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^saveHome\(…\) writes outside the save path/);
    assert.match(messages[0], /attempt\(\(\) => saveHome\(…\)\)/);
    assert.match(messages[0], /apps\/web\/src\/save/);
  });

  it('fails the placement sync whose own loop retried a 4xx for ever', () => {
    const messages = lint(A_4XX_NEVER_LEFT_PENDING, 'sync.ts');
    assert.equal(messages.length, 2);
    assert.match(messages[0], /^api\.remove\(…\) writes outside the save path/);
    assert.match(messages[1], /^api\.update\(…\) writes/);
    assert.match(messages[1], /saveLoop\(\{ next \}\) with work\(\{ run, changed, refused \}\)/);
  });

  it('passes writes handed to the save path, and reads anywhere', () => {
    assert.deepEqual(lint(THE_SAVE_PATH_DECIDES, 'sync.ts'), []);
  });

  it('fails a fetch that writes, and passes one that reads', () => {
    const messages = lint(
      `await fetch(\`/api/homes/\${id}\`, { method: 'PUT', body: JSON.stringify(model) });`,
    );
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^fetch with PUT outside apps\/web\/src\/api\/index\.ts/);
    assert.match(messages[0], /never writes a whole home/);
    assert.equal(lint('await fetch(url, init);').length, 1);
    assert.deepEqual(lint(`await fetch('/api/health/live', { signal }); await fetch(url);`), []);
  });

  it('fails a write through an api that was handed in, outside the save path', () => {
    assert.equal(lint('const photo = await api.upload(homeId, meta, blob);').length, 1);
    assert.equal(lint('await this.options.api.restore(homeId, id);').length, 1);
    assert.equal(lint('await photosApi.purge(id);').length, 1);
    assert.deepEqual(lint('await api.list(homeId); photosApi.imageUrl(id);'), []);
    assert.deepEqual(lint('generatedImagesApi.textureUrl(id);'), []);
    assert.deepEqual(
      lint(`import { deployedCommit } from '../api'; await deployedCommit(scope.signal);`),
      [],
    );
  });

  it('does not take a function of another module for the save path', () => {
    assert.equal(
      lint(`import { attempt } from './tries'; await attempt(() => notesApi.remove(id));`).length,
      1,
    );
  });
});
