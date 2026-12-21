import type { HomeId, HomeSeed, SeedNote } from '@my-home/shared';
import { conflict } from '../core/errors';
import { sameJson } from './history';
import type { NoteOwner } from './seed-rows';

export const ownsNote = (owner: NoteOwner, homeId: HomeId | null) =>
  owner.homeId === homeId && (owner.subjectKind === 'type') === (homeId === null);

const ownerName = ({ homeId, subjectKind }: NoteOwner) => {
  if (typeof homeId === 'string') return `home "${homeId}"`;
  if (homeId !== null) return 'an owner that cannot be read';
  return subjectKind === 'type' ? 'the catalogue types' : 'no home';
};

export const noteTaken = (id: string, owner: NoteOwner, homeId: HomeId | null) =>
  conflict(
    `Note "${id}" belongs to ${ownerName(owner)}: ${
      homeId === null ? 'a type note of the seeds' : `the seed of home "${homeId}"`
    } cannot take it`,
    { conflicts: [id] },
  );

const noteIn = (homeId: HomeId, note: SeedNote) =>
  note.subject.kind === 'type'
    ? `a type note in the seed of home "${homeId}"`
    : `a note of home "${homeId}"`;

export function checkSeedNotes(seeds: HomeSeed[]): SeedNote[] {
  const seen = new Map<string, { homeId: HomeId; note: SeedNote }>();
  for (const { homeId, notes } of seeds) {
    for (const note of notes) {
      const other = seen.get(note.id);
      if (!other) {
        seen.set(note.id, { homeId, note });
        continue;
      }
      if (other.note.subject.kind !== 'type' || note.subject.kind !== 'type') {
        throw new Error(
          `Note "${note.id}" is ${noteIn(other.homeId, other.note)} and ${noteIn(homeId, note)}`,
        );
      }
      if (!sameJson(other.note, note)) {
        throw new Error(
          `Type note "${note.id}" differs between the seeds of home "${other.homeId}" and home "${homeId}"`,
        );
      }
    }
  }
  return [...seen.values()].map(({ note }) => note).filter((n) => n.subject.kind === 'type');
}
