import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sampleLine, sampleOf } from './live-move-trace.mjs';

const at = (x, ms) => ({ x, at: ms });

describe('where the time of a moved marker went', () => {
  it('times the pose from the write to each step, past the same place of an earlier move', () => {
    const sample = sampleOf(
      { from: 1000, x: 0.5, seen: 160 },
      {
        wire: [at('0.50', 200), at('-0.50', 600), at('0.50', 1100)],
        stream: [at('0.50', 210), at('0.50', 1110), at('0.50', 2100)],
        roster: [at('0.50', 220), at('-0.50', 620), at('0.50', 1130)],
        tasks: [],
      },
    );
    assert.deepEqual(sample, { seen: 160, wire: 100, stream: 110, roster: 130, task: 0 });
  });

  it('names the longest task that ran during the sample, also one that began before the write', () => {
    const move = { from: 1000, x: 0.5, seen: 1500 };
    const read = { wire: [], stream: [], roster: [] };
    const tasks = [
      { at: 0, ms: 900 },
      { at: 950, ms: 1200 },
      { at: 2300, ms: 60 },
      { at: 2600, ms: 5000 },
    ];
    assert.equal(sampleOf(move, { ...read, tasks }).task, 1200);
    assert.equal(sampleOf({ ...move, seen: null }, { ...read, tasks }).task, 5000);
  });

  it('says never for a step that did not happen', () => {
    const line = sampleLine({ seen: 2215.6, wire: 98.2, stream: 101, roster: null, task: 0 });
    assert.match(line, /seen after 2216 ms/);
    assert.match(line, /without a page had the pose after 98 ms/);
    assert.match(line, /stream had the pose after 101 ms/);
    assert.match(line, /roster changed after never/);
    assert.match(line, /longest task 0 ms/);
  });
});
