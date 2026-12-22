import {
  Appearance,
  AppearanceRequest,
  MASKS_STATUS_PATH,
  MasksStatus,
} from '@my-home/shared/masks';
import { request, sent } from '.';

export const petAppearance = (homeId: string, body: AppearanceRequest, signal: AbortSignal) =>
  request('POST', `/api/homes/${encodeURIComponent(homeId)}/pets/appearance`, Appearance, {
    body: sent(AppearanceRequest, body),
    signal,
  });

export const masksStatus = (signal: AbortSignal) =>
  request('GET', MASKS_STATUS_PATH, MasksStatus, { signal });
