import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { SkSegmented } from '../hud/SkSegmented';
import { createScope, inScope, type Scope } from '../scope/scope';
import type { Walk } from './useWalk';

const WalkShare = lazy(async () => ({
  default: (await import('../live/live-share')).WalkShare,
}));

const MOVING = [
  { value: 'manual', label: 'Manual' },
  { value: 'automatic', label: 'Automatic' },
] as const;

type Moving = (typeof MOVING)[number]['value'];

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function arSupported(): Promise<boolean> {
  try {
    return (await navigator.xr?.isSessionSupported('immersive-ar')) ?? false;
  } catch {
    return false;
  }
}

export function WalkMoving({
  homeId,
  walk,
}: {
  homeId: string;
  walk: Pick<Walk, 'figureRef' | 'place'>;
}) {
  const [moving, setMoving] = useState<Moving>('manual');
  const [supported, setSupported] = useState(false);
  const [notice, setNotice] = useState<string>();
  const overlay = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLButtonElement>(null);
  const running = useRef<Scope | null>(null);

  useEffect(
    () =>
      inScope(async (scope) => {
        const ok = await arSupported();
        if (!scope.ended) setSupported(ok);
      }),
    [],
  );
  useEffect(() => () => running.current?.end(), []);

  const automatic = async () => {
    const root = overlay.current;
    const button = end.current;
    if (!root || !button || running.current) return;
    const scope = createScope();
    running.current = scope;
    setMoving('automatic');
    setNotice(undefined);
    try {
      const { default: locate } = await import('../android-measure/locate/android-locate');
      const run = await locate({
        overlay: root,
        end: button,
        scope,
        channel: 'walk',
        depth: 'default',
        quiet: true,
      });
      if (scope.ended) return;
      if (run.last) walk.place(run.last);
      const failed = 'failed' in run.outcome ? run.outcome.failed : run.outcome.error;
      if (failed) setNotice(`Automatic stopped: ${failed}`);
    } catch (error) {
      if (!scope.ended) setNotice(`Automatic did not start: ${message(error)}`);
    } finally {
      if (running.current === scope) running.current = null;
      if (!scope.ended) setMoving('manual');
    }
  };

  return (
    <>
      {supported && (
        <SkSegmented
          className="walk-moving"
          label="Moving"
          size="compact"
          options={MOVING}
          value={moving}
          onChange={(next) => {
            if (next === 'automatic') void automatic();
          }}
        />
      )}
      {moving === 'manual' && (
        <Suspense fallback={null}>
          <WalkShare homeId={homeId} figureRef={walk.figureRef} />
        </Suspense>
      )}
      {notice && (
        <span className="walk-share-notice" role="status">
          {notice}
        </span>
      )}
      <div className="android-measure-overlay walk-ar-overlay" ref={overlay}>
        <button type="button" className="android-measure-end" ref={end}>
          Manual
        </button>
      </div>
    </>
  );
}
