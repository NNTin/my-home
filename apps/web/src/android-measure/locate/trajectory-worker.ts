import { fitTrajectory, type TrajectoryInput } from './trajectory-fit';
import type { TrajectoryMap } from './trajectory-map';

export interface TrajectoryRequest {
  map: TrajectoryMap;
  input: TrajectoryInput;
}

self.onmessage = ({ data }: MessageEvent<TrajectoryRequest>) => {
  self.postMessage(fitTrajectory(data.map, data.input));
};
