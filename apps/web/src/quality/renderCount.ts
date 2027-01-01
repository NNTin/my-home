let viewer = 0;

export function countViewerRender(): void {
  viewer += 1;
}

export const viewerRenders = () => viewer;

export interface ViewerFrames {
  count: number;
  beautiful: number;
  ms: number;
  tier: string | null;
  pixelRatio: number | null;
  onGpu: number[];
}

export const ON_GPU_MOST = 8;

interface Drawing {
  domElement: object;
  getPixelRatio(): number;
}

const blankFrames = (): ViewerFrames => ({
  count: 0,
  beautiful: 0,
  ms: 0,
  tier: null,
  pixelRatio: null,
  onGpu: [],
});
const home = blankFrames();
const ar = blankFrames();
const arCanvases = new WeakSet<object>();

export function drawsAr(canvas: object): void {
  arCanvases.add(canvas);
}

interface Fence {
  inFlight(): number;
}

function countOnGpu({ onGpu }: ViewerFrames, fence: Fence) {
  const at = Math.min(fence.inFlight(), ON_GPU_MOST);
  while (onGpu.length <= at) onGpu.push(0);
  onGpu[at] = (onGpu[at] ?? 0) + 1;
}

export function countViewerFrame<T extends string, R>(
  gl: Drawing,
  tier: T,
  draw: (tier: T) => R,
  fence?: Fence,
): R {
  const frames = arCanvases.has(gl.domElement) ? ar : home;
  const began = performance.now();
  try {
    return draw(tier);
  } finally {
    frames.count += 1;
    if (tier === 'beautiful') frames.beautiful += 1;
    frames.ms += performance.now() - began;
    frames.tier = tier;
    frames.pixelRatio = gl.getPixelRatio();
    if (fence) countOnGpu(frames, fence);
  }
}

export const viewerFrames = (): ViewerFrames => ({ ...home, onGpu: [...home.onGpu] });

export const arViewFrames = (): ViewerFrames => ({ ...ar, onGpu: [...ar.onGpu] });

export interface OnGpu {
  mean: number;
  most: number;
}

export function onGpuBetween(before: readonly number[], after: readonly number[]): OnGpu | null {
  let frames = 0;
  let total = 0;
  let most = 0;
  after.forEach((count, onGpu) => {
    const drawn = count - (before[onGpu] ?? 0);
    if (drawn <= 0) return;
    frames += drawn;
    total += drawn * onGpu;
    most = onGpu;
  });
  return frames ? { mean: Math.round((total / frames) * 100) / 100, most } : null;
}
