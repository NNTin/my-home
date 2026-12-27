import type { ReactNode } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkIconButton } from '../hud/SkIconButton';
import { hint, useBindings } from '../keys/bindings';

interface Props {
  open: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onAdd(): void;
  onUndo(): void;
  onRedo(): void;
  tone: 'dark' | 'light';
  leading?: ReactNode;
}

export function EditActions({
  open,
  canUndo,
  canRedo,
  onAdd,
  onUndo,
  onRedo,
  tone,
  leading,
}: Props) {
  useBindings();
  return (
    <div className="hud-corner edit-actions" role="toolbar" aria-label="Edit actions">
      {leading}
      <SkButton
        className="hud-add"
        aria-label="Add furniture"
        size="compact"
        appearance="clear"
        tone={tone}
        backing
        expanded={open}
        onClick={onAdd}
      >
        + Add
      </SkButton>
      <SkIconButton
        icon="undo"
        label="Undo"
        tip={`Undo${hint('undo')}`}
        disabled={!canUndo}
        size="compact"
        appearance="clear"
        tone={tone}
        backing
        onClick={onUndo}
      />
      <SkIconButton
        icon="redo"
        label="Redo"
        tip={`Redo${hint('redo')}`}
        tipAlign="end"
        disabled={!canRedo}
        size="compact"
        appearance="clear"
        tone={tone}
        backing
        onClick={onRedo}
      />
    </div>
  );
}
