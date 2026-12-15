import type { PlanTransform } from './frame';
import { sample } from './match';
import type { LocateParams } from './params';
import { addPoints, planPointsFrom, type PointBuffer } from './pipeline';
import { depthPicture, type DepthSampler } from './points';
import { rounded, toBase64, type RecordingLine } from './recording';
import { addSweep, sweepPoints, sweepSize, type Sweep } from './sweep';

type Use = Extract<RecordingLine, { kind: 'depth' }>['use'];

function depthAt(info: XRCPUDepthInformation, u: number, v: number): number | null {
  try {
    return info.getDepthInMeters(u, v);
  } catch {
    return null;
  }
}

export function depthOf(frame: XRFrame, view: XRView, missing?: (reason: string) => void) {
  try {
    const info = frame.getDepthInformation(view) ?? null;
    if (!info) missing?.('no depth for this frame');
    return info;
  } catch (error) {
    missing?.(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    return null;
  }
}

export function depthSampler(info: XRCPUDepthInformation): DepthSampler {
  return { width: info.width, height: info.height, depthAt: (u, v) => depthAt(info, u, v) };
}

export function depthCopy(info: XRCPUDepthInformation, format: string | null): DepthSampler {
  const data = info.data.slice(0);
  return depthPicture({
    width: info.width,
    height: info.height,
    rawValueToMeters: info.rawValueToMeters,
    normDepthBufferFromNormView: Array.from(info.normDepthBufferFromNormView.matrix),
    values: format === 'float32' ? new Float32Array(data) : new Uint16Array(data),
  });
}

export function pointCollection(params: LocateParams, recover: boolean) {
  const buffer: PointBuffer = new Map();
  const sweep: Sweep = new Map();
  return {
    clear() {
      buffer.clear();
      sweep.clear();
    },
    get size() {
      return buffer.size + sweepSize(sweep);
    },
    read(info: XRCPUDepthInformation, view: XRView, floor: number, plan: PlanTransform, use: Use) {
      const matrix = view.transform.matrix;
      const points = planPointsFrom(
        depthSampler(info),
        view.projectionMatrix,
        matrix,
        floor,
        plan,
        params,
      );
      if (recover && use === 'fix') addSweep(sweep, points, matrix, plan, params);
      else addPoints(buffer, points, params);
    },
    fix() {
      const rays = sweepPoints(sweep, params.mostPoints);
      return { rays, points: recover ? rays : sample([...buffer.values()], params.mostPoints) };
    },
    check: () => sample([...buffer.values()], params.mostPoints),
  };
}

export function depthRecord(
  info: XRCPUDepthInformation,
  view: XRView,
  floorX: number,
  plan: PlanTransform,
  use: Use,
  i: number,
  format: string,
): Omit<Extract<RecordingLine, { kind: 'depth' }>, 't'> {
  return {
    kind: 'depth',
    i,
    width: info.width,
    height: info.height,
    format,
    rawValueToMeters: info.rawValueToMeters,
    normDepthBufferFromNormView: rounded(info.normDepthBufferFromNormView.matrix, 6),
    data: toBase64(new Uint8Array(info.data)),
    projection: rounded(view.projectionMatrix, 6),
    view: rounded(view.transform.matrix, 5),
    floorX,
    plan: { ...plan },
    use,
  };
}
