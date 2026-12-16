import { refused } from '../core/errors';

export interface Bucket {
  tokens: number;
  filledAt: number;
}

export function take(bucket: Bucket, at: number, rate: number, what: string): void {
  bucket.tokens = Math.min(rate, bucket.tokens + ((at - bucket.filledAt) / 1000) * rate);
  bucket.filledAt = at;
  if (bucket.tokens < 1) throw refused('too-many', `At most ${rate} writes a second ${what}`);
  bucket.tokens -= 1;
}
