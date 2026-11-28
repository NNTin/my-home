import type { ParamValues, PlacementMounting, PlanPosition } from '@my-home/shared';

export interface EditorItem {
  id: string;
  typeId: string;
  name: string;
  levelId: string;
  roomId?: string;
  position: PlanPosition;
  rotationY: number;
  mounting?: PlacementMounting;
  elevation?: number;
  params: ParamValues;
}

export const mountingOfItem = (item: Pick<EditorItem, 'mounting'>): PlacementMounting =>
  item.mounting ?? 'floor';

export const elevationOfItem = (item: Pick<EditorItem, 'mounting' | 'elevation'>): number =>
  item.mounting === 'ceiling' ? 0 : (item.elevation ?? 0);

export function withMounting(
  item: EditorItem,
  mounting: PlacementMounting,
  elevation: number,
): EditorItem {
  const next = { ...item };
  delete next.mounting;
  delete next.elevation;
  return {
    ...next,
    ...(mounting !== 'floor' && { mounting }),
    ...(mounting !== 'ceiling' && elevation !== 0 && { elevation }),
  };
}
