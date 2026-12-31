import { POOL_SIZE, SHADOW_LAMPS } from '../lighting/lampCounts';

export const BUDGETS = {
  drawCalls: { default: { phone: 150, desktop: 250 }, whole: { phone: 252, desktop: 400 } },
  trianglesWhole: 150_000,
  trianglesPerPiece: 5_000,
  shadowLights: { phone: 1 + SHADOW_LAMPS.phone, desktop: 1 + SHADOW_LAMPS.desktop },
  litLamps: POOL_SIZE,
  medianFrameMs: { phone: 33, desktop: 17 },
  modelParseMs: 150,
  modelWarmMs: 100,
  refinedFrameMs: { phone: 300, desktop: undefined },
} as const;
