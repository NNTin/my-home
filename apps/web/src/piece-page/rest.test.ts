import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { publishedStates } from '../published/states';
import { inspectorRest } from './rest';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const FRAME_MS = 16;

describe('the inspector publishes its view', () => {
  it('moving until a frame passes with no frame asked for, then settled', () => {
    let pending = true;
    const rest = inspectorRest(() => pending);
    expect(publishedStates().view).toBe('moving');
    rest.drawn();
    vi.advanceTimersByTime(FRAME_MS);
    expect(publishedStates().view).toBe('moving');
    pending = false;
    rest.drawn();
    vi.advanceTimersByTime(FRAME_MS);
    expect(publishedStates().view).toBe('settled');
    rest.end();
    expect(publishedStates().view).toBeUndefined();
  });

  it('is moving again as soon as another frame is drawn', () => {
    const rest = inspectorRest(() => false);
    rest.drawn();
    vi.advanceTimersByTime(FRAME_MS);
    expect(publishedStates().view).toBe('settled');
    rest.drawn();
    expect(publishedStates().view).toBe('moving');
    rest.end();
  });

  it('leaves no check behind once it ended', () => {
    const rest = inspectorRest(() => false);
    rest.drawn();
    rest.end();
    vi.advanceTimersByTime(FRAME_MS);
    expect(publishedStates().view).toBeUndefined();
  });
});
