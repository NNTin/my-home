import type { HomeModel } from '@my-home/shared';
import { resolveLayout, type LayoutOperation } from '@my-home/shared/layout';

const mm = (metres: number) => Math.round(metres * 1000) / 1000;

function merged(last: LayoutOperation, next: LayoutOperation): LayoutOperation[] | undefined {
  if (last.kind === 'setOpening' && next.kind === 'setOpening' && last.openingId === next.openingId)
    return [{ ...last, ...next }];
  if (
    last.kind === 'setWallThickness' &&
    next.kind === 'setWallThickness' &&
    last.wallId === next.wallId
  )
    return [next];
  if (
    last.kind === 'moveRoomEdge' &&
    next.kind === 'moveRoomEdge' &&
    last.roomId === next.roomId &&
    last.wallId === next.wallId
  ) {
    const by = mm(last.by + next.by);
    return by ? [{ ...next, by }] : [];
  }
  if (last.kind === 'moveWall' && next.kind === 'moveWall' && last.wallId === next.wallId) {
    const by = mm(last.by + next.by);
    return by ? [{ ...next, by }] : [];
  }
  return undefined;
}

export function appendOperation(
  operations: readonly LayoutOperation[],
  next: LayoutOperation,
): LayoutOperation[] {
  const last = operations.at(-1);
  const combined = last && merged(last, next);
  return combined ? [...operations.slice(0, -1), ...combined] : [...operations, next];
}

export function refusalOf(
  model: HomeModel,
  operations: readonly LayoutOperation[],
  next: LayoutOperation,
): string | undefined {
  const result = resolveLayout(model, appendOperation(operations, next));
  return result.ok ? undefined : (result.issues[0]?.message ?? 'This change is not possible');
}

export function previewOf(model: HomeModel, operations: readonly LayoutOperation[]) {
  const result = resolveLayout(model, operations);
  return result.ok
    ? { model: result.after, issues: [] }
    : { model, issues: result.issues.map(({ message }) => message) };
}
