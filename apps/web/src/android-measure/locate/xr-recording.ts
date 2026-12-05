import type { LocateResult } from '../locate-report';
import { DEPTH_BETWEEN_HZ, type Recorder } from './recorder';
import { recordingName, type RecordingHeader } from './recording';

type Capture = Pick<RecordingHeader, 'modelSha256' | 'map' | 'params' | 'start'> & {
  commit: string | null;
  startedAt: Date;
};

export async function finishLocateRecording(
  recorder: Recorder,
  result: LocateResult,
  capture: Capture,
) {
  const camera = result.granted.includes('camera-access');
  const { x, y, z, yaw, levelId } = capture.start.figure;
  const file = await recorder.finish({
    format: 1,
    startedAt: capture.startedAt.toISOString(),
    commit: capture.commit,
    channel: result.channel,
    browser: navigator.userAgent,
    depth: { ...result.depth, betweenChecksHz: DEPTH_BETWEEN_HZ },
    planeDetection: result.planeDetection,
    camera: { granted: camera, videoType: recorder.videoType },
    start: {
      homeId: capture.start.homeId,
      figure: { x, y, z, yaw, ...(levelId !== undefined && { levelId }) },
      ageS: capture.start.ageS,
    },
    modelSha256: capture.modelSha256,
    map: capture.map,
    params: capture.params,
  });
  const name = recordingName(capture.startedAt);
  result.recording = {
    name,
    bytes: file.bytes.length,
    seconds: file.seconds,
    video: file.video,
    camera,
    stoppedBy: file.stoppedBy,
  };
  return { outcome: result, recording: { name, bytes: file.bytes, seconds: file.seconds } };
}
