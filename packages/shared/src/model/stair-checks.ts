import { STAIR_COUNTED_RISER, stairLayout, type StairShape } from './stair-layout';

const LENGTH_TOLERANCE_M = 1e-3;

type Issue = (path: (string | number)[], message: string) => void;

export function checkStairFlights(
  stair: StairShape & { id: string },
  path: (string | number)[],
  issue: Issue,
) {
  const points = stair.path.map((p) => [p.x.value, p.z.value] as const);
  const last = points.length - 2;
  points.slice(0, -1).forEach((a, j) => {
    const b = points[j + 1];
    if (b === undefined) return;
    const landings = (j > 0 ? 1 : 0) + (j < last ? 1 : 0);
    if (
      Math.hypot(b[0] - a[0], b[1] - a[1]) <
      (landings * stair.width.value) / 2 + LENGTH_TOLERANCE_M
    ) {
      issue(
        [...path, 'path', j + 1],
        `Stair "${stair.id}" has a flight too short for its landings`,
      );
    }
    const c = points[j + 2];
    if (c === undefined) return;
    const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
    if (Math.abs(dot) > LENGTH_TOLERANCE_M) {
      issue([...path, 'path', j + 1], `Stair "${stair.id}" must turn at right angles`);
    }
  });
}

export function checkStairRisers(
  stair: StairShape & { id: string },
  height: number,
  path: (string | number)[],
  issue: Issue,
) {
  if (!stair.riserCount || height <= 0) return;
  const count = stair.riserCount.value;
  const risers = stairLayout(stair, height).steps.length + 1;
  const rise = height / count;
  const slack = LENGTH_TOLERANCE_M / 10;
  if (risers !== count) {
    issue(
      [...path, 'riserCount'],
      `Stair "${stair.id}" cannot climb in ${count} risers: its flights and landings take ${risers}`,
    );
  } else if (rise < STAIR_COUNTED_RISER.min - slack || rise > STAIR_COUNTED_RISER.max + slack) {
    issue(
      [...path, 'riserCount'],
      `Stair "${stair.id}" has risers of ${rise.toFixed(3)} m, outside ${STAIR_COUNTED_RISER.min} to ${STAIR_COUNTED_RISER.max}`,
    );
  }
}
