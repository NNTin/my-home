import { type OpeningOverride, typeId } from '@my-home/shared';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testPlacement } from '../test/fixtures';
import { lastBody, openPiece, rowOf } from '../test/piecePage';
import type { InspectorProps } from './Inspector';
import { HomeId } from '@my-home/shared';

let inspector: InspectorProps | undefined;
vi.mock('./Inspector', () => ({
  Inspector: (props: InspectorProps) => {
    inspector = props;
    return <div data-testid="inspector" />;
  },
}));
vi.mock('../catalog-page/renderThumbnail', () => ({
  renderThumbnail: () => Promise.reject(new Error('no WebGL in jsdom')),
  THUMBNAIL_SIZE: 256,
}));

const kitchen = 'souterrain-kitchen-window';
const override = (params: OpeningOverride['params'], version = 1): OpeningOverride => ({
  homeId: HomeId.parse('mock-home'),
  useId: kitchen,
  typeId: typeId('window.casement'),
  params,
  version,
  updatedAt: '2026-01-01T00:00:00.000Z',
});

async function edit(useId: string, name: string) {
  await screen.findByText(/uses? in this environment/);
  fireEvent.click(rowOf('mock-home', useId).getByRole('button', { name: `Edit ${name}` }));
  return within(screen.getByRole('region', { name: `Edit ${name}` }));
}

function holdSaveResponse(api: ReturnType<typeof openPiece>, phase: 'write' | 'refresh') {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reached = vi.fn();
  const real = api.fetch.getMockImplementation()!;
  api.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const response = await real(url, init);
    if (
      phase === 'write'
        ? init?.method === 'PUT' || init?.method === 'PATCH'
        : /\/uses\?typeId=/.test(url)
    ) {
      reached();
      await pending;
    }
    return response;
  });
  return {
    wait: () => waitFor(() => expect(reached).toHaveBeenCalled()),
    release: () => act(async () => release()),
  };
}

const dimension = (name: string) =>
  [...document.querySelectorAll('.piece-dimensions div')]
    .find((d) => d.querySelector('dt')?.textContent === name)
    ?.querySelector('dd')?.textContent;

describe('the per-use editor', () => {
  afterEach(() => {
    cleanup();
    inspector = undefined;
    vi.unstubAllGlobals();
    window.location.hash = '';
  });

  it('shows overridden values and type defaults, and previews the real hole', async () => {
    openPiece('/catalog/openings/window.casement', {
      overrides: [override({ frameColor: '#383e42' })],
    });
    const editor = await edit(kitchen, 'Kitchen · back window');
    expect(editor.getByRole('textbox', { name: 'Frame colour, hex' })).toHaveValue('#383e42');
    const rows = [...document.querySelectorAll('.use-editor .use-param-source')].map(
      (r) => r.textContent,
    );
    expect(rows).toEqual(['Overridden Reset to type default', ...Array(11).fill('Type default')]);
    expect(dimension('Width')).toBe('150.0 cm');
    expect(dimension('Sill height')).toBe('90.0 cm');
    expect(inspector!.parts[0]!.color).toBe('#383e42');
    fireEvent.click(editor.getByRole('button', { name: 'More sashes' }));
    expect(document.querySelector('.piece-showing')).toHaveTextContent('with unsaved changes');
    expect(dimension('Sash 2 width')).toBeDefined();
  });

  it('resets a key and saves the overrides with the version', async () => {
    const api = openPiece('/catalog/openings/window.casement', {
      overrides: [override({ frameColor: '#383e42', sashes: 2 })],
    });
    const editor = await edit(kitchen, 'Kitchen · back window');
    expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(editor.getByRole('button', { name: 'Reset frame colour to type default' }));
    expect(editor.getByRole('textbox', { name: 'Frame colour, hex' })).toHaveValue('#f7f7f5');
    fireEvent.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.overrides.get(`mock-home/${kitchen}`)!.version).toBe(2));
    expect(lastBody(api, 'PUT', /opening-overrides/)).toEqual({
      version: 1,
      params: { sashes: 2 },
    });
    await waitFor(() =>
      expect(rowOf('mock-home', kitchen).getByLabelText('Overrides')).toHaveTextContent(
        /^2 sashes$/,
      ),
    );
    expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(document.querySelector('.piece-showing')).not.toHaveTextContent('with unsaved changes');
    expect(editor.getByRole('status', { name: 'Sashes' })).toHaveTextContent('2');
  });

  it.each(['write', 'refresh'] as const)(
    'keeps newer edits while the successful %s is pending, then saves them with the refreshed version',
    async (phase) => {
      const api = openPiece('/catalog/openings/window.casement');
      const editor = await edit(kitchen, 'Kitchen · back window');
      const pending = holdSaveResponse(api, phase);
      fireEvent.click(editor.getByRole('button', { name: 'More sashes' }));
      fireEvent.click(editor.getByRole('button', { name: 'Save' }));
      await pending.wait();
      fireEvent.change(editor.getByRole('textbox', { name: 'Frame colour, hex' }), {
        target: { value: '#123456' },
      });
      await pending.release();
      await waitFor(() => expect(editor.getByRole('button', { name: 'Save' })).toBeEnabled());
      expect(editor.getByRole('textbox', { name: 'Frame colour, hex' })).toHaveValue('#123456');
      expect(document.querySelector('.piece-showing')).toHaveTextContent('with unsaved changes');
      expect(api.overrides.get(`mock-home/${kitchen}`)!.params).toEqual({ sashes: 2 });
      fireEvent.click(editor.getByRole('button', { name: 'Save' }));
      await waitFor(() =>
        expect(lastBody(api, 'PUT', /opening-overrides/)).toEqual({
          version: 1,
          params: { sashes: 2, frameColor: '#123456' },
        }),
      );
      await waitFor(() =>
        expect(document.querySelector('.piece-showing')).not.toHaveTextContent(
          'with unsaved changes',
        ),
      );
      expect(editor.getByRole('textbox', { name: 'Frame colour, hex' })).toHaveValue('#123456');
      expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();
    },
  );

  it.each(['write', 'refresh'] as const)(
    'does not clear another use draft when the old %s completes',
    async (phase) => {
      const api = openPiece('/catalog/openings/window.casement');
      const editor = await edit(kitchen, 'Kitchen · back window');
      const pending = holdSaveResponse(api, phase);
      fireEvent.click(editor.getByRole('button', { name: 'More sashes' }));
      fireEvent.click(editor.getByRole('button', { name: 'Save' }));
      await pending.wait();
      const other = await edit('souterrain-bedroom-window', 'Bedroom · front window');
      fireEvent.click(other.getByRole('button', { name: 'More sashes' }));
      await pending.release();
      await waitFor(() =>
        expect(rowOf('mock-home', kitchen).getByLabelText('Overrides')).toHaveTextContent(
          '2 sashes',
        ),
      );
      expect(other.getByRole('status', { name: 'Sashes' })).toHaveTextContent('2');
      expect(other.getByRole('button', { name: 'Save' })).toBeEnabled();
      expect(document.querySelector('.piece-showing')).toHaveTextContent('with unsaved changes');
      fireEvent.click(other.getByRole('button', { name: 'Save' }));
      await waitFor(() =>
        expect(lastBody(api, 'PUT', /opening-overrides/)).toEqual({
          version: 0,
          params: { sashes: 2 },
        }),
      );
      await waitFor(() =>
        expect(document.querySelector('.piece-showing')).not.toHaveTextContent(
          'with unsaved changes',
        ),
      );
    },
  );

  it('keeps newer placement edits when its successful save completes', async () => {
    const api = openPiece('/catalog/furniture/furniture.bed', {
      placements: [testPlacement()],
    });
    const editor = await edit('souterrain-bed-1', 'Bedroom · Bed');
    const pending = holdSaveResponse(api, 'refresh');
    fireEvent.change(editor.getByRole('textbox', { name: 'Width' }), {
      target: { value: '180' },
    });
    fireEvent.blur(editor.getByRole('textbox', { name: 'Width' }));
    fireEvent.click(editor.getByRole('button', { name: 'Save' }));
    await pending.wait();
    fireEvent.click(editor.getByRole('button', { name: 'Reset width to type default' }));
    await pending.release();
    await waitFor(() => expect(editor.getByRole('button', { name: 'Save' })).toBeEnabled());
    expect(editor.getByRole('textbox', { name: 'Width' })).toHaveValue('160.0');
    expect(document.querySelector('.piece-showing')).toHaveTextContent('with unsaved changes');
    fireEvent.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(lastBody(api, 'PATCH', /placements/)).toEqual({ version: 2, params: {} }),
    );
    await waitFor(() =>
      expect(document.querySelector('.piece-showing')).not.toHaveTextContent(
        'with unsaved changes',
      ),
    );
  });

  it('retains the unsaved draft after a failed write', async () => {
    const api = openPiece('/catalog/openings/window.casement');
    const editor = await edit(kitchen, 'Kitchen · back window');
    api.fetch.mockRejectedValueOnce(new Error('write failed'));
    fireEvent.click(editor.getByRole('button', { name: 'More sashes' }));
    fireEvent.click(editor.getByRole('button', { name: 'Save' }));
    expect(await editor.findByRole('alert')).toHaveTextContent('The change could not be saved.');
    expect(editor.getByText('write failed')).not.toBeVisible();
    expect(editor.getByRole('status', { name: 'Sashes' })).toHaveTextContent('2');
    expect(editor.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(document.querySelector('.piece-showing')).toHaveTextContent('with unsaved changes');
    expect(api.overrides.has(`mock-home/${kitchen}`)).toBe(false);
  });

  it('creates the first override with version 0', async () => {
    const api = openPiece('/catalog/openings/window.casement');
    const editor = await edit('souterrain-bedroom-window', 'Bedroom · front window');
    fireEvent.change(editor.getByRole('textbox', { name: 'Frame colour, hex' }), {
      target: { value: '#123456' },
    });
    fireEvent.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(lastBody(api, 'PUT', /opening-overrides/)).toEqual({
        version: 0,
        params: { frameColor: '#123456' },
      }),
    );
  });

  it('shows why a size does not fit (422) inline', async () => {
    openPiece('/catalog/openings/window.casement');
    const editor = await edit('souterrain-bathroom-window', 'Bathroom · front window');
    const more = editor.getByRole('button', { name: 'More sashes' });
    for (let i = 0; i < 3; i++) fireEvent.click(more);
    expect(editor.getByRole('status', { name: 'Does not fit' })).toHaveTextContent(
      /4 sashes need at least 100\.0 cm, the opening is 90\.0 cm/,
    );
    fireEvent.click(editor.getByRole('button', { name: 'Save' }));
    expect(await editor.findByRole('alert', { name: 'Not saved' })).toHaveTextContent(
      /4 sashes need at least 100\.0 cm/,
    );
  });

  it('says "changed elsewhere" on a 409, and reloads keeping the unsaved values', async () => {
    const api = openPiece('/catalog/openings/window.casement', {
      overrides: [override({ frameColor: '#383e42' })],
    });
    const editor = await edit(kitchen, 'Kitchen · back window');
    api.overrides.set(`mock-home/${kitchen}`, override({ frameColor: '#000000' }, 2));
    fireEvent.click(editor.getByRole('button', { name: 'More sashes' }));
    fireEvent.click(editor.getByRole('button', { name: 'Save' }));
    const alert = await editor.findByRole('alert');
    expect(alert).toHaveTextContent('Changed elsewhere');
    fireEvent.click(editor.getByRole('button', { name: 'Reload (keeps your values)' }));
    expect(await editor.findByRole('status', { name: '' })).toHaveTextContent(
      'Saved now: frame colour #000000',
    );
    expect(editor.getByRole('textbox', { name: 'Frame colour, hex' })).toHaveValue('#383e42');
    expect(editor.getByRole('status', { name: 'Sashes' })).toHaveTextContent('2');
    fireEvent.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(lastBody(api, 'PUT', /opening-overrides/)).toEqual({
        version: 2,
        params: { frameColor: '#383e42', sashes: 2 },
      }),
    );
  });

  it('keeps the list and the saved values when the refresh after a save fails', async () => {
    const api = openPiece('/catalog/openings/window.casement');
    const editor = await edit(kitchen, 'Kitchen · back window');
    const real = api.fetch.getMockImplementation()!;
    api.fetch.mockImplementation((url: string, init?: RequestInit) =>
      /\/uses\?typeId=/.test(url)
        ? Promise.resolve(
            new Response(
              JSON.stringify({ statusCode: 500, error: 'Internal Server Error', message: 'down' }),
              { status: 500 },
            ),
          )
        : real(url, init),
    );
    fireEvent.click(editor.getByRole('button', { name: 'More sashes' }));
    fireEvent.click(editor.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(/Saved, but the list could not be refreshed/),
    ).toBeInTheDocument();
    expect(api.overrides.get(`mock-home/${kitchen}`)!.params).toEqual({ sashes: 2 });
    expect(
      rowOf('mock-home', 'souterrain-bedroom-window').getByText('Bedroom · front window'),
    ).toBeTruthy();
    expect(editor.getByRole('status', { name: 'Sashes' })).toHaveTextContent('2');
    expect(document.querySelector('.piece-showing')).toHaveTextContent('with unsaved changes');
    await waitFor(() => expect(editor.getByRole('button', { name: 'Save' })).toBeEnabled());
    expect(screen.queryByText(/could not be loaded/)).not.toBeInTheDocument();
  });

  it('renames, removes and restores furniture', async () => {
    const api = openPiece('/catalog/furniture/furniture.bed', {
      placements: [testPlacement({ params: { width: 1.8 } })],
    });
    await screen.findByText('1 use in this environment');
    expect(dimension('Width')).toBe('160.0 cm');
    fireEvent.click(
      rowOf('mock-home', 'souterrain-bed-1').getByRole('button', { name: 'Edit Bedroom · Bed' }),
    );
    expect(dimension('Width')).toBe('180.0 cm');
    const editor = within(screen.getByRole('region', { name: 'Edit Bedroom · Bed' }));
    fireEvent.change(editor.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Guest bed' },
    });
    fireEvent.click(editor.getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(api.placements.get('souterrain-bed-1')!.name).toBe('Guest bed'));
    expect(lastBody(api, 'PATCH', /placements/)).toEqual({ version: 1, name: 'Guest bed' });
    const renamed = within(await screen.findByRole('region', { name: 'Edit Guest bed' }));
    fireEvent.click(renamed.getByRole('button', { name: 'Remove (to the trash)' }));
    await waitFor(() => expect(api.placements.get('souterrain-bed-1')!.trash).not.toBeNull());
    expect(api.calls('DELETE', /placements\/souterrain-bed-1\?version=2$/)).toHaveLength(1);
    expect(await screen.findByText('0 uses in this environment')).toBeInTheDocument();
    fireEvent.click(screen.getByText('In the trash (1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Restore Guest bed' }));
    expect(await screen.findByText('1 use in this environment')).toBeInTheDocument();
    expect(api.calls('POST', /placements\/souterrain-bed-1\/restore$/)).toHaveLength(1);
  });
});
