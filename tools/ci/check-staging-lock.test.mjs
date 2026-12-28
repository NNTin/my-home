import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findings, main } from './check-staging-lock.mjs';

const ci = (group, queue = 'max') =>
  [
    'jobs:',
    '  publish:',
    '    runs-on: ubuntu-latest',
    '  deploy:',
    '    runs-on: ubuntu-latest',
    '    concurrency:',
    `      group: ${group}`,
    ...(queue ? [`      queue: ${queue}`] : ['      cancel-in-progress: false']),
    '    steps:',
    '      - run: echo',
    '',
  ].join('\n');

const nightly = (group, queue = 'max') =>
  [
    'concurrency:',
    '  group: nightly',
    'jobs:',
    '  staging:',
    '    uses: ./.github/workflows/nightly-staging.yml',
    '    concurrency:',
    `      group: ${group}`,
    ...(queue ? [`      queue: ${queue}`] : []),
    '    secrets: inherit',
    '  properties:',
    '    runs-on: ubuntu-latest',
    '',
  ].join('\n');

describe('the lock between a deploy to staging and the nightly checks on staging', () => {
  it('holds when the deploy to staging and the nightly take the same group and queue', () => {
    assert.deepEqual(
      findings({ ci: ci('${{ matrix.environment }}'), nightly: nightly('staging') }),
      [],
    );
  });

  it('fails the groups of the night 1198 became 1200 in: deploy-staging beside nightly', () => {
    const found = findings({
      ci: ci('deploy-${{ matrix.environment }}'),
      nightly: nightly('nightly'),
    });
    assert.equal(found.length, 1);
    assert.match(
      found[0],
      /'deploy-\$\{\{ matrix.environment \}\}' and the nightly's checks on staging 'nightly'/,
    );
  });

  it('fails a lock that does not queue, on either side', () => {
    const found = findings({
      ci: ci('${{ matrix.environment }}', ''),
      nightly: nightly('staging', ''),
    });
    assert.equal(found.length, 2);
    assert.match(found[0], /main\.yml: the job deploy does not queue/);
    assert.match(found[1], /nightly\.yml: the job staging does not queue/);
  });

  it('fails a nightly that runs its staging checks outside the locked job', () => {
    const plain = 'jobs:\n  staging:\n    runs-on: ubuntu-latest\n';
    assert.match(findings({ ci: ci('staging'), nightly: plain })[0], /no job calls/);
  });

  it('holds on the workflows of the repository', () => {
    const errors = [];
    assert.equal(main({ error: (line) => errors.push(line), log: () => {} }), 0, errors.join('\n'));
  });
});
