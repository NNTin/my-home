import { catalog } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { withParam } from './paramValue';

describe('a parameter changed in the viewer', () => {
  it('sets a basic parameter of the type, by the shared schema', () => {
    expect(withParam('furniture.bed', {}, 'color', '#AABBCC')).toEqual({
      ok: true,
      params: { color: '#aabbcc' },
    });
  });

  it('drops a value back to the type default', () => {
    const fallback = catalog.get('furniture.bed')?.params.color?.default;
    if (fallback === undefined) throw new Error('Expected a default colour');
    expect(withParam('furniture.bed', { color: '#112233' }, 'color', fallback)).toEqual({
      ok: true,
      params: {},
    });
    expect(withParam('furniture.bed', { color: '#112233' }, 'color', undefined)).toEqual({
      ok: true,
      params: {},
    });
  });

  it('refuses a parameter the type does not allow and a value out of its range', () => {
    expect(withParam('furniture.bed', {}, 'sashes', 2)).toEqual({
      ok: false,
      reason: 'sashes cannot be changed on this type',
    });
    expect(withParam('furniture.bed', {}, 'width', 99)).toMatchObject({ ok: false });
    expect(withParam('furniture.bed', {}, 'color', 'red')).toMatchObject({ ok: false });
    expect(withParam('furniture.nope', {}, 'color', '#112233')).toMatchObject({ ok: false });
  });
});
