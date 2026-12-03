const BEACON_HOST = 'static.cloudflareinsights.com';
const BEACON_SCRIPT = '/beacon.min.js';

const isBeaconScript = ({ host, pathname }) =>
  host === BEACON_HOST && (pathname === BEACON_SCRIPT || pathname.startsWith(`${BEACON_SCRIPT}/`));

export function isInfrastructure(url, host) {
  const asked = url instanceof URL ? url : new URL(url);
  return isBeaconScript(asked) || (asked.host === host && asked.pathname.startsWith('/cdn-cgi/'));
}

export function answeredInfrastructure(route, host) {
  const asked = new URL(route.request().url());
  if (!isInfrastructure(asked, host)) return false;
  if (isBeaconScript(asked)) void route.abort('aborted');
  else void route.fulfill({ status: 204, body: '' });
  return true;
}
