import { describe, expect, it } from 'vitest';
import { publishedStates } from '../published/states';
import { frameMarks } from './frameMarks';

describe('the frame marks', () => {
  it('mark the canvas and publish the view and its tier, until cleared', () => {
    const canvas = document.createElement('canvas');
    const marks = frameMarks(canvas);
    marks.mark('moving', 'fast');
    expect(publishedStates()).toMatchObject({ view: 'moving', tier: 'fast' });
    marks.mark('settled', 'beautiful');
    expect(canvas.dataset).toMatchObject({ frame: 'settled', tier: 'beautiful' });
    expect(publishedStates()).toMatchObject({ view: 'settled', tier: 'beautiful' });
    marks.clear();
    expect(publishedStates().view).toBeUndefined();
    expect(publishedStates().tier).toBeUndefined();
  });
});
