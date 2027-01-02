import { CatalogKind, ModelId, PersonModelId, TypeId } from '@my-home/shared';

export type Route =
  | { page: 'viewer' }
  | { page: 'catalog' }
  | { page: 'agent-spots' }
  | { page: 'pet'; model: ModelId }
  | { page: 'person'; model: PersonModelId }
  | { page: 'piece'; kind: CatalogKind; typeId: TypeId }
  | { page: 'connect' }
  | { page: 'connect-allow' }
  | { page: 'not-found' };

const notFound: Route = { page: 'not-found' };

const PERSON = 'person.';

function segment(raw: string): string | undefined {
  try {
    return decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

function catalogRoute(kind: string | undefined, typeId: string | undefined): Route {
  if (kind === 'pets') {
    const pet = ModelId.safeParse(typeId);
    return pet.success ? { page: 'pet', model: pet.data } : notFound;
  }
  if (kind === 'people') {
    const person = PersonModelId.safeParse(`${PERSON}${typeId ?? ''}`);
    return person.success ? { page: 'person', model: person.data } : notFound;
  }
  const k = CatalogKind.safeParse(kind);
  const t = TypeId.safeParse(typeId);
  if (!k.success || !t.success) return notFound;
  return { page: 'piece', kind: k.data, typeId: t.data };
}

export function parseRoute(pathname: string): Route {
  if (pathname === '' || pathname === '/') return { page: 'viewer' };
  if (!pathname.startsWith('/')) return notFound;
  const path = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  const parts = path.split('/').slice(1);
  if (parts[0] === 'connect') {
    if (parts.length === 1) return { page: 'connect' };
    return parts.length === 2 && parts[1] === 'allow' ? { page: 'connect-allow' } : notFound;
  }
  if (parts[0] === 'agent-spots') return parts.length === 1 ? { page: 'agent-spots' } : notFound;
  if (parts[0] !== 'catalog') return notFound;
  if (parts.length === 1) return { page: 'catalog' };
  if (parts.length !== 3) return notFound;
  const [kind, typeId] = parts.slice(1).map(segment);
  return catalogRoute(kind, typeId);
}

export function pathOf(route: Route): string {
  switch (route.page) {
    case 'viewer':
    case 'not-found':
      return '/';
    case 'catalog':
      return '/catalog';
    case 'agent-spots':
      return '/agent-spots';
    case 'connect':
      return '/connect';
    case 'connect-allow':
      return '/connect/allow';
    case 'pet':
      return `/catalog/pets/${encodeURIComponent(route.model)}`;
    case 'person':
      return `/catalog/people/${encodeURIComponent(route.model.slice(PERSON.length))}`;
    case 'piece':
      return `/catalog/${route.kind}/${encodeURIComponent(route.typeId)}`;
  }
}

export function href(route: Route, query: Record<string, string> = {}): string {
  const search = new URLSearchParams(
    Object.entries(query).filter(([, value]) => value !== ''),
  ).toString();
  return search ? `${pathOf(route)}?${search}` : pathOf(route);
}

export function keptQuery(search = window.location.search): Record<string, string> {
  const home = new URLSearchParams(search).get('home');
  return home ? { home } : {};
}
