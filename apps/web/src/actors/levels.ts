export interface LevelView {
  readonly levels: readonly { id: string; index: number; elevation: number }[];
  readonly maxLevelIndex: number;
  readonly hiddenLevels: readonly string[];
}

export function actorLevel(levelId: string, view: LevelView) {
  const level = view.levels.find(({ id }) => id === levelId);
  const shown =
    level !== undefined &&
    !view.hiddenLevels.includes(levelId) &&
    level.index <= view.maxLevelIndex;
  return { shown, elevation: level?.elevation ?? 0 };
}
