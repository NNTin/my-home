const LOCAL_FLOOR_WAIT_MS = 500;
const HIT_STABILITY_MS = 150;
const FALLBACK_MS = 3_000;

export function legacyFloor(elapsed: number, cameraY: number, hitY: number | undefined) {
  if (hitY !== undefined && hitY < cameraY - 0.5) return { y: hitY, how: 'hit test' };
  return elapsed > FALLBACK_MS ? { y: 0, how: 'local-floor' } : null;
}

export class WalkFloor {
  private hit: { y: number; since: number } | null = null;
  private chosen: 'hit test' | 'local-floor' | null = null;

  observe(elapsed: number, cameraY: number, hitY: number | undefined) {
    if (this.chosen === 'hit test') return null;
    if (hitY !== undefined && Math.abs(hitY) <= 0.32 && cameraY - hitY >= 0.5) {
      if (!this.hit || Math.abs(hitY - this.hit.y) >= 0.05) this.hit = { y: hitY, since: elapsed };
      if (elapsed - this.hit.since >= HIT_STABILITY_MS) {
        const changed = this.chosen === null || Math.abs(hitY) >= 0.08;
        this.chosen = 'hit test';
        return changed ? { y: hitY, how: this.chosen } : null;
      }
    } else this.hit = null;

    const plausibleHeight = cameraY >= 0.65 && cameraY <= 2.3;
    if (
      this.chosen ||
      (elapsed < FALLBACK_MS && (!plausibleHeight || elapsed < LOCAL_FLOOR_WAIT_MS))
    )
      return null;
    this.chosen = 'local-floor';
    return { y: 0, how: this.chosen };
  }
}
