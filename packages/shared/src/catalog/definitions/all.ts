import { appliances } from './appliances';
import { bath } from './bath';
import { doors } from './doors';
import { fixtures } from './fixtures';
import { furniture } from './furniture';
import { garden } from './garden';
import { gates } from './gates';
import { kitchen } from './kitchen';
import { windows } from './windows';
import { devices } from './devices';
import { workRoom } from './work-room';

export const definitions = [
  ...windows,
  ...doors,
  ...gates,
  ...furniture,
  ...workRoom,
  ...devices,
  ...kitchen,
  ...appliances,
  ...bath,
  ...fixtures,
  ...garden,
];
