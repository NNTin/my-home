import { catalog, type HomeModel, type ParamValues } from '@my-home/shared';
import { VIEWER_CONTRACT, ViewerContract, ViewerScene, viewerModel } from '@my-home/shared/viewer';
import { buildHome, type HomeScene, type RoomFloorDescriptor } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';
import { furniture } from '../catalog/furniture';
import { pieces } from '../catalog/registry';
import type { EditorItem } from '../editor/item';
import { createContext } from '../editor/operations';
import type { FrameRequest } from '../placements/focus';
import { focusOnRoom } from '../placements/rooms';
import type { FurnitureView } from '../scene/FurnitureLayer';
import { furnitureViews } from '../scene/furnitureViews';
import type { Vec2 } from '../geom/types';
import { apartmentFocus } from '../views/focus';
import { cutawayView, viewFrame, viewVisibility, type Cutaway } from '../views/named';

export interface ViewerRoom {
  id: string;
  name: string;
  levelName: string;
  apartmentName: string | undefined;
  floor: RoomFloorDescriptor;
}

export interface LoadedScene {
  homeId: string;
  model: HomeModel;
  levelName: string;
  apartmentName: string | undefined;
  base: HomeScene;
  shown: HomeScene;
  view: Cutaway;
  visibility: Visibility;
  furniture: FurnitureView[];
  rooms: ViewerRoom[];
  names: ReadonlyMap<string, string>;
  notShown: number;
  cutFor(side: Cut): Drawn;
}

export type Cut = Vec2 | 'none';

export interface Drawn {
  shown: HomeScene;
  furniture: FurnitureView[];
}

export type Loaded =
  { kind: 'ready'; scene: LoadedScene } | { kind: 'outdated' } | { kind: 'invalid' };

const known = (typeId: string) =>
  catalog.get(typeId) !== undefined && pieces.get(typeId) !== undefined;

export function loadScene(answer: unknown): Loaded {
  const contract = ViewerContract.safeParse(answer);
  if (!contract.success) return { kind: 'invalid' };
  if (contract.data.contract !== VIEWER_CONTRACT) return { kind: 'outdated' };
  const parsed = ViewerScene.safeParse(answer);
  if (!parsed.success) return { kind: 'invalid' };
  const { home, placements, openingOverrides } = parsed.data;

  const openings = home.openings.filter((o) => known(o.typeId));
  const placed = placements.filter((p) => furniture.get(p.typeId) !== undefined);
  const notShown = home.openings.length - openings.length + (placements.length - placed.length);

  const model = viewerModel({ ...home, openings });
  const overrides = new Map<string, ParamValues>(openingOverrides.map((o) => [o.useId, o.params]));
  const base = buildHome(model, overrides);
  const levelId = home.level.id;
  const focus = apartmentFocus(model, overrides, base, levelId);
  const view = cutawayView(base, levelId);
  const visibility = viewVisibility(base, view);

  const items: EditorItem[] = placed.map((p) => ({
    id: p.id,
    typeId: p.typeId,
    name: p.name,
    levelId,
    ...(p.roomId !== null && { roomId: p.roomId }),
    position: p.position,
    rotationY: p.rotationY,
    ...(p.mounting !== 'floor' && { mounting: p.mounting }),
    ...(p.elevation !== 0 && { elevation: p.elevation }),
    params: p.params,
  }));
  const context = createContext(model, furniture);
  const apartments = new Map(home.apartments.map((a) => [a.id, a.name]));
  const pieces = furnitureViews(context, items, base, visibility);
  const cuts = new Map<string, Drawn>();
  const cutFor = (side: Cut): Drawn => {
    const key = side === 'none' ? side : side.map((value) => value.toFixed(4)).join(' ');
    let drawn = cuts.get(key);
    if (!drawn) {
      if (side === 'none') {
        drawn = { shown: base, furniture: pieces.filter((piece) => piece.mounting !== 'ceiling') };
      } else {
        const cut = apartmentFocus(model, overrides, base, levelId, side);
        drawn = { shown: cut.scene, furniture: pieces.filter(cut.shows) };
      }
      cuts.set(key, drawn);
    }
    return drawn;
  };

  return {
    kind: 'ready',
    scene: {
      homeId: home.id,
      model,
      levelName: home.level.name,
      apartmentName: home.apartments[0]?.name,
      base,
      shown: focus.scene,
      view,
      visibility,
      furniture: pieces.filter(focus.shows),
      rooms: base.roomFloors
        .filter((floor) => floor.levelId === levelId)
        .map((floor) => ({
          id: floor.roomId,
          name: floor.name,
          levelName: home.level.name,
          apartmentName:
            floor.apartmentId === undefined ? undefined : apartments.get(floor.apartmentId),
          floor,
        })),
      names: new Map([
        ...openings.map((o) => [o.id, o.name] as const),
        ...placed.map((p) => [p.id, p.name] as const),
      ]),
      notShown,
      cutFor,
    },
  };
}

export function frameOf(scene: LoadedScene, roomId: string | null): FrameRequest {
  const room = roomId === null ? undefined : scene.rooms.find((r) => r.id === roomId);
  const whole = viewFrame(scene.base, scene.view);
  if (!room) return whole;
  return { ...focusOnRoom(scene.base, room.floor).frame, fov: whole.fov };
}
