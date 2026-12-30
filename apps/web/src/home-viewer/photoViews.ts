import type { Photo } from '@my-home/shared';
import { useMemo } from 'react';
import type { HomeScene } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';
import { filterPhotos, type PhotoFilters } from '../photos/filters';
import { aspectOf, fovHOf, frustumCorners } from '../photos/frustum';
import type { PhotoMarkerView } from '../scene/PhotoMarkers';
import { shownLevels } from './levels';

const VIEW_CONE_LENGTH = 0.8;

export interface MarkerInput {
  shown: boolean;
  scene: HomeScene;
  visibility: Visibility;
  photos: Photo[];
  filters: PhotoFilters;
  selectedId: string | undefined;
}

export function usePhotoMarkers(input: MarkerInput): PhotoMarkerView[] {
  const { shown, scene, visibility, photos, filters, selectedId } = input;
  return useMemo((): PhotoMarkerView[] => {
    if (!shown) return [];
    const levels = new Set(shownLevels(scene, visibility).map((l) => l.id));
    return filterPhotos(photos, filters)
      .filter((p) => p.levelId === null || levels.has(p.levelId))
      .map((p) => ({
        id: p.id,
        position: [p.pose.position.x, p.pose.position.y, p.pose.position.z],
        corners: frustumCorners(p.pose, fovHOf(p), aspectOf(p), VIEW_CONE_LENGTH, p.poseRoll),
        selected: p.id === selectedId,
        measured: p.sensors?.source === 'sensor',
      }));
  }, [shown, scene, visibility, photos, filters, selectedId]);
}

export function useMapPhotos(walking: boolean, photos: Photo[]) {
  return useMemo(
    () =>
      walking
        ? photos.map((p) => ({
            id: p.id,
            x: p.pose.position.x,
            z: p.pose.position.z,
            yaw: p.pose.yaw,
            levelId: p.levelId ?? undefined,
          }))
        : [],
    [walking, photos],
  );
}
