import { OpeningFilter, OpeningList } from '../../read/shapes';
import { defineTool } from '../registry';
import { withHome } from './inputs';

export const listOpenings = defineTool({
  name: 'list_openings',
  title: 'Windows and doors',
  description:
    'The windows and doors in the walls with width, height, sill height, the rooms on both sides and their parameters, optionally of one room, level or kind. Use it for the size of a window or a door.',
  scope: 'home:read',
  input: withHome(OpeningFilter),
  output: OpeningList,
  run: ({ reader }, { homeId, ...filter }) => reader.openings(homeId, filter),
});
