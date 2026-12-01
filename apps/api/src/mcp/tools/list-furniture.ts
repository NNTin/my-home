import { FurnitureFilter, FurnitureList } from '../../read/shapes';
import { defineTool } from '../registry';
import { withHome } from './inputs';

export const listFurniture = defineTool({
  name: 'list_furniture',
  title: 'Furniture',
  description:
    'The furniture and fixtures placed in the home with type, room, size, position and rotation, optionally of one room, level or type, or matching a word. Use it for what is in a room or where a piece stands.',
  scope: 'home:read',
  input: withHome(FurnitureFilter),
  output: FurnitureList,
  run: ({ reader }, { homeId, ...filter }) => reader.furniture(homeId, filter),
});
