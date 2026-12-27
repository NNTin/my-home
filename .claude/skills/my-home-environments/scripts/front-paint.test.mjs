import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FRONT_LAYER, paintOn } from './front-paint.mjs';

const paint = (nodeName, dur, extra = {}) => ({
  ph: 'X',
  name: 'Paint',
  ts: 1,
  dur,
  pid: 1,
  tid: 1,
  args: { data: { nodeName } },
  ...extra,
});

describe('Paint on the front effects layer', () => {
  it('adds the Paint events of canvas.sakuga-fx only', () => {
    const events = [
      paint(FRONT_LAYER, 9_000),
      paint(FRONT_LAYER, 11_500),
      paint("CANVAS class='back'", 16_000),
      paint('#document', 30_000),
      { ph: 'X', name: 'Layout', ts: 1, dur: 5_000, pid: 1, tid: 1, args: { data: {} } },
    ];
    assert.deepEqual(paintOn(events), { paints: 2, ms: 20.5 });
  });

  it('counts a paint traced as a begin and an end', () => {
    const events = [
      {
        ph: 'B',
        name: 'Paint',
        ts: 100,
        pid: 1,
        tid: 2,
        args: { data: { nodeName: FRONT_LAYER } },
      },
      { ph: 'E', name: 'Paint', ts: 4_100, pid: 1, tid: 2, args: {} },
    ];
    assert.deepEqual(paintOn(events), { paints: 1, ms: 4 });
  });

  it('is zero for a trace without the layer', () => {
    assert.deepEqual(paintOn([paint('#document', 1_000)]), { paints: 0, ms: 0 });
  });
});
