import type { Dimension, HomeModel, Opening, Point, Room, Wall } from '@my-home/shared';
import { useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { SkInput } from '../hud/SkInput';
import { dimension } from './dragGeometry';

export type LayoutFeature =
  | { kind: 'rooms'; item: Room }
  | { kind: 'walls'; item: Wall }
  | { kind: 'openings'; item: Opening };

function Metres({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Dimension;
  onChange(value: Dimension): void;
}) {
  const [input, setInput] = useState<{ text: string; value: number }>();
  const text = input?.value === value.value ? input.text : String(value.value);
  return (
    <SkInput
      label={`${label} (m)`}
      value={text}
      onInput={(next) => {
        const number = Number(next);
        const valid = next.trim() && Number.isFinite(number);
        setInput({ text: next, value: valid ? number : value.value });
        if (valid && number !== value.value) onChange(dimension(number));
      }}
    />
  );
}

function Coordinates({
  point,
  label,
  onChange,
}: {
  point: Point;
  label: string;
  onChange(point: Point): void;
}) {
  return (
    <div className="layout-values">
      <Metres label={`${label} X`} value={point.x} onChange={(x) => onChange({ ...point, x })} />
      <Metres label={`${label} Z`} value={point.z} onChange={(z) => onChange({ ...point, z })} />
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

function RoomFields({ room, change }: { room: Room; change(room: Room): void }) {
  const [generation, setGeneration] = useState(0);
  return (
    <div key={generation} className="layout-field-list">
      {room.outline.map((point, index) => (
        <Coordinates
          key={index}
          label={`Vertex ${index + 1}`}
          point={point}
          onChange={(next) =>
            change({
              ...room,
              outline: room.outline.map((prior, i) => (i === index ? next : prior)),
            })
          }
        />
      ))}
      <div className="layout-actions">
        <SkButton
          onClick={() => {
            const first = room.outline[0];
            const last = room.outline.at(-1);
            if (!first || !last) return;
            change({
              ...room,
              outline: [
                ...room.outline,
                {
                  x: dimension((first.x.value + last.x.value) / 2),
                  z: dimension((first.z.value + last.z.value) / 2),
                },
              ],
            });
          }}
        >
          Add vertex at end
        </SkButton>
        <SkButton
          disabled={room.outline.length <= 3}
          onClick={() => {
            change({ ...room, outline: room.outline.slice(0, -1) });
            setGeneration((n) => n + 1);
          }}
        >
          Remove last vertex
        </SkButton>
      </div>
    </div>
  );
}

function WallFields({ wall, change }: { wall: Wall; change(wall: Wall): void }) {
  return (
    <div className="layout-field-list">
      <Coordinates
        label="Start"
        point={wall.start}
        onChange={(start) => change({ ...wall, start })}
      />
      <Coordinates label="End" point={wall.end} onChange={(end) => change({ ...wall, end })} />
      <div className="layout-values">
        <Metres
          label="Height"
          value={wall.height}
          onChange={(height) => change({ ...wall, height })}
        />
        <Metres
          label="Thickness"
          value={wall.thickness}
          onChange={(thickness) => change({ ...wall, thickness })}
        />
      </div>
    </div>
  );
}

function OpeningFields({
  opening,
  walls,
  change,
}: {
  opening: Opening;
  walls: Wall[];
  change(opening: Opening): void;
}) {
  return (
    <div className="layout-field-list">
      <SkField label="Host wall">
        <select
          aria-label="Host wall"
          value={opening.wallId}
          onChange={(event) => change({ ...opening, wallId: event.target.value })}
        >
          {walls.map(({ id }) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </SkField>
      <div className="layout-values">
        <Metres
          label="Offset from wall start"
          value={opening.offset}
          onChange={(offset) => change({ ...opening, offset })}
        />
        <Metres
          label="Width"
          value={opening.width}
          onChange={(width) => change({ ...opening, width })}
        />
        <Metres
          label="Height"
          value={opening.height}
          onChange={(height) => change({ ...opening, height })}
        />
        <Metres
          label="Sill height"
          value={opening.sill}
          onChange={(sill) => change({ ...opening, sill })}
        />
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
  onEdit,
}: {
  model: HomeModel;
  floor: string;
  features: LayoutFeature[];
  feature: LayoutFeature | undefined;
  onSelect(key: string): void;
  onEdit(feature: LayoutFeature): void;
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
        <RoomFields
          key={feature.item.id}
          room={feature.item}
          change={(item) => onEdit({ kind: 'rooms', item })}
        />
      )}
      {feature?.kind === 'walls' && (
        <WallFields
          key={feature.item.id}
          wall={feature.item}
          change={(item) => onEdit({ kind: 'walls', item })}
        />
      )}
      {feature?.kind === 'openings' && (
        <OpeningFields
          key={feature.item.id}
          opening={feature.item}
          walls={model.walls.filter(({ levelId }) => levelId === floor)}
          change={(item) => onEdit({ kind: 'openings', item })}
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
    <SkField label="Floor" size="compact">
      <select aria-label="Floor" value={floor} onChange={(event) => onFloor(event.target.value)}>
        {levels.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </SkField>
  );
}
