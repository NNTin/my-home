import {
  wallLength,
  type Dimension,
  type HomeModel,
  type Opening,
  type Room,
  type Wall,
  type WallId,
} from '@my-home/shared';
import { alongWalls, type LayoutOperation } from '@my-home/shared/layout';
import { useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { SkInput } from '../hud/SkInput';
import { roomEdges } from './dragGeometry';

export type LayoutFeature =
  | { kind: 'rooms'; item: Room }
  | { kind: 'walls'; item: Wall }
  | { kind: 'openings'; item: Opening };

export type Apply = (operation: LayoutOperation) => string | undefined;

const STEP = 0.05;
const metres = (value: number) => `${Math.round(value * 100) / 100} m`;

function Refusal({ message }: { message: string | undefined }) {
  return message ? (
    <p className="layout-field-error" role="alert">
      {message}
    </p>
  ) : null;
}

function Metres({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Dimension;
  onChange(value: number): string | undefined;
}) {
  const [input, setInput] = useState<{ text: string; refusal?: string | undefined }>();
  const text = input?.text ?? String(value.value);
  const step = (by: number) => {
    const next = Math.round((value.value + by) * 1000) / 1000;
    setInput({ text: String(next), refusal: onChange(next) });
  };
  return (
    <div>
      <div className="layout-stepper">
        <SkInput
          label={`${label} (m)`}
          value={text}
          onInput={(next) => {
            const number = Number(next);
            const valid = next.trim() !== '' && Number.isFinite(number);
            const refusal = valid && number !== value.value ? onChange(number) : undefined;
            setInput({ text: next, refusal });
          }}
        />
        <SkButton size="compact" aria-label={`${label}: 1 cm less`} onClick={() => step(-0.01)}>
          −1 cm
        </SkButton>
        <SkButton size="compact" aria-label={`${label}: 1 cm more`} onClick={() => step(0.01)}>
          +1 cm
        </SkButton>
      </div>
      <Refusal message={input?.refusal} />
    </div>
  );
}

export function featuresOn(model: HomeModel, floor: string): LayoutFeature[] {
  const walls = model.walls.filter((wall) => wall.levelId === floor);
  const wallIds = new Set(walls.map(({ id }) => id));
  return [
    ...model.rooms
      .filter((room) => room.levelId === floor)
      .map((item) => ({ kind: 'rooms' as const, item })),
    ...walls.map((item) => ({ kind: 'walls' as const, item })),
    ...model.openings
      .filter((opening) => wallIds.has(opening.wallId))
      .map((item) => ({ kind: 'openings' as const, item })),
  ];
}

export const featureKey = ({ kind, item }: LayoutFeature) => `${kind}:${item.id}`;
function featureName(feature: LayoutFeature) {
  if (feature.kind === 'rooms') return `Room · ${feature.item.name}`;
  if (feature.kind === 'walls') return `Wall · ${feature.item.id}`;
  return `${feature.item.type} · ${feature.item.name}`;
}

function roomSides(model: HomeModel, room: Room) {
  const level = model.walls.filter(({ levelId }) => levelId === room.levelId);
  return roomEdges(room).map((edge, index) => {
    const walls = level.filter((wall) => alongWalls(edge.start, edge.end, [wall]));
    const length = Math.hypot(edge.end[0] - edge.start[0], edge.end[1] - edge.start[1]);
    return {
      index,
      length,
      wall: walls.find(({ kind }) => kind === 'interior'),
      fixed: walls.length > 0,
    };
  });
}

function RoomFields({ model, room, apply }: { model: HomeModel; room: Room; apply: Apply }) {
  const [refusal, setRefusal] = useState<string>();
  const move = (wallId: WallId, by: number) =>
    setRefusal(apply({ kind: 'moveRoomEdge', roomId: room.id, wallId, by }));
  return (
    <div className="layout-field-list">
      {roomSides(model, room).map(({ index, length, wall, fixed }) => (
        <div key={index} className="layout-side">
          <span>
            Side {index + 1}, {metres(length)}
            {wall ? `, wall ${wall.id}` : fixed ? ', exterior wall (fixed)' : ', no wall'}
          </span>
          {wall && (
            <div className="layout-actions">
              <SkButton size="compact" onClick={() => move(wall.id, -STEP)}>
                −5 cm
              </SkButton>
              <SkButton size="compact" onClick={() => move(wall.id, STEP)}>
                +5 cm
              </SkButton>
            </div>
          )}
        </div>
      ))}
      <Refusal message={refusal} />
    </div>
  );
}

function WallFields({ wall, apply }: { wall: Wall; apply: Apply }) {
  if (wall.kind === 'exterior')
    return (
      <p className="layout-field-list">
        Exterior wall, {metres(wallLength(wall))} long, {metres(wall.thickness.value)} thick: its
        position and thickness are surveyed and fixed. Its doors and windows can be edited.
      </p>
    );
  return (
    <div className="layout-field-list">
      <p>
        {metres(wallLength(wall))} long. Drag a room side on the plan, or use a room&apos;s sides,
        to move it.
      </p>
      <Metres
        label="Thickness"
        value={wall.thickness}
        onChange={(thickness) => apply({ kind: 'setWallThickness', wallId: wall.id, thickness })}
      />
    </div>
  );
}

function OpeningFields({
  opening,
  walls,
  apply,
}: {
  opening: Opening;
  walls: Wall[];
  apply: Apply;
}) {
  const [refusal, setRefusal] = useState<string>();
  const set = (key: 'offset' | 'width' | 'height' | 'sill') => (value: number) =>
    apply({ kind: 'setOpening', openingId: opening.id, [key]: value });
  return (
    <div className="layout-field-list">
      <SkField label="Host wall">
        <select
          aria-label="Host wall"
          value={opening.wallId}
          onChange={(event) => {
            const to = walls.find(({ id }) => id === event.target.value);
            if (to)
              setRefusal(
                apply({
                  kind: 'moveOpening',
                  openingId: opening.id,
                  toWallId: to.id,
                  offset: opening.offset.value,
                }),
              );
          }}
        >
          {walls.map(({ id }) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </SkField>
      <Refusal message={refusal} />
      <div className="layout-values">
        <Metres label="Offset from wall start" value={opening.offset} onChange={set('offset')} />
        <Metres label="Width" value={opening.width} onChange={set('width')} />
        <Metres label="Height" value={opening.height} onChange={set('height')} />
        <Metres label="Sill height" value={opening.sill} onChange={set('sill')} />
      </div>
    </div>
  );
}

export function LayoutFields({
  model,
  floor,
  features,
  feature,
  onSelect,
  onApply,
}: {
  model: HomeModel;
  floor: string;
  features: LayoutFeature[];
  feature: LayoutFeature | undefined;
  onSelect(key: string): void;
  onApply: Apply;
}) {
  return (
    <aside className="layout-form" aria-label="Geometry">
      <SkField label="Feature">
        <select
          aria-label="Feature"
          value={feature ? featureKey(feature) : ''}
          onChange={(event) => onSelect(event.target.value)}
        >
          {features.map((entry) => (
            <option key={featureKey(entry)} value={featureKey(entry)}>
              {featureName(entry)}
            </option>
          ))}
        </select>
      </SkField>
      {feature?.kind === 'rooms' && (
        <RoomFields key={feature.item.id} model={model} room={feature.item} apply={onApply} />
      )}
      {feature?.kind === 'walls' && (
        <WallFields key={feature.item.id} wall={feature.item} apply={onApply} />
      )}
      {feature?.kind === 'openings' && (
        <OpeningFields
          key={feature.item.id}
          opening={feature.item}
          walls={model.walls.filter(({ levelId }) => levelId === floor)}
          apply={onApply}
        />
      )}
    </aside>
  );
}

export function LayoutFloor({
  levels,
  floor,
  onFloor,
}: {
  levels: HomeModel['levels'];
  floor: string;
  onFloor(id: string): void;
}) {
  return (
    <SkField label="Level" size="compact">
      <select aria-label="Level" value={floor} onChange={(event) => onFloor(event.target.value)}>
        {levels.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </SkField>
  );
}
