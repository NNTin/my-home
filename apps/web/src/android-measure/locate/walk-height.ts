const SAMPLES = 61;
const SETTLED = 8;
const TOLERANCE_M = 0.45;
const LOWEST_M = 0.65;
const HIGHEST_M = 2.3;
const UNSTEADY_MS = 8_000;
const SAMPLE_MS = 500;

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

export class CameraHeight {
  private heights: number[] = [];
  private shift = 0;
  private floorY: number | null = null;
  private pending = false;
  private lastOff = -Infinity;
  private steady = true;
  private sampled = -Infinity;

  get typical(): number | null {
    return this.heights.length >= SETTLED ? median(this.heights) : null;
  }

  get ok(): boolean {
    return this.steady;
  }

  get floor(): number | null {
    return this.floorY === null ? null : this.floorY + this.shift;
  }

  check(t: number, cameraY: number, floorY: number): boolean {
    if (floorY !== this.floorY) {
      const moved = this.floorY === null ? 0 : this.floorY + this.shift - floorY;
      this.heights = this.heights.map((height) => height + moved);
      this.floorY = floorY;
      this.shift = 0;
    }
    const typical = this.typical;
    if (this.pending && typical !== null) this.shift = cameraY - floorY - typical;
    this.pending = false;
    const height = cameraY - floorY - this.shift;
    this.steady =
      typical === null
        ? height >= LOWEST_M && height <= HIGHEST_M
        : Math.abs(height - typical) <= TOLERANCE_M;
    if (!this.steady) {
      this.lastOff = t;
      return false;
    }
    if (t - this.sampled < SAMPLE_MS) return true;
    this.sampled = t;
    this.heights.push(height);
    if (this.heights.length > SAMPLES) this.heights.shift();
    return true;
  }

  unsteadyAt(t: number): boolean {
    return t - this.lastOff < UNSTEADY_MS;
  }

  reanchor() {
    this.pending = true;
  }
}
