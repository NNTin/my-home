import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, type RefObject } from 'react';
import { Vector3 } from 'three';
import type { RoomLabel } from '../builder/visibility';
import { projectLabel } from '../geom/projectLabel';
import { useFrameRequest } from '../graphics/frameRequests';

export function RoomLabels({
  labels,
  layerRef,
}: {
  labels: RoomLabel[];
  layerRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div className="room-labels" ref={layerRef}>
      {labels.map((l) => (
        <div key={l.id} className="room-label" data-id={l.id} style={{ visibility: 'hidden' }}>
          {l.name}
        </div>
      ))}
    </div>
  );
}

export function RoomLabelTracker({
  labels,
  layerRef,
}: {
  labels: RoomLabel[];
  layerRef: RefObject<HTMLDivElement | null>;
}) {
  const invalidate = useFrameRequest('room-labels');
  const byId = useMemo(() => new Map(labels.map((l) => [l.id, l.at])), [labels]);
  const point = useMemo(() => new Vector3(), []);
  useEffect(() => invalidate(), [byId, invalidate]);
  useFrame(({ camera, size }) => {
    for (const el of layerRef.current?.children ?? []) {
      const node = el as HTMLElement;
      const at = byId.get(node.dataset.id ?? '');
      const p = at && projectLabel(at, camera, size.width, size.height, point);
      node.style.setProperty('visibility', p ? 'visible' : 'hidden');
      if (p)
        node.style.setProperty(
          'transform',
          `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, -50%)`,
        );
    }
  });
  return null;
}
