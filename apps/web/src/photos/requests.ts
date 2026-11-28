import type { PhotoRequest } from '@my-home/shared';

export const openRequests = (requests: PhotoRequest[]) =>
  requests.filter((r) => r.status === 'open' && r.deletedAt === null);

export const REQUEST_REACH = 1.5;

interface Standing {
  x: number;
  z: number;
  levelId?: string | undefined;
  roomId?: string | undefined;
}

export function activeRequest(
  requests: PhotoRequest[],
  figure: Standing,
  chosenId?: string,
): PhotoRequest | undefined {
  const open = openRequests(requests);
  const chosen = open.find((r) => r.id === chosenId);
  if (chosen) return chosen;
  const near = open
    .filter((r) => r.position && (r.levelId ?? undefined) === figure.levelId)
    .map((r) => ({
      request: r,
      distance: Math.hypot(r.position!.x - figure.x, r.position!.z - figure.z),
    }))
    .filter((r) => r.distance <= REQUEST_REACH)
    .sort((a, b) => a.distance - b.distance)[0];
  if (near) return near.request;
  return open.find((r) => !r.position && r.roomId !== null && r.roomId === figure.roomId);
}
