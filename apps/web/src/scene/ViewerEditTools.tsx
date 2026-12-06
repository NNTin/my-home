import type { ComponentProps } from 'react';
import { EditBadge } from '../editMode/EditToggle';
import { canRedo, canUndo } from '../editor/editorState';
import { EditActions } from '../overlay/EditActions';
import { LayoutEditEntry } from './LayoutEditEntry';

type Props = Omit<ComponentProps<typeof LayoutEditEntry>, 'active'> & {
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
  return (
    <>
      {mode !== 'hidden' && <EditBadge />}
      <LayoutEditEntry active={active} {...layout} />
      {active && (
        <EditActions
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
