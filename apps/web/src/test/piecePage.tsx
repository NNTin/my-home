import { render, screen, within } from '@testing-library/react';
import { App } from '../App';
import { fakeApi, type FakeApiOptions } from './fakeApi';
import { enterEditMode } from './editMode';

export function openPiece(
  path: string,
  options: FakeApiOptions = {},
  { editing = true }: { editing?: boolean } = {},
) {
  if (editing) enterEditMode();
  window.history.replaceState(null, '', path);
  const api = fakeApi(options);
  render(<App />);
  return api;
}

export const usesSection = () => within(screen.getByRole('region', { name: 'Uses' }));

export const rowOf = (homeId: string, useId: string) => {
  const row = document.getElementById(`use-${homeId}-${useId}`);
  if (!row) throw new Error(`no row for ${homeId}/${useId}`);
  return within(row);
};

export const writes = (api: ReturnType<typeof fakeApi>) =>
  api.fetch.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
    .map(([url, init]) => `${init!.method} ${url}`);

export const lastBody = (api: ReturnType<typeof fakeApi>, method: string, pattern: RegExp) => {
  const calls = api.calls(method, pattern);
  const init = calls.at(-1)?.[1];
  return init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
};
