import { MODEL_NAMES, type ModelId } from '@my-home/shared';
import { useEffect, useRef, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkSegmented } from '../hud/SkSegmented';
import { SkSlider } from '../hud/SkSlider';
import { useLayoutMode } from '../hud/useLayoutMode';
import { modelRow } from '../models/assets';
import type { LoadedModel } from '../models/instance';
import { loadModel } from '../models/load';
import { chunkLoaded } from '../published/states';
import { href, keptQuery, navigate, useDocumentTitle, useRestoredScroll } from '../routing';
import { inScope } from '../scope/scope';
import { Notes } from './Notes';
import { PetPreview } from './PetPreview';
import { SubjectPhotos } from './Photos';
import { ViewportBoundary } from './ViewportBoundary';
import { animationsFor, type AnimationChoice } from './petAnimations';
import { useWhereUsed } from './useWhereUsed';
import './piece.css';
import './pet.css';
import { ProblemNote } from '../problem/ProblemNote';
import { EditBadge, EditToggle } from '../editMode/EditToggle';

chunkLoaded('pet-page');

const speeds = [
  { label: '¼×', value: '0.25' },
  { label: '½×', value: '0.5' },
  { label: '1×', value: '1' },
] as const;

function PetPhotosNotes({ model }: { model: ModelId }) {
  const { state, reload } = useWhereUsed(model);
  const subject = { kind: 'type', id: model } as const;
  return (
    <section className="piece-section photos-notes" aria-labelledby="photos-notes-title">
      <h2 id="photos-notes-title">Photos &amp; notes</h2>
      {state.status === 'loading' && <p>Loading the photos…</p>}
      {state.status === 'error' && <ProblemNote problem={state.problem} />}
      {state.status === 'ready' && state.homes.length === 0 && <p>No photos yet.</p>}
      {state.status === 'ready' &&
        state.homes.map(({ home, photos, requests, error, notice }) => (
          <div key={home.id}>
            {state.homes.length > 1 && <h3>{home.name}</h3>}
            {error ? <ProblemNote problem={error} /> : notice && <ProblemNote problem={notice} />}
            {error ? (
              <SkButton variant="secondary" size="compact" onClick={() => void reload(home.id)}>
                Retry photos
              </SkButton>
            ) : (
              <SubjectPhotos
                homeId={home.id}
                name={MODEL_NAMES[model]}
                subject={subject}
                photos={photos}
                requests={requests}
                onChanged={() => reload(home.id)}
              />
            )}
          </div>
        ))}
      <Notes subject={subject} />
    </section>
  );
}

function usePetModel(model: ModelId) {
  const device = useLayoutMode() === 'desktop' ? 'desktop' : 'phone';
  const [loaded, setLoaded] = useState<LoadedModel>();
  const [failed, setFailed] = useState(false);
  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const pet = await loadModel(model, device);
          if (!scope.ended) setLoaded(pet);
        } catch {
          if (!scope.ended) setFailed(true);
        }
      }),
    [model, device],
  );
  return { loaded, failed };
}

function Playground({
  model,
  choices,
  initial,
}: {
  model: ModelId;
  choices: AnimationChoice[];
  initial: AnimationChoice;
}) {
  const resetRef = useRef<() => void>(undefined);
  const viewport = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  const [phase, setPhase] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState('1');
  const [choice, setChoice] = useState(initial);
  const { loaded, failed } = usePetModel(model);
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
    navigate(href({ page: 'pet', model }, { ...keptQuery(), animation: action.id }), {
      replace: true,
    });
  };
  return (
    <>
      <section className="piece-stage" aria-label="Preview">
        <div ref={viewport} className="piece-viewport">
          <ViewportBoundary
            fallback={
              <p role="alert" className="piece-viewport-failed">
                This browser could not start the 3D preview.
              </p>
            }
          >
            {loaded ? (
              <PetPreview
                model={loaded}
                choice={choice}
                playing={playing}
                speed={Number(speed)}
                progressRef={progress}
                onProgress={report}
                resetRef={resetRef}
              />
            ) : failed ? (
              <p className="piece-viewport-failed" role="alert">
                Could not load {MODEL_NAMES[model]}’s model.
              </p>
            ) : (
              <p className="piece-viewport-failed" role="status">
                Loading {MODEL_NAMES[model]}…
              </p>
            )}
          </ViewportBoundary>
        </div>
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
        <p className="piece-note">
          {choice.id === 'pet'
            ? 'A stroke makes the ears move, the eyes close and the head lean into the hand.'
            : `Movement plays in place. The preview won’t move ${MODEL_NAMES[model]} in your home.`}
        </p>
      </section>
    </>
  );
}

export default function PetPage({ model }: { model: ModelId }) {
  const name = MODEL_NAMES[model];
  const layout = useLayoutMode();
  const home = keptQuery();
  const row = modelRow(model);
  useDocumentTitle(name);
  useRestoredScroll();
  const choices = row ? animationsFor(row) : [];
  const animation = new URLSearchParams(location.search).get('animation');
  const initial = choices.find((c) => c.id === animation) ?? choices[0];
  return (
    <div
      className={`page piece-page pet-page ${layout === 'desktop' ? 'desktop' : `mobile ${layout}`}`}
    >
      <header className="page-header">
        <SkButton className="page-back" variant="secondary" href={href({ page: 'catalog' }, home)}>
          ← Catalogue
        </SkButton>
        <h1>{name}</h1>
        <SkButton size="compact" variant="secondary" href={href({ page: 'viewer' }, home)}>
          Home
        </SkButton>
        <div className="page-edit-line">
          <EditToggle className="page-edit" />
          <EditBadge />
        </div>
      </header>
      <main className="page-main">
        <p className="piece-description">
          Pets ·{' '}
          {model === 'cat.pepper' ? 'White cat with dark tabby markings' : 'Ginger and white cat'}
        </p>
        <div className="piece-layout">
          {initial ? (
            <Playground key={model} initial={initial} model={model} choices={choices} />
          ) : (
            <p role="alert">No animations available.</p>
          )}
          <PetPhotosNotes model={model} />
        </div>
      </main>
    </div>
  );
}
