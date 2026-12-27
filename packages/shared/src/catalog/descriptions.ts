import { catalog } from './catalog';
import { agentHqDescriptions } from './definitions/agent-hq.descriptions';
import { appliancesDescriptions } from './definitions/appliances.descriptions';
import { bathDescriptions } from './definitions/bath.descriptions';
import { bedRoomDescriptions } from './definitions/bed-room.descriptions';
import { devicesDescriptions } from './definitions/devices.descriptions';
import { displayCabinetDescriptions } from './definitions/display-cabinet.descriptions';
import { doorsDescriptions } from './definitions/doors.descriptions';
import { fixturesDescriptions } from './definitions/fixtures.descriptions';
import { furnitureDescriptions } from './definitions/furniture.descriptions';
import { gardenDescriptions } from './definitions/garden.descriptions';
import { gatesDescriptions } from './definitions/gates.descriptions';
import { housePlantsDescriptions } from './definitions/house-plants.descriptions';
import { infrastructureDescriptions } from './definitions/infrastructure.descriptions';
import { kitchenDescriptions } from './definitions/kitchen.descriptions';
import { petsDescriptions } from './definitions/pets.descriptions';
import { wallsDescriptions } from './definitions/walls.descriptions';
import { windowsDescriptions } from './definitions/windows.descriptions';
import { workRoomDescriptions } from './definitions/work-room.descriptions';
import type { DescribedType } from './types';

export function joinDescriptions(
  groups: readonly Readonly<Record<string, string>>[],
): Record<string, string> {
  const joined: Record<string, string> = {};
  for (const group of groups)
    for (const [id, text] of Object.entries(group)) {
      if (id in joined) throw new Error(`Invalid catalogue type "${id}": described twice`);
      joined[id] = text;
    }
  return joined;
}

export const catalogDescriptions: Readonly<Record<string, string>> = joinDescriptions([
  agentHqDescriptions,
  appliancesDescriptions,
  bathDescriptions,
  bedRoomDescriptions,
  devicesDescriptions,
  displayCabinetDescriptions,
  doorsDescriptions,
  fixturesDescriptions,
  furnitureDescriptions,
  gardenDescriptions,
  gatesDescriptions,
  housePlantsDescriptions,
  infrastructureDescriptions,
  kitchenDescriptions,
  petsDescriptions,
  wallsDescriptions,
  windowsDescriptions,
  workRoomDescriptions,
]);

export const descriptionOf = (id: string): string => catalogDescriptions[id] ?? '';

let described: readonly DescribedType[] | undefined;

export const describedTypes = (): readonly DescribedType[] =>
  (described ??= catalog.types.map((type) => ({ ...type, description: descriptionOf(type.id) })));
