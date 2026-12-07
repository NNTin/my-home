import type { ComponentProps } from 'react';
import { EditBadge } from '../editMode/EditToggle';
import { canRedo, canUndo } from '../editor/editorState';
import { EditActions } from '../overlay/EditActions';
import { useLayoutEditEntry, type LayoutEditProps } from './LayoutEditEntry';

type Props = LayoutEditProps & {
  mode: ReturnType<typeof editToolsMode>;
  tone: ComponentProps<typeof EditActions>['tone'];
  open: boolean;
  onAdd(): void;
};

export function editToolsMode(editing: boolean, walking: boolean, rendering: boolean) {
  if (walking) return 'hidden';
  return editing && !rendering ? 'editing' : 'viewing';
}

export function ViewerEditTools({ mode, tone, open, onAdd, ...layout }: Props) {
  const active = mode === 'editing';
  const { editor, dispatch } = layout.placements;
  const entry = useLayoutEditEntry(layout, tone);
  return (
    <>
      {mode !== 'hidden' && <EditBadge />}
      {entry.workbench}
      {active && (
        <EditActions
          leading={entry.buttons}
          tone={tone}
          open={open}
          canUndo={canUndo(editor)}
          canRedo={canRedo(editor)}
          onAdd={onAdd}
          onUndo={() => dispatch({ type: 'undo' })}
          onRedo={() => dispatch({ type: 'redo' })}
        />
      )}
    </>
  );
}
