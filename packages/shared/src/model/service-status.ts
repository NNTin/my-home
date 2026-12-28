export const SERVICES = ['database'] as const;
export type Service = (typeof SERVICES)[number];

export interface ServiceStatus {
  readonly service: Service;
  readonly label: string;
  readonly statusIds: readonly string[];
  readonly staleAfterMs: number;
}

export const SERVICE_STATUS: readonly ServiceStatus[] = [
  {
    service: 'database',
    label: 'Database',
    statusIds: ['first-floor-server-rack-1/unit-2'],
    staleAfterMs: 45_000,
  },
];

export const serviceStatus = (service: Service): ServiceStatus | undefined =>
  SERVICE_STATUS.find((entry) => entry.service === service);

export const serviceOfStatus = (statusId: string): ServiceStatus | undefined =>
  SERVICE_STATUS.find(({ statusIds }) => statusIds.includes(statusId));
