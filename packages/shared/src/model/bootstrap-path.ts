export const BOOTSTRAP_PATH = '/api/bootstrap';

export const bootstrapUrl = (homeId?: string | null): string =>
  homeId ? `${BOOTSTRAP_PATH}?home=${encodeURIComponent(homeId)}` : BOOTSTRAP_PATH;
