export function isInfrastructure(url, host) {
  const { host: requested, pathname } = url instanceof URL ? url : new URL(url);
  return requested === host && pathname.startsWith('/cdn-cgi/');
}

const LIVE_STREAM = /^\/api\/homes\/[^/]+\/live\/stream$/;
const QUIET_FEED = `retry: 86400000\ndata: ${JSON.stringify({ type: 'snapshot', entities: [] })}\n\n`;

const LEASES = /^\/api\/homes\/[^/]+\/live\/leases$/;
const LEASE = /^\/api\/homes\/[^/]+\/live\/leases\/([A-Za-z0-9_-]+)$/;
let leases = 0;

const json = (status, body) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

export function quietLease(method, pathname, body) {
  if (method === 'POST' && LEASES.test(pathname)) {
    const leaseId = `quiet-check-${++leases}`;
    return json(201, {
      leaseId,
      secret: 'quiet-check-lease-secret',
      entityIds: (body?.entities ?? [{}]).map((_, i) => `${leaseId}-${i}`),
      keepaliveMs: 1000,
      expiryMs: 5000,
      updatesPerSecond: 10,
    });
  }
  if (method === 'PUT' && LEASE.test(pathname))
    return json(200, { outcome: 'accepted', accepted: true, seq: body?.seq ?? 0 });
  if (method === 'DELETE' && LEASE.test(pathname)) return { status: 204, body: '' };
  return null;
}

function bodyOf(request) {
  try {
    return request.postDataJSON();
  } catch {
    return null;
  }
}

export function answeredInfrastructure(route, host, { live = false } = {}) {
  const request = route.request();
  const url = new URL(request.url());
  if (!live && url.host === host && LIVE_STREAM.test(url.pathname)) {
    void route.fulfill({ status: 200, contentType: 'text/event-stream', body: QUIET_FEED });
    return true;
  }
  const lease =
    !live && url.host === host && quietLease(request.method(), url.pathname, bodyOf(request));
  if (lease) {
    void route.fulfill(lease);
    return true;
  }
  if (!isInfrastructure(url, host)) return false;
  void route.fulfill({ status: 204, body: '' });
  return true;
}
