import { Appearance, AppearanceRequest } from '@my-home/shared/masks';
import { request, sent } from '.';

export const petAppearance = (homeId: string, body: AppearanceRequest, signal: AbortSignal) =>
  request('POST', `/api/homes/${encodeURIComponent(homeId)}/pets/appearance`, Appearance, {
    body: sent(AppearanceRequest, body),
    signal,
  });
