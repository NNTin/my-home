import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  furnitureMode,
  phoneSheetReducer,
  phoneState,
  usePhoneSheet,
  type OpenSheet,
  type PhoneSheet,
  type PhoneSheetAction,
} from './phoneSheet';

const run = (state: PhoneSheet, ...actions: PhoneSheetAction[]) =>
  actions.reduce(phoneSheetReducer, state);

const SHEETS: OpenSheet[] = [
  { sheet: 'tools' },
  { sheet: 'map' },
  { sheet: 'clock' },
  { sheet: 'level' },
  { sheet: 'connect' },
  { sheet: 'furniture', mode: 'add' },
  { sheet: 'furniture', mode: 'inspector' },
];

const open = (target: OpenSheet): PhoneSheetAction => ({ type: 'open', target });

describe('the phone sheet owner', () => {
  const pairs = SHEETS.flatMap((first) => SHEETS.map((second) => [first, second] as const));

  it.each(pairs)('opening %o and then %o leaves only the second open', (first, second) => {
    const state = run(null, open(first), open(second));
    expect(state).toEqual(second);
    expect(run(state, { type: 'close', sheets: [second.sheet] })).toBeNull();
  });

  it.each(pairs.filter(([a, b]) => a.sheet !== b.sheet))(
    'closing %o leaves %o open',
    (closed, kept) => {
      const state = run(null, open(kept));
      expect(run(state, { type: 'close', sheets: [closed.sheet] })).toBe(state);
    },
  );

  it('toggles a sheet shut when it is open, and over any other sheet when it is not', () => {
    expect(run(null, { type: 'toggle', sheet: 'map' })).toEqual({ sheet: 'map' });
    expect(run({ sheet: 'map' }, { type: 'toggle', sheet: 'map' })).toBeNull();
    expect(run({ sheet: 'level' }, { type: 'toggle', sheet: 'map' })).toEqual({ sheet: 'map' });
    expect(run({ sheet: 'furniture', mode: 'add' }, { type: 'toggle', sheet: 'tools' })).toEqual({
      sheet: 'tools',
    });
  });

  it('closes several sheets at once, whichever of them is open', () => {
    const close: PhoneSheetAction = { type: 'close', sheets: ['tools', 'map', 'clock'] };
    expect(run({ sheet: 'clock' }, close)).toBeNull();
    expect(run({ sheet: 'map' }, close)).toBeNull();
    expect(run({ sheet: 'level' }, close)).toEqual({ sheet: 'level' });
    expect(run(null, close)).toBeNull();
  });

  it('names the furniture mode only while the furniture sheet is open', () => {
    expect(furnitureMode({ sheet: 'furniture', mode: 'inspector' })).toBe('inspector');
    expect(furnitureMode({ sheet: 'tools' })).toBeUndefined();
    expect(furnitureMode(null)).toBeUndefined();
  });

  it('exposes the open sheet and stable actions through its hook', () => {
    const { result } = renderHook(() => usePhoneSheet());
    const { open: before } = result.current;
    act(() => result.current.openFurniture('add'));
    expect(result.current.furniture).toBe('add');
    expect(result.current.isOpen('furniture')).toBe(true);
    act(() => result.current.open('level'));
    expect(result.current.isOpen('level')).toBe(true);
    expect(result.current.isOpen('map')).toBe(false);
    expect(result.current.furniture).toBeUndefined();
    act(() => result.current.toggle('level'));
    expect(result.current.sheet).toBeNull();
    expect(result.current.isOpen('level')).toBe(false);
    act(() => result.current.open('connect'));
    act(() => result.current.close('tools', 'connect'));
    expect(result.current.sheet).toBeNull();
    expect(result.current.open).toBe(before);
  });

  it('publishes which surface is open for the smokes, and clears it when gone', () => {
    const shown = () => document.documentElement.dataset.appPhone;
    const { result, unmount } = renderHook(() => usePhoneSheet());
    expect(shown()).toBe('none');
    act(() => result.current.toggle('tools'));
    expect(shown()).toBe('tools');
    act(() => result.current.openFurniture('add'));
    expect(shown()).toBe('furniture-add');
    unmount();
    expect(shown()).toBeUndefined();
  });

  it('names a furniture sheet by its mode', () => {
    expect(phoneState(null)).toBe('none');
    expect(phoneState({ sheet: 'furniture', mode: 'inspector' })).toBe('furniture-inspector');
    expect(phoneState({ sheet: 'map' })).toBe('map');
  });
});
