let viewer = 0;

export function countViewerRender(): void {
  viewer += 1;
}

export const viewerRenders = () => viewer;
