import type { ActivitySpot } from '@my-home/shared/activity-spots';
import { FIGURE_PARTS } from './figure';
import { fading, type Track } from './live-tracks';
import type { Rest } from './walk';

export const INSTANCED_BEYOND = 2;

export const PERSON_DRAWS = 1;

export interface FigureLayout {
  plain: readonly Track[];
  instanced: readonly Track[];
  people: boolean;
  key: string;
}

export function figureLayout(tracks: Iterable<Track>, people = false): FigureLayout {
  const all = [...tracks];
  const fades = all.filter(fading);
  const rest = all.filter((track) => !fading(track));
  const instanced = !people && rest.length > INSTANCED_BEYOND ? rest : [];
  const plain = instanced.length ? fades : all;
  const ids = (list: readonly Track[]) =>
    list.map((track) => `${track.entityId}=${track.name}${fading(track) ? '~' : ''}`).join();
  return {
    plain,
    instanced,
    people,
    key: `${people ? 'people' : 'figures'}|${ids(plain)}|${ids(instanced)}`,
  };
}

export const figureDrawCalls = ({
  plain,
  instanced,
  people,
}: Pick<FigureLayout, 'plain' | 'instanced' | 'people'>) =>
  people
    ? plain.length * PERSON_DRAWS
    : (plain.length + (instanced.length ? 1 : 0)) * FIGURE_PARTS.length;

export function exitOf(spots: readonly ActivitySpot[]): Rest | undefined {
  const exit = spots
    .filter(({ activity }) => activity === 'arrive')
    .sort((a, b) => a.elevation - b.elevation || a.id.localeCompare(b.id))[0];
  if (!exit) return undefined;
  return {
    x: exit.at.x,
    y: exit.elevation,
    z: exit.at.z,
    yaw: exit.yaw,
    levelId: exit.levelId,
    posture: 'stand',
  };
}
