import type { HomeSettingsState, OverrideState, PlacementState } from '@my-home/shared';
import { describe, expectTypeOf, it } from 'vitest';
import type { UseRows } from '../src/db/undo';

type StateParameter<K extends keyof UseRows> = Parameters<UseRows[K]['applyState']>[2];

describe('the rows of each kind of use take only the state of that kind', () => {
  it('keeps a placement state away from the settings row and the reverse', () => {
    expectTypeOf<PlacementState>().not.toExtend<StateParameter<'home'>>();
    expectTypeOf<HomeSettingsState>().not.toExtend<StateParameter<'placement'>>();
    expectTypeOf<OverrideState>().not.toExtend<StateParameter<'placement'>>();
    expectTypeOf<PlacementState>().not.toExtend<StateParameter<'opening'>>();
  });

  it('gives each kind its own state', () => {
    expectTypeOf<StateParameter<'placement'>>().toEqualTypeOf<PlacementState>();
    expectTypeOf<StateParameter<'opening'>>().toEqualTypeOf<OverrideState>();
    expectTypeOf<StateParameter<'home'>>().toEqualTypeOf<HomeSettingsState>();
  });
});
