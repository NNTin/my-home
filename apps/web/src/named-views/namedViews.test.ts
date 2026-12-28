import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Visibility } from '../builder/visibility';
import type { NamedView } from '../views/named';
import {
  initialNamedViews,
  namedViewsReducer,
  shownName,
  useNamedViews,
  type NamedViewsAction,
  type NamedViewsState,
} from './namedViews';

const writeViewUrl = vi.fn();
vi.mock('../views/render-views', () => ({ writeViewUrl }));

const visibility = (maxLevelIndex: number): Visibility => ({
  maxLevelIndex,
  hiddenLevels: [],
  hiddenApartments: [],
  hiddenOutdoorAreas: [],
  showTerrain: true,
  showRoomNames: true,
});

const CUTAWAY: NamedView = { kind: 'cutaway', levelId: 'level-0' };
const SECTION: NamedView = { kind: 'section', look: 'north', at: 2 };
const LATER: NamedView = { kind: 'section', look: 'north', at: 3 };

const run = (state: NamedViewsState, ...actions: NamedViewsAction[]) =>
  actions.reduce(namedViewsReducer, state);

const START = initialNamedViews('');

describe('the named views owner', () => {
  it('reads a view asked from the address; the backdrop is a graphics setting', () => {
    expect(initialNamedViews('?view=cutaway-level-0&backdrop=sky')).toMatchObject({ asked: true });
    expect(START).toMatchObject({ asked: false, view: undefined });
    expect('backdrop' in START).toBe(false);
  });

  it('opens a view and keeps the visibility from before the first one through the next', () => {
    const state = run(
      START,
      { type: 'open', view: CUTAWAY, before: visibility(1) },
      { type: 'open', view: SECTION, before: visibility(9) },
    );
    expect(state.view).toEqual({ view: SECTION, on: true, before: visibility(1) });
    expect(shownName(state)).toBe(SECTION);
  });

  it('leaves a view without forgetting it, and closes it', () => {
    const open = run(START, { type: 'open', view: CUTAWAY, before: visibility(1) });
    const left = run(open, { type: 'leave' });
    expect(left.view).toEqual({ view: CUTAWAY, on: false, before: visibility(1) });
    expect(shownName(left)).toBeUndefined();
    expect(run(left, { type: 'leave' })).toBe(left);
    expect(run(left, { type: 'close' }).view).toBeUndefined();
  });

  it('replaces the view in place, and replaces nothing when none is open', () => {
    const open = run(START, { type: 'open', view: SECTION, before: visibility(1) });
    expect(run(open, { type: 'replace', view: LATER }).view).toEqual({
      view: LATER,
      on: true,
      before: visibility(1),
    });
    expect(run(START, { type: 'replace', view: LATER })).toBe(START);
  });

  it('renders and saves as two flags: a render can be saved while it is on', () => {
    const state = run(START, { type: 'render', on: true }, { type: 'saving', on: true });
    expect(state).toMatchObject({ rendering: true, saving: true });
    expect(run(state, { type: 'toggleRender' }).rendering).toBe(false);
    expect(run(state, { type: 'render', on: true })).toBe(state);
  });

  it('answers the asked view once', () => {
    const asked = initialNamedViews('?view=x');
    const answered = run(asked, { type: 'answered' });
    expect(answered.asked).toBe(false);
    expect(run(answered, { type: 'answered' })).toBe(answered);
  });
});

describe('the named views hook', () => {
  afterEach(() => {
    writeViewUrl.mockClear();
    window.history.replaceState(null, '', '/');
  });

  it('loads the views chunk and writes the shown view to the address', async () => {
    const { result } = renderHook(() => useNamedViews());
    await waitFor(() => expect(result.current.chunk).toBeDefined());
    act(() => result.current.open(CUTAWAY, visibility(1)));
    expect(writeViewUrl).toHaveBeenLastCalledWith(CUTAWAY);
    act(() => result.current.leave());
    expect(writeViewUrl).toHaveBeenLastCalledWith(undefined);
  });

  it('renders nothing for a camera move while no view is on', async () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useNamedViews();
    });
    await waitFor(() => expect(result.current.chunk).toBeDefined());
    const before = renders;
    act(() => result.current.leave());
    act(() => result.current.leave());
    expect(renders).toBe(before);
    act(() => result.current.open(CUTAWAY, visibility(1)));
    act(() => result.current.leave());
    expect(result.current.view).toMatchObject({ view: CUTAWAY, on: false });
    const left = renders;
    act(() => result.current.leave());
    expect(renders).toBe(left);
  });

  it('writes nothing while a view asked by the address is not answered', async () => {
    window.history.replaceState(null, '', '/?view=x');
    const { result } = renderHook(() => useNamedViews());
    await waitFor(() => expect(result.current.chunk).toBeDefined());
    expect(writeViewUrl).not.toHaveBeenCalled();
    act(() => result.current.answer());
    expect(writeViewUrl).toHaveBeenCalledTimes(1);
  });

  it('saves through the render when it is on, else the export, and says so when it fails', async () => {
    const { result } = renderHook(() => useNamedViews());
    const exported = vi.fn(() => Promise.resolve());
    const rendered = vi.fn(() => Promise.reject(new Error('lost')));
    const failed = vi.fn();
    result.current.saveImage.current = exported;
    act(() => result.current.save('free', failed));
    expect(exported).toHaveBeenCalledWith('free');
    await waitFor(() => expect(result.current.saving).toBe(false));
    result.current.saveRender.current = rendered;
    act(() => result.current.save('section', failed));
    expect(result.current.saving).toBe(true);
    act(() => result.current.save('section', failed));
    expect(rendered).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.saving).toBe(false));
    expect(failed).toHaveBeenCalledTimes(1);
  });
});
