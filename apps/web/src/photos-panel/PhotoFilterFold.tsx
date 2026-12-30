import {
  OUTDOORS,
  filterOptions,
  NO_FILTERS,
  type ImageChoice,
  type PhotoFilters,
} from '../photos/filters';
import { GENERATED_KINDS, showsImage } from '../photos/generated';
import type { GeneratedImages } from '../photos/useGeneratedImages';
import type { Photos } from '../photos/usePhotos';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { SkFold } from '../hud/SkFold';
import { useState } from 'react';

interface Props {
  filters: PhotoFilters;
  onFilters(filters: PhotoFilters): void;
  levels: { id: string; name: string }[];
  photos: Photos;
  generated: GeneratedImages;
}

export function PhotoFilterFold({ filters, onFilters, levels, photos, generated }: Props) {
  const count = Object.values(filters).filter((v) => v !== '').length;
  const [open] = useState(count > 0);
  const options = filterOptions(photos.photos);
  const set = (patch: Partial<PhotoFilters>) => onFilters({ ...filters, ...patch });
  return (
    <SkFold
      className="photo-filters"
      size="compact"
      title={count > 0 ? `Filter · ${count} set` : 'Filter'}
      defaultOpen={open}
    >
      <label className="field">
        Level{' '}
        <SkField size="compact">
          <select value={filters.level} onChange={(e) => set({ level: e.target.value })}>
            <option value="">Any</option>
            {levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            <option value={OUTDOORS}>Outside</option>
          </select>
        </SkField>
      </label>
      <label className="field">
        Room{' '}
        <SkField size="compact">
          <select value={filters.room} onChange={(e) => set({ room: e.target.value })}>
            <option value="">Any</option>
            {options.rooms.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </SkField>
      </label>
      <label className="field">
        Tag{' '}
        <SkField size="compact">
          <select value={filters.tag} onChange={(e) => set({ tag: e.target.value })}>
            <option value="">Any</option>
            {options.tags.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </SkField>
      </label>
      <label className="field">
        Request{' '}
        <SkField size="compact">
          <select value={filters.request} onChange={(e) => set({ request: e.target.value })}>
            <option value="">Any</option>
            <option value="any">Answers a request</option>
            {photos.requests
              .filter((r) => r.photoIds.length > 0)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.reason.slice(0, 40)}
                </option>
              ))}
          </select>
        </SkField>
      </label>
      <label className="field">
        From{' '}
        <SkField size="compact">
          <input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} />
        </SkField>
      </label>
      <label className="field">
        To{' '}
        <SkField size="compact">
          <input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} />
        </SkField>
      </label>
      {generated.images.length > 0 && (
        <>
          <label className="field">
            AI generated{' '}
            <SkField size="compact">
              <select
                value={filters.ai}
                onChange={(e) => set({ ai: e.target.value as ImageChoice, kind: '' })}
              >
                <option value="">Photos and generated images</option>
                <option value="ai">Only generated images</option>
                <option value="renders">Only model renders</option>
                <option value="none">Only photos</option>
              </select>
            </SkField>
          </label>
          {(filters.ai === '' || filters.ai === 'ai') && (
            <label className="field">
              Kind{' '}
              <SkField size="compact">
                <select value={filters.kind} onChange={(e) => set({ kind: e.target.value })}>
                  <option value="">Any</option>
                  {GENERATED_KINDS.filter((k) =>
                    generated.images.some((i) => i.kind === k.value && showsImage(filters.ai, i)),
                  ).map((k) => (
                    <option key={k.value} value={k.value}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </SkField>
            </label>
          )}
        </>
      )}
      {count > 0 && (
        <div className="buttons">
          <SkButton size="compact" variant="secondary" onClick={() => onFilters(NO_FILTERS)}>
            Clear filters
          </SkButton>
        </div>
      )}
    </SkFold>
  );
}
