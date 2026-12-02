import { z } from 'zod';
import { RoomDetail } from '../../read/shapes';
import { defineTool } from '../registry';
import { HomeIdInput, IdInput } from './inputs';

export const getRoom = defineTool({
  name: 'get_room',
  title: 'Room',
  description:
    'A room with its walls, windows, doors, furniture and notes. Use list_rooms or search to find its id.',
  scope: 'home:read',
  input: z.strictObject({ homeId: HomeIdInput, roomId: IdInput }),
  output: RoomDetail,
  run: ({ reader }, { homeId, roomId }) => reader.room(homeId, roomId),
});
