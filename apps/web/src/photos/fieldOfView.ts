/** A phone's main camera, when the photo does not say: about 26 mm (35 mm equivalent). */
export const DEFAULT_FOCAL_LENGTH_35MM = 26;

export function horizontalFov(
  width: number,
  height: number,
  focalLength35mm = DEFAULT_FOCAL_LENGTH_35MM,
  zoom = 1,
): number {
  const across = width >= height || height <= 0 ? 1 : width / height;
  return 2 * Math.atan((18 * across) / (focalLength35mm * Math.max(zoom, 1e-3)));
}
