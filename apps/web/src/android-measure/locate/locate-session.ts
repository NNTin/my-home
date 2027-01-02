import type { Figure } from '../../walk/figure';
import { blankLocate, type LocateResult } from '../locate-report';
import type { LocateMap } from './map';
import { overlayRoot, type LocateOptions } from './locate-run';
import { coversWhileLive } from '../../scene/arCovers';

const REQUESTED = [
  'local-floor',
  'depth-sensing',
  'hit-test',
  'dom-overlay',
  'plane-detection',
  'camera-access',
];

export const startingResult = (
  options: LocateOptions,
  start: { figure: Figure; savedAt: number },
  map: LocateMap,
  buildMs: number,
): LocateResult => ({
  supported: false,
  requested: [...REQUESTED],
  granted: [],
  channel: options.channel,
  depth: { asked: options.depth, usage: null, format: null, type: null, pauseResume: false },
  planeDetection: false,
  start: {
    inside: start.figure.levelId !== undefined,
    ageS: Math.round((Date.now() - start.savedAt) / 1000),
  },
  map: {
    segments: map.segments.length,
    scored: map.scored.length,
    known: map.known.length,
    buildMs,
  },
  ...blankLocate(),
});

export const requestLocateSession = async (xr: XRSystem, options: LocateOptions) =>
  coversWhileLive(
    await xr.requestSession('immersive-ar', {
      requiredFeatures: ['local-floor', 'depth-sensing'],
      optionalFeatures: ['hit-test', 'dom-overlay', 'plane-detection', 'camera-access'],
      domOverlay: { root: overlayRoot(options) },
      depthSensing: {
        usagePreference: ['cpu-optimized'],
        dataFormatPreference: ['luminance-alpha', 'float32', 'unsigned-short'],
        ...(options.depth === 'raw'
          ? { depthTypeRequest: ['raw', 'smooth'] as XRDepthType[] }
          : {}),
      },
    }),
  );
