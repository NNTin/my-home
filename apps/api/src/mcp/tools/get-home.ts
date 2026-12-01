import { z } from 'zod';
import { HomeOverview } from '../../read/shapes';
import { defineTool } from '../registry';
import { HomeIdInput } from './inputs';

export const getHome = defineTool({
  name: 'get_home',
  title: 'Home',
  description:
    'The home with its levels and apartments, their floor areas, and how many rooms, windows and doors, and pieces of furniture it has. Start here for sizes of the whole home or an apartment.',
  scope: 'home:read',
  input: z.strictObject({ homeId: HomeIdInput }),
  output: HomeOverview,
  run: ({ reader }, { homeId }) => reader.overview(homeId),
});
