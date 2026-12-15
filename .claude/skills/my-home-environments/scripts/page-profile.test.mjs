import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainStuck, hotStacks, stuckLines } from './page-profile.mjs';

const frame = (functionName, url = '', lineNumber = 0, columnNumber = 0) => ({
  functionName,
  url,
  lineNumber,
  columnNumber,
});

const profile = {
  nodes: [
    { id: 1, callFrame: frame('(root)'), children: [2, 4] },
    { id: 2, callFrame: frame('render', 'https://site/assets/app.js', 0, 4), children: [3] },
    { id: 3, callFrame: frame('compile', 'https://site/assets/app.js', 1, 2) },
    { id: 4, callFrame: frame('(idle)') },
  ],
  samples: [3, 3, 4, 2],
  timeDeltas: [0, 10_000, 20_000, 500_000, 5_000],
};
const source = 'xx(render){}\n  compileShader(gl)';

const fakePage = (tasks) => ({
  waitForFunction: async () => {
    if (tasks === null) throw new Error('timeout');
    return { jsonValue: async () => tasks };
  },
});

describe('the profile of a stuck page', () => {
  it('names the hottest stacks with their source, and leaves idle time out', async () => {
    const stacks = await hotStacks(profile, 5, async () => source);
    assert.equal(stacks.length, 2);
    assert.match(
      stacks[0],
      /^30 ms compile@app\.js:2:3 «compileShader\(gl\)» < render@app\.js:1:5/,
    );
    assert.match(stacks[1], /^5 ms render@app\.js:1:5/);
    assert.equal(stacks.join('\n').includes('(idle)'), false);
    assert.deepEqual(await hotStacks(profile, 0, async () => source), []);
  });

  it('sums the long tasks, or says the main thread did not answer', () => {
    assert.deepEqual(
      stuckLines(
        'opening ?view=eye',
        [
          { at: 100, ms: 900 },
          { at: 2000, ms: 31_000 },
        ],
        10,
      ),
      ['long tasks opening ?view=eye: 2, 31.9 s; longest 31000 ms at 2000, 900 ms at 100'],
    );
    assert.deepEqual(stuckLines('here', [], 10), ['long tasks here: 0, 0.0 s; longest none']);
    assert.deepEqual(stuckLines('here', null, 10), [
      'page main thread here: no answer within 10 s, it is blocked',
    ]);
  });

  it('logs the long tasks and the stacks, and still says what it knows when the profile is gone', async () => {
    const lines = [];
    const options = {
      where: 'opening ?view=eye',
      answerMs: 20,
      sourceOf: async () => '',
      log: (line) => lines.push(line),
      redact: (text) => text.replace('secret', '[redacted]'),
    };
    await explainStuck(
      fakePage([{ at: 5, ms: 30_000 }]),
      async () => ['30 ms secret@app.js'],
      options,
    );
    assert.deepEqual(lines, [
      'long tasks opening ?view=eye: 1, 30.0 s; longest 30000 ms at 5',
      'page CPU opening ?view=eye: 30 ms [redacted]@app.js',
    ]);
    lines.length = 0;
    await explainStuck(
      fakePage(null),
      async () => {
        throw new Error('Target closed');
      },
      options,
    );
    assert.deepEqual(lines, [
      'page main thread opening ?view=eye: no answer within 0.02 s, it is blocked',
    ]);
  });
});
