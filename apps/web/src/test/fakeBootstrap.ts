import { BOOTSTRAP_PATH } from '@my-home/shared';

type Handle = (url: string, init?: RequestInit) => Promise<Response>;

const answer = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

async function bootstrap(url: string, homes: readonly { id: string }[], handle: Handle) {
  const id = new URL(url, 'http://fake').searchParams.get('home') ?? homes[0]?.id;
  if (!id) return answer({ homes });
  const of = `/api/homes/${encodeURIComponent(id)}`;
  const home = await handle(of);
  if (!home.ok) return home;
  const items = async (path: string) =>
    ((await (await handle(`${of}/${path}`)).json()) as { items: unknown[] }).items;
  return answer({
    homes,
    home: {
      model: (await home.json()) as unknown,
      openingOverrides: await items('opening-overrides'),
      placements: await items('placements?include=removed'),
    },
  });
}

export function fakeBootstrap(
  url: string,
  init: RequestInit,
  homes: readonly { id: string }[],
  handle: Handle,
): Promise<Response> | undefined {
  const asked = url === BOOTSTRAP_PATH || url.startsWith(`${BOOTSTRAP_PATH}?`);
  return asked && (init.method ?? 'GET') === 'GET' ? bootstrap(url, homes, handle) : undefined;
}
