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
}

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
});
const home = blankFrames();
const ar = blankFrames();
const arCanvases = new WeakSet<object>();

export function drawsAr(canvas: object): void {
  arCanvases.add(canvas);
}

export function countViewerFrame<T extends string, R>(
  gl: Drawing,
  tier: T,
  draw: (tier: T) => R,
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
  }
}

export const viewerFrames = (): ViewerFrames => ({ ...home });

export const arViewFrames = (): ViewerFrames => ({ ...ar });
