import type { Tool } from '../registry';
import { captureTopDown } from './capture-top-down';
import {
  captureCurrentView,
  captureMultipleAngles,
  captureSelectedObject,
  captureTopDownOrRender,
} from './capture-views';
import { getCatalogType } from './get-catalog-type';
import { getHome } from './get-home';
import { getRoom } from './get-room';
import { getViewerScene } from './get-viewer-scene';
import { listCatalogTypes } from './list-catalog-types';
import { listFurniture } from './list-furniture';
import { listOpenings } from './list-openings';
import { listRooms } from './list-rooms';
import { search } from './search';
import { showHome } from './show-home';
import { whoami } from './whoami';

export const TOOLS: readonly Tool[] = [
  whoami,
  getHome,
  listRooms,
  getRoom,
  listOpenings,
  listFurniture,
  listCatalogTypes,
  getCatalogType,
  search,
];

export const APP_TOOLS: readonly Tool[] = [showHome, getViewerScene];

export const CAPTURE_TOOLS: readonly Tool[] = [captureTopDown];

export const RENDER_TOOLS: readonly Tool[] = [
  captureTopDownOrRender,
  captureCurrentView,
  captureMultipleAngles,
  captureSelectedObject,
];
