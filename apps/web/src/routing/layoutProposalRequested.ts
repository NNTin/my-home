export const STORED_PARAM = 'layout-proposal';

export function takeStoredProposal(): string | undefined {
  const url = new URL(window.location.href);
  const id = url.searchParams.get(STORED_PARAM);
  if (!id) return undefined;
  url.searchParams.delete(STORED_PARAM);
  window.history.replaceState(window.history.state, '', url);
  return id;
}
