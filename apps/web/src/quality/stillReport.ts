export interface StillReport {
  stillMs: number | undefined;
  stills: number;
  stillSamples: number;
}

let report: StillReport = { stillMs: undefined, stills: 0, stillSamples: 0 };

export const stillReport = (): StillReport => ({ ...report });

export function stillDrawn(samples: number, ms: number) {
  report = { stillMs: ms, stills: report.stills + 1, stillSamples: samples };
}
