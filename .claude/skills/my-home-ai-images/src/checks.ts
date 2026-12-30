export function sameShape(
  result: { width: number; height: number },
  source: { width: number; height: number },
): boolean {
  const difference = result.width / result.height / (source.width / source.height) - 1;
  return difference < 0.03 && difference > -0.03;
}

export function shapeProblem(
  result: { width: number; height: number },
  source: { width: number; height: number },
): string | null {
  return sameShape(result, source)
    ? null
    : `the result is ${result.width}x${result.height}, another shape than the photo (${source.width}x${source.height}): the framing changed`;
}

export function aspectProblem(
  result: { width: number; height: number },
  size: { width: number; height: number },
): string | null {
  return sameShape(result, size)
    ? null
    : `the result is ${result.width}x${result.height}, another shape than the picture (${size.width} x ${size.height} m): it was not drawn in the picture's own shape`;
}

export function squareProblem(result: { width: number; height: number }): string | null {
  return result.width === result.height
    ? null
    : `the texture is ${result.width}x${result.height}, not square`;
}

export const LONG_SIDE = 384;
export const REACH = 5;

export function smallSize(width: number, height: number, long = LONG_SIDE): string {
  const scale = long / Math.max(width, height);
  const side = (value: number) => Math.trunc(Math.max(value * scale, 1));
  return `${side(width)}x${side(height)}`;
}

export interface Structure {
  readonly kept: boolean;
  readonly line: string;
  readonly score: number;
}

export function structureOf(
  means: { chance: number; drawn: number; kept: number },
  minimum: number,
): Structure {
  if (means.drawn < 0.002) {
    return {
      kept: false,
      score: 0,
      line: `structure 0.00 minimum ${minimum.toFixed(2)} (the result has no edges)`,
    };
  }
  const share = means.kept / means.drawn;
  const score = means.chance >= 0.999 ? 0 : (share - means.chance) / (1 - means.chance);
  return {
    kept: score >= minimum,
    score,
    line: `structure ${score.toFixed(2)} minimum ${minimum.toFixed(2)} (${share.toFixed(2)} of the result's edges on the photo's, chance ${means.chance.toFixed(2)})`,
  };
}

export function scoreOf(line: string): number | null {
  const match = /^structure (\d+(?:\.\d+)?)/.exec(line);
  return match ? Number(match[1]) : null;
}

export function viewportOf(image: { width: number; height: number }): string {
  return image.width >= image.height
    ? `${Math.round((1080 * image.width) / image.height)}x1080`
    : `1080x${Math.round((1080 * image.height) / image.width)}`;
}

export function flatProblem(
  kind: string,
  size: { width: number; height: number },
  params: Record<string, unknown>,
): string | null {
  if (kind === 'artwork')
    return aspectProblem(size, params.size as { width: number; height: number });
  if (kind !== 'texture') return null;
  const problem = squareProblem(size);
  if (!problem) params.tileSize = size.width;
  return problem;
}
