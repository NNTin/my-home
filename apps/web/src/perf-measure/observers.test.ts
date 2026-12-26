import { describe, expect, it } from 'vitest';
import { longFrame, mergedLong, noLongFrames, scriptOf, sizeOf, timeUploads } from './observers';

describe('a long animation frame', () => {
  it('is named by the script that took the longest in it: its function and its file', () => {
    expect(
      scriptOf([
        { duration: 10, sourceFunctionName: 'small', sourceURL: 'https://x/assets/a.js' },
        {
          duration: 90,
          sourceFunctionName: 'compile',
          sourceURL: 'https://x/assets/vendor-ab12.js?v=1#frag',
        },
      ]),
    ).toBe('compile (vendor-ab12.js)');
  });

  it('falls back to what invoked the script, and says nothing when nothing is known', () => {
    expect(scriptOf([{ duration: 5, invoker: 'FrameRequestCallback' }])).toBe(
      'FrameRequestCallback',
    );
    expect(scriptOf([{ sourceURL: 'https://x/assets/index-1.js' }])).toBe('(index-1.js)');
    expect(scriptOf([])).toBe('');
    expect(scriptOf()).toBe('');
  });

  it('keeps its duration and its blocking time, zero where the browser gives none', () => {
    expect(longFrame({ duration: 120, blockingDuration: 70, scripts: [] })).toEqual({
      ms: 120,
      blockingMs: 70,
      script: '',
    });
    expect(longFrame({ duration: 60 }).blockingMs).toBe(0);
  });

  it('is added up over the loads of the page, and the five longest are kept', () => {
    const one = (ms: number) => ({
      supported: true,
      count: 1,
      ms,
      longest: [{ ms, blockingMs: 0, script: `s${ms}` }],
    });
    const all = [60, 300, 80, 200, 70, 90, 100].map(one).reduce(mergedLong, noLongFrames(false));
    expect(all.supported).toBe(true);
    expect(all.count).toBe(7);
    expect(all.ms).toBe(900);
    expect(all.longest.map((frame) => frame.ms)).toEqual([300, 200, 100, 90, 80]);
    expect(mergedLong(noLongFrames(false), noLongFrames(false)).supported).toBe(false);
  });
});

describe('the time of texture uploads', () => {
  it('reads the size of an upload from its numbers or from its image', () => {
    expect(sizeOf('texImage2D', [0, 0, 0, 2048, 1024, 0, 0, 0, null])).toBe('2048×1024');
    expect(sizeOf('texImage2D', [0, 0, 0, 0, 0, { width: 512, height: 256 }])).toBe('512×256');
    expect(sizeOf('texSubImage2D', [0, 0, 0, 0, 64, 32, 0, 0, null])).toBe('64×32');
    expect(sizeOf('texSubImage2D', [0, 0, 0, 0, 0, 0, { width: 8, height: 4 }])).toBe('8×4');
    expect(sizeOf('texStorage2D', [0, 1, 0, 1024, 1024])).toBe('unknown size');
    expect(sizeOf('texStorage2D', [0, 1, 0, 1024, 1024, 0])).toBe('1024×1024');
    expect(sizeOf('compressedTexImage2D', [0, 0, 0, 256, 256, 0, null])).toBe('256×256');
    expect(sizeOf('texImage2D', [0, 0, 0, 0, 0, null])).toBe('unknown size');
  });

  it('times each call, passes it on unchanged, and keeps the three slowest', () => {
    let clock = 0;
    const calls: unknown[][] = [];
    const gl = {
      texImage2D(...args: unknown[]) {
        calls.push(args);
        clock += Number(args[3]);
        return 'done';
      },
    };
    const uploads = timeUploads(gl, () => clock);
    for (const width of [5, 40, 10, 20])
      expect(gl.texImage2D(0, 0, 0, width, width, 0, 0, 0, null)).toBe('done');
    expect(calls).toHaveLength(4);
    const taken = uploads.take();
    expect(taken.count).toBe(4);
    expect(taken.ms).toBe(75);
    expect(taken.slowest).toEqual([
      { size: '40×40', ms: 40 },
      { size: '20×20', ms: 20 },
      { size: '10×10', ms: 10 },
    ]);
  });

  it('counts a call that throws, and gives the context its own functions back', () => {
    const original = () => {
      throw new Error('lost');
    };
    const gl: { texSubImage2D: (...args: unknown[]) => unknown } = { texSubImage2D: original };
    const uploads = timeUploads(gl, () => 0);
    expect(() => gl.texSubImage2D()).toThrow('lost');
    expect(uploads.take().count).toBe(1);
    uploads.stop();
    expect(gl.texSubImage2D).toBe(original);
  });
});
