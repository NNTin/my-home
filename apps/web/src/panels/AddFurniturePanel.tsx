import { lazy, Suspense } from 'react';
import type { FurnitureCategory } from '../catalog/furniture';
import { SkCard } from '../hud/SkCard';
import { SkField } from '../hud/SkField';
import { SkIconButton } from '../hud/SkIconButton';
import { SkPanel } from '../hud/SkPanel';
import { useLayoutMode } from '../hud/useLayoutMode';
import { ProblemNote } from '../problem/ProblemNote';
import type { Problem } from '../problem/problem';

const TypeThumbnail = lazy(async () => ({
  default: (await import('../catalog-page/type-thumbnail')).TypeThumbnail,
}));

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

export function AddFurniturePanel(props: AddProps) {
  const phone = useLayoutMode() !== 'desktop';
  return (
    <SkPanel
      className="overlay panel panel-right add-furniture"
      label="Add furniture"
      arrive={!phone}
    >
      <div className="contextual-inspector-heading">
        <h1>Add furniture</h1>
        <SkIconButton
          size="compact"
          icon="close"
          label="Close Add furniture"
          onClick={props.onClose}
        />
      </div>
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
        {props.categories.map((c) => (
          <div key={c.name} className="catalog-group" role="group" aria-label={c.name}>
            <h2>{c.name}</h2>
            {c.types.map((t) => (
              <SkCard
                key={t.id}
                className="catalog-item"
                label={t.name}
                description={t.description}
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
