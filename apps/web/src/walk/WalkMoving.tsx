import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { SkSegmented } from '../hud/SkSegmented';
import { createScope, inScope, type Scope } from '../scope/scope';
import { jpegOf } from './arJpeg';
import { photoTap, type PhotoTap } from './arPhoto';
import type { CameraHints } from './prepareImage';
import type { Walk } from './useWalk';

const WalkShare = lazy(async () => ({
  default: (await import('../live/live-share')).WalkShare,
}));

const MOVING = [
  { value: 'manual', label: 'Pad' },
  { value: 'automatic', label: 'Automatic' },
] as const;

export type Moving = (typeof MOVING)[number]['value'];

export interface MovingControl {
  mode: Moving;
  supported: boolean;
  notice: string | undefined;
  root(element: HTMLElement | null): void;
  panel(element: HTMLElement | null): void;
  start(): void;
  stop(): Promise<void>;
  photo(): Promise<{ blob: Blob; camera: CameraHints } | undefined>;
}

const PHOTO_WAIT_MS = 3000;
export const NO_FRAME = 'the camera gave no picture in time: hold the phone up and try again';

async function tooLate(scope: Scope): Promise<never> {
  await scope.sleep(PHOTO_WAIT_MS);
  throw new Error(NO_FRAME);
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function arSupported(): Promise<boolean> {
  try {
    return (await navigator.xr?.isSessionSupported('immersive-ar')) ?? false;
  } catch {
    return false;
  }
}

export function useMoving(walk: Pick<Walk, 'track' | 'setPad'>, holding: boolean): MovingControl {
  const [mode, setMode] = useState<Moving>('manual');
  const [supported, setSupported] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const running = useRef<{ scope: Scope; photos: PhotoTap; done: Promise<void> } | null>(null);
  const held = useRef(false);
  const alive = useRef(true);

  useEffect(
    () =>
      inScope(async (scope) => {
        const ok = await arSupported();
        if (!scope.ended) setSupported(ok);
      }),
    [],
  );
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      running.current?.scope.end();
    };
  }, []);
  useEffect(() => {
    held.current = holding;
  }, [holding]);

  const showSent = async (sent: Promise<string> | undefined) => {
    const text = await sent;
    if (text && alive.current && running.current === null)
      setNotice((shown) => (shown ? `${shown} · ${text}` : text));
  };

  const automatic = async (
    overlay: HTMLElement,
    slot: HTMLElement,
    scope: Scope,
    photos: PhotoTap,
  ) => {
    try {
      const { default: locate } = await import('../android-measure/locate/android-locate');
      const run = await locate({
        overlay: slot,
        root: overlay,
        scope,
        channel: 'walk',
        depth: 'default',
        quiet: true,
        photos,
        onPose: (figure) => {
          if (!held.current && !scope.ended) walk.track(figure);
        },
      });
      void showSent(run.diagnostics);
      if (scope.ended) return;
      if (run.last && !held.current) walk.track(run.last);
      const failed = 'failed' in run.outcome ? run.outcome.failed : run.outcome.error;
      if (failed) setNotice(`Automatic stopped: ${failed}`);
    } catch (error) {
      if (!scope.ended) setNotice(`Automatic did not start: ${message(error)}`);
    } finally {
      scope.end();
      if (running.current?.scope === scope) running.current = null;
      if (alive.current) setMode('manual');
    }
  };

  return {
    mode,
    supported,
    notice,
    root: setRoot,
    panel: setPanel,
    start() {
      if (!root || !panel || running.current) return;
      const scope = createScope();
      const photos = photoTap(scope);
      walk.setPad(0, 0);
      setMode('automatic');
      setNotice(undefined);
      running.current = { scope, photos, done: automatic(root, panel, scope, photos) };
    },
    async stop() {
      const run = running.current;
      if (!run) return;
      run.scope.end();
      setMode('manual');
      await run.done;
    },
    async photo() {
      held.current = true;
      setNotice(undefined);
      try {
        const run = running.current;
        if (!run) throw new Error('Automatic is not running');
        const { image, fovH } = await Promise.race([run.photos.take(), tooLate(run.scope)]);
        const camera = { width: image.width, height: image.height, fovH };
        return { blob: await jpegOf(image), camera };
      } catch (error) {
        held.current = false;
        setNotice(`No photo: ${message(error)}`);
        return undefined;
      }
    },
  };
}

export function WalkMoving({
  homeId,
  walk,
  moving,
}: {
  homeId: string;
  walk: Pick<Walk, 'figureRef'>;
  moving: Pick<MovingControl, 'mode' | 'supported' | 'notice' | 'start' | 'stop'>;
}) {
  return (
    <>
      {moving.supported && (
        <SkSegmented
          className="walk-moving"
          label="Moving"
          size="compact"
          options={MOVING}
          value={moving.mode}
          onChange={(next) => {
            if (next === 'automatic') moving.start();
            else void moving.stop();
          }}
        />
      )}
      {moving.mode === 'manual' && (
        <Suspense fallback={null}>
          <WalkShare homeId={homeId} figureRef={walk.figureRef} />
        </Suspense>
      )}
      {moving.notice && (
        <span className="walk-share-notice" role="status">
          {moving.notice}
        </span>
      )}
    </>
  );
}
