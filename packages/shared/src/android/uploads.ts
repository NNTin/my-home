import { z } from 'zod';
import { Count, Sha256 } from './primitives';
import { DraftMeta, draftStates, draftUnion, MAX_DRAFT_META_BYTES, RetriedAfter } from './states';

export const DraftDetail = draftUnion({ meta: DraftMeta });

const FrozenOf = {
  meta: z.string().max(MAX_DRAFT_META_BYTES),
  inputSha256: Sha256,
  metadataSha256: Sha256,
  preparedBytes: Count,
};
const frozen = draftStates(FrozenOf);
export const FrozenUpload = z.discriminatedUnion('state', [
  frozen.variant('uploading', Sha256, RetriedAfter),
  frozen.outcome('auth-required'),
  frozen.outcome('retryable'),
]);
export type FrozenUpload = z.infer<typeof FrozenUpload>;
