export function isInfrastructure(url, host) {
  const { host: requested, pathname } = url instanceof URL ? url : new URL(url);
  return requested === host && pathname.startsWith('/cdn-cgi/');
}

const LIVE_STREAM = /^\/api\/homes\/[^/]+\/live\/stream$/;
const QUIET_FEED = `retry: 86400000\ndata: ${JSON.stringify({ type: 'snapshot', entities: [] })}\n\n`;

export function answeredInfrastructure(route, host, { live = false } = {}) {
  const url = new URL(route.request().url());
  if (!live && url.host === host && LIVE_STREAM.test(url.pathname)) {
    void route.fulfill({ status: 200, contentType: 'text/event-stream', body: QUIET_FEED });
    return true;
  }
  if (!isInfrastructure(url, host)) return false;
  void route.fulfill({ status: 204, body: '' });
  return true;
}
