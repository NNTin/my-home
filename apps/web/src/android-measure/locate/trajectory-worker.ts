import { fitTrajectory, type TrajectoryFit, type TrajectoryInput } from './trajectory-fit';
import type { TrajectoryMap } from './trajectory-map';

export interface TrajectoryRequest {
  map: TrajectoryMap;
  input: TrajectoryInput;
}

export interface TrajectoryResponse {
  fits: TrajectoryFit[];
  computeMs: number;
}

self.onmessage = ({ data }: MessageEvent<TrajectoryRequest>) => {
  const started = performance.now();
  const fits = fitTrajectory(data.map, data.input);
  self.postMessage({ fits, computeMs: performance.now() - started } satisfies TrajectoryResponse);
};
