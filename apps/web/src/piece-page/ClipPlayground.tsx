import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type RefObject,
} from 'react';
import { SkButton } from '../hud/SkButton';
import { SkSegmented } from '../hud/SkSegmented';
import { SkSlider } from '../hud/SkSlider';
import { useLayoutMode } from '../hud/useLayoutMode';
import type { ActorModelId } from '../models/assets';
import type { LoadedModel } from '../models/instance';
import { loadModel } from '../models/load';
import { inScope } from '../scope/scope';
import { ViewportBoundary } from './ViewportBoundary';
import type { AnimationChoice } from './petAnimations';

const speeds = [
  { label: '¼×', value: '0.25' },
  { label: '½×', value: '0.5' },
  { label: '1×', value: '1' },
] as const;

export interface PreviewProps {
  model: LoadedModel;
  choice: AnimationChoice;
  playing: boolean;
  speed: number;
  progressRef: RefObject<number>;
  onProgress(value: number): void;
  resetRef: RefObject<(() => void) | undefined>;
}

export interface ClipPlaygroundProps {
  name: string;
  loaded: LoadedModel | undefined;
  failed: boolean;
  choices: readonly AnimationChoice[];
  initial: AnimationChoice;
  startPhase: number;
  Preview: ComponentType<PreviewProps>;
  onChosen(choice: AnimationChoice): void;
  note(choice: AnimationChoice): string;
}

export function useActorModel(model: ActorModelId) {
  const device = useLayoutMode() === 'desktop' ? 'desktop' : 'phone';
  const [loaded, setLoaded] = useState<LoadedModel>();
  const [failed, setFailed] = useState(false);
  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const actor = await loadModel(model, device);
          if (!scope.ended) setLoaded(actor);
        } catch {
          if (!scope.ended) setFailed(true);
        }
      }),
    [model, device],
  );
  return { loaded, failed };
}

export function startPhaseOf(choice: AnimationChoice, frame: string | null): number {
  const seconds = frame === null || frame.trim() === '' ? NaN : Number(frame);
  if (!Number.isFinite(seconds) || choice.seconds <= 0) return 0;
  return Math.min(Math.max(seconds / choice.seconds, 0), 1);
}

function Stage({
  name,
  loaded,
  failed,
  children,
  viewport,
}: {
  name: string;
  loaded: LoadedModel | undefined;
  failed: boolean;
  children: (model: LoadedModel) => ReactNode;
  viewport: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div ref={viewport} className="piece-viewport">
      <ViewportBoundary
        fallback={
          <p role="alert" className="piece-viewport-failed">
            This browser could not start the 3D preview.
          </p>
        }
      >
        {loaded ? (
          children(loaded)
        ) : failed ? (
          <p className="piece-viewport-failed" role="alert">
            Could not load {name}’s model.
          </p>
        ) : (
          <p className="piece-viewport-failed" role="status">
            Loading {name}…
          </p>
        )}
      </ViewportBoundary>
    </div>
  );
}

export function ClipPlayground({
  name,
  loaded,
  failed,
  choices,
  initial,
  startPhase,
  Preview,
  onChosen,
  note,
}: ClipPlaygroundProps) {
  const resetRef = useRef<() => void>(undefined);
  const viewport = useRef<HTMLDivElement>(null);
  const progress = useRef(startPhase);
  const [phase, setPhase] = useState(startPhase);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState('1');
  const [choice, setChoice] = useState(initial);
  const ended = phase === 1 && !choice.loop;
  const report = (value: number) => {
    setPhase(value);
    if (value === 1) setPlaying(false);
  };
  const seek = (value: number) => {
    progress.current = value;
    report(value);
  };
  const choose = (action: AnimationChoice) => {
    viewport.current?.scrollIntoView?.({ block: 'nearest' });
    setChoice(action);
    seek(0);
    setPlaying(true);
    onChosen(action);
  };
  return (
    <>
      <section className="piece-stage" aria-label="Preview">
        <Stage name={name} loaded={loaded} failed={failed} viewport={viewport}>
          {(model) => (
            <Preview
              model={model}
              choice={choice}
              playing={playing}
              speed={Number(speed)}
              progressRef={progress}
              onProgress={report}
              resetRef={resetRef}
            />
          )}
        </Stage>
        <div className="piece-tools">
          <SkButton
            size="compact"
            disabled={!loaded}
            onClick={() => {
              if (ended) seek(0);
              setPlaying(!playing);
            }}
          >
            {playing ? 'Pause' : ended ? 'Replay' : 'Play'}
          </SkButton>
          <SkSegmented
            size="compact"
            label="Playback speed"
            value={speed}
            options={speeds}
            onChange={setSpeed}
          />
          <SkButton
            variant="secondary"
            size="compact"
            disabled={!loaded}
            onClick={() => resetRef.current?.()}
          >
            Reset view
          </SkButton>
        </div>
        <div className="pet-timeline">
          <SkSlider
            head={false}
            label="Animation progress"
            min={0}
            max={100}
            step={1}
            unit="%"
            value={Math.round(100 * phase)}
            disabled={!loaded}
            onInput={(n) => {
              setPlaying(false);
              seek(n / 100);
            }}
          />
          <span>
            {(phase * choice.seconds).toFixed(2)} / {choice.seconds.toFixed(2)} s
          </span>
        </div>
      </section>
      <section className="piece-section pet-playground" aria-labelledby="pet-playground-title">
        <h2 id="pet-playground-title">Playground</h2>
        <p className="piece-note">
          Choose an animation to play it. Drag to turn the view and scroll or pinch to zoom.
        </p>
        <div className="pet-actions" role="group" aria-label="Animations">
          {choices.map((c) => (
            <SkButton
              key={c.id}
              size="compact"
              variant="secondary"
              disabled={!loaded}
              pressed={c.id === choice.id}
              onClick={() => choose(c)}
            >
              {c.label}
            </SkButton>
          ))}
        </div>
        <p className="pet-caption">
          <strong>{choice.label}</strong> · {choice.seconds} s ·{' '}
          {choice.loop ? 'Loops' : 'Plays once'}
        </p>
        <p className="piece-note">{note(choice)}</p>
      </section>
    </>
  );
}
