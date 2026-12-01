import { SearchInput, SearchResults } from '../../read/shapes';
import { defineTool } from '../registry';
import { withHome } from './inputs';

export const search = defineTool({
  name: 'search',
  title: 'Search',
  description:
    'Finds rooms, windows and doors, furniture, catalogue types and notes by name, id or text. Use it when you know a word but not an id.',
  scope: 'home:read',
  input: withHome(SearchInput),
  output: SearchResults,
  run: ({ reader }, { homeId, ...input }) => reader.search(homeId, input),
});
