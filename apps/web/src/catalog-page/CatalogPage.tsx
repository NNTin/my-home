import {
  MODEL_IDS,
  MODEL_NAMES,
  PERSON_MODEL_IDS,
  type DescribedType,
  type PersonModelId,
} from '@my-home/shared';
import { describedTypes } from '@my-home/shared/catalog-descriptions';
import { useMemo, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkCard } from '../hud/SkCard';
import { SkInput } from '../hud/SkInput';
import { useLayoutMode } from '../hud/useLayoutMode';
import { href, keptQuery, useDocumentTitle, useRestoredScroll } from '../routing';
import './catalog.css';
import { FinishesSection, listedFinishes } from './Finishes';
import { catalogSections, usesText, type CatalogGroup, type CatalogSection } from './sections';
import { useThumbnail, warmThumbnails } from './thumbnails';
import { useUsage, type Usage } from './useUsage';
import { chunkLoaded } from '../published/states';

chunkLoaded('catalog-page');
warmThumbnails();

function countOf(usage: Usage, type: DescribedType): number | undefined {
  return usage.status === 'ready' ? (usage.counts[type.id] ?? 0) : undefined;
}

function Card({
  type,
  usage,
  home,
}: {
  type: DescribedType;
  usage: Usage;
  home: Record<string, string>;
}) {
  const [element, setElement] = useState<HTMLLIElement | null>(null);
  const thumbnail = useThumbnail(type, element);
  const count = countOf(usage, type);
  return (
    <li ref={setElement} className="catalog-card">
      <SkCard
        href={href({ page: 'piece', kind: type.kind, typeId: type.id }, home)}
        label={count === undefined ? type.name : `${type.name}, ${usesText(count)}`}
        description={type.description}
        data-type-id={type.id}
      >
        <span className="catalog-thumb" aria-hidden="true">
          {thumbnail && <img src={thumbnail} alt="" width={256} height={256} />}
        </span>
        <span className="catalog-text">
          <span className="catalog-name">{type.name}</span>
          <span className="catalog-description">{type.description}</span>
          {usage.status !== 'error' && (
            <span className="catalog-uses">{count === undefined ? '…' : usesText(count)}</span>
          )}
        </span>
      </SkCard>
    </li>
  );
}

function Cards({
  group,
  ...props
}: {
  group: CatalogGroup;
  usage: Usage;
  home: Record<string, string>;
}) {
  return (
    <ul className="catalog-cards">
      {group.types.map((type) => (
        <Card key={type.id} type={type} {...props} />
      ))}
    </ul>
  );
}

const personName = (id: PersonModelId) => {
  const slug = id.slice(id.indexOf('.') + 1);
  return slug.charAt(0).toUpperCase() + slug.slice(1);
};

export default function CatalogPage() {
  useDocumentTitle('Catalogue');
  useRestoredScroll();
  const layout = useLayoutMode();
  const [query, setQuery] = useState('');
  const usage = useUsage();
  const sections = useMemo(() => catalogSections(describedTypes(), query), [query]);
  const home = keptQuery();
  const matches = (values: string[]) =>
    values.some((value) => value.toLowerCase().includes(query.trim().toLowerCase()));
  const pets = MODEL_IDS.filter((id) =>
    matches([MODEL_NAMES[id], id, 'Pets', 'Cat', 'Animations']),
  );
  const people = PERSON_MODEL_IDS.filter((id) =>
    matches([personName(id), id, 'People', 'Agent HQ', 'Animations']),
  );

  const kindSection = (section: CatalogSection) => (
    <section key={section.kind} aria-labelledby={`kind-${section.kind}`}>
      <h2 id={`kind-${section.kind}`}>{section.title}</h2>
      {section.groups.map((group) =>
        group.name ? (
          <div key={group.name} className="catalog-group">
            <h3>{group.name}</h3>
            <Cards group={group} usage={usage} home={home} />
          </div>
        ) : (
          <Cards key="all" group={group} usage={usage} home={home} />
        ),
      )}
    </section>
  );

  return (
    <div className={`page catalog-page ${layout === 'desktop' ? 'desktop' : `mobile ${layout}`}`}>
      <header className="page-header">
        <SkButton className="page-back" variant="secondary" href={href({ page: 'viewer' }, home)}>
          ← Home
        </SkButton>
        <h1>Catalogue</h1>
        <SkInput
          className="catalog-search"
          type="search"
          label="Search the catalogue"
          placeholder="Search"
          value={query}
          onInput={setQuery}
        />
      </header>
      <main className="page-main">
        {usage.status === 'error' && (
          <p className="catalog-notice" role="status">
            The number of uses is not available right now.
          </p>
        )}
        {sections.filter((s) => s.kind !== 'described').map(kindSection)}
        {pets.length > 0 && (
          <section aria-labelledby="kind-pets">
            <h2 id="kind-pets">Pets</h2>
            <ul className="catalog-cards">
              {pets.map((model) => (
                <li className="catalog-card" key={model}>
                  <SkCard
                    label={MODEL_NAMES[model]}
                    href={href({ page: 'pet', model }, home)}
                    data-model-id={model}
                  >
                    <span className="catalog-thumb" aria-hidden="true">
                      <img
                        src={`/icons/${model.split('.')[1]}.webp`}
                        alt=""
                        width={256}
                        height={256}
                        loading="lazy"
                      />
                    </span>
                    <span className="catalog-text">
                      <span className="catalog-name">{MODEL_NAMES[model]}</span>
                      <span className="catalog-description">
                        Cat · Animations, photos and notes
                      </span>
                    </span>
                  </SkCard>
                </li>
              ))}
            </ul>
          </section>
        )}
        {people.length > 0 && (
          <section aria-labelledby="kind-people">
            <h2 id="kind-people">People</h2>
            <ul className="catalog-cards">
              {people.map((model) => (
                <li className="catalog-card" key={model}>
                  <SkCard
                    label={personName(model)}
                    href={href({ page: 'person', model }, home)}
                    data-model-id={model}
                  >
                    <span className="catalog-thumb" aria-hidden="true" />
                    <span className="catalog-text">
                      <span className="catalog-name">{personName(model)}</span>
                      <span className="catalog-description">Agent HQ · Animations</span>
                    </span>
                  </SkCard>
                </li>
              ))}
            </ul>
          </section>
        )}
        <FinishesSection query={query} device={layout === 'desktop' ? 'desktop' : 'phone'} />
        {sections.filter((s) => s.kind === 'described').map(kindSection)}
        {sections.length === 0 &&
          pets.length === 0 &&
          people.length === 0 &&
          listedFinishes(query).length === 0 && (
            <p role="status">Nothing matches “{query.trim()}”.</p>
          )}
      </main>
    </div>
  );
}
