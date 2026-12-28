let viewer = 0;

export function countViewerRender(): void {
  viewer += 1;
}

export const viewerRenders = () => viewer;

export interface ViewerFrames {
  count: number;
  tier: string | null;
  pixelRatio: number | null;
}

const frames: ViewerFrames = { count: 0, tier: null, pixelRatio: null };

export function countViewerFrame<T extends string>(tier: T, pixelRatio: number): T {
  frames.count += 1;
  frames.tier = tier;
  frames.pixelRatio = pixelRatio;
  return tier;
}

export const viewerFrames = (): ViewerFrames => ({ ...frames });
