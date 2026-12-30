import {
  PhotoPose,
  type GeneratedImage,
  type GeneratedImageKind,
  type Photo,
} from '@my-home/shared';
import { filterPhotos, type PhotoFilters } from './filters';

export const GENERATED_KINDS: { value: GeneratedImageKind; label: string }[] = [
  { value: 'cleanup', label: 'Cleanup' },
  { value: 'geometry', label: 'Geometry' },
  { value: 'perspective', label: 'Perspectives' },
  { value: 'texture', label: 'Texture' },
  { value: 'artwork', label: 'Artwork' },
  { value: 'restyle', label: 'Restyled render' },
  { value: 'model-render', label: 'Model render' },
];

export const kindLabel = (kind: GeneratedImageKind) =>
  GENERATED_KINDS.find((k) => k.value === kind)!.label;

export const madeBy = (image: Pick<GeneratedImage, 'generator'>) =>
  image.generator === 'codex' ? 'AI generated' : 'Rendered from the model';

export const shortMark = (image: Pick<GeneratedImage, 'generator'>) =>
  image.generator === 'codex' ? 'AI' : 'Model';

export const generatedLabel = (image: Pick<GeneratedImage, 'generator' | 'kind' | 'status'>) =>
  `${madeBy(image)} · ${kindLabel(image.kind)} · ${image.status}`;

export const generatedFrom = (images: GeneratedImage[], photoId: string) =>
  images.filter((image) => image.sources.some((s) => s.kind === 'photo' && s.id === photoId));

export function filterGenerated(
  images: GeneratedImage[],
  photos: Photo[],
  f: PhotoFilters,
): GeneratedImage[] {
  if (f.ai === 'none') return [];
  const byKind = f.kind ? images.filter((image) => image.kind === f.kind) : images;
  if (!(f.level || f.room || f.tag || f.request || f.from || f.to)) return byKind;
  const matching = new Set<string>(
    filterPhotos(photos, { ...f, ai: '', kind: '' }).map((p) => p.id),
  );
  return byKind.filter((image) =>
    image.sources.some((s) => s.kind === 'photo' && matching.has(s.id)),
  );
}

const POSE_TOLERANCE = 1e-6;

function samePose(a: PhotoPose, b: PhotoPose) {
  const near = (x: number | undefined, y: number | undefined) =>
    x === y || (x !== undefined && y !== undefined && Math.abs(x - y) <= POSE_TOLERANCE);
  return (
    near(a.position.x, b.position.x) &&
    near(a.position.y, b.position.y) &&
    near(a.position.z, b.position.z) &&
    near(a.yaw, b.yaw) &&
    near(a.pitch, b.pitch) &&
    near(a.fovH, b.fovH)
  );
}

export interface ModelRenderOfPhoto {
  image: GeneratedImage;
  current: boolean;
  commit: string | undefined;
}

export function modelRenderOf(
  images: GeneratedImage[],
  photo: Pick<Photo, 'id' | 'pose'>,
): ModelRenderOfPhoto | undefined {
  const image = images
    .filter(
      (i) =>
        i.kind === 'model-render' &&
        i.deletedAt === null &&
        i.status !== 'rejected' &&
        i.params.photoId === photo.id,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!image) return undefined;
  const pose = PhotoPose.safeParse(image.params.pose);
  const { commit } = image.params;
  return {
    image,
    current: pose.success && samePose(pose.data, photo.pose),
    commit: typeof commit === 'string' ? commit : undefined,
  };
}
