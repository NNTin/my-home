import { describe, expect, it } from 'vitest';
import { publishedStates } from '../published/states';
import { frameMarks } from './frameMarks';

describe('the frame marks', () => {
  it('mark the canvas and publish the view and its tier, moving while a frame is still to come, the canvas too while a compile holds its frames, until cleared', () => {
    const canvas = document.createElement('canvas');
    const marks = frameMarks(canvas);
    marks.mark('moving', 'fast');
    expect(publishedStates()).toMatchObject({ view: 'moving', tier: 'fast' });
    marks.mark('settled', 'beautiful');
    expect(canvas.dataset).toMatchObject({ frame: 'settled', tier: 'beautiful' });
    expect(publishedStates()).toMatchObject({ view: 'settled', tier: 'beautiful' });
    marks.mark('settled', 'fast', { ahead: true });
    expect(canvas.dataset.frame).toBe('settled');
    expect(publishedStates().view).toBe('moving');
    marks.mark('settled', 'fast', { held: true });
    expect(canvas.dataset.frame).toBe('moving');
    expect(publishedStates().view).toBe('moving');
    marks.clear();
    expect(publishedStates().view).toBeUndefined();
    expect(publishedStates().tier).toBeUndefined();
  });
});
