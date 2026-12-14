import { catalog, effectiveParams, mountingsFor, type Collision } from '@my-home/shared';
import { furniture as furnitureTypes } from '../catalog/furniture';
import { elevationOfItem, mountingOfItem, type EditorItem } from '../editor/item';
import {
  hasIssues,
  issuesOf,
  mountHeightOf,
  typeOf,
  type EditorContext,
} from '../editor/operations';
import { piecePageHref } from '../placements/focus';
import { lightOf, type SelectedInfo, type FlaggedItem, type RoomInfo } from './FurniturePanel';

const ignoredParams = (item: EditorItem) => {
  const type = catalog.get(item.typeId);
  return type ? effectiveParams(type, item.params).ignored : [];
};

const typeNameOf = (item: EditorItem) =>
  furnitureTypes.get(item.typeId)?.name ?? `Unknown type "${item.typeId}"`;
export const nameOf = (item: EditorItem) => item.name || typeNameOf(item);

export function selectedInfo(
  ctx: EditorContext,
  item: EditorItem,
  homeId: string,
  items: EditorItem[],
  collision: Collision | undefined,
): SelectedInfo {
  const plan = ctx.plans.get(item.levelId);
  const room = plan?.rooms.find((r) => r.id === item.roomId);
  const resolved = typeOf(ctx, item);
  const problems: string[] = [];
  if (collision?.wallIds.length) problems.push('Overlaps a wall');
  if (collision?.itemIds.length) {
    const names = collision.itemIds.map((id) => {
      const other = items.find((i) => i.id === id);
      return other ? nameOf(other).toLowerCase() : id;
    });
    problems.push(`Overlaps ${names.join(', ')}`);
  }
  return {
    name: nameOf(item),
    typeName: typeNameOf(item),
    href: piecePageHref(item.typeId, homeId, item.id),
    where: room ? `in ${room.name}` : plan ? `on ${plan.levelName}` : '',
    mounting: mountingOfItem(item),
    mountings: resolved ? mountingsFor(resolved.type) : [mountingOfItem(item)],
    elevation: elevationOfItem(item),
    hangsAt: mountHeightOf(ctx, item),
    ...lightOf(resolved),
    problems,
  };
}

export function flaggedItems(
  ctx: EditorContext,
  items: EditorItem[],
  editing: boolean,
): FlaggedItem[] {
  return items.flatMap((item) => {
    const issues = issuesOf(ctx, item);
    const ignored = ignoredParams(item);
    if (!hasIssues(issues) && ignored.length === 0) return [];
    return [
      {
        id: item.id,
        label: nameOf(item),
        problems: [
          ...(issues.unknownType ? [`type "${item.typeId}" is not in the catalogue`] : []),
          ...(issues.missingLevel ? [`level "${item.levelId}" is not in the home model`] : []),
          ...(issues.missingRoom && !issues.missingLevel
            ? [`room "${item.roomId}" is not in the home model`]
            : []),
          ...(issues.offWall ? ['hangs on no wall (its wall is gone or moved)'] : []),
          ...(issues.aboveCeiling ? ['reaches above the ceiling'] : []),
          ...(ignored.length > 0 ? [`ignored: ${ignored.join(', ')}`] : []),
        ],
        canRelocate: editing && issues.missingLevel,
      },
    ];
  });
}

export function toolbarItem(
  roomShown: boolean,
  room: RoomInfo | undefined,
  editing: boolean,
  selected: SelectedInfo | undefined,
) {
  if (roomShown && room) return { name: room.name, typeName: 'Room', href: undefined };
  return editing ? undefined : selected;
}
