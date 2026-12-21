import { NewestCapture, VisionResult } from '@my-home/shared/android';
import type { NativeClient } from './client';

export async function analyseNewest(app: NativeClient): Promise<VisionResult> {
  const { capture } = await app.request('captures.newest', {}, NewestCapture);
  if (!capture) throw new Error('no photo of this account on the phone: Bind, then take one');
  return app.request('vision.analyze', { captureId: capture.captureId }, VisionResult);
}
