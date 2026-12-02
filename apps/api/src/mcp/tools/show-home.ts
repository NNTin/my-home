import { z } from 'zod';
import { ShownHome } from '../../read/shapes';
import { defineTool } from '../registry';
import { VIEWER_URI } from '../viewer';
import { HomeIdInput } from './inputs';

export const showHome = defineTool({
  name: 'show_home',
  title: 'Show the home',
  description:
    "Shows the apartment in an interactive 3D viewer, optionally focused on one room. Use list_rooms or search to find a room's id.",
  scope: 'home:read',
  input: z.strictObject({
    homeId: HomeIdInput,
    roomId: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe('The id of the room to focus. Leave it out for the whole apartment.'),
  }),
  output: ShownHome,
  ui: { resourceUri: VIEWER_URI },
  run: ({ reader }, { homeId, roomId }) => reader.shownHome(homeId, roomId),
});
