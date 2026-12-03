export function isInfrastructure(url, host) {
  const { host: requested, pathname } = url instanceof URL ? url : new URL(url);
  return requested === host && pathname.startsWith('/cdn-cgi/');
}

export function answeredInfrastructure(route, host) {
  if (!isInfrastructure(route.request().url(), host)) return false;
  void route.fulfill({ status: 204, body: '' });
  return true;
}
