import { cameraReader, readbackSize } from '../hands/readback';
import type { PhotoTap } from '../../walk/arPhoto';
import { cameraPhotos } from './xr-photo-camera';
import type { LocateResult } from '../locate-report';
import type { Candidate } from './match';
import { DEPTH_BETWEEN_HZ, type Recorder } from './recorder';
import { recordingName, type RecordingHeader } from './recording';
import { planeWatch } from './xr-planes';

const RECORDED_CANDIDATES = 20;

export const candidatesOf = (candidates: readonly Candidate[]): Candidate[] =>
  candidates.slice(0, RECORDED_CANDIDATES).map((c) => ({
    dx: +c.dx.toFixed(3),
    dz: +c.dz.toFixed(3),
    dyaw: +c.dyaw.toFixed(5),
    pivotX: +c.pivotX.toFixed(3),
    pivotZ: +c.pivotZ.toFixed(3),
    share: +c.share.toFixed(4),
  }));

export async function sha256Of(text: string): Promise<string | null> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

export function cameraRecording(
  recorder: Recorder | null,
  session: XRSession,
  gl: WebGL2RenderingContext,
  photos?: PhotoTap,
) {
  if (!recorder && !photos) return null;
  const record = recorder && frameRecording(recorder, session, gl);
  const read = cameraPhotos(session, gl);
  return (view: XRView, seen: XRFrame, within: XRReferenceSpace) => {
    record?.(view, seen, within);
    photos?.frame(() => read(view));
  };
}

function frameRecording(recorder: Recorder, session: XRSession, gl: WebGL2RenderingContext) {
  const binding = new XRWebGLBinding(session, gl);
  let reader: ((image: WebGLTexture) => ImageData) | null = null;
  let frame: XRFrame | null = null;
  let space: XRReferenceSpace | null = null;
  const planes = planeWatch<XRPlane>(
    (line) => recorder.line(line),
    (plane) =>
      (frame && space ? frame.getPose(plane.planeSpace, space) : null)?.transform.matrix ?? null,
  );
  return (view: XRView, seen: XRFrame, within: XRReferenceSpace) => {
    frame = seen;
    space = within;
    if (seen.detectedPlanes) planes(seen.detectedPlanes, performance.now());
    const camera = view.camera;
    if (!recorder.cameraDue() || !camera) return;
    if (!reader) {
      const { width, height } = readbackSize(camera.width, camera.height, 360);
      reader = cameraReader(gl, width, height);
    }
    const image = binding.getCameraImage(camera);
    if (image) recorder.camera(reader(image));
  };
}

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
