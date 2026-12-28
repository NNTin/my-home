import { SurfaceHead } from '../hud/SurfaceHead';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { FurnitureCategory } from '../catalog/furniture';
import { SkCard } from '../hud/SkCard';
import { SkField } from '../hud/SkField';
import { SkInput } from '../hud/SkInput';
import { SkPanel } from '../hud/SkPanel';
import { useLayoutMode } from '../hud/useLayoutMode';
import { ProblemNote } from '../problem/ProblemNote';
import { inScope } from '../scope/scope';
import type { Problem } from '../problem/problem';

const TypeThumbnail = lazy(async () => ({
  default: (await import('../catalog-page/type-thumbnail')).TypeThumbnail,
}));

type DescriptionOf = (typeId: string) => string;

let descriptions: Promise<{ descriptionOf: DescriptionOf }> | undefined;

function useDescriptionOf(): DescriptionOf | undefined {
  const [of, setOf] = useState<DescriptionOf>();
  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          descriptions ??= import('@my-home/shared/catalog-descriptions');
          const { descriptionOf } = await descriptions;
          if (!scope.ended) setOf(() => descriptionOf);
        } catch {
          descriptions = undefined;
        }
      }),
    [],
  );
  return of;
}

export interface AddProps {
  loading: boolean;
  error: Problem | undefined;
  levelName: string;
  rooms: { id: string; name: string }[];
  roomId: string | undefined;
  onRoomChange(id: string): void;
  categories: FurnitureCategory[];
  onPlace(typeId: string): void;
  onClose(): void;
}

export function matchingCategories(
  categories: readonly FurnitureCategory[],
  query: string,
): FurnitureCategory[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...categories];
  const has = (text: string) => text.toLowerCase().includes(q);
  return categories.flatMap((c) => {
    const types = has(c.name)
      ? c.types
      : c.types.filter((t) => [t.name, t.id, t.type.id, t.category].some(has));
    return types.length > 0 ? [{ ...c, types }] : [];
  });
}

export function AddFurniturePanel(props: AddProps) {
  const phone = useLayoutMode() !== 'desktop';
  const descriptionOf = useDescriptionOf();
  const [query, setQuery] = useState('');
  const shown = useMemo(
    () => matchingCategories(props.categories, query),
    [props.categories, query],
  );
  return (
    <SkPanel
      className="overlay panel panel-right add-furniture"
      label="Add furniture"
      arrive={!phone}
    >
      <SurfaceHead title="Add furniture" thing="Add furniture" onClose={props.onClose} />
      {props.loading && <p role="status">Loading furniture…</p>}
      {props.error && <ProblemNote problem={props.error} className="error" />}
      <fieldset>
        <legend>Add to {props.levelName}</legend>
        {props.rooms.length > 0 && (
          <label className="field">
            Room{' '}
            <SkField size="compact">
              <select
                value={props.roomId ?? ''}
                onChange={(e) => props.onRoomChange(e.target.value)}
              >
                {props.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </SkField>
          </label>
        )}
        <SkInput
          className="add-search"
          type="search"
          label="Search furniture"
          placeholder="Search"
          value={query}
          onInput={setQuery}
        />
        {shown.length === 0 && <p role="status">Nothing matches “{query.trim()}”.</p>}
        {shown.map((c) => (
          <div key={c.name} className="catalog-group" role="group" aria-label={c.name}>
            <h2>{c.name}</h2>
            {c.types.map((t) => (
              <SkCard
                key={t.id}
                className="catalog-item"
                label={t.name}
                description={descriptionOf?.(t.type.id) ?? ''}
                onClick={() => props.onPlace(t.id)}
                disabled={props.loading || props.error !== undefined}
              >
                <Suspense fallback={<span className="type-thumb" aria-hidden="true" />}>
                  <TypeThumbnail type={t.type} />
                </Suspense>{' '}
                {t.name}
              </SkCard>
            ))}
          </div>
        ))}
      </fieldset>
    </SkPanel>
  );
}
