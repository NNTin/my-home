export const androidMeasureRequested = (search: string) =>
  new URLSearchParams(search).get('android') === 'measure';
