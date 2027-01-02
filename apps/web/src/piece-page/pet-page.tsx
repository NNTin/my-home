import { MODEL_NAMES, type ModelId } from '@my-home/shared';
import { SkButton } from '../hud/SkButton';
import { useLayoutMode } from '../hud/useLayoutMode';
import { modelRow } from '../models/assets';
import { chunkLoaded } from '../published/states';
import { href, keptQuery, navigate, useDocumentTitle, useRestoredScroll } from '../routing';
import { ClipPlayground, startPhaseOf, useActorModel } from './ClipPlayground';
import { Notes } from './Notes';
import { PetPreview } from './PetPreview';
import { SubjectPhotos } from './Photos';
import { animationsFor, type AnimationChoice } from './petAnimations';
import { useWhereUsed } from './useWhereUsed';
import './piece.css';
import './pet.css';
import { ProblemNote } from '../problem/ProblemNote';
import { EditBadge, EditToggle } from '../editMode/EditToggle';

chunkLoaded('pet-page');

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

const petNote = (name: string) => (choice: AnimationChoice) =>
  choice.id === 'pet'
    ? 'A stroke makes the ears move, the eyes close and the head lean into the hand.'
    : `Movement plays in place. The preview won’t move ${name} in your home.`;

function Playground({
  model,
  choices,
  initial,
  startPhase,
}: {
  model: ModelId;
  choices: AnimationChoice[];
  initial: AnimationChoice;
  startPhase: number;
}) {
  const { loaded, failed } = useActorModel(model);
  return (
    <ClipPlayground
      name={MODEL_NAMES[model]}
      loaded={loaded}
      failed={failed}
      choices={choices}
      initial={initial}
      startPhase={startPhase}
      Preview={PetPreview}
      note={petNote(MODEL_NAMES[model])}
      onChosen={(action) =>
        navigate(href({ page: 'pet', model }, { ...keptQuery(), animation: action.id }), {
          replace: true,
        })
      }
    />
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
  const query = new URLSearchParams(location.search);
  const animation = query.get('animation');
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
            <Playground
              key={model}
              initial={initial}
              startPhase={startPhaseOf(initial, query.get('frame'))}
              model={model}
              choices={choices}
            />
          ) : (
            <p role="alert">No animations available.</p>
          )}
          <PetPhotosNotes model={model} />
        </div>
      </main>
    </div>
  );
}
