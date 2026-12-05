import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { noticeReducer, useNotice, type NoticeState } from './notice';

describe('the notice owner', () => {
  it('shows a new notice each time, so the same message shows again', () => {
    const first = noticeReducer({}, { type: 'show', message: 'Saved' });
    const second = noticeReducer(first, { type: 'show', message: 'Saved' });
    expect(second.shown).toEqual({ message: 'Saved' });
    expect(second.shown).not.toBe(first.shown);
  });

  it('holds a refusal during a drag and shows it only when released', () => {
    let state: NoticeState = {};
    state = noticeReducer(state, { type: 'hold', reason: 'It would overlap the bed' });
    expect(state.shown).toBeUndefined();
    state = noticeReducer(state, { type: 'release' });
    expect(state).toEqual({ shown: { message: 'It would overlap the bed' } });
  });

  it('forgets a refusal the drag moved away from, and releases nothing then', () => {
    let state: NoticeState = { shown: { message: 'Saved' } };
    state = noticeReducer(state, { type: 'hold', reason: 'Too close' });
    state = noticeReducer(state, { type: 'hold', reason: undefined });
    expect(state).toEqual({ shown: { message: 'Saved' } });
    expect(noticeReducer(state, { type: 'release' })).toBe(state);
  });

  it('keeps the state when the same refusal is held again', () => {
    const held = noticeReducer({}, { type: 'hold', reason: 'Too close' });
    expect(noticeReducer(held, { type: 'hold', reason: 'Too close' })).toBe(held);
  });

  it('gives stable actions and the shown notice through its hook', () => {
    const { result } = renderHook(() => useNotice());
    const { show } = result.current;
    act(() => result.current.hold('Too close'));
    act(() => result.current.release());
    expect(result.current.notice).toEqual({ message: 'Too close' });
    act(() => result.current.show('Saved'));
    expect(result.current.notice).toEqual({ message: 'Saved' });
    expect(result.current.show).toBe(show);
  });
});
