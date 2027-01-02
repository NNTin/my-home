import type { PersonModelId } from '@my-home/shared';
import { SkButton } from '../hud/SkButton';
import { useLayoutMode } from '../hud/useLayoutMode';
import { modelRow, type ModelRow } from '../models/assets';
import { chunkLoaded } from '../published/states';
import { href, keptQuery, navigate, useDocumentTitle, useRestoredScroll } from '../routing';
import { ClipPlayground, startPhaseOf, useActorModel } from './ClipPlayground';
import { PersonPreview } from './PersonPreview';
import { animationsFor, type AnimationChoice } from './petAnimations';
import './piece.css';
import './pet.css';

chunkLoaded('person-page');

const centimetres = (metres: number) => `${Math.round(metres * 100)} cm`;

const personNote = (row: ModelRow) => (choice: AnimationChoice) => {
  const clip = row.clips[choice.id];
  const at = [
    clip?.seatMetres === undefined ? '' : ` on a seat ${centimetres(clip.seatMetres)} high`,
    clip?.keyboardMetres === undefined
      ? ''
      : `, the hands on keys ${centimetres(clip.keyboardMetres)} high`,
  ].join('');
  return `Movement plays in place${at}, with no furniture drawn.`;
};

function Playground({
  model,
  row,
  initial,
  startPhase,
}: {
  model: PersonModelId;
  row: ModelRow;
  initial: AnimationChoice;
  startPhase: number;
}) {
  const { loaded, failed } = useActorModel(model);
  return (
    <ClipPlayground
      name={row.name}
      loaded={loaded}
      failed={failed}
      choices={animationsFor(row)}
      initial={initial}
      startPhase={startPhase}
      Preview={PersonPreview}
      note={personNote(row)}
      onChosen={(action) =>
        navigate(href({ page: 'person', model }, { ...keptQuery(), animation: action.id }), {
          replace: true,
        })
      }
    />
  );
}

function Sources({ row }: { row: ModelRow }) {
  const { provenance } = row;
  if (!provenance) return null;
  return (
    <section className="piece-section" aria-labelledby="person-sources-title">
      <h2 id="person-sources-title">Source and licence</h2>
      <p className="piece-note">
        The model is {provenance.licence}. It is made from these, cut to the home’s rig, with
        goggles, colours and desk clips of our own:
      </p>
      <ul>
        {provenance.sources?.map((source) => (
          <li key={source.url}>
            <a href={source.url} rel="noreferrer" target="_blank">
              {source.name}
            </a>
            , {source.version}, {source.licence}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function PersonPage({ model }: { model: PersonModelId }) {
  const row = modelRow(model);
  const name = row?.name ?? model;
  const layout = useLayoutMode();
  const home = keptQuery();
  useDocumentTitle(name);
  useRestoredScroll();
  const choices = row ? animationsFor(row) : [];
  const query = new URLSearchParams(location.search);
  const animation = query.get('animation');
  const initial = choices.find((c) => c.id === animation) ?? choices[0];
  return (
    <div
      className={`page piece-page pet-page person-page ${layout === 'desktop' ? 'desktop' : `mobile ${layout}`}`}
    >
      <header className="page-header">
        <SkButton className="page-back" variant="secondary" href={href({ page: 'catalog' }, home)}>
          ← Catalogue
        </SkButton>
        <h1>{name}</h1>
        <SkButton size="compact" variant="secondary" href={href({ page: 'viewer' }, home)}>
          Home
        </SkButton>
      </header>
      <main className="page-main">
        <p className="piece-description">People · Agent HQ’s figure, in VR goggles</p>
        <div className="piece-layout">
          {row && initial ? (
            <Playground
              key={model}
              model={model}
              row={row}
              initial={initial}
              startPhase={startPhaseOf(initial, query.get('frame'))}
            />
          ) : (
            <p role="alert">No animations available.</p>
          )}
          {row && <Sources row={row} />}
        </div>
      </main>
    </div>
  );
}
