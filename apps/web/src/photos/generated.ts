import type { GeneratedImage, GeneratedImageKind, Photo } from '@my-home/shared';
import { filterPhotos, type PhotoFilters } from './filters';

export const GENERATED_KINDS: { value: GeneratedImageKind; label: string }[] = [
  { value: 'cleanup', label: 'Cleanup' },
  { value: 'geometry', label: 'Geometry' },
  { value: 'perspective', label: 'Perspectives' },
  { value: 'texture', label: 'Texture' },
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
