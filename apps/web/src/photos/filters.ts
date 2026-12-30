import type { Photo } from '@my-home/shared';

export interface PhotoFilters {
  level: string;
  room: string;
  tag: string;
  request: string;
  from: string;
  to: string;
  ai: ImageChoice;
  kind: string;
}

export type ImageChoice = '' | 'ai' | 'renders' | 'none';

const showsPhotos = (choice: ImageChoice) => choice === '' || choice === 'none';

export const NO_FILTERS: PhotoFilters = {
  level: '',
  room: '',
  tag: '',
  request: '',
  from: '',
  to: '',
  ai: '',
  kind: '',
};
export const OUTDOORS = 'outdoors';

const localDay = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export function filterPhotos(photos: Photo[], f: PhotoFilters): Photo[] {
  if (!showsPhotos(f.ai)) return [];
  return photos.filter((p) => {
    if (f.level && (f.level === OUTDOORS ? p.levelId !== null : p.levelId !== f.level))
      return false;
    if (f.room && p.capturedRoomId !== f.room && p.room?.id !== f.room) return false;
    if (f.tag && !p.tags.includes(f.tag)) return false;
    if (f.request && (f.request === 'any' ? p.requestId === null : p.requestId !== f.request))
      return false;
    const day = localDay(p.takenAt);
    return !(f.from && day < f.from) && !(f.to && day > f.to);
  });
}

export function roomLabel(photo: Photo): { name: string; missing: boolean } {
  if (photo.capturedRoomStatus === 'missing') {
    return {
      name: photo.capturedRoomName ?? photo.capturedRoomId ?? 'Unknown room',
      missing: true,
    };
  }
  const name = photo.room?.name ?? photo.capturedRoomName;
  return { name: name ?? (photo.levelId ? 'No room' : 'Outside'), missing: false };
}

export interface Option {
  value: string;
  label: string;
}

export function filterOptions(photos: Photo[]): { rooms: Option[]; tags: string[] } {
  const rooms = new Map<string, string>();
  const tags = new Set<string>();
  for (const p of photos) {
    if (p.room) rooms.set(p.room.id, p.room.name);
    if (p.capturedRoomId && !rooms.has(p.capturedRoomId)) {
      const gone = p.capturedRoomStatus === 'missing' ? ' (not in this model)' : '';
      rooms.set(p.capturedRoomId, `${p.capturedRoomName ?? p.capturedRoomId}${gone}`);
    }
    for (const tag of p.tags) tags.add(tag);
  }
  return {
    rooms: [...rooms]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    tags: [...tags].sort(),
  };
}
