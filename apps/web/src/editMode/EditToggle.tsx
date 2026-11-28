import { SkBadge } from '../hud/SkBadge';
import { SkToggle } from '../hud/SkToggle';
import { useEditMode } from './editMode';

export function EditToggle({ className }: { className?: string }) {
  const [editing, setEditing] = useEditMode();
  return (
    <SkToggle
      className={['edit-toggle', className].filter(Boolean).join(' ')}
      size="compact"
      label="Edit"
      title={editing ? 'Leave edit mode' : 'Edit mode: move and change objects'}
      checked={editing}
      onChange={setEditing}
    >
      Edit
    </SkToggle>
  );
}

export function EditBadge() {
  const [editing] = useEditMode();
  return (
    <SkBadge className="edit-badge" role="status" aria-label="Edit mode" shown={editing}>
      Edit mode
    </SkBadge>
  );
}
