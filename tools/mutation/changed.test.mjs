import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { changedLines, changedSummary, main, plan } from './changed.mjs';

const diff = `diff --git a/apps/web/src/save/loop.ts b/apps/web/src/save/loop.ts
index 1..2 100644
--- a/apps/web/src/save/loop.ts
+++ b/apps/web/src/save/loop.ts
@@ -10,2 +10,3 @@ export function saveLoop() {
@@ -40 +41 @@ export function saveLoop() {
@@ -50,3 +51,0 @@ export function saveLoop() {
diff --git a/apps/web/src/save/gone.ts b/apps/web/src/save/gone.ts
--- a/apps/web/src/save/gone.ts
+++ /dev/null
@@ -1,4 +0,0 @@
diff --git a/apps/api/src/write/index.ts b/apps/api/src/write/index.ts
--- a/apps/api/src/write/index.ts
+++ b/apps/api/src/write/index.ts
@@ -146 +146 @@ export async function once() {
diff --git a/docs/testing.md b/docs/testing.md
--- a/docs/testing.md
+++ b/docs/testing.md
@@ -1 +1,2 @@
`;

describe('the changed lines of a pull request', () => {
  it('reads the added and changed lines of every file, and nothing of a deletion', () => {
    assert.deepEqual(changedLines(diff), {
      'apps/web/src/save/loop.ts': [
        [10, 12],
        [41, 41],
      ],
      'apps/api/src/write/index.ts': [[146, 146]],
      'docs/testing.md': [[1, 2]],
    });
  });

  it('plans one entry per changed target, with Stryker line ranges, and none for other files', () => {
    assert.deepEqual(plan(changedLines(diff)), [
      {
        target: 'api-write',
        package: 'apps/api',
        postgres: true,
        mutate: 'src/write/index.ts:146-146',
      },
      {
        target: 'web-save',
        package: 'apps/web',
        postgres: false,
        mutate: 'src/save/loop.ts:10-12,src/save/loop.ts:41-41',
      },
    ]);
    assert.deepEqual(plan(changedLines('+++ b/README.md\n@@ -1 +1 @@\n')), []);
  });

  it('splits the changed lines of a file between the targets that each mutate a range of it', () => {
    const lines = changedLines('+++ b/apps/web/src/editor/operations.ts\n@@ -320,21 +320,21 @@\n');
    assert.deepEqual(
      plan(lines).map(({ target, mutate }) => [target, mutate]),
      [
        ['web-operations-1', 'src/editor/operations.ts:320-330'],
        ['web-operations-2', 'src/editor/operations.ts:331-340'],
      ],
    );
    const grown = changedLines('+++ b/apps/web/src/editor/operations.ts\n@@ -609 +700,2 @@\n');
    assert.deepEqual(
      plan(grown).map(({ target, mutate }) => [target, mutate]),
      [['web-operations-2', 'src/editor/operations.ts:700-701']],
    );
  });
});

const mutant = (status, line) => ({
  status,
  mutatorName: 'BooleanLiteral',
  replacement: 'true',
  location: { start: { line, column: 1 }, end: { line, column: 2 } },
});

describe('the report of the changed lines', () => {
  const report = {
    files: {
      'src/save/loop.ts': {
        mutants: [mutant('Killed', 10), mutant('Survived', 11), mutant('Survived', 30)],
      },
    },
  };

  it('lists the survivors on the changed lines only, and says it never blocks', () => {
    const text = changedSummary('web-save', 'src/save/loop.ts:10-12', report, 42.4);
    assert.match(text, /^### Mutation of the changed lines: web-save, in 42 s/);
    assert.match(text, /Reported only: it never blocks the pull request/);
    assert.match(text, /\| `src\/save\/loop\.ts:11` \| BooleanLiteral \| `true` \|/);
    assert.doesNotMatch(text, /loop\.ts:30/);
  });

  it('says so when nothing survives there, and when the run did not finish, without failing', () => {
    assert.match(
      changedSummary('web-save', 'src/save/loop.ts:10-10', report),
      /No mutant survives on the changed lines/,
    );
    const said = [];
    assert.equal(
      main(['--report', 'no-such-target-report', 'x.ts:1-1'], { out: (t) => said.push(t) }),
      0,
    );
    assert.match(said[0], /did not finish within its time/);
  });
});
