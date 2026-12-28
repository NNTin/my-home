import type { ActorId } from '@my-home/shared';
import type {
  LiveAgent,
  LiveCategory,
  LivePose,
  LivePublish,
  LiveShownQuality,
} from '@my-home/shared/live';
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

export interface Shown {
  pose: LivePose;
  quality?: LiveShownQuality;
  actorId?: ActorId;
  agent?: LiveAgent;
  updatedAt: string;
}

export const shownOf = (
  { pose, quality, actorId, agent }: Omit<LivePublish['poses'][number], 'entityId'>,
  updatedAt: string,
): Shown => ({
  pose,
  ...(quality && { quality }),
  ...(actorId !== undefined && { actorId }),
  ...(agent && { agent }),
  updatedAt,
});
