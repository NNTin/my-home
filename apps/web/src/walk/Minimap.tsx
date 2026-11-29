import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { mapPlaced, SkMap } from '../hud/SkMap';
import { useHost } from '../hud/useElement';
import type { Vec2 } from '../geom/types';
import type { Figure } from './figure';
import { facing } from './figure';
import {
  fromMap,
  MAP_SIZE,
  mapRotation,
  screenToMap,
  type MapView,
  type MinimapLevel,
  type MinimapOrientation,
} from './minimap';
import { SkButton } from '../hud/SkButton';
import { SkIconButton } from '../hud/SkIconButton';
import { SkSegmented } from '../hud/SkSegmented';
import { storedIfPossible } from '../storage/storedIfPossible';
import { publisher } from '../published/states';

const ORIENTATIONS = [
  { value: 'heading', label: 'Heading up' },
  { value: 'north', label: 'North up' },
] as const;

export interface MapSpot {
  id: string;
  x: number;
  z: number;
  levelId: string | undefined;
  yaw?: number;
  active?: boolean;
}

interface Props {
  figure?: Figure | undefined;
  overview?: { levelId: string; onClose(): void } | undefined;
  levels: ReadonlyMap<string, MinimapLevel>;
  groundLevelId: string | undefined;
  northBearing: number;
  roomId: string | undefined;
  requests: MapSpot[];
  photos: MapSpot[];
  onPlace?(point: Vec2, levelId: string): boolean;
  onExpand?(): void;
}

export const MINIMAP_KEY = 'my-home.walk.minimap';
const SMALL_SPAN = 12;

interface Settings {
  orientation: MinimapOrientation;
  photos: boolean;
}

function storedSettings(): Settings {
  try {
    const value = JSON.parse(localStorage.getItem(MINIMAP_KEY) ?? '{}') as Partial<Settings>;
    return {
      orientation: value.orientation === 'north' ? 'north' : 'heading',
      photos: !!value.photos,
    };
  } catch {
    return { orientation: 'heading', photos: false };
  }
}

function storeSettings(settings: Settings) {
  storedIfPossible(() => localStorage.setItem(MINIMAP_KEY, JSON.stringify(settings)));
}

const path = (polygons: Vec2[][]) =>
  polygons
    .filter((p) => p.length > 1)
    .map((p) => `M${p.map(([x, z]) => `${x.toFixed(2)} ${z.toFixed(2)}`).join('L')}Z`)
    .join('');

function cone(figure: Figure, length: number): string {
  const side = (turn: number) => {
    const [dx, dz] = facing(figure.yaw + turn);
    return `${(figure.x + dx * length).toFixed(2)} ${(figure.z + dz * length).toFixed(2)}`;
  };
  return `M${figure.x.toFixed(2)} ${figure.z.toFixed(2)}L${side(0.5)}L${side(-0.5)}Z`;
}

export function Minimap({
  figure,
  overview,
  levels,
  groundLevelId,
  northBearing,
  roomId,
  requests,
  photos,
  onPlace,
  onExpand,
}: Props) {
  const [settings, setSettings] = useState(storedSettings);
  const change = (next: Partial<Settings>) => {
    const value = { ...settings, ...next };
    storeSettings(value);
    setSettings(value);
  };
  const [enlarged, setLarge] = useState(false);
  const large = overview !== undefined || enlarged;
  const [placing, setPlacing] = useState(false);
  const [refused, setRefused] = useState(false);
  const [frame, setFrame] = useHost<HTMLElement>();
  const wasEnlarged = useRef(false);
  const [mapState] = useState(() => publisher('map'));
  useLayoutEffect(() => mapState.set(large ? 'open' : 'closed'), [mapState, large]);
  useLayoutEffect(() => () => mapState.clear(), [mapState]);
  useLayoutEffect(() => {
    if (!frame || wasEnlarged.current === enlarged) return;
    wasEnlarged.current = enlarged;
    frame.querySelector<HTMLElement>(enlarged ? '[label="Close the map"]' : '.walk-map')?.focus();
  }, [enlarged, frame]);
  const levelId = overview?.levelId ?? figure?.levelId ?? groundLevelId;
  const level = levelId === undefined ? undefined : levels.get(levelId);

  const [frozen, setFrozen] = useState<number>();
  const rotation =
    frozen ??
    (figure
      ? mapRotation(settings.orientation, figure.yaw, northBearing)
      : mapRotation('north', 0, northBearing));
  const outdoorCenter = !large && figure?.levelId === undefined ? figure : undefined;
  const [outdoorX, outdoorZ] = [outdoorCenter?.x, outdoorCenter?.z];
  const view: MapView | undefined = useMemo(() => {
    if (!level) return undefined;
    if (outdoorX !== undefined && outdoorZ !== undefined) {
      return { center: [outdoorX, outdoorZ], scale: MAP_SIZE / SMALL_SPAN, rotation };
    }
    const { min, max } = level.bounds;
    const diagonal = Math.max(4, Math.hypot(max[0] - min[0], max[1] - min[1]) + 1);
    return {
      center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2],
      scale: MAP_SIZE / diagonal,
      rotation,
    };
  }, [level, outdoorX, outdoorZ, rotation]);

  const shapes = useMemo(
    () =>
      level && {
        footprint: path([level.footprint]),
        rooms: new Map(level.rooms.map((r) => [r.id, path([r.outline])])),
        walls: path(level.walls),
        doors: path(level.doors),
        windows: path(level.windows),
        fences: path(level.fences),
        gates: path(level.gates),
      },
    [level],
  );

  if (!level || !view || !shapes) return null;
  const metre = 1 / view.scale;
  const font = 3.2 * metre;
  const here = (spot: MapSpot) => (spot.levelId ?? groundLevelId) === levelId;
  const shownRequests = large ? requests.filter(here) : [];
  const shownPhotos = large && settings.photos ? photos.filter(here) : [];
  const northAngle = northBearing + rotation;
  const where = level.rooms.find((r) => r.id === roomId)?.name;

  const map = (
    <svg
      className="walk-map-svg"
      viewBox={`${-MAP_SIZE / 2} ${-MAP_SIZE / 2} ${MAP_SIZE} ${MAP_SIZE}`}
      data-level={level.levelId}
      data-orientation={settings.orientation}
      data-rotation={rotation.toFixed(1)}
      aria-hidden="true"
    >
      <g
        transform={`rotate(${rotation.toFixed(2)}) scale(${view.scale.toFixed(4)}) translate(${(-view.center[0]).toFixed(3)} ${(-view.center[1]).toFixed(3)})`}
      >
        <path className="map-footprint" d={shapes.footprint} />
        {level.rooms.map((r) => (
          <path
            key={r.id}
            className={r.id === roomId ? 'map-room here' : 'map-room'}
            data-room={r.id}
            d={shapes.rooms.get(r.id)}
          />
        ))}
        {large &&
          level.stairs.map((stair) => (
            <path
              key={stair.id}
              className="map-stair"
              data-stair={stair.id}
              data-from={stair.fromLevelId}
              data-to={stair.toLevelId}
              d={path(stair.steps)}
            />
          ))}
        {(large || level.rooms.length === 0) && <path className="map-wall" d={shapes.walls} />}
        {large && (
          <>
            <path className="map-window" d={shapes.windows} />
            <path className="map-door" d={shapes.doors} />
            <path className="map-fence" d={shapes.fences} />
            <path className="map-gate" d={shapes.gates} />
          </>
        )}
        {large &&
          level.rooms.map((r) => (
            <text
              key={r.id}
              className="map-label"
              x={r.label[0]}
              y={r.label[1]}
              fontSize={font}
              strokeWidth={font * 0.2}
              transform={`rotate(${(-rotation).toFixed(2)} ${r.label[0]} ${r.label[1]})`}
            >
              {r.name}
            </text>
          ))}
        {shownPhotos.map((p) => (
          <g key={p.id} className="map-photo" data-photo={p.id}>
            <path d={cone({ x: p.x, z: p.z, y: 0, yaw: p.yaw ?? 0, pitch: 0 }, 0.9)} />
            <circle cx={p.x} cy={p.z} r={0.15} />
          </g>
        ))}
        {shownRequests.map((r) => (
          <circle
            key={r.id}
            className={r.active ? 'map-request active' : 'map-request'}
            data-request={r.id}
            cx={r.x}
            cy={r.z}
            r={(large ? 1.6 : 3) * metre}
          />
        ))}
        {figure && (
          <g className="map-figure" data-x={figure.x.toFixed(2)} data-z={figure.z.toFixed(2)}>
            <path
              className="map-heading"
              d="M0 -7L4 4L0 2L-4 4Z"
              transform={`translate(${figure.x} ${figure.z}) rotate(${(-figure.yaw * 180) / Math.PI}) scale(${metre})`}
            />
          </g>
        )}
      </g>
      <g className="map-north" transform={`translate(${MAP_SIZE / 2 - 11} ${-MAP_SIZE / 2 + 11})`}>
        <path d="M0 -6L3 3L0 1L-3 3Z" transform={`rotate(${northAngle.toFixed(1)})`} />
        <text
          x={(Math.sin((northAngle * Math.PI) / 180) * 8.5).toFixed(2)}
          y={(-Math.cos((northAngle * Math.PI) / 180) * 8.5 + 2).toFixed(2)}
          fontSize={6}
        >
          N
        </text>
      </g>
    </svg>
  );

  const label = `${overview ? 'Floor overview' : 'Map'} of ${level.name}${where ? `, in ${where}` : ''}`;
  const framed = (content: ReactNode) => (
    <SkMap className="walk-map-frame" large={large} hostRef={setFrame}>
      {content}
    </SkMap>
  );
  if (!large) {
    return framed(
      <button
        type="button"
        className="walk-map"
        aria-label={`${label}. Tap to enlarge`}
        onClick={() => {
          onExpand?.();
          setLarge(true);
        }}
      >
        {map}
      </button>,
    );
  }

  const shrink = () => {
    if (overview) return overview.onClose();
    setLarge(false);
    setPlacing(false);
    setFrozen(undefined);
    setRefused(false);
  };
  const tap = (e: MouseEvent<HTMLDivElement>) => {
    if (!placing || !onPlace) return shrink();
    const at = screenToMap(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);
    const point = at && fromMap(view, at);
    if (point && onPlace(point, level.levelId)) {
      mapPlaced(frame, e.pageX, e.pageY);
      shrink();
    } else setRefused(true);
  };
  return framed(
    <section
      className="walk-map-large"
      aria-label={overview ? 'Floor overview' : 'Map'}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          shrink();
        }
      }}
    >
      <div className="walk-map-head">
        <strong>{level.name}</strong>
        <SkIconButton
          size="compact"
          icon="photos"
          pressed={settings.photos}
          label="Photos on the map"
          title="Show the cameras of the photos of this level"
          onClick={() => change({ photos: !settings.photos })}
        />
        {onPlace && (
          <SkButton
            size="compact"
            variant="secondary"
            pressed={placing}
            title="Tap a spot on the map to put the figure there"
            onClick={() => {
              setPlacing(!placing);
              setFrozen(placing ? undefined : rotation);
              setRefused(false);
            }}
          >
            Move
          </SkButton>
        )}
        <SkIconButton size="compact" icon="close" label="Close the map" onClick={shrink} />
        {!overview && (
          <SkSegmented
            label="Map orientation"
            size="compact"
            options={ORIENTATIONS}
            value={settings.orientation}
            onChange={(orientation) => {
              change({ orientation });
              if (frozen !== undefined) {
                setFrozen(mapRotation(orientation, figure?.yaw ?? 0, northBearing));
              }
            }}
          />
        )}
      </div>
      <p className="hint" role="status">
        {refused
          ? 'The figure cannot stand there: tap a free spot on a floor.'
          : placing
            ? 'Tap the spot to put the figure there.'
            : overview
              ? 'The level from above, north up. Tap the map to close it.'
              : 'Tap the map to make it small again.'}
      </p>
      <div
        className="walk-map-area"
        role="application"
        aria-label={placing ? 'Map: tap where the figure should stand' : `${label}. Tap to shrink`}
        onClick={tap}
      >
        {map}
      </div>
    </section>,
  );
}
