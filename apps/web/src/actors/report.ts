export interface ModelReport {
  id: string;
  bytes: number;
  fetchMs: number;
  parseMs: number;
  triangles: number;
  warmMs?: number;
}

const reports = new Map<string, ModelReport>();

export function modelLoaded(report: ModelReport): void {
  reports.set(report.id, report);
}

export function modelsWarmed(ids: readonly string[], warmMs: number): void {
  for (const id of ids) {
    const report = reports.get(id);
    if (report) reports.set(id, { ...report, warmMs });
  }
}

export const modelReports = (): readonly ModelReport[] => [...reports.values()];

export function forgetModelReports(): void {
  reports.clear();
}
