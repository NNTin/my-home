import { PtzState } from '@my-home/shared';
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { HomeScene } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';
import type { EditorItem } from '../editor/item';
import { typeOf, type EditorContext } from '../editor/operations';
import { placedCamera } from '../editor/placedCamera';
import { lookStore } from '../cameras/look';
import { ptzStore } from '../cameras/ptz-store';
import { nameOf } from '../overlay/inspectorItems';
import {
  focusVisibility,
  framed,
  itemTarget,
  type FrameRequest,
  type ScenePiece,
} from '../placements/focus';

export interface FocusLink {
  id: string;
  ptz?: PtzState;
  look?: true;
}

export function parsePtz(text: string | null): PtzState | undefined {
  const parts = text?.split(',') ?? [];
  if (parts.length !== 3) return undefined;
  const [pan, tilt, zoom] = parts.map((part) => (part.trim() === '' ? NaN : Number(part)));
  const parsed = PtzState.safeParse({ pan, tilt, zoom });
  return parsed.success ? parsed.data : undefined;
}

export function linkedFocus(search: string): FocusLink | undefined {
  const query = new URLSearchParams(search);
  const camera = query.get('camera');
  const id = camera ?? query.get('focus');
  if (!id) return undefined;
  const ptz = camera === null ? undefined : parsePtz(query.get('ptz'));
  const look = camera !== null && query.get('look') === 'through';
  return { id, ...(ptz && { ptz }), ...(look && { look }) };
}

type Frame = FrameRequest & { key: number };

export interface FocusDeps {
  scene: HomeScene;
  ctx: EditorContext;
  pieces: ReadonlyMap<string, ScenePiece>;
  items: readonly EditorItem[];
  loading: boolean;
  setVisibility: Dispatch<SetStateAction<Visibility>>;
  setFrame: Dispatch<SetStateAction<Frame | undefined>>;
  selectPiece(id: string): void;
  clearPiece(): void;
  dispatch(action: { type: 'select'; id: string }): void;
  openSurface(): void;
  showNotice(text: string): void;
}

function focusItem(deps: FocusDeps, item: EditorItem, link?: FocusLink): boolean {
  const { scene, ctx } = deps;
  const level = scene.levels.find((l) => l.id === item.levelId);
  if (!level) return false;
  const apartmentId = ctx.plans
    .get(item.levelId)
    ?.rooms.find((r) => r.id === item.roomId)?.apartmentId;
  deps.setVisibility((v) =>
    focusVisibility(scene, v, { levelId: level.id, ...(apartmentId && { apartmentId }) }),
  );
  deps.clearPiece();
  deps.dispatch({ type: 'select', id: item.id });
  deps.openSurface();
  deps.setFrame(framed(scene, itemTarget(ctx, item, level.elevation)));
  const camera = placedCamera(typeOf(ctx, item));
  if (link?.ptz && camera) ptzStore.set(item.id, link.ptz, camera);
  if (link?.look && camera) lookStore.through(item.id);
  else lookStore.leave();
  return true;
}

function focusLinked(deps: FocusDeps, link: FocusLink) {
  const piece = deps.pieces.get(link.id);
  if (piece) {
    lookStore.leave();
    deps.setVisibility((v) => focusVisibility(deps.scene, v, piece));
    deps.selectPiece(piece.id);
    deps.openSurface();
    deps.setFrame(framed(deps.scene, piece));
    return;
  }
  const item = deps.items.find((i) => i.id === link.id);
  if (!item || !focusItem(deps, item, link)) deps.showNotice('Not found in this home');
}

export function useFocusLink(deps: FocusDeps, walking: boolean) {
  const [link, setLink] = useState(() =>
    walking ? undefined : linkedFocus(window.location.search),
  );
  if (link) {
    const found = deps.pieces.has(link.id) || deps.items.some((i) => i.id === link.id);
    if (found || !deps.loading) {
      setLink(undefined);
      focusLinked(deps, link);
    }
  }
  return {
    pending: link !== undefined,
    focus(id: string) {
      const item = deps.items.find((i) => i.id === id);
      if (!item || !focusItem(deps, item)) deps.showNotice('Not found in this home');
    },
  };
}

export interface CameraEntry {
  id: string;
  name: string;
}

export function camerasOf(ctx: EditorContext, items: readonly EditorItem[]): CameraEntry[] {
  return items
    .filter((item) => placedCamera(typeOf(ctx, item)) !== undefined)
    .map((item) => ({ id: item.id, name: nameOf(item) }));
}

export function useOpenOnCamera(cameraId: string | undefined, open: () => void) {
  const opened = useRef(cameraId);
  const opening = useEffectEvent(open);
  useEffect(() => {
    if (cameraId === opened.current) return;
    opened.current = cameraId;
    if (cameraId !== undefined) opening();
  }, [cameraId]);
}
