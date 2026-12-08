import {
  rgbLightParam,
  type CatalogType,
  type ParamValues,
  type PlacementMounting,
} from '@my-home/shared';
import { SkCheckbox } from '../hud/SkCheckbox';
import { SkField } from '../hud/SkField';
import { lazy, Suspense, useState, type ComponentType } from 'react';
import type { EditorSettings } from '../editor/operations';
import type { SyncState, SyncStatus } from '../placements/sync';
import { Link } from '../routing';
import { SkPanel } from '../hud/SkPanel';
import { SkButton } from '../hud/SkButton';
import { SkIconButton } from '../hud/SkIconButton';
import { RoomChip, type RoomInfo } from './RoomChip';

export type { RoomInfo };

const LightColour = lazy(async (): Promise<{ default: ComponentType<ColourProps> }> => {
  try {
    return { default: (await import('../colour-wheel/colour-wheel')).LightColour };
  } catch {
    return { default: () => null };
  }
});

interface ColourProps {
  label: string;
  value: string;
  onInput(hex: string): void;
  onChange(hex: string): void;
}

export interface LightInfo {
  key: string;
  label: string;
  colour: string;
}

export function lightOf(resolved: { type: CatalogType; values: ParamValues } | undefined): {
  light?: LightInfo;
} {
  const key = resolved && rgbLightParam(resolved.type);
  const spec = key === undefined ? undefined : resolved?.type.params[key];
  if (!resolved || key === undefined || !spec) return {};
  return { light: { key, label: spec.label, colour: String(resolved.values[key]) } };
}

export interface SelectedInfo {
  name: string;
  typeName: string;
  where: string;
  problems: string[];
  href: string;
  mounting: PlacementMounting;
  mountings: PlacementMounting[];
  elevation: number;
  hangsAt: number;
  light?: LightInfo;
}

export interface PieceInfo {
  name: string;
  typeName: string;
  href: string;
  between?: string[];
}

export interface FlaggedItem {
  id: string;
  label: string;
  problems: string[];
  canRelocate: boolean;
}

interface Props {
  editing: boolean;
  onCloseInspector?: (() => void) | undefined;
  onOpenFurniture?: (() => void) | undefined;
  loading: boolean;
  error: string | undefined;
  sync: SyncState;
  levelName: string;
  selected: SelectedInfo | undefined;
  piece: PieceInfo | undefined;
  room?: RoomInfo | undefined;
  onRotate(steps: number): void;
  onDuplicate(): void;
  onDelete(): void;
  onElevation(elevation: number): void;
  onMounting(mounting: PlacementMounting): void;
  onLightColour?(key: string, hex: string, live: boolean): void;
  settings: EditorSettings;
  onSettings(settings: EditorSettings): void;
  flagged: FlaggedItem[];
  onSelectItem(id: string): void;
  onRelocate(id: string): void;
}

const statusText: Record<SyncStatus, string> = {
  saved: 'All changes saved',
  draft: 'Unsaved changes',
  pending: 'Unsaved changes…',
  saving: 'Saving…',
  offline: 'Offline: changes kept in this browser, retrying',
  'signed-out': 'Signed out: changes kept in this browser until you sign in again',
  rejected: 'Not saved: the server refused a change; the item is back as it was',
  conflict: 'Changed elsewhere',
};

export function PieceLink({ href, name }: { href: string; name: string }) {
  return (
    <Link className="button piece-link" to={href} aria-label={`Open piece page: ${name}`}>
      Open piece page
    </Link>
  );
}

const degrees = (rad: number) => Math.round((rad * 180) / Math.PI);
const cm = (m: number) => Math.round(m * 100);

const mountingLabel: Record<PlacementMounting, string> = {
  floor: 'On the floor',
  wall: 'On a wall',
  ceiling: 'Under the ceiling',
};

function HeightField({ value, onChange }: { value: number; onChange(metres: number): void }) {
  const [draft, setDraft] = useState<string>();
  const commit = () => {
    if (draft === undefined) return;
    const next = Number(draft);
    setDraft(undefined);
    if (draft.trim() !== '' && Number.isFinite(next) && next !== cm(value)) onChange(next / 100);
  };
  return (
    <label className="field">
      Height above the floor{' '}
      <SkField size="compact">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={draft ?? String(cm(value))}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            e.stopPropagation();
          }}
          aria-label="Height above the floor in cm"
        />
      </SkField>{' '}
      cm
    </label>
  );
}

function Mounting({ selected, props }: { selected: SelectedInfo; props: Props }) {
  return (
    <div className="mounting">
      {selected.mountings.length > 1 && (
        <label className="field">
          Mounting{' '}
          <SkField size="compact">
            <select
              value={selected.mounting}
              onChange={(e) => props.onMounting(e.target.value as PlacementMounting)}
            >
              {selected.mountings.map((m) => (
                <option key={m} value={m}>
                  {mountingLabel[m]}
                </option>
              ))}
            </select>
          </SkField>
        </label>
      )}
      {selected.mounting === 'ceiling' ? (
        <p className="note">Hangs at the ceiling, {cm(selected.hangsAt)} cm above the floor.</p>
      ) : (
        <HeightField value={selected.elevation} onChange={props.onElevation} />
      )}
    </div>
  );
}
const rotationSteps = [90, 45, 15, 0];

export function FurniturePanel(props: Props) {
  const { sync, settings, selected, piece } = props;
  const set = (patch: Partial<EditorSettings>) => props.onSettings({ ...settings, ...patch });

  const subject = selected ?? piece ?? props.room;
  const compact = !!props.onCloseInspector;
  const selection = selected ? (
    <div className="selection" aria-label="Selected item">
      {(!compact || !props.editing) && (
        <>
          <p>
            {!compact && <strong>{selected.name} </strong>}
            {(!compact || selected.typeName !== selected.name) && `(${selected.typeName}) `}
            {selected.where}
          </p>
          {selected.problems.map((p) => (
            <p key={p} className="error">
              {p}
            </p>
          ))}
        </>
      )}
      {props.editing && !compact && <Mounting selected={selected} props={props} />}
      {props.editing && selected.light && props.onLightColour && (
        <Suspense fallback={null}>
          <LightColour
            label={selected.light.label}
            value={selected.light.colour}
            onInput={(hex) => props.onLightColour?.(selected.light!.key, hex, true)}
            onChange={(hex) => props.onLightColour?.(selected.light!.key, hex, false)}
          />
        </Suspense>
      )}
      <div className="buttons">
        {props.editing && (
          <>
            <SkButton
              size="compact"
              variant="secondary"
              onClick={() => props.onRotate(1)}
              title="R"
            >
              Rotate ⟲
            </SkButton>
            <SkButton
              size="compact"
              variant="secondary"
              onClick={() => props.onRotate(-1)}
              title="Shift+R"
            >
              Rotate ⟳
            </SkButton>
            <SkButton
              size="compact"
              variant="secondary"
              onClick={props.onDuplicate}
              title="Shift+D"
            >
              Duplicate
            </SkButton>
            <SkButton size="compact" variant="secondary" onClick={props.onDelete} title="Delete">
              Delete
            </SkButton>
          </>
        )}
        {(!compact || !props.editing) && <PieceLink href={selected.href} name={selected.name} />}
      </div>
    </div>
  ) : piece ? (
    <div className="selection piece-chip" aria-label="Selected piece">
      <p>
        {!compact ? (
          <>
            <strong>{piece.name}</strong> ({piece.typeName})
          </>
        ) : (
          piece.typeName
        )}
      </p>
      {piece.between && piece.between.length > 0 && (
        <p className="note">Between {piece.between.join(' and ')}</p>
      )}
      <div className="buttons">
        <PieceLink href={piece.href} name={piece.name} />
      </div>
    </div>
  ) : props.room ? (
    <RoomChip room={props.room} />
  ) : (
    <p className="note">
      {props.editing
        ? 'Click an item to select it; drag to move (a wall cabinet along its wall), drag the ring to rotate. Click a window, door or gate to open its piece page.'
        : 'Click an item, window, door, gate or a room’s floor to see what it is.'}
    </p>
  );

  if (compact && subject) {
    return (
      <SkPanel className="overlay panel contextual-inspector" label="Furniture">
        <div className="contextual-inspector-heading">
          <h1>{subject.name}</h1>
          <SkIconButton
            size="compact"
            icon="close"
            label="Close inspector"
            onClick={props.onCloseInspector}
          />
        </div>
        {selection}
        {props.onOpenFurniture && (
          <SkButton size="compact" variant="secondary" onClick={props.onOpenFurniture}>
            Details <span aria-hidden="true">›</span>
          </SkButton>
        )}
      </SkPanel>
    );
  }

  return (
    <SkPanel className="overlay panel panel-right" label="Furniture">
      <h1>Furniture</h1>
      <p className={`save-status ${sync.status}`} role="status">
        {props.loading ? 'Loading furniture…' : statusText[sync.status]}
      </p>
      {(sync.status === 'rejected' || sync.status === 'offline') && sync.error && (
        <p className="error">{sync.error}</p>
      )}
      {sync.restored && sync.status !== 'saved' && (
        <p className="note">Restored unsaved changes from this browser.</p>
      )}
      {sync.status === 'conflict' && (
        <p className="conflict" role="alert">
          Changed elsewhere (by an agent or another tab), reloaded:{' '}
          {sync.changedElsewhere?.join(', ')}
        </p>
      )}
      {props.error && (
        <p className="error" role="alert">
          {props.error}
        </p>
      )}

      {!props.editing && (
        <p className="note">
          View mode: furniture cannot be moved or changed. Press Edit to place, move or change it.
        </p>
      )}

      <fieldset>
        <legend>{props.editing ? 'Edit' : 'Selection'}</legend>
        {selection}
        {props.editing && (
          <>
            <SkCheckbox
              className="toggle"
              size="compact"
              checked={settings.grid}
              onChange={() => set({ grid: !settings.grid })}
            >
              Snap to {Math.round(settings.gridStep * 100)} cm grid
            </SkCheckbox>
            <SkCheckbox
              className="toggle"
              size="compact"
              checked={settings.wallSnap}
              onChange={() => set({ wallSnap: !settings.wallSnap })}
            >
              Snap to walls
            </SkCheckbox>
            <label className="field">
              Rotation step{' '}
              <SkField size="compact">
                <select
                  value={degrees(settings.rotationStep)}
                  onChange={(e) => set({ rotationStep: (Number(e.target.value) * Math.PI) / 180 })}
                >
                  {rotationSteps.map((d) => (
                    <option key={d} value={d}>
                      {d === 0 ? 'Free' : `${d}°`}
                    </option>
                  ))}
                </select>
              </SkField>
            </label>
          </>
        )}
      </fieldset>

      {props.flagged.length > 0 && (
        <fieldset>
          <legend>Needs attention</legend>
          <ul className="flagged">
            {props.flagged.map((f) => (
              <li key={f.id}>
                <SkButton
                  size="compact"
                  variant="secondary"
                  className="link"
                  onClick={() => props.onSelectItem(f.id)}
                >
                  {f.label}
                </SkButton>
                : {f.problems.join(', ')}
                {f.canRelocate && (
                  <>
                    {' '}
                    <SkButton
                      size="compact"
                      variant="secondary"
                      onClick={() => props.onRelocate(f.id)}
                    >
                      Move to {props.levelName}
                    </SkButton>
                  </>
                )}
              </li>
            ))}
          </ul>
        </fieldset>
      )}
    </SkPanel>
  );
}
