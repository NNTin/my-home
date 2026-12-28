export const SPOT_POSTURES = ['stand', 'sit', 'lie'] as const;
export type SpotPosture = (typeof SPOT_POSTURES)[number];

export const SPOT_ACTIVITIES = [
  'code',
  'type',
  'browse',
  'cook',
  'eat',
  'meet',
  'read',
  'build',
  'idle',
  'wait',
  'operate',
  'monitor',
  'arrive',
] as const;
export type SpotActivity = (typeof SPOT_ACTIVITIES)[number];
