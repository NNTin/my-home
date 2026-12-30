import { describe, expect, it } from 'vitest';
import { linkedFocus, parsePtz } from './focusLink';

describe('a link to a piece or a camera', () => {
  it('reads ?focus= and ?camera=, the camera with its state from &ptz= and its view from &look=', () => {
    expect(linkedFocus('?focus=souterrain-bed-1')).toEqual({ id: 'souterrain-bed-1' });
    expect(linkedFocus('?camera=souterrain-emeet-pixy-1')).toEqual({
      id: 'souterrain-emeet-pixy-1',
    });
    expect(linkedFocus('?camera=souterrain-emeet-pixy-2&ptz=-40,15.5,1.25')).toEqual({
      id: 'souterrain-emeet-pixy-2',
      ptz: { pan: -40, tilt: 15.5, zoom: 1.25 },
    });
    expect(linkedFocus('?focus=souterrain-bed-1&ptz=1,2,1')).toEqual({ id: 'souterrain-bed-1' });
    expect(linkedFocus('?camera=souterrain-emeet-pixy-1&look=through&ptz=0,0,1')).toEqual({
      id: 'souterrain-emeet-pixy-1',
      ptz: { pan: 0, tilt: 0, zoom: 1 },
      look: true,
    });
    expect(linkedFocus('?focus=souterrain-bed-1&look=through')).toEqual({ id: 'souterrain-bed-1' });
    expect(linkedFocus('?camera=souterrain-emeet-pixy-1&look=yes')).toEqual({
      id: 'souterrain-emeet-pixy-1',
    });
    expect(linkedFocus('?camera=&focus=')).toBeUndefined();
    expect(linkedFocus('')).toBeUndefined();
  });

  it('takes a PTZ state of three numbers with a positive zoom, and nothing else', () => {
    expect(parsePtz('0,0,1')).toEqual({ pan: 0, tilt: 0, zoom: 1 });
    for (const text of [null, '', '1,2', '1,2,3,4', 'a,b,c', '1,,1', '1,2,0', '1,2,-1'])
      expect(parsePtz(text), String(text)).toBeUndefined();
  });
});
