import { appliances } from './appliances';
import { bath } from './bath';
import { doors } from './doors';
import { fixtures } from './fixtures';
import { furniture } from './furniture';
import { garden } from './garden';
import { gardenBoxes } from './garden-boxes';
import { gardenYard } from './garden-yard';
import { gates } from './gates';
import { kitchen } from './kitchen';
import { pets } from './pets';
import { windows } from './windows';
import { devices } from './devices';
import { workRoom } from './work-room';
import { agentHq } from './agent-hq';
import { infrastructureTypes } from './infrastructure';
import { walls } from './walls';

export const definitions = [
  ...windows,
  ...doors,
  ...gates,
  ...furniture,
  ...workRoom,
  ...devices,
  ...agentHq,
  ...infrastructureTypes,
  ...pets,
  ...kitchen,
  ...appliances,
  ...bath,
  ...walls,
  ...fixtures,
  ...garden,
  ...gardenBoxes,
  ...gardenYard,
];
