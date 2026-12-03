import type { GeneratedImage, Photo } from '@my-home/shared';
import { UsageError } from '../exit';

export type SubjectKind = 'type' | 'use';

export interface SubjectId {
  readonly kind: SubjectKind;
  readonly id: string;
}

export function parseSubject(option: string, value: string): SubjectId {
  const match = /^(type|use):(.+)$/.exec(value);
  if (!match?.[1] || !match[2]) {
    throw new UsageError(`${option} takes type:<typeId> or use:<useId>, not '${value}'`);
  }
  return { kind: match[1] as SubjectKind, id: match[2] };
}

function same(a: SubjectId, b: SubjectId): boolean {
  return a.kind === b.kind && a.id === b.id;
}

export interface Annotation {
  readonly note: string | null;
  readonly tags: readonly string[];
  readonly link: readonly SubjectId[];
  readonly unlink: readonly SubjectId[];
}

export function annotateBody(current: Photo, change: Annotation): Record<string, unknown> {
  const body: Record<string, unknown> = {
    tags: [...new Set([...current.tags, ...change.tags])].sort(),
  };
  if (change.note !== null) body.note = change.note;
  if (change.link.length + change.unlink.length > 0) {
    const linked = current.subjects.map(({ kind, id }) => ({ kind, id }));
    const added = change.link.filter((subject) => !linked.some((have) => same(have, subject)));
    body.subjects = [...linked, ...added].filter(
      (subject) => !change.unlink.some((drop) => same(drop, subject)),
    );
  }
  return body;
}

export function headingSource(photo: Photo): 'measured' | 'by hand' | 'not recorded' {
  if (photo.sensors?.source === 'sensor') return 'measured';
  return photo.sensors ? 'by hand' : 'not recorded';
}

export function sensorsView(photo: Photo): Record<string, unknown> {
  const words = {
    measured: 'measured by the phone',
    'by hand': 'set by hand',
    'not recorded': 'not recorded',
  } as const;
  return {
    id: photo.id,
    pose: photo.pose,
    sensors: photo.sensors,
    heading: words[headingSource(photo)],
  };
}

export function roomOf(photo: Photo): string {
  return photo.capturedRoomName ?? photo.room?.name ?? 'no room';
}

export function downloadLine(file: string, photo: Photo): string {
  return [file, roomOf(photo), photo.takenAt, `heading: ${headingSource(photo)}`, photo.note].join(
    '\t',
  );
}

export function copyLine(photo: Photo): string {
  return [photo.id, photo.takenAt, photo.capturedRoomName ?? 'no room', photo.note].join('\t');
}

export function photosToCopy(source: readonly Photo[], there: ReadonlySet<string>): Photo[] {
  return source.filter((photo) => !there.has(photo.id)).reverse();
}

export function photoMeta(photo: Photo): Record<string, unknown> {
  return {
    id: photo.id,
    levelId: photo.levelId,
    pose: photo.pose,
    takenAt: photo.takenAt,
    note: photo.note,
    tags: photo.tags,
    requestId: photo.requestId,
    capturedRoomId: photo.capturedRoomId,
    capturedRoomName: photo.capturedRoomName,
    ...(photo.sensors ? { sensors: photo.sensors } : {}),
    ...(photo.subjects.length
      ? { subjects: photo.subjects.map(({ kind, id }) => ({ kind, id })) }
      : {}),
  };
}

export interface Skipped {
  readonly id: string;
  readonly kind: string;
  readonly missing: readonly string[];
}

export interface ImagePlan {
  readonly copy: readonly GeneratedImage[];
  readonly skipped: readonly Skipped[];
}

export function planImages(
  source: readonly GeneratedImage[],
  imagesThere: ReadonlySet<string>,
  photosThere: ReadonlySet<string>,
): ImagePlan {
  const have = new Set(imagesThere);
  const missing = (image: GeneratedImage) =>
    image.sources
      .filter((ref) => (ref.kind === 'photo' ? !photosThere.has(ref.id) : !have.has(ref.id)))
      .map((ref) => `${ref.kind}:${ref.id}`);
  let left = source
    .filter((image) => image.status !== 'rejected' && !imagesThere.has(image.id))
    .reverse();
  const copy: GeneratedImage[] = [];
  for (;;) {
    const ready = left.filter((image) => missing(image).length === 0);
    if (!ready.length) break;
    copy.push(...ready);
    for (const image of ready) have.add(image.id);
    left = left.filter((image) => !ready.includes(image));
  }
  return {
    copy,
    skipped: left.map((image) => ({ id: image.id, kind: image.kind, missing: missing(image) })),
  };
}

export function imageLine(image: GeneratedImage): string {
  return [image.id, image.createdAt, image.kind, image.status].join('\t');
}

export function imageMeta(
  image: GeneratedImage,
  there: ReadonlySet<string>,
): Record<string, unknown> {
  return {
    id: image.id,
    kind: image.kind,
    generator: image.generator,
    sources: image.sources.map(({ kind, id, role }) => ({ kind, id, role })),
    prompt: image.prompt,
    params: image.params,
    note: image.note,
    tags: image.tags,
    ...(image.template ? { template: image.template } : {}),
    ...(image.model ? { model: image.model } : {}),
    ...(image.generatorVersion ? { generatorVersion: image.generatorVersion } : {}),
    ...(image.supersedesId && there.has(image.supersedesId)
      ? { supersedesId: image.supersedesId }
      : {}),
    ...(image.subjects.length
      ? { subjects: image.subjects.map(({ kind, id }) => ({ kind, id })) }
      : {}),
  };
}
