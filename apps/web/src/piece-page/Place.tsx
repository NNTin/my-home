import { SavingTag } from '../hud/SavingTag';
import type { CatalogType, HomeModel, ParamValues } from '@my-home/shared';
import { useId, useState } from 'react';
import { placementsApi } from '../api';
import { attempt } from '../save';
import { furniture } from '../catalog/furniture';
import { elevationOfItem, mountingOfItem } from '../editor/item';
import { createContext, createItem } from '../editor/operations';
import { mountFields } from '../placements/placementEdits';
import { toEditorItem } from '../placements/sync';
import { useEditMode } from '../editMode/editMode';
import { href, navigate } from '../routing';
import type { HomeData } from './uses';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { failed, problem, type Problem } from '../problem/problem';
import { ProblemNote } from '../problem/ProblemNote';

const levelsWithRooms = (model: HomeModel) =>
  model.levels.filter((l) => model.rooms.some((r) => r.levelId === l.id));

const firstLevel = (model: HomeModel | undefined) =>
  model ? (levelsWithRooms(model)[0]?.id ?? '') : '';

const firstRoom = (model: HomeModel | undefined, levelId: string) =>
  model?.rooms.find((r) => r.levelId === levelId)?.id ?? '';

interface PlaceProps {
  type: CatalogType;
  homes: HomeData[];
  params: ParamValues;
  defaultHomeId: string | undefined;
}

export function Place(props: PlaceProps) {
  const [editing] = useEditMode();
  return editing ? <PlaceForm {...props} /> : null;
}

function PlaceForm({ type, homes, params, defaultHomeId }: PlaceProps) {
  const id = useId();
  const usable = homes.filter((h) => h.model && levelsWithRooms(h.model).length > 0);
  const start = usable.find((h) => h.home.id === defaultHomeId) ?? usable[0];
  const [open, setOpen] = useState(false);
  const [homeId, setHomeId] = useState(start?.home.id ?? '');
  const data = usable.find((h) => h.home.id === homeId);
  const model = data?.model;
  const [levelId, setLevelId] = useState(() => firstLevel(start?.model));
  const [roomId, setRoomId] = useState(() => firstRoom(start?.model, levelId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem>();

  const chooseHome = (next: string) => {
    const m = usable.find((h) => h.home.id === next)?.model;
    const level = firstLevel(m);
    setHomeId(next);
    setLevelId(level);
    setRoomId(firstRoom(m, level));
  };
  const chooseLevel = (next: string) => {
    setLevelId(next);
    setRoomId(firstRoom(model, next));
  };

  const place = async () => {
    if (!data || !model) return;
    setBusy(true);
    setError(undefined);
    const ctx = createContext(model, furniture);
    const items = data.placements.filter((p) => p.trash === null).map(toEditorItem);
    const placed = createItem(ctx, items, {
      id: 'new',
      typeId: type.id,
      levelId,
      ...(roomId !== '' && { roomId }),
      params,
    });
    if (!placed.ok) {
      setError(problem(placed.reason));
      setBusy(false);
      return;
    }
    const { item } = placed;
    const { failure } = await attempt(async () => {
      const created = await placementsApi.create(homeId, {
        typeId: type.id,
        levelId,
        position: item.position,
        rotationY: item.rotationY,
        params,
        ...mountFields(mountingOfItem(item), elevationOfItem(item)),
      });
      navigate(href({ page: 'viewer' }, { home: homeId, focus: created.id, panel: 'furniture' }));
    });
    if (failure) {
      setError(failed('It could not be placed.', failure));
      setBusy(false);
    }
  };

  return (
    <section className="piece-section place" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Place</h2>
      {usable.length === 0 ? (
        <p>No home of this environment has a room to place it in.</p>
      ) : !open ? (
        <>
          <p className="piece-note">
            Put a {type.name.toLowerCase()} with the values tried out above into a room, then move
            and turn it in the viewer.
          </p>
          <SkButton size="compact" onClick={() => setOpen(true)}>
            Place…
          </SkButton>
        </>
      ) : (
        <form
          className="place-form"
          aria-label="Place"
          onSubmit={(e) => {
            e.preventDefault();
            void place();
          }}
        >
          <SavingTag way="undo" />
          <label className="field">
            Home
            <SkField size="compact">
              <select value={homeId} onChange={(e) => chooseHome(e.target.value)}>
                {usable.map((h) => (
                  <option key={h.home.id} value={h.home.id}>
                    {h.home.name}
                  </option>
                ))}
              </select>
            </SkField>
          </label>
          <label className="field">
            Level
            <SkField size="compact">
              <select value={levelId} onChange={(e) => chooseLevel(e.target.value)}>
                {model &&
                  levelsWithRooms(model).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
              </select>
            </SkField>
          </label>
          <label className="field">
            Room
            <SkField size="compact">
              <select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                {model?.rooms
                  .filter((r) => r.levelId === levelId)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </SkField>
          </label>
          {error && <ProblemNote problem={error} className="error" />}
          <div className="buttons">
            <SkButton size="compact" type="submit" disabled={busy || levelId === ''}>
              {busy ? 'Placing…' : 'Place and open in the viewer'}
            </SkButton>
            <SkButton size="compact" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </SkButton>
          </div>
        </form>
      )}
    </section>
  );
}
