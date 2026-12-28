import type { ParamValues } from '@my-home/shared';
import type { EditorAction } from './editorState';
import type { EditorItem } from './item';

export function paramSteps(
  item: EditorItem,
  dragging: string | undefined,
  params: ParamValues,
  live: boolean,
  label: string,
): EditorAction[] {
  const steps: EditorAction[] = [];
  if (dragging !== item.id) steps.push({ type: 'dragStart', id: item.id });
  steps.push({ type: 'dragMove', item: { ...item, params } });
  if (!live) steps.push({ type: 'dragEnd', label });
  return steps;
}
