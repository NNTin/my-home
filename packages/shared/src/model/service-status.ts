export const PROBED_SERVICES = ['api', 'web', 'database', 'render', 'masks'] as const;
export const ENVIRONMENTS = ['development', 'staging', 'production'] as const;
export const PUBLISHED_SERVICES = ['ci'] as const;
export const CLUSTER_SERVICES = ['backups'] as const;
export const SERVICES = [
  ...PROBED_SERVICES,
  ...PUBLISHED_SERVICES,
  ...CLUSTER_SERVICES,
  'overview',
  ...ENVIRONMENTS,
] as const;
export type Service = (typeof SERVICES)[number];
export type ProbedService = (typeof PROBED_SERVICES)[number];
export type PublishedService = (typeof PUBLISHED_SERVICES)[number];
export type ClusterService = (typeof CLUSTER_SERVICES)[number];
export type Environment = (typeof ENVIRONMENTS)[number];

type State = 'ok' | 'degraded' | 'down' | 'unknown';

export interface ServiceStatus {
  readonly service: Service;
  readonly label: string;
  readonly statusIds: readonly string[];
  readonly staleAfterMs?: number;
}
export type ProbedServiceStatus = ServiceStatus & {
  readonly service: ProbedService;
  readonly staleAfterMs: number;
};

const PROBE_WINDOW_MS = 45_000;
const HOUR = 3600_000;
const RACK_1 = 'first-floor-server-rack-1';
const RACK_2 = 'first-floor-server-rack-2';
const MONITORING_WALL = 'first-floor-screen-wall-1';

export const CI_BOARD_NODES = 7;
export const BACKUP_SHELF = { levels: 3, boxes: 6 } as const;
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

export const SERVICE_STATUS: readonly ServiceStatus[] = [
  { service: 'api', label: 'API', statusIds: [`${RACK_1}/unit-4`], staleAfterMs: PROBE_WINDOW_MS },
  { service: 'web', label: 'Web', statusIds: [`${RACK_1}/unit-6`], staleAfterMs: PROBE_WINDOW_MS },
  {
    service: 'database',
    label: 'Database',
    statusIds: [`${RACK_1}/unit-2`, 'first-floor-storage-array-1/enclosure-1'],
    staleAfterMs: PROBE_WINDOW_MS,
  },
  {
    service: 'render',
    label: 'Render',
    statusIds: [`${RACK_2}/unit-2`],
    staleAfterMs: PROBE_WINDOW_MS,
  },
  {
    service: 'masks',
    label: 'Masks',
    statusIds: [`${RACK_2}/unit-4`],
    staleAfterMs: PROBE_WINDOW_MS,
  },
  {
    service: 'ci',
    label: 'CI',
    statusIds: range(CI_BOARD_NODES).map((n) => `first-floor-automation-board-1/node-${n}`),
    staleAfterMs: 7 * 24 * HOUR,
  },
  {
    service: 'backups',
    label: 'Backups',
    statusIds: range(BACKUP_SHELF.levels).flatMap((level) =>
      range(BACKUP_SHELF.boxes).map((n) => `first-floor-backup-shelf-1/box-${level}-${n}`),
    ),
    staleAfterMs: 26 * HOUR,
  },
  { service: 'overview', label: 'Overview', statusIds: ['first-floor-screen-wall-2/screen-1-1'] },
  { service: 'development', label: 'Development', statusIds: [`${MONITORING_WALL}/screen-1-1`] },
  { service: 'staging', label: 'Staging', statusIds: [`${MONITORING_WALL}/screen-1-2`] },
  { service: 'production', label: 'Production', statusIds: [`${MONITORING_WALL}/screen-1-3`] },
];

export const serviceStatus = (service: Service): ServiceStatus | undefined =>
  SERVICE_STATUS.find((entry) => entry.service === service);

export const probedService = (service: ProbedService): ProbedServiceStatus | undefined =>
  SERVICE_STATUS.find(
    (entry): entry is ProbedServiceStatus =>
      entry.service === service && entry.staleAfterMs !== undefined,
  );

export const isPublished = (service: Service): service is PublishedService =>
  (PUBLISHED_SERVICES as readonly Service[]).includes(service);

export const serviceOfStatus = (statusId: string): ServiceStatus | undefined =>
  SERVICE_STATUS.find(({ statusIds }) => statusIds.includes(statusId));

export const derivedServices = (environment: Environment): ServiceStatus[] =>
  SERVICE_STATUS.filter(
    ({ service, staleAfterMs }) =>
      staleAfterMs === undefined && (service === 'overview' || service === environment),
  );

const WORST: readonly State[] = ['down', 'degraded', 'unknown', 'ok'];

export const worstState = <S extends State>(states: Iterable<S>): S | undefined => {
  const seen = new Set<State>(states);
  return WORST.find((state) => seen.has(state)) as S | undefined;
};
