import { describe, expect, it, vi } from 'vitest';
import { askedFrames, asking, askingAs, recordAsk } from './frameRequests';

describe('the named frame requests', () => {
  it('counts each request under its name, with the time of the last, and asks for the frame', () => {
    const invalidate = vi.fn();
    const ask = asking('test-walk', invalidate);
    ask();
    ask(2);
    expect(invalidate.mock.calls).toEqual([[undefined], [2]]);
    recordAsk('test-walk', 1234);
    expect(askedFrames()['test-walk']).toEqual({ count: 3, last: 1234 });
  });

  it('gives one requester per name and loop, so a hook keeps the same function', () => {
    const invalidate = vi.fn();
    expect(askingAs(invalidate, 'test-a')).toBe(askingAs(invalidate, 'test-a'));
    expect(askingAs(invalidate, 'test-a')).not.toBe(askingAs(invalidate, 'test-b'));
    expect(askingAs(vi.fn(), 'test-a')).not.toBe(askingAs(invalidate, 'test-a'));
  });

  it('hands out a copy, so a reading taken before a wait stays as it was', () => {
    recordAsk('test-copy', 1);
    const before = askedFrames();
    recordAsk('test-copy', 2);
    expect(before['test-copy']).toEqual({ count: 1, last: 1 });
  });
});
