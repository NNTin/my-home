export const hudMeasureRequested = (search: string) =>
  new URLSearchParams(search).get('hud') === 'measure';
