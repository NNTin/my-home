import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { blocks, check, explain } from './check-mermaid.mjs';

const script = fileURLToPath(new URL('./check-mermaid.mjs', import.meta.url));
const work = mkdtempSync(path.join(tmpdir(), 'check-mermaid-'));
after(() => rmSync(work, { recursive: true, force: true }));

const repo = (files) => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    writeFileSync(path.join(work, file), text);
  }
  spawnSync('git', ['add', '-A'], { cwd: work });
  return check(work);
};

const doc = (...diagrams) =>
  ['# A', '', ...diagrams.flatMap((d) => ['```mermaid', ...d, '```', '']), 'End.', ''].join('\n');

const FLOW = ['flowchart LR', '  a[web] --> b[api]'];
const SEQUENCE = [
  'sequenceDiagram',
  '  participant A',
  '  participant B',
  '  A->>B: ask, then wait',
];
const STATE = ['stateDiagram-v2', '  [*] --> open', '  open --> shut: close'];
const ER = ['erDiagram', '  HOME ||--o{ ROOM : has'];

beforeEach(() => {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work);
  spawnSync('git', ['init', '-q'], { cwd: work });
});

describe('blocks', () => {
  it('finds mermaid fences with their line, and skips other fences', () => {
    const text = [
      '# A',
      '```js',
      'const a = 1;',
      '```',
      '```mermaid',
      'flowchart LR',
      '  a --> b',
      '```',
      '~~~~ mermaid',
      'pie',
      '```',
      '~~~~',
      '````md',
      '```mermaid',
      'not a diagram',
      '```',
      '````',
    ].join('\n');
    assert.deepEqual(blocks(text), [
      { line: 5, source: 'flowchart LR\n  a --> b' },
      { line: 9, source: 'pie\n```' },
    ]);
  });
});

describe('explain', () => {
  it('takes the diagram line of a syntax error, its short message and the marked source', () => {
    const error = Object.assign(
      new Error(
        'Error at line 4, column 6: Expected a node id, got the end of the text.\n' +
          '4 |   a -->\n  |      ^\nExpected: a node id',
      ),
      { code: 'SYNTAX', line: 4, shortMessage: 'Expected a node id, got the end of the text.' },
    );
    assert.deepEqual(explain(error), {
      offset: 4,
      detail: ['Expected a node id, got the end of the text.', '4 |   a -->', '  |      ^'],
    });
  });

  it('keeps the first line of an error without a diagram line', () => {
    const error = Object.assign(
      new Error('No diagram type detected\nTo use a plugin, register it.'),
      {
        code: 'UNSUPPORTED_DIAGRAM',
        line: 1,
      },
    );
    assert.deepEqual(explain(error), { offset: 0, detail: ['No diagram type detected'] });
    assert.deepEqual(explain('broken'), { offset: 0, detail: ['broken'] });
  });
});

describe('the check', () => {
  it('passes flowchart, sequence, state and entity diagrams that parse', async () => {
    const result = await repo({ 'docs/a.md': doc(FLOW, SEQUENCE, STATE, ER), 'b.md': '# B\n' });
    assert.deepEqual(result, { docs: 2, diagrams: 4, problems: [] });
  });

  it('fails a semicolon in a sequence message at its line in the file', async () => {
    const broken = [...SEQUENCE.slice(0, 3), '  A->>B: ask; then wait'];
    const { problems } = await repo({ 'docs/a.md': doc(FLOW, broken) });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^docs\/a\.md:12 {2}mermaid diagram does not parse:\n/);
    assert.match(problems[0], /Expected an arrow such as `->>`, got a line break/);
    assert.match(problems[0], /\n {4}4 \| {3}A->>B: ask; then wait\n/);
  });

  it('fails a state note with a second colon and an unknown diagram type', async () => {
    const note = [...STATE, '  note right of open: each landing: a puff'];
    const { problems } = await repo({ 'a.md': doc(note), 'b.md': doc(['nonsense here']) });
    assert.equal(problems.length, 2);
    assert.match(
      problems[0],
      /^a\.md:7 {2}mermaid diagram does not parse:\n {4}Expected a state[\s\S]*got `: a puff`/,
    );
    assert.match(problems[1], /^b\.md:3 {2}mermaid diagram does not parse:\n {4}No diagram type/);
  });

  it('exits 1 with the problems on stderr, and 0 when every diagram parses', () => {
    repo({ 'a.md': doc(['flowchart LR', '  a -->']) });
    const failing = spawnSync(process.execPath, [script], { cwd: work, encoding: 'utf8' });
    assert.equal(failing.status, 1);
    assert.match(failing.stderr, /^a\.md:\d+ {2}mermaid diagram does not parse/);
    assert.match(failing.stderr, /1 of 1 mermaid diagrams in 1 docs do not parse\./);
    rmSync(path.join(work, 'a.md'));
    repo({ 'a.md': doc(FLOW) });
    const passing = spawnSync(process.execPath, [script], { cwd: work, encoding: 'utf8' });
    assert.equal(passing.status, 0, passing.stderr);
    assert.match(passing.stdout, /mermaid: 1 diagrams in 1 docs, every one parses\./);
  });
});
