import { describe, expect, expectTypeOf, it } from 'vitest';
import { HomeId, Id } from './home-model';
import { TypeId } from '../catalog/ids';

describe('the id of a home', () => {
  it('is an Id on the wire: the same pattern, and the same JSON', () => {
    expect(HomeId.parse('mock-home')).toBe('mock-home');
    expect(HomeId.safeParse('no spaces allowed').success).toBe(false);
    expect(JSON.stringify({ homeId: HomeId.parse('mock-home') })).toBe('{"homeId":"mock-home"}');
  });

  it('is not any string, nor the id of another thing', () => {
    expectTypeOf<string>().not.toExtend<HomeId>();
    expectTypeOf<Id>().not.toExtend<HomeId>();
    expectTypeOf<TypeId>().not.toExtend<HomeId>();
    expectTypeOf<HomeId>().toExtend<string>();
  });
});
