import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { modelRow } from '../models/assets';
import { loadModel } from '../models/load';
import { testPhoto } from '../test/fixtures';
import { testModel } from '../test/models';
import { lastBody, openPiece } from '../test/piecePage';
import { animationsFor, nextPhase } from './petAnimations';

vi.mock('../models/load', () => ({ loadModel: vi.fn(async () => testModel()) }));
vi.mock('./PetPreview', () => ({
  PetPreview: ({
    choice,
    playing,
    speed,
  }: {
    choice: { id: string };
    playing: boolean;
    speed: number;
  }) => (
    <div data-testid="preview">
      {choice.id} {playing ? 'playing' : 'still'} {speed}
    </div>
  ),
}));

const path = '/catalog/pets/cat.chili?home=mock-home';
const subject = { kind: 'type', id: 'cat.chili' } as const;
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

it('offers every loaded clip and the petting reaction, with repeat and end behaviour', () => {
  const row = modelRow('cat.chili');
  if (!row) throw new Error('Missing Chili');
  const choices = animationsFor(row);
  expect(choices.map((c) => c.id).sort()).toEqual([...Object.keys(row.clips), 'pet'].sort());
  for (const choice of choices) {
    expect(nextPhase(choice, 0.75, choice.seconds * 0.5)).toBeCloseTo(choice.loop ? 0.25 : 1);
  }
});

it('opens an animation directly, switches clips in place and pauses on a scrub', async () => {
  openPiece(path + '&animation=walk', {}, { editing: false });
  expect(await screen.findByTestId('preview')).toHaveTextContent('walk still 1');
  expect(screen.getByRole('heading', { name: 'Chili' })).toBeVisible();
  const choices = within(screen.getByRole('group', { name: 'Animations' }));
  expect(choices.getAllByRole('button')).toHaveLength(12);
  fireEvent.click(choices.getByRole('button', { name: 'Groom' }));
  expect(screen.getByTestId('preview')).toHaveTextContent('groom playing 1');
  expect(location.pathname + location.search).toBe(path + '&animation=groom');
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  expect(screen.getByTestId('preview')).toHaveTextContent('groom still 1');
  const speed = document.querySelector('sakuga-segmented');
  if (!speed) throw new Error('Missing playback speed');
  fireEvent(speed, new CustomEvent('change', { detail: { value: '0.25' } }));
  fireEvent.click(choices.getByRole('button', { name: 'Petting' }));
  const slider = document.querySelector('sakuga-slider');
  if (!slider) throw new Error('Missing timeline');
  Object.defineProperty(slider, 'valueAsNumber', { value: 50 });
  fireEvent.input(slider);
  expect(screen.getByTestId('preview')).toHaveTextContent('pet still 0.25');
  expect(screen.getByText('1.20 / 2.40 s')).toBeVisible();
});

it('offers Replay at the end of a clip that plays once, and Play at the end of one that loops', async () => {
  openPiece(path + '&animation=groom', {}, { editing: false });
  await screen.findByTestId('preview');
  const scrubToEnd = () => {
    const slider = document.querySelector('sakuga-slider');
    if (!slider) throw new Error('Missing timeline');
    Object.defineProperty(slider, 'valueAsNumber', { value: 100, configurable: true });
    fireEvent.input(slider);
  };
  scrubToEnd();
  expect(screen.getByRole('button', { name: 'Replay' })).toBeVisible();
  const choices = within(screen.getByRole('group', { name: 'Animations' }));
  fireEvent.click(choices.getByRole('button', { name: 'Walk' }));
  scrubToEnd();
  expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
});

it('links and unlinks a gallery photo without dropping other subjects, and saves a note for Chili', async () => {
  const existing = { kind: 'type', id: 'window.casement' } as const;
  const photos = [
    testPhoto({ id: 'living', subjects: [{ ...existing, name: 'Window', status: 'current' }] }),
  ];
  const api = openPiece(path, { photos });
  fireEvent.click(await screen.findByRole('button', { name: 'Link a photo…' }));
  fireEvent.click(within(screen.getByRole('list', { name: 'Photos to link' })).getByRole('button'));
  const linked = await screen.findByRole('list', { name: 'Photos of Chili' });
  expect(lastBody(api, 'PATCH', /photos\/living$/)).toEqual({ subjects: [existing, subject] });
  fireEvent.click(within(linked).getByRole('button', { name: /Unlink/ }));
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Photos of Chili' })).toBeNull());
  expect(lastBody(api, 'PATCH', /photos\/living$/)).toEqual({ subjects: [existing] });
  fireEvent.change(screen.getByRole('textbox', { name: 'New note' }), {
    target: { value: 'Loves the window seat' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
  expect(await screen.findByText('Loves the window seat', { selector: 'p' })).toBeVisible();
  expect(lastBody(api, 'POST', /api\/notes$/)).toEqual({ subject, body: 'Loves the window seat' });
});

it('starts in view mode and offers notes and photo links once Edit in its header is on', async () => {
  openPiece(path, { photos: [testPhoto({ id: 'living' })] }, { editing: false });
  expect(await screen.findByText('Press Edit to add a note.')).toBeInTheDocument();
  expect(screen.getByText('Press Edit to link a photo.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add note' })).toBeNull();
  const header = within(document.querySelector('.page-header') as HTMLElement);
  fireEvent.click(header.getByRole('switch', { name: 'Edit' }));
  expect(await screen.findByRole('button', { name: 'Link a photo…' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add note' })).toBeInTheDocument();
  expect(header.getByRole('status', { name: 'Edit mode' })).toBeInTheDocument();
});

it('keeps notes and linked photos available after a model load failure', async () => {
  vi.mocked(loadModel).mockRejectedValueOnce(new Error('offline'));
  openPiece(path, {
    photos: [testPhoto({ subjects: [{ ...subject, name: 'Chili', status: 'current' }] })],
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load Chili');
  expect(await screen.findByRole('list', { name: 'Photos of Chili' })).toBeVisible();
  expect(await screen.findByText('No notes yet.')).toBeVisible();
});

it('shows Pepper’s own coat description and playback note', async () => {
  openPiece('/catalog/pets/cat.pepper?home=mock-home', {}, { editing: false });
  await screen.findByTestId('preview');
  expect(loadModel).toHaveBeenCalledWith('cat.pepper', 'desktop');
  expect(screen.getByText(/White cat with dark tabby markings/)).toBeVisible();
  expect(screen.getByText(/won’t move Pepper/)).toBeVisible();
});
