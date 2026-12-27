import type { Photo, PhotoPose } from '@my-home/shared';
import { roomLabel } from './filters';
import { headingDegrees } from './frustum';

const time = (iso: string, timeStyle: 'short' | 'medium') =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle });

export function thumbnailTimes(photos: Photo[]): Map<string, string> {
  const groups = new Map<string, Photo[]>();
  for (const photo of photos) {
    const key = `${roomLabel(photo).name} · ${time(photo.takenAt, 'short')}`;
    groups.set(key, [...(groups.get(key) ?? []), photo]);
  }
  const times = new Map<string, string>();
  for (const group of groups.values()) {
    const seconds = group.map((photo) => time(photo.takenAt, 'medium'));
    group.forEach((photo, i) => {
      const own = time(photo.takenAt, 'medium');
      times.set(
        photo.id,
        group.length === 1
          ? time(photo.takenAt, 'short')
          : seconds.indexOf(own) === seconds.lastIndexOf(own)
            ? own
            : `${own}, photo ${i + 1} of ${group.length}`,
      );
    });
  }
  return times;
}

export function placeOf(photo: Photo, level: string | undefined): string {
  if (photo.room || photo.capturedRoomName) return `in the ${roomLabel(photo).name}`;
  return photo.levelId ? `on the ${level ?? 'level'}` : 'outside';
}

const WINDS = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
];

export const windOf = (yaw: number) => WINDS[Math.round(headingDegrees(yaw) / 45) % 8] ?? 'north';

export function tiltOf(pitch: number): string {
  const degrees = (pitch * 180) / Math.PI;
  const size = Math.abs(degrees);
  if (size < 5) return 'straight ahead';
  const way = degrees > 0 ? 'up' : 'down';
  if (size < 25) return `slightly ${way}`;
  if (size < 60) return way;
  return `steeply ${way}`;
}

export function poseInWords(
  pose: Pick<PhotoPose, 'position' | 'yaw' | 'pitch'>,
  place: { where: string; floor: number | undefined },
): string {
  const height =
    place.floor === undefined
      ? ''
      : `, ${(pose.position.y - place.floor).toFixed(1)} m above the floor`;
  const tilt = tiltOf(pose.pitch);
  const looking =
    tilt === 'straight ahead'
      ? `looking ${windOf(pose.yaw)}`
      : `looking ${windOf(pose.yaw)} and ${tilt}`;
  return `Taken ${place.where}${height}, ${looking}.`;
}

export function reasonParts(reason: string): { first: string; rest: string } {
  const text = reason.trim();
  const line = text.indexOf('\n');
  if (line >= 0) return { first: text.slice(0, line).trim(), rest: text.slice(line + 1).trim() };
  const [, first, rest] = /^(.+?[.?!])\s+(\S[\s\S]*)$/.exec(text) ?? [];
  return first && rest ? { first, rest } : { first: text, rest: '' };
}
