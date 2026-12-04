import { CHECK_WINDOW, FINE_AROUND, FINE_WINDOW, TOLERANT, WIDE_WINDOW } from './match';
import type { Scoring, SearchWindow } from './match';
import { SCORED_MIN_M } from './map';
import {
  BAND_HIGH_M,
  BAND_LOW_M,
  RANGE_FAR_M,
  RANGE_NEAR_M,
  SAMPLE_STEP,
  THIN_CELL_M,
} from './points';

const DEG = Math.PI / 180;

export interface LocateParams {
  scoring: Scoring;
  fixWindow: SearchWindow;
  fineWindow: SearchWindow;
  fineAround: number;
  checkWindow: SearchWindow;
  fixShare: number;
  fixMargin: number;
  distinctM: number;
  distinctRad: number;
  checkShare: number;
  scoredMinM: number;
  bandLowM: number;
  bandHighM: number;
  rangeNearM: number;
  rangeFarM: number;
  thinCellM: number;
  sampleStep: number;
  mostPoints: number;
  bufferMost: number;
  fixMinPoints: number;
  fixCollectMs: number;
  fixTurnRad: number;
  fixLongestMs: number;
  checkEveryMs: number;
  checkAfterM: number;
  checkCollectMs: number;
}

export const DEFAULT_PARAMS: LocateParams = {
  scoring: TOLERANT,
  fixWindow: WIDE_WINDOW,
  fineWindow: FINE_WINDOW,
  fineAround: FINE_AROUND,
  checkWindow: CHECK_WINDOW,
  fixShare: 0.35,
  fixMargin: 0.08,
  distinctM: 2 * TOLERANT.zero,
  distinctRad: 15 * DEG,
  checkShare: 0.35,
  scoredMinM: SCORED_MIN_M,
  bandLowM: BAND_LOW_M,
  bandHighM: BAND_HIGH_M,
  rangeNearM: RANGE_NEAR_M,
  rangeFarM: RANGE_FAR_M,
  thinCellM: THIN_CELL_M,
  sampleStep: SAMPLE_STEP,
  mostPoints: 400,
  bufferMost: 4000,
  fixMinPoints: 150,
  fixCollectMs: 4000,
  fixTurnRad: 300 * DEG,
  fixLongestMs: 12_000,
  checkEveryMs: 10_000,
  checkAfterM: 2,
  checkCollectMs: 1000,
};

export function withOverrides(
  base: LocateParams,
  overrides: Readonly<Record<string, number>>,
): LocateParams {
  const next = structuredClone(base) as unknown as Record<string, unknown>;
  for (const [name, value] of Object.entries(overrides)) {
    const path = name.split('.');
    let at: Record<string, unknown> = next;
    for (const key of path.slice(0, -1)) {
      const inner = at[key];
      if (!inner || typeof inner !== 'object') throw new Error(`no parameter ${name}`);
      at = inner as Record<string, unknown>;
    }
    const last = path.at(-1)!;
    if (typeof at[last] !== 'number') throw new Error(`no parameter ${name}`);
    if (!Number.isFinite(value)) throw new Error(`${name} must be a number`);
    at[last] = value;
  }
  return next as unknown as LocateParams;
}
