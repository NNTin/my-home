import { devicesStatus } from './definitions/devices.status';
import { infrastructureStatus } from './definitions/infrastructure.status';
import type { StatusOf } from './status';

export const statusOf: Readonly<Record<string, StatusOf>> = {
  ...devicesStatus,
  ...infrastructureStatus,
};
