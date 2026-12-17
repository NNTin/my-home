import { DraftList, VisionResult } from '@my-home/shared/android';
import type { NativeClient } from './client';

const ANALYSABLE = ['ready', 'uploading', 'auth-required', 'retryable', 'refused', 'conflicted'];

export async function analyseNewest(app: NativeClient): Promise<VisionResult> {
  const listed = await app.request('captures.list', {}, DraftList);
  const newest = listed.captures
    .filter((draft) => ANALYSABLE.includes(draft.state))
    .sort((a, b) => a.ageMs - b.ageMs)[0];
  if (!newest) throw new Error('no photo of this account on the phone: Bind, then take one');
  return app.request('vision.analyze', { captureId: newest.captureId }, VisionResult);
}
