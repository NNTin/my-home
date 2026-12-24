import type { PhotoRequest } from '@my-home/shared';
import { useEffect, useState } from 'react';
import { activeRequest, openRequests } from '../photos/requests';
import type { RequestSwitch } from './requestSettings';

interface Asked {
  requests: PhotoRequest[] | undefined;
  standing: Parameters<typeof activeRequest>[1];
  requestSwitch: RequestSwitch | undefined;
  onChoose: ((requestId: string | undefined) => void) | undefined;
}

export function useWalkRequests({ requests = [], standing, requestSwitch, onChoose }: Asked) {
  const [chosenId, setChosenId] = useState<string>();
  const open = openRequests(requests);
  const shown = requestSwitch?.shown ?? true;
  const visible = shown ? open : open.filter((r) => r.id === chosenId);
  const request = activeRequest(visible, standing, chosenId);
  const choose = (id: string | undefined) => {
    setChosenId(id);
    onChoose?.(id);
  };
  useEffect(() => () => onChoose?.(undefined), [onChoose]);
  const spots = visible.flatMap((r) =>
    r.position
      ? [
          {
            ...r.position,
            id: r.id,
            ...(r.yaw !== null && { yaw: r.yaw }),
            levelId: r.levelId ?? undefined,
            active: r.id === request?.id,
          },
        ]
      : [],
  );
  const onShown =
    requestSwitch &&
    ((next: boolean) => {
      if (!next) choose(undefined);
      requestSwitch.show(next);
    });
  return { open, request, spots, chosenId, choose, shown, onShown };
}

export function requestGhostsOf(
  requests: PhotoRequest[],
  spotOf: (request: PhotoRequest) => { x: number; y: number; z: number } | undefined,
  { shown, chosenId }: { shown: boolean; chosenId: string | undefined },
) {
  return openRequests(requests).flatMap((request) => {
    const spot = shown || request.id === chosenId ? spotOf(request) : undefined;
    return spot
      ? [
          {
            id: request.id,
            position: [spot.x, spot.y, spot.z] satisfies [number, number, number],
            yaw: request.yaw,
            pitch: request.pitch,
            active: request.id === chosenId,
          },
        ]
      : [];
  });
}
