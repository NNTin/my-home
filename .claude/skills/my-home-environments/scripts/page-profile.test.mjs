import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainStuck, hotStacks, longestTaskParts, stuckLines } from './page-profile.mjs';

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

describe('the longest task of a trace', () => {
  const meta = (tid, name) => ({ ph: 'M', name: 'thread_name', pid: 1, tid, args: { name } });
  const span = (tid, name, ts, dur) => ({ ph: 'X', name, pid: 1, tid, ts, dur });

  it('lists what the main thread did inside its longest task, longest first', () => {
    const events = [
      meta(7, 'CrRendererMain'),
      meta(8, 'Compositor'),
      span(7, 'RunTask', 0, 2_000),
      span(7, 'RunTask', 10_000, 9_000_000),
      span(7, 'WaitForSyncToken', 20_000, 6_000_000),
      span(7, 'FunctionCall', 6_100_000, 1_000_000),
      span(7, 'FunctionCall', 7_200_000, 500_000),
      span(7, 'Paint', 9_000_000, 2_000_000),
      span(8, 'Commit', 30_000, 8_000_000),
    ];
    assert.deepEqual(longestTaskParts(events), [
      'RunTask 9000 ms',
      '  6000 ms WaitForSyncToken',
      '  1500 ms FunctionCall',
    ]);
  });

  it('names what holds a wait: its task, the script before it and the GPU process meanwhile', () => {
    const at = (ph, tid, name, ts) => ({ ph, name, pid: 1, tid, ts });
    const gpu = (name, ts, dur) => ({ ...span(3, name, ts, dur), pid: 2 });
    const call = {
      ...span(7, 'FunctionCall', 600, 300),
      args: {
        data: { functionName: 'next', url: 'https://site/assets/index.js', lineNumber: 4559 },
      },
    };
    const frame = {
      ...span(7, 'FireAnimationFrame', 1_000, 9_500_000),
      args: { data: { id: 12 } },
    };
    const events = [
      meta(7, 'CrRendererMain'),
      { ...meta(3, 'CrGpuMain'), pid: 2 },
      at('B', 7, 'ThreadControllerImpl::RunTask', 0),
      span(7, 'TimerFire', 100, 400),
      call,
      frame,
      span(7, 'RasterImplementation::Finish', 1_200, 9_000_000),
      at('E', 7, 'ThreadControllerImpl::RunTask', 10_000_000),
      gpu('Scheduler::RunNextTask', 0, 6_000_000),
      gpu('GLES2DecoderImpl::HandleDrawElements', 6_000_000, 8_000_000),
    ];
    assert.deepEqual(longestTaskParts(events), [
      'ThreadControllerImpl::RunTask 10000 ms',
      '  9500 ms FireAnimationFrame (frame 12)',
      '  9000 ms RasterImplementation::Finish',
      '  0 ms TimerFire',
      '  0 ms FunctionCall (next index.js:4560)',
      '  gpu: 6000 ms Scheduler::RunNextTask',
      '  gpu: 4000 ms GLES2DecoderImpl::HandleDrawElements',
    ]);
    const unframed = events.filter((e) => e.ph !== 'B' && e.ph !== 'E' && e !== frame);
    assert.deepEqual(longestTaskParts(unframed), [
      'RasterImplementation::Finish 9000 ms',
      '  before: FunctionCall (next index.js:4560) 0 ms, 1 ms earlier',
      '  before: TimerFire 0 ms, 1 ms earlier',
      '  gpu: 5999 ms Scheduler::RunNextTask',
      '  gpu: 3001 ms GLES2DecoderImpl::HandleDrawElements',
    ]);
  });

  it("names what the GPU process's longest span spends its time on, as when a page's context is destroyed", () => {
    const gpu = (name, ts, dur) => ({ ...span(3, name, ts, dur), pid: 2 });
    const events = [
      meta(7, 'CrRendererMain'),
      { ...meta(3, 'CrGpuMain'), pid: 2 },
      span(7, 'Frame::Detach', 0, 20_000_000),
      gpu('GpuChannel::OnDestroyCommandBuffer', 1_000_000, 18_000_000),
      gpu('TextureManager::RemoveTexture', 2_000_000, 4_000_000),
      gpu('TextureManager::RemoveTexture', 7_000_000, 6_000_000),
      gpu('GLContextEGL::MakeCurrent', 14_000_000, 3_000_000),
      gpu('Scheduler::RunNextTask', 19_500_000, 100_000),
    ];
    assert.deepEqual(longestTaskParts(events).slice(-2), [
      '  gpu, inside GpuChannel::OnDestroyCommandBuffer: 10000 ms TextureManager::RemoveTexture',
      '  gpu, inside GpuChannel::OnDestroyCommandBuffer: 3000 ms GLContextEGL::MakeCurrent',
    ]);
  });

  it('says nothing without a main thread', () => {
    assert.deepEqual(longestTaskParts([span(7, 'RunTask', 0, 5)]), []);
  });
});
