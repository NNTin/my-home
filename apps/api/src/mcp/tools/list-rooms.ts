import { RoomFilter, RoomList } from '../../read/shapes';
import { defineTool } from '../registry';
import { withHome } from './inputs';

export const listRooms = defineTool({
  name: 'list_rooms',
  title: 'Rooms',
  description:
    'The rooms with floor area, perimeter, width and depth, ceiling height and finishes, optionally of one level or apartment. Use it to compare rooms or to find a room id.',
  scope: 'home:read',
  input: withHome(RoomFilter),
  output: RoomList,
  run: ({ reader }, { homeId, ...filter }) => reader.rooms(homeId, filter),
});
