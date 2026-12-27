import type { HomeModel } from './home-model';
import { pointInPolygon, type Vec2 } from './plan-maths';
import { stairLayout } from './stair-layout';
import { windowBoards, type WindowBoard } from './window-boards';

export interface FixedSupport {
  id: string;
  levelId: string;
  top: number;
  polygon: Vec2[];
}

export interface FixedSupports {
  steps(levelId: string): FixedSupport[];
  carriers(levelId: string): FixedSupport[];
  boardTopsAt(levelId: string, point: Vec2): number[];
  boardsAt(
    levelId: string,
    piece: { mounting?: string | undefined; elevation?: number | undefined },
    tolerance: number,
  ): Vec2[][];
}

export function fixedSupports(model: HomeModel): FixedSupports {
  const elevationOf = (levelId: string) =>
    model.levels.find((l) => l.id === levelId)?.elevation.value;
  const steps: FixedSupport[] = (model.stairs ?? []).flatMap((stair) => {
    const [from, to] = [elevationOf(stair.levelId), elevationOf(stair.toLevelId)];
    if (from === undefined || to === undefined) return [];
    return stairLayout(stair, to - from).steps.flatMap((s) => {
      const [a, b, c, d] = s.corners;
      if (!a || !b || !c || !d) return [];
      return [{ id: stair.id, levelId: stair.levelId, top: s.top, polygon: [a, b, d, c] }];
    });
  });
  const boards = new Map<string, WindowBoard[]>();
  const boardsOf = (levelId: string) => {
    let found = boards.get(levelId);
    if (!found) boards.set(levelId, (found = windowBoards(model, levelId)));
    return found;
  };
  const stepsOf = (levelId: string) => steps.filter((s) => s.levelId === levelId);
  return {
    steps: stepsOf,
    carriers: (levelId) => [...stepsOf(levelId), ...boardsOf(levelId)],
    boardTopsAt: (levelId, point) =>
      boardsOf(levelId)
        .filter((b) => pointInPolygon(point, b.polygon))
        .map((b) => b.top),
    boardsAt: (levelId, piece, tolerance) => {
      if ((piece.mounting ?? 'floor') !== 'floor') return [];
      const bottom = piece.elevation ?? 0;
      return boardsOf(levelId)
        .filter((b) => bottom > tolerance && Math.abs(b.top - bottom) <= tolerance)
        .map((b) => b.polygon);
    },
  };
}
