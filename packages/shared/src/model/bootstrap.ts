import { z } from 'zod';
import { HomeId, HomeModel } from './home-model';
import { HomeSummary } from './homes';
import { OpeningOverride, Placement } from './userdata';

export const BOOTSTRAP_PATH = '/api/bootstrap';

export const bootstrapUrl = (homeId?: string | null): string =>
  homeId ? `${BOOTSTRAP_PATH}?home=${encodeURIComponent(homeId)}` : BOOTSTRAP_PATH;

export const BootstrapQuery = z.object({ home: HomeId.optional() });
export type BootstrapQuery = z.infer<typeof BootstrapQuery>;

export const BootstrapHome = z.object({
  model: HomeModel,
  openingOverrides: z.array(OpeningOverride).optional(),
  placements: z.array(Placement).optional(),
});
export type BootstrapHome = z.infer<typeof BootstrapHome>;

export const BootstrapResponse = z.object({
  homes: z.array(HomeSummary),
  home: BootstrapHome.optional(),
});
export type BootstrapResponse = z.infer<typeof BootstrapResponse>;
