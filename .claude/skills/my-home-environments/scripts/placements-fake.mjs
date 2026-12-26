const LIST = /^\/api\/homes\/([^/]+)\/placements$/;
const BOOTSTRAP = '/api/bootstrap';

export const PLACEMENTS_SENT = /\/api\/(?:bootstrap|homes\/[^/]+\/placements)(\?|$)/;

export const sendsPlacements = (pathname) => pathname === BOOTSTRAP || LIST.test(pathname);

export function withPlacements(pathname, body, change) {
  const listed = LIST.exec(pathname);
  if (listed) return { ...body, items: change(body.items ?? [], decodeURIComponent(listed[1])) };
  if (pathname !== BOOTSTRAP || !body.home) return body;
  const { home } = body;
  return { ...body, home: { ...home, placements: change(home.placements ?? [], home.model.id) } };
}

export async function addPlacements(page, token, extra) {
  await page.route(PLACEMENTS_SENT, async (route) => {
    const request = route.request();
    if (request.method() !== 'GET') return route.abort();
    const headers = { ...request.headers(), authorization: `Bearer ${token}` };
    const response = await route.fetch({ headers });
    if (!response.ok()) return route.fulfill({ response });
    const added = (items, homeId) => [...items, ...extra.map((piece) => ({ ...piece, homeId }))];
    const json = withPlacements(new URL(request.url()).pathname, await response.json(), added);
    return route.fulfill({ response, json });
  });
  return () => page.unroute(PLACEMENTS_SENT);
}
