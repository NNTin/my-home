import type { LiveCategory, LivePublish } from '@my-home/shared/live';
import { refused } from '../core/errors';

export function checkFields(
  poses: LivePublish['poses'],
  categoryOf: (entityId: string) => LiveCategory | undefined,
) {
  const named = poses.find(
    ({ entityId, actorId }) => actorId !== undefined && categoryOf(entityId) !== 'pet',
  );
  if (named) throw refused('invalid', `Entity "${named.entityId}" is not a pet`);
  const unlike = poses.find(
    ({ entityId, agent }) => (agent !== undefined) !== (categoryOf(entityId) === 'agent'),
  );
  if (unlike)
    throw refused(
      'invalid',
      `Entity "${unlike.entityId}" carries agent fields if and only if it is an agent`,
    );
}
