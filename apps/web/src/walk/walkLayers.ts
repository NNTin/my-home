import { useEffect } from 'react';
import type { WalkLayer, WalkTop } from '../keys/escape';

export interface WalkOpen {
  readonly capture: boolean;
  readonly viewfinder: boolean;
  readonly calibrate: boolean;
  readonly requests: boolean;
  readonly options: boolean;
}

export interface WalkShown {
  readonly photo: boolean;
  readonly viewfinder: boolean;
  readonly sensors: boolean;
  readonly calibrating: boolean;
  readonly listed: boolean;
  readonly requests: number;
  readonly options: boolean;
}

export const walkOpen = (s: WalkShown): WalkOpen => ({
  capture: s.photo,
  viewfinder: s.viewfinder,
  calibrate: s.sensors && s.calibrating && !s.photo,
  requests: s.listed && s.requests > 0 && !s.photo,
  options: s.options,
});

export function topWalkLayer(open: WalkOpen): WalkTop | undefined {
  if (open.capture) return 'task';
  if (open.viewfinder) return 'viewfinder';
  if (open.calibrate) return 'calibrate';
  if (open.requests) return 'requests';
  if (open.options) return 'options';
  return undefined;
}

export interface WalkLayers {
  readonly top: WalkTop | undefined;
  close(): void;
}

let layers: WalkLayers | undefined;

export function setWalkLayers(next: WalkLayers | undefined): void {
  layers = next;
}

export const walkLayers = (): WalkLayers | undefined => layers;

const TRIGGER: Record<WalkLayer, string> = {
  viewfinder: '.walk-actions .shutter',
  calibrate: '.walk-calibrate-toggle',
  requests: '.walk-requests-toggle',
  options: '.walk-options-toggle',
};

export function useWalkLayers(shown: WalkShown, closers: Record<WalkLayer, () => void>) {
  const open = walkOpen(shown);
  const top = topWalkLayer(open);
  const close = (layer: WalkLayer) => {
    closers[layer]();
    document.querySelector<HTMLElement>(`.walk-hud ${TRIGGER[layer]}`)?.focus();
  };
  useEffect(() => {
    setWalkLayers({
      top,
      close: () => {
        if (top !== undefined && top !== 'task') close(top);
      },
    });
    return () => setWalkLayers(undefined);
  });
  return { open, close };
}
