import type { LocateResult } from '../locate-report';
import { noteDiagnostics } from '../diagnostics-status';
import type { Scope } from '../../scope/scope';
import {
  browserSystem,
  buildRun,
  deviceOf,
  diagnosticsChoice,
  DIAGNOSTICS_MOST_BYTES,
  DIAGNOSTICS_MOST_MS,
  factsOf,
  sendRun,
  startCapture,
  type DiagnosticsCapture,
  type Facts,
} from './diagnostics';
import type { PlanTransform } from './frame';
import type { LocateRun } from './locate-run';
import { startRecorder, type Correction, type Recorder } from './recorder';
import { finishLocateRecording } from './xr-recording';

type Capture = Parameters<typeof finishLocateRecording>[2];
type Ending = Pick<LocateRun, 'evidence' | 'last'>;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function diagnosticsRecorder(frames: boolean) {
  return startRecorder({
    video: frames,
    depthHz: 0,
    keepsDepth: false,
    mostMs: DIAGNOSTICS_MOST_MS,
    mostBytes: DIAGNOSTICS_MOST_BYTES,
  });
}

interface Sending {
  kind: 'walk' | 'locate';
  homeId: string;
  startedAt: Date;
  frames: boolean;
  facts: Facts;
  capture: DiagnosticsCapture;
  result: LocateResult;
}

async function send(recording: Uint8Array<ArrayBuffer>, run: Sending): Promise<string> {
  const { result } = run;
  try {
    const bytes = buildRun(
      recording,
      {
        kind: run.kind,
        startedAt: run.startedAt.toISOString(),
        endedAt: new Date().toISOString(),
        seconds: Math.round(result.seconds * 10) / 10,
        frames: run.frames,
        commit: run.facts.commit,
        app: run.facts.app,
        device: deviceOf(),
        summary: {
          ...run.capture.summary(),
          firstFixMs: result.walking?.firstMs ?? result.fix.ms,
          endedBy: result.endedBy.slice(0, 200),
          error: result.error?.slice(0, 500) ?? null,
        },
      },
      run.homeId,
    );
    return await sendRun(run.homeId, bytes);
  } catch (error) {
    return `Diagnostics not sent: ${message(error)}`;
  }
}

export function locateDiagnostics(record: boolean, scope: Scope, overlay: HTMLElement) {
  const choice = diagnosticsChoice();
  let recorder: Recorder | null = null;
  let capture: DiagnosticsCapture | null = null;
  let watching: Scope | null = null;
  let facts: Promise<Facts> | null = null;
  const end = () => watching?.end();

  async function sent(recording: Uint8Array<ArrayBuffer>, run: Omit<Sending, 'facts' | 'capture'>) {
    try {
      if (!capture || !facts) return 'Diagnostics not sent';
      return await send(recording, { ...run, facts: await facts, capture });
    } finally {
      end();
    }
  }

  return {
    records: record || choice.on,
    start(): Recorder | null {
      recorder = record ? startRecorder() : choice.on ? diagnosticsRecorder(choice.frames) : null;
      if (!recorder || !choice.on) return recorder;
      watching = scope.child();
      capture = startCapture(recorder, overlay, browserSystem(watching));
      facts = factsOf(watching);
      return recorder;
    },
    timed(run: XRFrameRequestCallback): XRFrameRequestCallback {
      const watched = capture;
      if (!watched) return run;
      return (time, frame) => {
        watched.frame(time);
        try {
          run(time, frame);
        } finally {
          watched.worked();
        }
      };
    },
    layer: (layer: XRWebGLLayer) =>
      capture?.layer({ width: layer.framebufferWidth, height: layer.framebufferHeight }),
    correct(correction: Correction, at: { x: number; z: number }): PlanTransform {
      recorder?.correction(correction, at);
      return correction.after;
    },
    stop: () => capture?.stop(),
    async finish(result: LocateResult, ending: Ending, header: Capture): Promise<LocateRun> {
      if (!recorder) {
        end();
        return { outcome: result, ...ending };
      }
      const known = facts ? await facts : null;
      const recorded = await finishLocateRecording(recorder, result, {
        ...header,
        commit: header.commit ?? known?.commit ?? null,
      });
      const kind = result.channel === 'walk' ? 'walk' : 'locate';
      const diagnostics = choice.on
        ? sent(recorded.recording.bytes, {
            kind,
            homeId: header.start.homeId,
            startedAt: header.startedAt,
            frames: choice.frames,
            result,
          })
        : undefined;
      if (diagnostics) void noteDiagnostics(diagnostics);
      else end();
      if (record) return { ...recorded, ...ending, ...(diagnostics && { diagnostics }) };
      delete result.recording;
      return { outcome: result, ...ending, ...(diagnostics && { diagnostics }) };
    },
  };
}
