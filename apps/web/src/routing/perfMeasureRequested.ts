export const perfMeasureRequested = (search: string) =>
  new URLSearchParams(search).get('perf') === 'measure';
