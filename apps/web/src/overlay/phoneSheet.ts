import { useLayoutEffect, useMemo, useReducer, useState } from 'react';
import { publisher, type AppStates } from '../published/states';

export type FurnitureMode = 'add' | 'inspector';

export type PlainSheet = 'tools' | 'map' | 'clock' | 'level' | 'connect';

export type SheetName = PlainSheet | 'furniture';

export type PhoneSheet =
  | null
  | { readonly sheet: PlainSheet }
  | { readonly sheet: 'furniture'; readonly mode: FurnitureMode };

export type OpenSheet = Exclude<PhoneSheet, null>;

export type PhoneSheetAction =
  | { type: 'open'; target: OpenSheet }
  | { type: 'toggle'; sheet: PlainSheet }
  | { type: 'close'; sheets: readonly SheetName[] };

export function phoneSheetReducer(state: PhoneSheet, action: PhoneSheetAction): PhoneSheet {
  switch (action.type) {
    case 'open':
      return action.target;
    case 'toggle':
      return state?.sheet === action.sheet ? null : { sheet: action.sheet };
    case 'close':
      return state && action.sheets.includes(state.sheet) ? null : state;
  }
}

export const furnitureMode = (state: PhoneSheet): FurnitureMode | undefined =>
  state?.sheet === 'furniture' ? state.mode : undefined;

export const phoneState = (state: PhoneSheet): AppStates['phone'] =>
  state === null ? 'none' : state.sheet === 'furniture' ? `furniture-${state.mode}` : state.sheet;

export function usePhoneSheet() {
  const [state, dispatch] = useReducer(phoneSheetReducer, null);
  const [published] = useState(() => publisher('phone'));
  const shown = phoneState(state);
  useLayoutEffect(() => published.set(shown), [published, shown]);
  useLayoutEffect(() => () => published.clear(), [published]);
  const actions = useMemo(
    () => ({
      open: (sheet: PlainSheet) => dispatch({ type: 'open', target: { sheet } }),
      openFurniture: (mode: FurnitureMode) =>
        dispatch({ type: 'open', target: { sheet: 'furniture', mode } }),
      toggle: (sheet: PlainSheet) => dispatch({ type: 'toggle', sheet }),
      close: (...sheets: SheetName[]) => dispatch({ type: 'close', sheets }),
    }),
    [],
  );
  return {
    sheet: state,
    isOpen: (sheet: SheetName) => state?.sheet === sheet,
    furniture: furnitureMode(state),
    ...actions,
  };
}
